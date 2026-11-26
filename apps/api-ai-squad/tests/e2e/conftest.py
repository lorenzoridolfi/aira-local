"""End-to-end fixtures: the real FastAPI app (``create_app`` + ``build_container``) over a
migrated ``ai_crew`` database, a throwaway Redis, the deterministic fake LLM and fake search,
driven through ``httpx.AsyncClient`` with RS256 tokens signed by a runtime key pair.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AsyncExitStack
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.bootstrap.settings import Settings
from app.main import create_app
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer
from tests.integration.catalog.conftest import migrated_database  # noqa: F401
from tests.integration.conftest import fresh_database, postgres_server  # noqa: F401
from tests.integration.redis.conftest import redis_container, redis_url  # noqa: F401
from tests.integration.worker.conftest import FAST, TENANT, WORKFLOW_KEY, db  # noqa: F401

__all__ = ["TENANT", "WORKFLOW_KEY"]

UNREACHABLE_REDIS = "redis://127.0.0.1:1/0"
UNREACHABLE_DB = "postgresql+asyncpg://user:pw@127.0.0.1:1/app"


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    for item in items:
        if "tests/e2e/" in item.nodeid:
            item.add_marker(pytest.mark.e2e)


@pytest.fixture(scope="session")
def issuer() -> TokenIssuer:
    return TokenIssuer()


def api_settings(
    database_url: str, issuer: TokenIssuer, *, redis: str | None = None, **overrides: Any
) -> Settings:
    values: dict[str, Any] = {
        "env": "test",
        "app_name": f"v4-e2e-{uuid4().hex[:8]}",
        "app_mode": "all",
        "auth_enabled": True,
        "jwt_issuer": ISSUER,
        "jwt_audience": AUDIENCE,
        "jwt_public_key": issuer.public_pem,
        "database_url": database_url,
        "llm_provider": "fake",
        "search_provider": "fake",
        "embedding_dimensions": 1024,
        "redis_tls": False,
        "redis_cluster_mode": False,
        **FAST,
    }
    if redis is not None:
        values["redis_url"] = redis
    values.update(overrides)
    return Settings.model_validate(values)


@dataclass
class Api:
    app: FastAPI
    client: httpx.AsyncClient
    issuer: TokenIssuer

    def headers(self, **token: Any) -> dict[str, str]:
        return self.issuer.bearer(**token)


type ApiFactory = Callable[..., Awaitable[Api]]


@pytest.fixture
async def start_api(issuer: TokenIssuer) -> AsyncIterator[ApiFactory]:
    async with AsyncExitStack() as stack:

        async def factory(settings: Settings) -> Api:
            app = create_app(settings)
            await stack.enter_async_context(app.router.lifespan_context(app))
            transport = httpx.ASGITransport(app=app)
            client = await stack.enter_async_context(
                httpx.AsyncClient(transport=transport, base_url="http://test")
            )
            return Api(app=app, client=client, issuer=issuer)

        yield factory


@pytest.fixture
async def api(
    start_api: ApiFactory,
    db: AsyncEngine,  # noqa: F811 - seeds the committee squad
    migrated_database: str,  # noqa: F811
    redis_container: RedisContainer,  # noqa: F811
    issuer: TokenIssuer,
) -> Api:
    """App with Postgres (seeded squad ``committee`` for ``tenant-a``) and Redis."""
    return await start_api(
        api_settings(migrated_database, issuer, redis=redis_url(redis_container))
    )


@pytest.fixture
async def api_without_redis(
    start_api: ApiFactory,
    db: AsyncEngine,  # noqa: F811
    migrated_database: str,  # noqa: F811
    issuer: TokenIssuer,
) -> Api:
    """Redis configured but unreachable: every Redis adapter runs degraded."""
    return await start_api(api_settings(migrated_database, issuer, redis=UNREACHABLE_REDIS))


@pytest.fixture
async def api_only(
    start_api: ApiFactory,
    db: AsyncEngine,  # noqa: F811
    migrated_database: str,  # noqa: F811
    redis_container: RedisContainer,  # noqa: F811
    issuer: TokenIssuer,
) -> Api:
    """``APP_MODE=api``: no worker, so runs stay where the API leaves them."""
    return await start_api(
        api_settings(migrated_database, issuer, redis=redis_url(redis_container), app_mode="api")
    )


async def wait_for_status(
    api: Api, run_id: str, statuses: set[str], *, within: float = 30.0
) -> dict[str, Any]:
    async with asyncio.timeout(within):
        while True:
            response = await api.client.get(f"/api/v1/runs/{run_id}", headers=api.headers())
            body: dict[str, Any] = response.json()
            if body["status"] in statuses:
                return body
            await asyncio.sleep(0.1)
