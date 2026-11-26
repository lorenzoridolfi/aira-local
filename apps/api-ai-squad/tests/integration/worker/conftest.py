"""Worker fixtures: a migrated ``ai_crew`` database with a published two-phase squad, a
throwaway Redis, and containers built by the real composition root (``build_container``)
with the deterministic fake LLM and fake search providers.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.bootstrap.container import Container, build_container
from app.bootstrap.settings import Settings
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.shared.application.principal import Principal
from app.shared.infrastructure.db.engine import DatabaseConfig, create_engine
from tests.integration.catalog.conftest import Seeder, migrated_database  # noqa: F401
from tests.integration.redis.conftest import redis_container, redis_url  # noqa: F401

TENANT = "tenant-a"
WORKFLOW_KEY = "committee"
PRINCIPAL = Principal(sub="user-1", tenant_id=TENANT, scopes=frozenset({"runs:read", "runs:write"}))
FAST = {
    "worker_poll_interval_seconds": 0.1,
    "recovery_interval_seconds": 0.2,
    "lease_ttl_seconds": 3,
    "shutdown_grace_seconds": 0.5,
    "worker_max_concurrent_runs": 8,
    "redis_timeout_seconds": 0.5,
    "db_pool_size": 5,
    "db_max_overflow": 5,
}


def worker_settings(database_url: str, *, redis: str | None = None, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "env": "local",
        "auth_enabled": False,
        "app_mode": "worker",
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


@pytest.fixture
async def db(migrated_database: str) -> AsyncIterator[AsyncEngine]:  # noqa: F811
    engine = create_engine(DatabaseConfig(url=migrated_database, pool_size=2, max_overflow=2))
    seeder = Seeder(engine)
    await _seed_committee(seeder)
    try:
        yield engine
    finally:
        await engine.dispose()


async def _seed_committee(seeder: Seeder) -> None:
    """Published squad: two phases, one participant with one method each."""
    swot = await seeder.method("swot", tenant=TENANT)
    rubric = await seeder.method("rubric", tenant=TENANT)
    analyst, _ = await seeder.expert("analyst", methods=[swot], tenant=TENANT)
    critic, _ = await seeder.expert("critic", methods=[rubric], tenant=TENANT)
    squad_id = await seeder.squad(WORKFLOW_KEY, tenant=TENANT)
    version_id = await seeder.squad_version(squad_id, name="Comitê")
    await seeder.role(version_id, "analysts", 0)
    await seeder.role(version_id, "critics", 1)
    await seeder.seat(version_id, analyst, "analysts", 0)
    await seeder.seat(version_id, critic, "critics", 1)
    await seeder.phase(version_id, "analise", 0, participants=["analysts"], name="Analisar")
    await seeder.phase(version_id, "revisao", 1, participants=["critics"], name="Revisar")
    await seeder.point("squad", squad_id, version_id)


type ContainerFactory = Callable[..., Awaitable[Container]]


@pytest.fixture
async def make_container(
    migrated_database: str,  # noqa: F811
) -> AsyncIterator[ContainerFactory]:
    built: list[Container] = []
    # Containers of one test share a Redis key prefix; tests never see each other's keys
    # (the catalog cache would otherwise serve a workflow from another test's database).
    app_name = f"v4-{uuid4().hex[:8]}"

    async def factory(owner: str, *, redis: str | None = None, **overrides: Any) -> Container:
        settings = worker_settings(migrated_database, redis=redis, app_name=app_name, **overrides)
        container = await build_container(settings, owner=owner)
        built.append(container)
        return container

    yield factory
    for container in built:
        await container.aclose()


async def start_runs(container: Container, count: int) -> list[UUID]:
    ids = []
    for n in range(count):
        result = await container.orchestration.start_run.execute(
            StartRunCommand(workflow_key=WORKFLOW_KEY, dossier_ids=(), input={"n": n}),
            PRINCIPAL,
        )
        ids.append(result.run_id)
    return ids


async def run_statuses(db: AsyncEngine) -> dict[str, int]:
    async with db.connect() as conn:
        rows = await conn.execute(
            text("SELECT status, count(*) FROM ai_crew.orch_run GROUP BY status")
        )
        return {str(status): int(n) for status, n in rows}


async def steps_of(db: AsyncEngine, run_id: UUID) -> list[tuple[int, str, str, int, Any, Any]]:
    """``(sequence, kind, status, attempts, finished_at, result_summary)`` in order."""
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT sequence, kind, status, attempts, finished_at, result_summary"
                " FROM ai_crew.orch_run_step WHERE run_id = :r ORDER BY sequence"
            ),
            {"r": run_id},
        )
        return [tuple(row) for row in rows]


async def eventually(
    check: Callable[[], Awaitable[bool]], *, within: float = 60.0, every: float = 0.1
) -> None:
    async with asyncio.timeout(within):
        while not await check():  # noqa: ASYNC110 - polling the database state
            await asyncio.sleep(every)
