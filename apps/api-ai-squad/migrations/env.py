"""Async Alembic environment for api-ai-squad.

Alembic manages ONLY the tables listed in ``OWN_TABLES``. Every pre-existing ``ai_crew``
object is invisible to it (``include_name``/``include_object``), so autogenerate can never
propose altering or dropping them. The version table is ``ai_crew.alembic_version_v4``,
separate from the current app's ``crew.alembic_version``.

The database URL comes from ``DATABASE_URL`` (or the secret behind ``DB_SECRET_ARN``), or
from ``config.attributes["database_url"]`` when Alembic is driven programmatically.
"""

import asyncio
import os
from logging.config import fileConfig
from typing import Any

from alembic import context
from alembic.runtime.migration import MigrationContext
from pgvector.sqlalchemy import Vector
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

import app.modules.dossiers.infrastructure.persistence.models
import app.modules.orchestration.infrastructure.persistence.own_models  # noqa: F401
from app.bootstrap.secrets import Boto3SecretFetcher, _database_url_from_payload
from app.modules.orchestration.infrastructure.persistence.own_tables import (
    ALEMBIC_VERSION_TABLE,
    OWN_TABLES,
)
from app.shared.infrastructure.db.base import AI_CREW_SCHEMA, OwnBase
from app.shared.infrastructure.db.engine import build_connect_args, to_async_url

config = context.config
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = OwnBase.metadata


async def _database_url() -> str:
    # Async because the online path already runs inside ``asyncio.run(_run_async())``:
    # a nested ``asyncio.run`` for the secret would fail with "cannot be called from a
    # running event loop".
    configured = config.attributes.get("database_url")
    if isinstance(configured, str) and configured:
        return configured
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    arn = os.environ.get("DB_SECRET_ARN")
    if arn:
        raw = await Boto3SecretFetcher().fetch(arn)
        return _database_url_from_payload(raw)
    raise RuntimeError("DATABASE_URL or DB_SECRET_ARN is required to run migrations")


def include_name(name: str | None, type_: str, parent_names: dict[str, Any]) -> bool:
    if type_ == "schema":
        return name == AI_CREW_SCHEMA
    if type_ == "table":
        return name in OWN_TABLES
    return True


def include_object(
    obj: Any, name: str | None, type_: str, reflected: bool, compare_to: Any
) -> bool:
    if type_ == "table":
        return name in OWN_TABLES
    table = getattr(obj, "table", None)
    if table is not None:
        return table.name in OWN_TABLES
    return True


def compare_type(
    ctx: MigrationContext,
    inspected_column: Any,
    metadata_column: Any,
    inspected_type: Any,
    metadata_type: Any,
) -> bool | None:
    # vector(N) is fixed in the migration; the ORM column is declared without N.
    if isinstance(metadata_type, Vector):
        return False
    return None


def _configure(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        include_schemas=True,
        include_name=include_name,
        include_object=include_object,
        compare_type=compare_type,
        version_table=ALEMBIC_VERSION_TABLE,
        version_table_schema=AI_CREW_SCHEMA,
    )


def _run_sync(connection: Connection) -> None:
    _configure(connection)
    with context.begin_transaction():
        context.run_migrations()


async def _run_async() -> None:
    url, ssl_mode = to_async_url(await _database_url())
    engine = create_async_engine(
        url,
        poolclass=pool.NullPool,
        connect_args=build_connect_args(ssl_mode, os.environ.get("DB_SSL_ROOT_CERT")),
    )
    try:
        async with engine.connect() as connection:
            await connection.run_sync(_run_sync)
    finally:
        await engine.dispose()


def run_migrations_offline() -> None:
    url, _ = to_async_url(asyncio.run(_database_url()))
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        include_schemas=True,
        include_name=include_name,
        include_object=include_object,
        version_table=ALEMBIC_VERSION_TABLE,
        version_table_schema=AI_CREW_SCHEMA,
    )
    with context.begin_transaction():
        context.run_migrations()


connectable = config.attributes.get("connection")
if context.is_offline_mode():
    run_migrations_offline()
elif isinstance(connectable, Connection):
    _run_sync(connectable)
else:
    asyncio.run(_run_async())
