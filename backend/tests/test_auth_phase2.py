from datetime import UTC, datetime, timedelta

import jwt
import pytest

from prepdesk.core.config import get_settings
from prepdesk.core.security import create_access_token
from prepdesk.models.identity import Role, RoleAssignment, User
from sqlalchemy.orm import Session


PASSWORD = "StrongPass1!"


@pytest.mark.anyio
async def test_registration_duplicate_invalid_and_login(client, engine) -> None:
    async with client:
        response = await client.post("/api/v1/auth/register", json={
            "full_name": "Student One",
            "email": "student@example.com",
            "password": PASSWORD,
        })
        assert response.status_code == 201
        assert "access_token" in response.json()
        assert "prepdesk_refresh" not in response.json()

        duplicate = await client.post("/api/v1/auth/register", json={
            "full_name": "Student One",
            "email": "student@example.com",
            "password": PASSWORD,
        })
        assert duplicate.status_code == 409

        invalid = await client.post("/api/v1/auth/register", json={
            "full_name": "Student",
            "email": "not-an-email",
            "password": "weak",
        })
        assert invalid.status_code == 422

        login = await client.post("/api/v1/auth/login", json={
            "email": "student@example.com",
            "password": PASSWORD,
        })
        assert login.status_code == 200
        assert "access_token" in login.json()


@pytest.mark.anyio
async def test_incorrect_password_and_access_expiration(client) -> None:
    async with client:
        await client.post("/api/v1/auth/register", json={
            "full_name": "Student Two",
            "email": "two@example.com",
            "password": PASSWORD,
        })
        bad = await client.post("/api/v1/auth/login", json={
            "email": "two@example.com",
            "password": "WrongPass1!",
        })
        assert bad.status_code == 401

        settings = get_settings()
        expired = jwt.encode(
            {"sub": "00000000-0000-0000-0000-000000000000", "exp": datetime.now(UTC) - timedelta(minutes=1), "type": "access"},
            settings.jwt_secret,
            algorithm="HS256",
        )
        protected = await client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {expired}"})
        assert protected.status_code == 401


@pytest.mark.anyio
async def test_refresh_rotation_reuse_logout_and_profile(client) -> None:
    async with client:
        registered = await client.post("/api/v1/auth/register", json={
            "full_name": "Student Three",
            "email": "three@example.com",
            "password": PASSWORD,
        })
        assert registered.status_code == 201
        csrf = client.cookies.get("prepdesk_csrf")
        headers = {"X-CSRF-Token": csrf} if csrf else {}
        old_refresh = client.cookies.get("prepdesk_refresh")

        rotated = await client.post("/api/v1/auth/refresh", headers=headers)
        assert rotated.status_code == 200
        assert "access_token" in rotated.json()

        csrf = client.cookies.get("prepdesk_csrf")
        headers = {"X-CSRF-Token": csrf} if csrf else {}
        if old_refresh:
            client.cookies.set("prepdesk_refresh", old_refresh)
        reused = await client.post("/api/v1/auth/refresh", headers=headers)
        assert reused.status_code == 401

        login = await client.post("/api/v1/auth/login", json={
            "email": "three@example.com",
            "password": PASSWORD,
        })
        csrf = client.cookies.get("prepdesk_csrf")
        headers = {"X-CSRF-Token": csrf} if csrf else {}
        assert login.status_code == 200
        me = await client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
        assert me.status_code == 200

        patched = await client.patch(
            "/api/v1/users/me",
            headers={"Authorization": f"Bearer {login.json()['access_token']}"},
            json={"full_name": "Updated Student", "preferred_language": "en", "target_examination": "UPSC"},
        )
        assert patched.status_code == 200
        assert patched.json()["target_examination"] == "UPSC"

        logout = await client.post("/api/v1/auth/logout", headers=headers)
        assert logout.status_code == 200


@pytest.mark.anyio
async def test_password_change_admin_guard_and_account_deletion(client, engine) -> None:
    async with client:
        registered = await client.post("/api/v1/auth/register", json={
            "full_name": "Student Four",
            "email": "four@example.com",
            "password": PASSWORD,
        })
        access = registered.json()["access_token"]
        auth = {"Authorization": f"Bearer {access}"}

        denied = await client.get("/api/v1/admin/users", headers=auth)
        assert denied.status_code == 403

        changed = await client.patch(
            "/api/v1/users/me/password",
            headers=auth,
            json={"current_password": PASSWORD, "new_password": "AnotherStrong2!"},
        )
        assert changed.status_code == 200
        login = await client.post("/api/v1/auth/login", json={
            "email": "four@example.com",
            "password": "AnotherStrong2!",
        })
        assert login.status_code == 200

        deleted = await client.delete("/api/v1/users/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
        assert deleted.status_code == 200
        deleted_profile = await client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
        assert deleted_profile.status_code == 401


@pytest.mark.anyio
async def test_super_admin_can_list_users(client, engine) -> None:
    with Session(engine) as session:
        role = Role(code="SUPER_ADMIN", name="Super Admin", scope="platform")
        admin = User(email="admin@example.com", password_hash="unused", is_active=True)
        session.add_all([role, admin])
        session.flush()
        session.add(RoleAssignment(user_id=admin.id, role_id=role.id, scope="platform", is_active=True))
        session.commit()
        admin_id = admin.id

    async with client:
        access = create_access_token(admin_id)
        response = await client.get("/api/v1/admin/users", headers={"Authorization": f"Bearer {access}"})
        assert response.status_code == 200
