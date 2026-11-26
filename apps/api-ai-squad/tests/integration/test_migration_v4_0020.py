"""``v4_0020`` — new context with the session in course (spec ``api-ai-squad-v4-pausar-sessao``,
Parte 2): the ``REWINDING`` status in the CHECK and the slot index, ``orch_run.rewind_from_phase``,
``orch_run_context`` and ``orch_chat.intent``/``effect``. The downgrade refuses while a run is
``REWINDING`` and otherwise restores the schema exactly.
"""

import pytest
from alembic import command

from app.modules.orchestration.infrastructure.persistence.own_tables import ALEMBIC_VERSION_TABLE
from tests.integration.conftest import PostgresServer
from tests.integration.test_migrations import _alembic_config

PREVIOUS = "v4_0019_run_paused"
RUN_CONTEXT = "v4_0020_run_context"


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


def _columns(server: PostgresServer, database: str, table: str) -> str:
    where = f"table_schema = 'ai_crew' AND table_name = '{table}'"
    return server.psql(
        database,
        "SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY column_name) "
        "FROM information_schema.columns WHERE " + where,
    ).strip()


def _plant_run(server: PostgresServer, database: str, status: str) -> None:
    # ``replica`` skips the FK triggers: no squad fixture is needed to plant the row.
    insert = (
        "INSERT INTO ai_crew.orch_run (id, squad_id, squad_version_id, workflow_key, "
        "workflow_version, tenant_id, status, limits, created_by) VALUES "
    )
    values = f"(gen_random_uuid(), 1, 1, 'w', 1, 't', '{status}', '{{}}', 'u')"
    server.psql(database, "SET session_replication_role = replica; " + insert + values)


def test_upgrade_adds_rewinding_and_the_context_and_downgrade_restores_the_schema(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    schema_before = postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,))

    command.upgrade(config, RUN_CONTEXT)

    assert "REWINDING" in _check(postgres_server, db)
    index = _index(postgres_server, db)
    for status in ("RUNNING", "WAITING_HUMAN", "PAUSED", "REWINDING"):
        assert status in index
    assert "rewind_from_phase:integer" in _columns(postgres_server, db, "orch_run")
    chat = _columns(postgres_server, db, "orch_chat")
    assert "intent:text" in chat
    assert "effect:jsonb" in chat
    assert "phase_index_at_proposal:integer" in _columns(postgres_server, db, "orch_run_context")
    _plant_run(postgres_server, db, "REWINDING")
    with pytest.raises(RuntimeError, match="ck_orch_run_context_status"):
        postgres_server.psql(
            db,
            "INSERT INTO ai_crew.orch_run_context (run_id, text, summary, "
            "phase_index_at_proposal, status) "
            "SELECT id, 't', 's', 0, 'OPEN' FROM ai_crew.orch_run LIMIT 1",
        )
    with pytest.raises(RuntimeError, match="ck_orch_run_context_choice"):
        postgres_server.psql(
            db,
            "INSERT INTO ai_crew.orch_run_context (run_id, text, summary, "
            "phase_index_at_proposal, status, choice) "
            "SELECT id, 't', 's', 0, 'ACCEPTED', 'LATER' FROM ai_crew.orch_run LIMIT 1",
        )
    postgres_server.psql(db, "DELETE FROM ai_crew.orch_run")

    command.downgrade(config, PREVIOUS)

    assert "REWINDING" not in _check(postgres_server, db)
    assert "REWINDING" not in _index(postgres_server, db)
    assert postgres_server.dump_schema(db, exclude_tables=(ALEMBIC_VERSION_TABLE,)) == (
        schema_before
    )


def test_downgrade_refuses_while_a_run_is_rewinding(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, RUN_CONTEXT)
    _plant_run(postgres_server, db, "REWINDING")

    with pytest.raises(RuntimeError, match="REWINDING"):
        command.downgrade(config, PREVIOUS)

    assert "REWINDING" in _check(postgres_server, db)
