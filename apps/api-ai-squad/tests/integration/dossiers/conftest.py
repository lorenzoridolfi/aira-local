"""A migrated database (``ai_crew`` dump + ``alembic upgrade head``) per test."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from tests.integration.conftest import PostgresServer

APP_ROOT = Path(__file__).resolve().parents[3]
EMBEDDING_DIMENSIONS = 1024  # fixed in the baseline migration


@pytest.fixture
def migrated_url(postgres_server: PostgresServer, fresh_database: str) -> str:
    url = postgres_server.url(fresh_database)
    config = Config(str(APP_ROOT / "alembic.ini"))
    config.attributes["database_url"] = url
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")
    return url


@pytest.fixture
async def engine(migrated_url: str) -> AsyncIterator[AsyncEngine]:
    engine = create_engine(DatabaseConfig(url=migrated_url, pool_size=2, max_overflow=2))
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
def session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return create_session_factory(engine)


@pytest.fixture
def uow_factory(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlAlchemyDossierUnitOfWorkFactory:
    return SqlAlchemyDossierUnitOfWorkFactory(session_factory)
