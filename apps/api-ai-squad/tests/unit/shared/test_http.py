"""HTTP edge (T29): RFC 9457 problems, body size limit, health and scope dependencies,
on a bare FastAPI app (no container)."""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel

from app.shared.application.auth import LocalAuthenticator
from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    DomainError,
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
    PayloadTooLargeError,
    ServiceUnavailableError,
    UnauthorizedError,
    UpstreamError,
    ValidationError,
)
from app.shared.interfaces.http.auth import AdminPrincipal, ReadPrincipal
from app.shared.interfaces.http.body_limit import BodySizeLimitMiddleware
from app.shared.interfaces.http.health import router as health_router
from app.shared.interfaces.http.problems import PROBLEM_JSON, install_problem_handlers

ERRORS: list[tuple[DomainError, int]] = [
    (NotFoundError("run not found"), 404),
    (InvalidTransitionError("run is terminal"), 409),
    (ConflictError("duplicate"), 409),
    (ConcurrentModificationError("changed"), 409),
    (ValidationError("bad"), 422),
    (ForbiddenError("missing scope runs:read"), 403),
    (UnauthorizedError("missing bearer token"), 401),
    (PayloadTooLargeError("too big"), 413),
    (UpstreamError("no usable answer"), 502),
    (ServiceUnavailableError("keys down"), 503),
]


class Probe:
    def __init__(self, database: bool, redis: str) -> None:
        self.database, self.redis = database, redis

    async def check_database(self) -> bool:
        return self.database

    async def check_redis(self) -> str:
        return self.redis


class Body(BaseModel):
    name: str
    count: int


def build_app(*, scopes: frozenset[str] = frozenset({"runs:read"}), max_bytes: int = 64) -> FastAPI:
    app = FastAPI()
    install_problem_handlers(app)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=max_bytes)
    app.state.authenticator = LocalAuthenticator(Principal(sub="u", tenant_id="t", scopes=scopes))
    app.state.health = Probe(True, "ok")
    app.include_router(health_router)

    @app.get("/raise/{index}")
    async def raise_error(index: int) -> None:
        raise ERRORS[index][0]

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret internals")

    @app.post("/echo")
    async def echo(body: Body) -> Body:
        return body

    @app.get("/read")
    async def read(principal: ReadPrincipal) -> str:
        return principal.tenant_id

    @app.get("/admin")
    async def admin(principal: AdminPrincipal) -> str:
        return principal.sub

    return app


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=build_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.mark.parametrize(("index", "status"), [(i, s) for i, (_, s) in enumerate(ERRORS)])
async def test_domain_errors_become_problem_json(
    client: httpx.AsyncClient, index: int, status: int
) -> None:
    error = ERRORS[index][0]
    response = await client.get(f"/raise/{index}")
    assert response.status_code == status
    assert response.headers["content-type"] == PROBLEM_JSON
    body = response.json()
    assert body["status"] == status
    assert body["code"] == error.code
    assert body["detail"] == error.message
    assert body["type"] == f"urn:aira:problem:{error.code}"


async def test_unauthorized_carries_www_authenticate(client: httpx.AsyncClient) -> None:
    index = next(i for i, (e, _) in enumerate(ERRORS) if isinstance(e, UnauthorizedError))
    response = await client.get(f"/raise/{index}")
    assert response.headers["www-authenticate"] == "Bearer"


async def test_unexpected_errors_are_opaque(client: httpx.AsyncClient) -> None:
    response = await client.get("/boom")
    assert response.status_code == 500
    assert response.json()["code"] == "internal_error"
    assert "secret" not in response.text


async def test_request_validation_never_echoes_input(client: httpx.AsyncClient) -> None:
    response = await client.post("/echo", json={"name": "s3cr3t-value", "count": "not-a-number"})
    assert response.status_code == 422
    assert response.headers["content-type"] == PROBLEM_JSON
    body = response.json()
    assert body["code"] == "validation_error"
    assert body["errors"][0]["loc"] == ["body", "count"]
    assert "s3cr3t-value" not in response.text
    assert "not-a-number" not in response.text


async def test_unknown_route_is_a_problem(client: httpx.AsyncClient) -> None:
    response = await client.get("/nope")
    assert response.status_code == 404
    assert response.headers["content-type"] == PROBLEM_JSON


async def test_body_over_the_limit_is_rejected_with_413(client: httpx.AsyncClient) -> None:
    response = await client.post("/echo", content=b"{" + b" " * 100 + b"}")
    assert response.status_code == 413
    assert response.json()["code"] == "payload_too_large"


async def test_chunked_body_over_the_limit_is_rejected(client: httpx.AsyncClient) -> None:
    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(10):
            yield b"x" * 20

    response = await client.post("/echo", content=chunks())
    assert response.status_code == 413


async def test_body_within_the_limit_passes(client: httpx.AsyncClient) -> None:
    response = await client.post("/echo", json={"name": "a", "count": 1})
    assert response.status_code == 200


async def test_scopes_are_enforced(client: httpx.AsyncClient) -> None:
    assert (await client.get("/read")).json() == "t"
    response = await client.get("/admin")
    assert response.status_code == 403
    assert response.json()["detail"] == "missing scope catalog:admin"


async def test_liveness(client: httpx.AsyncClient) -> None:
    response = await client.get("/health/live")
    assert response.json() == {"status": "ok"}


async def test_bare_health_answers_the_alb_probe(client: httpx.AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize(
    ("database", "redis", "status", "body"),
    [
        (True, "ok", 200, {"status": "ok", "database": "ok", "redis": "ok"}),
        (True, "degraded", 200, {"status": "ok", "database": "ok", "redis": "degraded"}),
        (False, "ok", 503, {"status": "unavailable", "database": "unavailable", "redis": "ok"}),
    ],
)
async def test_readiness(database: bool, redis: str, status: int, body: dict[str, str]) -> None:
    app = build_app()
    app.state.health = Probe(database, redis)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        response = await c.get("/health/ready")
    assert response.status_code == status
    assert response.json() == body
