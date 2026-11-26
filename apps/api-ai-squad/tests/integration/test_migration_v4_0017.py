"""ANX-03/04/25: ``v4_0017`` — stage, summary and failure code of an attachment.

Purely additive: four nullable columns on ``orch_document``. Existing rows (old attachments,
dossiers, deliverables) stay with all four ``NULL``; the downgrade drops them and restores
the schema exactly.
"""

from alembic import command

from app.modules.orchestration.infrastructure.persistence.own_tables import ALEMBIC_VERSION_TABLE
from tests.integration.conftest import PostgresServer
from tests.integration.test_migrations import _alembic_config

PREVIOUS = "v4_0016_fila_por_tenant"
ATTACHMENT_SUMMARY = "v4_0017_attachment_summary"
COLUMNS = {
    "stage": "character varying|16",
    "summary": "text|",
    "summary_status": "character varying|16",
    "failure_code": "character varying|32",
}


def _columns(server: PostgresServer, database: str) -> dict[str, str]:
    names = ", ".join(f"'{name}'" for name in COLUMNS)
    rows = server.psql(
        database,
        "SELECT column_name, data_type, coalesce(character_maximum_length::text, ''), "  # noqa: S608
        "is_nullable FROM information_schema.columns WHERE table_schema = 'ai_crew' "
        f"AND table_name = 'orch_document' AND column_name IN ({names})",
    )
    found: dict[str, str] = {}
    for line in rows.splitlines():
        name, data_type, length, nullable = line.split("|")
        assert nullable == "YES", name
        found[name] = f"{data_type}|{length}"
    return found


def test_upgrade_adds_four_nullable_columns_and_downgrade_drops_them(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    postgres_server.psql(
        db,
        "INSERT INTO ai_crew.orch_document (title, content_type, checksum, size_bytes, content, "
        "status, kind, tenant_id) VALUES ('anexo.pdf', 'text/plain', 'c', 1, 'x', 'READY', "
        "'attachment', 'tenant-a')",
    )
    schema_before = postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,))

    command.upgrade(config, ATTACHMENT_SUMMARY)

    assert _columns(postgres_server, db) == COLUMNS
    old = postgres_server.psql(
        db,
        "SELECT count(*) FROM ai_crew.orch_document WHERE stage IS NULL AND summary IS NULL "
        "AND summary_status IS NULL AND failure_code IS NULL",
    )
    assert old.strip() == "1"
    postgres_server.psql(
        db,
        "INSERT INTO ai_crew.orch_document (title, content_type, checksum, size_bytes, content, "
        "status, kind, tenant_id, stage, summary, summary_status, failure_code) VALUES "
        "('novo.pdf', 'text/plain', 'd', 1, '', 'PENDING', 'attachment', 'tenant-a', "
        "'summarizing', 'resumo', 'PENDING', 'no_text')",
    )

    command.downgrade(config, PREVIOUS)

    assert _columns(postgres_server, db) == {}
    assert postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,)) == (
        schema_before
    )
    count = postgres_server.psql(db, "SELECT count(*) FROM ai_crew.orch_document")
    assert count.strip() == "2"
