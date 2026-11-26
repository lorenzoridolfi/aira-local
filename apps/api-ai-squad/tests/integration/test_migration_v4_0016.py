"""FILA-04/FILA-17: ``v4_0016`` — at most one run in progress per tenant, enforced by the DB.

The partial unique index cannot be born over legacy duplicates, so the upgrade checks them
first and aborts naming the tenants instead of letting ``CREATE INDEX`` fail unexplained.
"""

import pytest
from alembic import command

from tests.integration.conftest import PostgresServer
from tests.integration.test_migrations import _SQUAD_VERSION_SQL, _alembic_config

PREVIOUS = "v4_0015_dossier_slice_removed"
QUEUE_PER_TENANT = "v4_0016_fila_por_tenant"
INDEX = "uq_orch_run_tenant_em_andamento"


def _run(server: PostgresServer, database: str, version_id: str, tenant: str, status: str) -> None:
    server.psql(
        database,
        "INSERT INTO ai_crew.orch_run (squad_id, squad_version_id, workflow_key, "  # noqa: S608
        "workflow_version, tenant_id, status, limits, created_by) "
        f"SELECT squad_id, id, 'squad-mig', 1, '{tenant}', '{status}', '{{}}', 'u' "
        f"FROM ai_crew.squad_version WHERE id = {version_id}",
    )


def _version(server: PostgresServer, database: str) -> str:
    return server.psql(database, "SELECT version_num FROM ai_crew.alembic_version_v4").strip()


def _index_exists(server: PostgresServer, database: str) -> bool:
    found = server.psql(
        database,
        f"SELECT count(*) FROM pg_indexes WHERE schemaname = 'ai_crew' AND indexname = '{INDEX}'",  # noqa: S608
    )
    return found.strip() == "1"


def test_upgrade_aborts_listing_the_tenants_with_more_than_one_run_in_progress(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    version_id = postgres_server.psql(db, _SQUAD_VERSION_SQL).splitlines()[0]
    _run(postgres_server, db, version_id, "cliente-duplo", "RUNNING")
    _run(postgres_server, db, version_id, "cliente-duplo", "WAITING_HUMAN")
    _run(postgres_server, db, version_id, "cliente-ok", "RUNNING")

    with pytest.raises(RuntimeError, match="cliente-duplo") as raised:
        command.upgrade(config, QUEUE_PER_TENANT)

    assert "cliente-ok" not in str(raised.value)
    assert _version(postgres_server, db) == PREVIOUS
    assert not _index_exists(postgres_server, db)


def test_upgrade_creates_the_partial_unique_index_and_downgrade_drops_it(
    postgres_server: PostgresServer, fresh_database: str
) -> None:
    db = fresh_database
    config = _alembic_config(postgres_server.url(db))
    command.upgrade(config, PREVIOUS)
    version_id = postgres_server.psql(db, _SQUAD_VERSION_SQL).splitlines()[0]
    _run(postgres_server, db, version_id, "t1", "RUNNING")
    _run(postgres_server, db, version_id, "t1", "QUEUED")
    _run(postgres_server, db, version_id, "t1", "COMPLETED")
    _run(postgres_server, db, version_id, "t2", "WAITING_HUMAN")

    command.upgrade(config, QUEUE_PER_TENANT)

    assert _index_exists(postgres_server, db)
    with pytest.raises(RuntimeError, match=INDEX):
        _run(postgres_server, db, version_id, "t1", "RUNNING")
    with pytest.raises(RuntimeError, match=INDEX):
        _run(postgres_server, db, version_id, "t1", "WAITING_HUMAN")
    with pytest.raises(RuntimeError, match=INDEX):
        _run(postgres_server, db, version_id, "t2", "RUNNING")
    # Waiting, finished and other tenants' runs are outside the invariant.
    _run(postgres_server, db, version_id, "t1", "QUEUED")
    _run(postgres_server, db, version_id, "t1", "CANCELLED")
    _run(postgres_server, db, version_id, "t3", "RUNNING")

    command.downgrade(config, PREVIOUS)

    assert not _index_exists(postgres_server, db)
    _run(postgres_server, db, version_id, "t1", "RUNNING")
