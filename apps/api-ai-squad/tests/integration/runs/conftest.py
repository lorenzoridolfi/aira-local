"""Fixtures for the execution-state adapters: a migrated database with one squad version.

A session-wide template database gets ``alembic upgrade head`` and a draft squad version
once; every test then clones it, so tests stay isolated and fast.
"""

from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.orchestration.infrastructure.persistence.lease import PostgresRunLeaseManager
from app.modules.orchestration.infrastructure.persistence.unit_of_work import (
    SqlAlchemyOrchestrationUnitOfWork,
    orchestration_uow_factory,
)
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from app.shared.infrastructure.db.unit_of_work import SqlAlchemyUnitOfWorkFactory
from tests.integration.conftest import TEMPLATE_DB, PostgresServer

APP_ROOT = Path(__file__).resolve().parents[3]
ORCH_TEMPLATE_DB = "orch_runs_template"


@dataclass(frozen=True)
class RunsDatabase:
    name: str
    squad_version_id: int


@pytest.fixture(scope="session")
def runs_template(postgres_server: PostgresServer) -> RunsDatabase:
    postgres_server.psql("postgres", f"CREATE DATABASE {ORCH_TEMPLATE_DB} TEMPLATE {TEMPLATE_DB}")
    config = Config(str(APP_ROOT / "alembic.ini"))
    config.attributes["database_url"] = postgres_server.url(ORCH_TEMPLATE_DB)
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    squad_version_id = postgres_server.psql(
        ORCH_TEMPLATE_DB,
        "WITH s AS (INSERT INTO ai_crew.squad (slug) VALUES ('squad-exemplo') RETURNING id) "
        "INSERT INTO ai_crew.squad_version (squad_id, name, origin, version, status, content_hash) "
        "SELECT id, 'Squad exemplo', 'squads', 1, 'draft', 'h' FROM s RETURNING id",
    ).splitlines()[0]
    return RunsDatabase(name=ORCH_TEMPLATE_DB, squad_version_id=int(squad_version_id))


@pytest.fixture
def runs_database(
    postgres_server: PostgresServer, runs_template: RunsDatabase
) -> Iterator[RunsDatabase]:
    name = f"r_{uuid4().hex[:12]}"
    postgres_server.psql("postgres", f"CREATE DATABASE {name} TEMPLATE {runs_template.name}")
    try:
        yield RunsDatabase(name=name, squad_version_id=runs_template.squad_version_id)
    finally:
        postgres_server.psql("postgres", f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


@pytest.fixture
async def engine(
    postgres_server: PostgresServer, runs_database: RunsDatabase
) -> AsyncIterator[AsyncEngine]:
    created = create_engine(
        DatabaseConfig(url=postgres_server.url(runs_database.name), pool_size=12)
    )
    try:
        yield created
    finally:
        await created.dispose()


@pytest.fixture
def session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return create_session_factory(engine)


@pytest.fixture
def uow_factory(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlAlchemyUnitOfWorkFactory[SqlAlchemyOrchestrationUnitOfWork]:
    return orchestration_uow_factory(session_factory)


@pytest.fixture
def lease(session_factory: async_sessionmaker[AsyncSession]) -> PostgresRunLeaseManager:
    return PostgresRunLeaseManager(session_factory)
