"""T29 end to end: authentication, tenant selection and health on the real app."""

from fastapi import FastAPI

from app.shared.interfaces.http.auth import AdminPrincipal, ReadPrincipal
from app.shared.interfaces.http.problems import PROBLEM_JSON
from tests.e2e.conftest import UNREACHABLE_DB, Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer


def add_probe_routes(app: FastAPI) -> None:
    async def whoami(principal: ReadPrincipal) -> dict[str, str]:
        return {"sub": principal.sub, "tenant": principal.tenant_id}

    async def admin(principal: AdminPrincipal) -> dict[str, str]:
        return {"sub": principal.sub}

    app.add_api_route("/api/v1/_whoami", whoami)
    app.add_api_route("/api/v1/_admin", admin)


async def test_requests_without_token_are_401(api: Api) -> None:
    add_probe_routes(api.app)
    response = await api.client.get("/api/v1/_whoami")
    assert response.status_code == 401
    assert response.headers["content-type"] == PROBLEM_JSON
    assert response.headers["www-authenticate"] == "Bearer"


async def test_token_from_another_key_is_401(api: Api) -> None:
    add_probe_routes(api.app)
    response = await api.client.get("/api/v1/_whoami", headers=TokenIssuer().bearer())
    assert response.status_code == 401


async def test_missing_scope_is_403(api: Api) -> None:
    add_probe_routes(api.app)
    response = await api.client.get("/api/v1/_admin", headers=api.headers(roles=("cliente",)))
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_mjv_admin_switches_tenant_with_customer_header(api: Api) -> None:
    add_probe_routes(api.app)
    headers = {**api.headers(roles=("mjv-admin",), tenant_id="tenant-mjv"), "x-customer-id": "c-9"}
    response = await api.client.get("/api/v1/_whoami", headers=headers)
    assert response.json() == {"sub": "user-1", "tenant": "c-9"}


async def test_client_cannot_switch_tenant(api: Api) -> None:
    add_probe_routes(api.app)
    headers = {**api.headers(roles=("cliente",)), "x-customer-id": "c-9"}
    response = await api.client.get("/api/v1/_whoami", headers=headers)
    assert response.json()["tenant"] == "tenant-a"


async def test_ready_with_postgres_and_redis(api: Api) -> None:
    response = await api.client.get("/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok", "redis": "ok"}


async def test_ready_reports_redis_degraded_without_failing(api_without_redis: Api) -> None:
    response = await api_without_redis.client.get("/health/ready")
    assert response.status_code == 200
    assert response.json()["redis"] == "degraded"


async def test_ready_fails_without_postgres(start_api: ApiFactory, issuer: TokenIssuer) -> None:
    api = await start_api(api_settings(UNREACHABLE_DB, issuer, app_mode="api"))
    response = await api.client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["database"] == "unavailable"
    live = await api.client.get("/health/live")
    assert live.status_code == 200
