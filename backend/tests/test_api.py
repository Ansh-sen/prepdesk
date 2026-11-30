import pytest


@pytest.mark.anyio
async def test_health_checks_database(client) -> None:
    async with client as test_client:
        response = await test_client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


@pytest.mark.anyio
async def test_openapi_is_available(client) -> None:
    async with client as test_client:
        response = await test_client.get("/openapi.json")

    assert response.status_code == 200
    assert "/api/v1/health" in response.json()["paths"]


@pytest.mark.anyio
async def test_local_frontend_origin_is_allowed(client) -> None:
    async with client as test_client:
        response = await test_client.options(
            "/api/v1/health",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"

