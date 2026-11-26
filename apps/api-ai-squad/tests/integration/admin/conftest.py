"""Admin fixtures: a migrated copy of the real ``ai_crew`` schema, a raw SQL seeder and the
``harness`` that runs contract tests against both the in-memory library and SQL."""

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.admin.infrastructure.persistence.common import AiCrewFeatures
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from tests.fakes.admin_library import LibraryStore
from tests.integration.admin.harness import FakeHarness, Harness, SqlHarness
from tests.integration.admin.sql_seed import Sql
from tests.integration.conftest import PostgresServer

APP_ROOT = Path(__file__).resolve().parents[3]


@pytest.fixture
def migrated_database(postgres_server: PostgresServer, fresh_database: str) -> Iterator[str]:
    config = Config(str(APP_ROOT / "alembic.ini"))
    config.attributes["database_url"] = postgres_server.url(fresh_database)
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    yield postgres_server.url(fresh_database)


@pytest.fixture
async def engine(migrated_database: str) -> AsyncIterator[AsyncEngine]:
    engine = create_engine(DatabaseConfig(url=migrated_database, pool_size=4, max_overflow=0))
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return create_session_factory(engine)


@pytest.fixture
def features() -> AiCrewFeatures:
    return AiCrewFeatures()


@pytest.fixture
def sql(engine: AsyncEngine) -> Sql:
    return Sql(engine)


@pytest.fixture(params=["fake", "sql"])
def harness(request: pytest.FixtureRequest) -> Harness:
    """The same library ports over the in-memory spec (``[fake]``) and ``ai_crew`` (``[sql]``)."""
    if request.param == "fake":
        return FakeHarness(LibraryStore(now=lambda: datetime(2026, 10, 5, tzinfo=UTC)))
    sessions: async_sessionmaker[AsyncSession] = request.getfixturevalue("sessions")
    return SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), request.getfixturevalue("sql"))
