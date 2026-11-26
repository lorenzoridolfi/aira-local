"""The non-terminal statuses agree across the 5 places that list them (design Parte 2, Riscos).

``PAUSED`` (v4_0019) and ``REWINDING`` (v4_0020) entered the same set: the CHECK of
``orch_run.status``, the slot index ``uq_orch_run_tenant_em_andamento``, the lease's
``_IN_PROGRESS``, the queue count (``queue_positions``) and ``ACTIVE_STATUSES``. A status added
to one and forgotten in another would break the tenant's queue silently.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import (
    ACTIVE_STATUSES,
    IN_PROGRESS_STATUSES,
    TERMINAL_STATUSES,
    RunStatus,
)
from app.modules.orchestration.infrastructure.persistence import lease
from tests.integration.conftest import PostgresServer
from tests.integration.runs.conftest import RunsDatabase
from tests.integration.runs.test_queue_positions import positions, runs_of, set_status
from tests.integration.runs.test_repositories import UowFactory

NON_TERMINAL = frozenset(RunStatus) - TERMINAL_STATUSES
#: Non-terminal statuses that do NOT hold the slot: waiting for it.
WAITING_FOR_THE_SLOT = frozenset({RunStatus.QUEUED})


def _quoted(definition: str) -> set[str]:
    return {status.value for status in RunStatus if f"'{status.value}'" in definition}


def test_every_non_terminal_status_is_active() -> None:
    assert ACTIVE_STATUSES == NON_TERMINAL


def test_every_active_status_but_queued_holds_the_slot() -> None:
    assert IN_PROGRESS_STATUSES == NON_TERMINAL - WAITING_FOR_THE_SLOT


def test_the_lease_claims_around_the_same_in_progress_set() -> None:
    assert set(lease._IN_PROGRESS) == {s.value for s in IN_PROGRESS_STATUSES}


def test_check_and_index_list_the_same_statuses_as_the_domain(
    postgres_server: PostgresServer, runs_database: RunsDatabase
) -> None:
    check = postgres_server.psql(
        runs_database.name,
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conrelid = 'ai_crew.orch_run'::regclass AND contype = 'c' "
        "AND pg_get_constraintdef(oid) LIKE '%WAITING_HUMAN%'",
    )
    index = postgres_server.psql(
        runs_database.name,
        "SELECT indexdef FROM pg_indexes WHERE schemaname = 'ai_crew' "
        "AND indexname = 'uq_orch_run_tenant_em_andamento'",
    )

    assert _quoted(check) == {s.value for s in RunStatus}
    assert _quoted(index) == {s.value for s in IN_PROGRESS_STATUSES}


@pytest.mark.parametrize("status", sorted(IN_PROGRESS_STATUSES))
async def test_every_in_progress_status_counts_ahead_in_the_queue(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
    status: RunStatus,
) -> None:
    busy, behind = await runs_of(uow_factory, runs_database, "tenant-a", 2)
    await set_status(session_factory, busy.id, status.value)

    assert await positions(uow_factory, busy, behind) == {behind.id: 1}
