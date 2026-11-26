"""Mirror of the pre-existing ``ai_crew`` dossier tables this module reads and writes.

Only the columns used here are declared, with the names and types of the real schema
(``tests/fixtures/ai_crew_schema.sql``). The metadata is separate from ``OwnBase``: these
tables are never created, altered or dropped by this project, and Alembic never sees them.
"""

from sqlalchemy import BigInteger, Column, DateTime, Integer, MetaData, Table, Text

from app.shared.infrastructure.db.base import AI_CREW_SCHEMA

ai_crew_metadata = MetaData(schema=AI_CREW_SCHEMA)

dossier = Table(
    "dossier",
    ai_crew_metadata,
    Column("id", BigInteger, primary_key=True),
    Column("slug", Text, nullable=False),
    Column("published_version_id", BigInteger),
    Column("created_at", DateTime(timezone=True)),
    Column("tenant_id", Text),
    Column("created_by", Text),
    Column("archived_at", DateTime(timezone=True)),
)

dossier_version = Table(
    "dossier_version",
    ai_crew_metadata,
    Column("id", BigInteger, primary_key=True),
    Column("dossier_id", BigInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("description", Text),
    Column("version", Integer, nullable=False),
    Column("status", Text, nullable=False),
    Column("content_hash", Text, nullable=False),
    Column("published_at", DateTime(timezone=True)),
)
