from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from prepdesk.api.v1.schemas import (
    InstitutionCreateRequest,
    InstitutionRoleAssignRequest,
    RoleUpdateRequest,
    StatusUpdateRequest,
)
from prepdesk.core.security import require_roles
from prepdesk.db.session import get_db_session
from prepdesk.models.identity import Institution, RefreshToken, Role, RoleAssignment, User

router = APIRouter(prefix="/admin", tags=["administration"])

ALLOWED_ROLES = {"SUPER_ADMIN", "INSTITUTE_ADMIN", "STUDENT"}
ALLOWED_INSTITUTION_ROLES = {"TEACHER", "INSTITUTION_ADMIN"}


def role_codes(session: Session, user: User) -> list[str]:
    codes = session.scalars(
        select(Role.code)
        .join(RoleAssignment, RoleAssignment.role_id == Role.id)
        .where(RoleAssignment.user_id == user.id, RoleAssignment.is_active.is_(True))
        .order_by(Role.code)
    ).all()
    return list(codes)


def admin_user_payload(session: Session, user: User) -> dict:
    profile = user.profile
    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": profile.display_name if profile else None,
        "is_active": user.is_active,
        "roles": role_codes(session, user),
        "created_at": user.created_at,
    }


def _parse_user_id(user_id: str) -> UUID:
    try:
        return UUID(user_id)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.") from error


@router.get("/users")
def list_users(
    session: Session = Depends(get_db_session),
    _admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    users = session.scalars(
        select(User)
        .options(selectinload(User.profile))
        .order_by(User.created_at.desc())
    ).all()
    return [admin_user_payload(session, user) for user in users]


@router.get("/users/{user_id}")
def get_user(
    user_id: str,
    session: Session = Depends(get_db_session),
    _admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    user = session.get(User, _parse_user_id(user_id))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return admin_user_payload(session, user)


@router.patch("/users/{user_id}/status")
def update_status(
    user_id: str,
    payload: StatusUpdateRequest,
    session: Session = Depends(get_db_session),
    admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    user = session.get(User, _parse_user_id(user_id))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id and not payload.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An administrator cannot deactivate their own account.",
        )
    user.is_active = payload.is_active
    if not payload.is_active:
        session.execute(
            RefreshToken.__table__.update()
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
    session.commit()
    return admin_user_payload(session, user)


@router.patch("/users/{user_id}/role")
def update_role(
    user_id: str,
    payload: RoleUpdateRequest,
    session: Session = Depends(get_db_session),
    _admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    code = payload.role.upper()
    if code not in ALLOWED_ROLES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role.")
    user = session.get(User, _parse_user_id(user_id))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    role = session.scalar(select(Role).where(Role.code == code))
    if role is None:
        role = Role(code=code, name=code.replace("_", " ").title(), scope="platform")
        session.add(role)
        session.flush()

    for assignment in list(user.role_assignments):
        if assignment.scope == "platform" and assignment.institution_id is None:
            session.delete(assignment)
    session.flush()
    session.add(RoleAssignment(user_id=user.id, role_id=role.id, scope="platform", is_active=True))
    session.commit()
    session.refresh(user)
    return admin_user_payload(session, user)


@router.post("/institutions", status_code=status.HTTP_201_CREATED)
def create_institution(
    payload: InstitutionCreateRequest,
    session: Session = Depends(get_db_session),
    _admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    clean_slug = payload.slug.strip().lower()
    existing = session.scalar(select(Institution).where(Institution.slug == clean_slug))
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Institution slug already exists.")
    inst = Institution(name=payload.name.strip(), slug=clean_slug, is_active=True)
    session.add(inst)
    session.commit()
    session.refresh(inst)
    return {
        "id": str(inst.id),
        "name": inst.name,
        "slug": inst.slug,
        "is_active": inst.is_active,
    }


@router.post("/users/{user_id}/institution-role")
def assign_institution_role(
    user_id: str,
    payload: InstitutionRoleAssignRequest,
    session: Session = Depends(get_db_session),
    _admin: User = Depends(require_roles("SUPER_ADMIN")),
):
    code_upper = payload.role.strip().upper()
    if code_upper not in ALLOWED_INSTITUTION_ROLES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid institution role.")
    user = session.get(User, _parse_user_id(user_id))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    inst = session.get(Institution, payload.institution_id)
    if inst is None or not inst.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    role_lookup = "TEACHER" if code_upper == "TEACHER" else "institution_admin"
    role = session.scalar(select(Role).where(Role.code == role_lookup, Role.scope == "institution"))
    if role is None:
        role = Role(code=role_lookup, name=role_lookup.replace("_", " ").title(), scope="institution")
        session.add(role)
        session.flush()

    existing_assign = session.scalar(
        select(RoleAssignment).where(
            RoleAssignment.user_id == user.id,
            RoleAssignment.role_id == role.id,
            RoleAssignment.institution_id == inst.id,
        )
    )
    if existing_assign is not None:
        existing_assign.is_active = True
    else:
        session.add(
            RoleAssignment(
                user_id=user.id,
                role_id=role.id,
                institution_id=inst.id,
                scope="institution",
                is_active=True,
            )
        )
    session.commit()
    return {
        "user_id": str(user.id),
        "institution_id": str(inst.id),
        "institution_name": inst.name,
        "role": role.code.upper(),
    }
