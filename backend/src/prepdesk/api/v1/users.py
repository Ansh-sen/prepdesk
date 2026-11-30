from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from prepdesk.api.v1.auth import build_profile_payload, clear_session_cookies
from prepdesk.api.v1.schemas import ChangePasswordRequest, ProfileUpdateRequest
from prepdesk.core.security import get_current_user, hash_password, verify_password
from prepdesk.db.session import get_db_session
from prepdesk.models.identity import Profile, RefreshToken, RoleAssignment, User

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me")
def get_profile(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    return build_profile_payload(session, user)


@router.patch("/me")
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    profile = user.profile
    if profile is None:
        profile = Profile(user_id=user.id)
        session.add(profile)
        user.profile = profile
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(profile, "display_name" if field == "full_name" else field, value)
    session.commit()
    session.refresh(user)
    return build_profile_payload(session, user)


@router.patch("/me/password")
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    if not verify_password(user.password_hash, payload.current_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from the current password.",
        )
    user.password_hash = hash_password(payload.new_password)
    session.execute(
        RefreshToken.__table__.update()
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    session.commit()
    clear_session_cookies(response)
    return {"detail": "Password changed. Please log in again."}


@router.delete("/me", status_code=status.HTTP_200_OK)
def delete_account(
    response: Response,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db_session),
):
    session.execute(
        RefreshToken.__table__.update()
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    session.execute(RoleAssignment.__table__.delete().where(RoleAssignment.user_id == user.id))
    session.delete(user)
    session.commit()
    clear_session_cookies(response)
    return {"detail": "Account deleted."}
