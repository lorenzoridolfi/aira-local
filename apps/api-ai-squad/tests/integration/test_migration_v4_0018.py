"""``v4_0018`` — own description of a dossier slice.

Purely additive: one nullable ``text`` column on ``dossier_slice_version``. The downgrade
drops it and restores the schema exactly.
"""

from alembic import command

from app.modules.orchestration.infrastructure.persistence.own_tables import ALEMBIC_VERSION_TABLE
from tests.integration.conftest import PostgresServer
from tests.integration.test_migrations import _alembic_config

PREVIOUS = "v4_0017_attachment_summary"
SLICE_DESCRIPTION = "v4_0018_slice_description"


def _column(server: PostgresServer, database: str) -> str:
    return server.psql(
        database,
        "SELECT data_type || '|' || is_nullable FROM information_schema.columns "
        "WHERE table_schema = 'ai_crew' AND table_name = 'dossier_slice_version' "
        "AND column_name = 'description'",
    ).strip()


def test_upgrade_adds_nullable_description_and_downgrade_drops_it(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    schema_before = postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,))

    command.upgrade(config, SLICE_DESCRIPTION)

    assert _column(postgres_server, db) == "text|YES"

    command.downgrade(config, PREVIOUS)

    assert _column(postgres_server, db) == ""
    assert postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,)) == (
        schema_before
    )
