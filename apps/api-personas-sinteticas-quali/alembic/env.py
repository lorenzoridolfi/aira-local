"""Ambiente Alembic — migrations do schema `personas` (drop-in).

Adaptado do serviço original: o app roda em asyncpg, mas o Alembic usa uma
engine SÍNCRONA (psycopg2) derivada de `settings.sync_database_url`. As
revisions são idênticas às do serviço de origem (a81d87e05bca … j0e1f2a3b4c5).
"""

from logging.config import fileConfig

import sqlalchemy as sa
from alembic import context
from sqlalchemy import create_engine

from personas_sinteticas_quali.adapters.persistence.models import ORMBase  # registra a metadata
from personas_sinteticas_quali.config import get_settings

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = ORMBase.metadata

# Engine síncrona (psycopg2) — Alembic não roda sobre asyncpg.
engine = create_engine(get_settings().sync_database_url)


def run_migrations_offline() -> None:
    context.configure(
        url=str(engine.url),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        include_schemas=True,
        version_table_schema="personas",
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    with engine.connect() as connection:
        connection.execute(sa.text("CREATE SCHEMA IF NOT EXISTS personas"))
        connection.commit()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_schemas=True,
            version_table_schema="personas",
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
