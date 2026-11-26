"""FastAPI lifespan (T28): the container is built, started and closed with the app."""

import asyncio

import pytest

from app.bootstrap.container import Container, build_container
from app.bootstrap.settings import Settings
from app.main import API_PREFIX, create_app
from app.shared.interfaces.http.body_limit import BodySizeLimitMiddleware
from tests.unit.bootstrap.test_container import settings


async def test_lifespan_builds_starts_and_closes_the_container() -> None:
    built: list[Container] = []

    async def factory(s: Settings) -> Container:
        container = await build_container(s)
        built.append(container)
        return container

    app = create_app(settings(app_mode="all"), container_factory=factory)
    before = asyncio.all_tasks()

    async with app.router.lifespan_context(app):
        (container,) = built
        assert app.state.container is container
        assert app.state.orchestration is container.orchestration
        assert app.state.dossiers is container.dossiers
        assert container.worker is not None and container.worker.is_running

    assert not container.worker.is_running
    leftover = {t for t in asyncio.all_tasks() - before if not t.done()}
    assert leftover == set()


def test_worker_mode_has_no_http_server() -> None:
    with pytest.raises(RuntimeError, match=r"python -m app\.worker"):
        create_app(settings(app_mode="worker"))


def test_business_routes_live_under_api_v1() -> None:
    assert API_PREFIX == "/api/v1"


def test_the_attachment_upload_is_exempt_from_the_request_body_limit() -> None:
    """The upload streams up to ``ATTACHMENT_MAX_BYTES`` (design §3.1); the rest keeps 6 MiB."""
    app = create_app(settings(app_mode="api"))
    [limit] = [m for m in app.user_middleware if m.cls is BodySizeLimitMiddleware]  # type: ignore[comparison-overlap]
    assert limit.kwargs["max_bytes"] == 6 * 1024 * 1024
    assert limit.kwargs["exempt"] == frozenset({("POST", "/squad/v1/rag/attachments")})


def test_the_factory_loads_the_shared_secret_before_the_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Locally the app runs as ``uvicorn app.main:create_app --factory``, so ``main()`` never
    runs: without this the shared secret (e.g. ``KNOWLEDGE_BUCKET``) never reaches the env."""
    calls: list[str] = []
    monkeypatch.setattr("app.main.load_shared_secret_into_env", lambda: calls.append("secret"))

    def resolved() -> Settings:
        calls.append("settings")
        return settings(app_mode="worker")

    monkeypatch.setattr("app.main.Settings", resolved)
    with pytest.raises(RuntimeError):
        create_app()
    assert calls == ["secret", "settings"]


def test_explicit_settings_skip_the_shared_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    monkeypatch.setattr("app.main.load_shared_secret_into_env", lambda: calls.append("secret"))
    with pytest.raises(RuntimeError):
        create_app(settings(app_mode="worker"))
    assert calls == []
