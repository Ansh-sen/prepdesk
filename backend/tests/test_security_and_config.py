from sqlalchemy import text

from prepdesk.core.config import Settings, validate_runtime_settings
from prepdesk.db.session import get_db_session
from prepdesk.main import app
from prepdesk.models.identity import User
from sqlalchemy.orm import Session
import pytest


PASSWORD = "StrongPass1!"


def test_runtime_settings_reject_missing_and_placeholder_secrets() -> None:
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        validate_runtime_settings(Settings(database_url=None, jwt_secret="a" * 32))

    with pytest.raises(RuntimeError, match="placeholder password"):
        validate_runtime_settings(
            Settings(
                database_url="postgresql+psycopg://prepdesk:replace-this-local-password@127.0.0.1:5432/prepdesk",
                jwt_secret="a" * 32,
            )
        )

    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        validate_runtime_settings(
            Settings(
                database_url="postgresql+psycopg://prepdesk:realpass@127.0.0.1:5432/prepdesk",
                jwt_secret=None,
            )
        )

    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        validate_runtime_settings(
            Settings(
                database_url="postgresql+psycopg://prepdesk:realpass@127.0.0.1:5432/prepdesk",
                jwt_secret="change-this-secret-to-at-least-32-characters",
            )
        )

    valid = validate_runtime_settings(
        Settings(
            database_url="postgresql://prepdesk:realpass@127.0.0.1:5432/prepdesk",
            jwt_secret="x" * 32,
        )
    )
    assert valid.database_url == "postgresql+psycopg://prepdesk:realpass@127.0.0.1:5432/prepdesk"


@pytest.mark.anyio
async def test_unauthenticated_refresh_returns_401_without_db(client) -> None:
    saved_override = app.dependency_overrides.pop(get_db_session, None)
    try:
        async with client:
            response = await client.post("/api/v1/auth/refresh")
            assert response.status_code == 401
    finally:
        if saved_override is not None:
            app.dependency_overrides[get_db_session] = saved_override


@pytest.mark.anyio
async def test_csrf_required_when_refresh_cookie_present_and_cookies_cleared_on_reuse(client) -> None:
    async with client:
        reg = await client.post(
            "/api/v1/auth/register",
            json={"full_name": "Cookie User", "email": "cookie@example.com", "password": PASSWORD},
        )
        assert reg.status_code == 201
        old_refresh = client.cookies.get("prepdesk_refresh")
        assert old_refresh

        no_csrf = await client.post("/api/v1/auth/refresh")
        assert no_csrf.status_code == 403

        csrf = client.cookies.get("prepdesk_csrf")
        assert csrf
        rotated = await client.post("/api/v1/auth/refresh", headers={"X-CSRF-Token": csrf})
        assert rotated.status_code == 200

        new_csrf = client.cookies.get("prepdesk_csrf") or csrf
        client.cookies.set("prepdesk_refresh", old_refresh)
        reused = await client.post("/api/v1/auth/refresh", headers={"X-CSRF-Token": new_csrf})
        assert reused.status_code == 401
        set_cookie_headers = reused.headers.get_list("set-cookie")
        assert any("prepdesk_refresh=" in header and "Max-Age=0" in header for header in set_cookie_headers)
        assert any("prepdesk_csrf=" in header and "Max-Age=0" in header for header in set_cookie_headers)


@pytest.mark.anyio
async def test_logout_all_and_privilege_escalation_and_password_hashing(client, engine) -> None:
    async with client:
        reg = await client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "  Student Five  ",
                "email": "five@example.com",
                "password": PASSWORD,
                "role": "SUPER_ADMIN",
            },
        )
        assert reg.status_code == 201
        user_payload = reg.json()["user"]
        assert user_payload["full_name"] == "Student Five"
        assert user_payload["roles"] == ["STUDENT"]

        access = reg.json()["access_token"]
        auth_headers = {"Authorization": f"Bearer {access}"}

        with Session(engine) as session:
            db_user = session.query(User).filter(User.email == "five@example.com").one()
            assert db_user.password_hash != PASSWORD
            assert db_user.password_hash.startswith("$argon2id$")

        me_auth = await client.get("/api/v1/auth/me", headers=auth_headers)
        assert me_auth.status_code == 200
        assert me_auth.json()["email"] == "five@example.com"

        patch_role = await client.patch(
            "/api/v1/users/me",
            headers=auth_headers,
            json={"full_name": "Updated Five", "role": "SUPER_ADMIN"},
        )
        assert patch_role.status_code == 200
        assert patch_role.json()["roles"] == ["STUDENT"]

        admin_check = await client.get("/api/v1/admin/users", headers=auth_headers)
        assert admin_check.status_code == 403

        admin_role_patch = await client.patch(
            f"/api/v1/admin/users/{user_payload['id']}/role",
            headers=auth_headers,
            json={"role": "SUPER_ADMIN"},
        )
        assert admin_role_patch.status_code == 403

        csrf = client.cookies.get("prepdesk_csrf") or ""
        logout_all = await client.post(
            "/api/v1/auth/logout-all",
            headers={**auth_headers, "X-CSRF-Token": csrf},
        )
        assert logout_all.status_code == 200


@pytest.mark.anyio
async def test_blank_full_name_rejected_and_health_checks_schema(client, engine) -> None:
    async with client:
        blank = await client.post(
            "/api/v1/auth/register",
            json={"full_name": "   ", "email": "blank@example.com", "password": PASSWORD},
        )
        assert blank.status_code == 422

        with Session(engine) as session:
            session.execute(text("DROP TABLE IF EXISTS refresh_tokens"))
            session.execute(text("DROP TABLE IF EXISTS profiles"))
            session.execute(text("DROP TABLE IF EXISTS role_assignments"))
            session.execute(text("DROP TABLE IF EXISTS attempt_answers"))
            session.execute(text("DROP TABLE IF EXISTS security_events"))
            session.execute(text("DROP TABLE IF EXISTS attempts"))
            session.execute(text("DROP TABLE IF EXISTS test_questions"))
            session.execute(text("DROP TABLE IF EXISTS tests"))
            session.execute(text("DROP TABLE IF EXISTS question_topics"))
            session.execute(text("DROP TABLE IF EXISTS question_options"))
            session.execute(text("DROP TABLE IF EXISTS bookmarks"))
            session.execute(text("DROP TABLE IF EXISTS question_reports"))
            session.execute(text("DROP TABLE IF EXISTS questions"))
            session.execute(text("DROP TABLE IF EXISTS processing_jobs"))
            session.execute(text("DROP TABLE IF EXISTS question_papers"))
            session.execute(text("DROP TABLE IF EXISTS topic_performance"))
            session.execute(text("DROP TABLE IF EXISTS password_reset_tokens"))
            session.execute(text("DROP TABLE IF EXISTS email_verification_tokens"))
            session.execute(text("DROP TABLE IF EXISTS users"))
            session.commit()

        unready = await client.get("/api/v1/health")
        assert unready.status_code == 503
