"""E2E de health via ASGITransport — liveness sempre 200; readiness 200/503.

O check de banco é isolado por patch de `get_session` no módulo da rota (sem PG).
"""

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http.routes import health as health_route
from personas_sinteticas_quali.main import create_app


@asynccontextmanager
async def _session_ok():
    class _S:
        async def execute(self, *a, **k):
            return None

    yield _S()


@asynccontextmanager
async def _session_down():
    raise RuntimeError("db down")
    yield  # pragma: no cover - necessário p/ ser generator


@pytest.fixture
def client_factory(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@h:5432/db")
    from personas_sinteticas_quali.config import get_settings

    get_settings.cache_clear()
    app = create_app()

    def _make() -> AsyncClient:
        return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")

    return _make


async def test_liveness_always_200(client_factory):
    async with client_factory() as c:
        r = await c.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["service"] == "api-personas"
    assert body["status"] == "ok"
    assert "checks" not in body


async def test_liveness_under_personas_prefix(client_factory):
    async with client_factory() as c:
        r = await c.get("/personas/health")
    assert r.status_code == 200


async def test_readiness_ok(client_factory, monkeypatch):
    monkeypatch.setattr(health_route, "get_session", _session_ok)
    async with client_factory() as c:
        r = await c.get("/health/ready")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["checks"] == {"db": "ok"}


async def test_readiness_down(client_factory, monkeypatch):
    monkeypatch.setattr(health_route, "get_session", _session_down)
    async with client_factory() as c:
        r = await c.get("/health/ready")
    assert r.status_code == 503
    body = r.json()
    assert body["status"] == "down"
    assert body["checks"] == {"db": "down"}


async def test_health_db_alias(client_factory, monkeypatch):
    monkeypatch.setattr(health_route, "get_session", _session_ok)
    async with client_factory() as c:
        r = await c.get("/personas/health/db")
    assert r.status_code == 200
    assert r.json()["checks"] == {"db": "ok"}
