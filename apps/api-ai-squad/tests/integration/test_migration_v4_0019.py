"""``v4_0019`` — the ``PAUSED`` run status (spec ``api-ai-squad-v4-pausar-sessao``).

The CHECK accepts ``PAUSED`` and the tenant's slot index covers it (PAU-06). The downgrade
refuses while a run is ``PAUSED`` and otherwise restores the schema exactly.
"""

import pytest
from alembic import command

from app.modules.orchestration.infrastructure.persistence.own_tables import ALEMBIC_VERSION_TABLE
from tests.integration.conftest import PostgresServer
from tests.integration.test_migrations import _alembic_config

PREVIOUS = "v4_0018_slice_description"
RUN_PAUSED = "v4_0019_run_paused"


def _index(server: PostgresServer, database: str) -> str:
    return server.psql(
        database,
        "SELECT indexdef FROM pg_indexes WHERE schemaname = 'ai_crew' "
        "AND indexname = 'uq_orch_run_tenant_em_andamento'",
    ).strip()


def _check(server: PostgresServer, database: str) -> str:
    return server.psql(
        database,
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conrelid = 'ai_crew.orch_run'::regclass AND contype = 'c' "
        "AND pg_get_constraintdef(oid) LIKE '%WAITING_HUMAN%'",
    ).strip()


def test_upgrade_accepts_paused_in_the_slot_and_downgrade_restores_the_schema(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    schema_before = postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,))

    command.upgrade(config, RUN_PAUSED)

    assert "PAUSED" in _check(postgres_server, db)
    assert "PAUSED" in _index(postgres_server, db)

    command.downgrade(config, PREVIOUS)

    assert "PAUSED" not in _check(postgres_server, db)
    assert "PAUSED" not in _index(postgres_server, db)
    assert postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,)) == (
        schema_before
    )


def test_downgrade_refuses_while_a_run_is_paused(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, RUN_PAUSED)
    # ``replica`` skips the FK triggers: no squad fixture is needed to plant the row.
    postgres_server.psql(
        db,
        "SET session_replication_role = replica; "
        "INSERT INTO ai_crew.orch_run (id, squad_id, squad_version_id, workflow_key, "
        "workflow_version, tenant_id, status, limits, created_by) "
        "VALUES (gen_random_uuid(), 1, 1, 'w', 1, 't', 'PAUSED', '{}', 'u')",
    )

    with pytest.raises(RuntimeError, match="PAUSED"):
        command.downgrade(config, PREVIOUS)

    assert "PAUSED" in _check(postgres_server, db)
