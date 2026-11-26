"""Declarative base for the tables this project owns inside the ``ai_crew`` schema.

Only the ``orch_*`` gap tables (see ``docs/schema-mapping.md``) are mapped on this base, and
only they are managed by Alembic. The pre-existing ``ai_crew`` tables appear here exclusively
as *reference stubs* (primary-key columns only) so that foreign keys from ``orch_*`` tables
resolve; ``migrations/env.py`` filters them out of autogenerate.
"""

from typing import Any

from sqlalchemy import BigInteger, Column, MetaData, Table, Text
from sqlalchemy.orm import DeclarativeBase

AI_CREW_SCHEMA = "ai_crew"

# Stable names for every index and constraint, so Alembic never invents one.
NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class OwnBase(DeclarativeBase):
    metadata = MetaData(schema=AI_CREW_SCHEMA, naming_convention=NAMING_CONVENTION)


def _reference_stub(name: str, *columns: Column[Any]) -> Table:
    return Table(name, OwnBase.metadata, *columns, schema=AI_CREW_SCHEMA)


# Pre-existing ai_crew tables referenced by orch_* foreign keys. Never created, altered or
# dropped by this project (FONTE §8); only their key columns are declared.
AI_CREW_REFERENCE_TABLES: tuple[Table, ...] = (
    _reference_stub("squad", Column("id", BigInteger, primary_key=True)),
    _reference_stub("squad_version", Column("id", BigInteger, primary_key=True)),
    _reference_stub("expert", Column("id", BigInteger, primary_key=True)),
    _reference_stub("expert_version", Column("id", BigInteger, primary_key=True)),
    _reference_stub("method_version", Column("id", BigInteger, primary_key=True)),
    _reference_stub("dossier", Column("id", BigInteger, primary_key=True)),
    _reference_stub("dossier_slice", Column("id", BigInteger, primary_key=True)),
    _reference_stub(
        "squad_phase",
        Column("squad_version_id", BigInteger, primary_key=True),
        Column("phase_id", Text, primary_key=True),
    ),
)
