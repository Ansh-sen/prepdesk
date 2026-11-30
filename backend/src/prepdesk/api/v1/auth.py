import hmac
import uuid
from datetime import UTC, datetime, timedelta
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from prepdesk.api.v1.schemas import LoginRequest, RegisterRequest
from prepdesk.core.config import get_settings
from prepdesk.core.security import (
    create_access_token,
    create_refresh_token,
    get_current_user,
    get_user_role_codes,
    hash_password,
    hash_token,
    verify_password,
)
from prepdesk.db.session import get_db_session
from prepdesk.models.identity import Institution, Profile, RefreshToken, Role, RoleAssignment, User

router = APIRouter(prefix="/auth", tags=["authentication"])

_attempts: dict[str, list[float]] = {}
REFRESH_COOKIE = "prepdesk_refresh"
CSRF_COOKIE = "prepdesk_csrf"


def _rate_limit(key: str, limit: int) -> None:
    now = monotonic()
    recent = [timestamp for timestamp in _attempts.get(key, []) if now - timestamp < 60]
    if len(recent) >= limit:
        _attempts[key] = recent
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many attempts. Please try again later.",
        )
    recent.append(now)
    _attempts[key] = recent
    # Opportunistically prune stale entries so long-lived dev processes stay bounded.
    if len(_attempts) > 1024:
        stale_keys = [k for k, timestamps in _attempts.items() if not timestamps or now - timestamps[-1] >= 60]
        for stale_key in stale_keys:
            _attempts.pop(stale_key, None)


def _ensure_role(session: Session, code: str) -> Role:
    role = session.scalar(select(Role).where(Role.code == code))
    if role is not None:
        return role
    try:
        with session.begin_nested():
            role = Role(code=code, name=code.replace("_", " ").title(), scope="platform")
            session.add(role)
            session.flush()
            return role
    except IntegrityError:
        existing = session.scalar(select(Role).where(Role.code == code))
        if existing is not None:
            return existing
        raise


def build_profile_payload(session: Session, user: User) -> dict:
    profile = user.profile
    membership_rows = session.execute(
        select(Institution.id, Institution.name, Institution.slug, Role.code)
        .join(RoleAssignment, RoleAssignment.institution_id == Institution.id)
        .join(Role, Role.id == RoleAssignment.role_id)
        .where(
            RoleAssignment.user_id == user.id,
            RoleAssignment.is_active.is_(True),
            Institution.is_active.is_(True),
        )
        .order_by(Institution.name.asc())
    ).all()
    institutions = [
        {
            "institution_id": str(row[0]),
            "name": row[1],
            "slug": row[2],
            "role": str(row[3]).upper(),
        }
        for row in membership_rows
    ]
    return {
        "id": str(user.id),
        "full_name": profile.display_name if profile else None,
        "email": user.email,
        "preferred_language": profile.preferred_language if profile else "hi",
        "target_examination": profile.target_examination if profile else None,
        "profile_picture_url": profile.profile_picture_url if profile else None,
        "roles": sorted(get_user_role_codes(session, user)),
        "institutions": institutions,
        "created_at": user.created_at,
    }


def set_session_cookies(response: Response, refresh_token: str) -> str:
    settings = get_settings()
    csrf_token = uuid.uuid4().hex
    max_age = settings.refresh_token_days * 24 * 60 * 60
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        max_age=max_age,
        path="/api/v1/auth",
    )
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token,
        httponly=False,
        secure=settings.csrf_cookie_secure,
        samesite="strict",
        max_age=max_age,
        path="/",
    )
    return csrf_token


def clear_session_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        REFRESH_COOKIE,
        path="/api/v1/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
    )
    response.delete_cookie(
        CSRF_COOKIE,
        path="/",
        httponly=False,
        secure=settings.csrf_cookie_secure,
        samesite="strict",
    )


def _validate_csrf(request: Request) -> None:
    cookie = request.cookies.get(CSRF_COOKIE)
    header = request.headers.get("X-CSRF-Token")
    if not cookie or not header or not hmac.compare_digest(cookie, header):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF validation failed.")


def _require_refresh_request(request: Request) -> str:
    raw_token = request.cookies.get(REFRESH_COOKIE)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh session is unavailable.",
        )
    _validate_csrf(request)
    return raw_token


def _optional_logout_cookie(request: Request) -> str | None:
    raw_token = request.cookies.get(REFRESH_COOKIE)
    if raw_token:
        _validate_csrf(request)
    return raw_token


def _unauthorized_with_cleared_cookies(detail: str) -> JSONResponse:
    error_response = JSONResponse(
        status_code=status.HTTP_401_UNAUTHORIZED,
        content={"detail": detail},
    )
    clear_session_cookies(error_response)
    return error_response


def _issue_refresh_token(session: Session, user: User, family_id: uuid.UUID | None = None) -> str:
    settings = get_settings()
    raw_token = create_refresh_token()
    refresh = RefreshToken(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        family_id=family_id or uuid.uuid4(),
        expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_days),
    )
    session.add(refresh)
    session.flush()
    return raw_token


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    session: Session = Depends(get_db_session),
):
    settings = get_settings()
    _rate_limit(
        f"register:{request.client.host if request.client else 'unknown'}",
        limit=settings.register_rate_limit_per_minute,
    )
    normalized_email = str(payload.email).strip().lower()
    if session.scalar(select(User).where(User.email == normalized_email)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    user = User(email=normalized_email, password_hash=hash_password(payload.password), is_active=True)
    profile = Profile(display_name=payload.full_name, preferred_language="hi")
    user.profile = profile
    session.add(user)
    try:
        session.flush()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from error

    student_role = _ensure_role(session, "STUDENT")
    session.add(RoleAssignment(user_id=user.id, role_id=student_role.id, scope="platform", is_active=True))
    refresh_token = _issue_refresh_token(session, user)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from error
    set_session_cookies(response, refresh_token)
    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": build_profile_payload(session, user),
    }


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: Session = Depends(get_db_session),
):
    settings = get_settings()
    ip = request.client.host if request.client else "unknown"
    normalized_email = str(payload.email).strip().lower()
    _rate_limit(f"login:{ip}:{normalized_email}", limit=settings.login_rate_limit_per_minute)
    user = session.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_active or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    refresh_token = _issue_refresh_token(session, user)
    session.commit()
    set_session_cookies(response, refresh_token)
    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": build_profile_payload(session, user),
    }


@router.post("/refresh")
def refresh(
    response: Response,
    raw_token: str = Depends(_require_refresh_request),
    session: Session = Depends(get_db_session),
):
    token = session.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_token(raw_token))
        .with_for_update()
    )
    now = datetime.now(UTC)
    if token is None:
        return _unauthorized_with_cleared_cookies("Refresh session is unavailable.")

    expires_at = token.expires_at.replace(tzinfo=UTC) if token.expires_at.tzinfo is None else token.expires_at
    if token.revoked_at is not None or expires_at <= now:
        session.execute(
            RefreshToken.__table__.update()
            .where(RefreshToken.family_id == token.family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        session.commit()
        return _unauthorized_with_cleared_cookies("Refresh session is unavailable.")

    user = session.get(User, token.user_id)
    if user is None or not user.is_active:
        token.revoked_at = now
        session.commit()
        return _unauthorized_with_cleared_cookies("Refresh session is unavailable.")

    token.revoked_at = now
    new_raw = _issue_refresh_token(session, user, token.family_id)
    token.replaced_by_hash = hash_token(new_raw)
    session.commit()
    set_session_cookies(response, new_raw)
    return {"access_token": create_access_token(user.id), "token_type": "bearer"}


@router.post("/logout")
def logout(
    response: Response,
    raw_token: str | None = Depends(_optional_logout_cookie),
    session: Session = Depends(get_db_session),
):
    if raw_token:
        token = session.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_token)))
        if token and token.revoked_at is None:
            token.revoked_at = datetime.now(UTC)
            session.commit()
    clear_session_cookies(response)
    return {"detail": "Logged out."}


@router.post("/logout-all")
def logout_all(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    if REFRESH_COOKIE in request.cookies or CSRF_COOKIE in request.cookies:
        _validate_csrf(request)
    session.execute(
        RefreshToken.__table__.update()
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    session.commit()
    clear_session_cookies(response)
    return {"detail": "Logged out from all sessions."}


@router.get("/me")
def auth_me(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    return build_profile_payload(session, user)
