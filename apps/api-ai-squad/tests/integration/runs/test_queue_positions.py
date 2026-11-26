"""FILA-11/15: ``RunRepository.queue_positions`` — how many runs of the tenant are ahead.

Position = runs of the tenant in progress (``RUNNING``/``WAITING_HUMAN``/``PAUSED``/
``REWINDING``) + its
``QUEUED`` runs that arrived before (``created_at``, then ``id``). Only ``QUEUED`` runs get a
position.
"""

from datetime import timedelta
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import Run
from tests.integration.runs.conftest import RunsDatabase
from tests.integration.runs.test_repositories import NOW, UowFactory, insert, new_run


async def runs_of(
    uow_factory: UowFactory, db: RunsDatabase, tenant: str, count: int, start: int = 0
) -> list[Run]:
    runs = [
        new_run(db, tenant_id=tenant, now=NOW + timedelta(seconds=start + i)) for i in range(count)
    ]
    for run in reversed(runs):
        await insert(uow_factory, run)
    return runs


async def set_status(
    session_factory: async_sessionmaker[AsyncSession], run_id: UUID, status: str
) -> None:
    async with session_factory() as session:
        await session.execute(
            text("UPDATE ai_crew.orch_run SET status = :status WHERE id = :id"),
            {"status": status, "id": run_id},
        )
        await session.commit()


async def positions(uow_factory: UowFactory, *runs: Run) -> dict[UUID, int]:
    async with uow_factory() as uow:
        return await uow.runs.queue_positions([run.id for run in runs])


async def test_nobody_ahead_is_position_zero(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    (run,) = await runs_of(uow_factory, runs_database, "tenant-a", 1)

    assert await positions(uow_factory, run) == {run.id: 0}


async def test_a_run_in_progress_counts_as_one_ahead(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    running, behind_running = await runs_of(uow_factory, runs_database, "tenant-a", 2)
    waiting, behind_waiting = await runs_of(uow_factory, runs_database, "tenant-b", 2)
    await set_status(session_factory, running.id, "RUNNING")
    await set_status(session_factory, waiting.id, "WAITING_HUMAN")

    assert await positions(uow_factory, behind_running, behind_waiting) == {
        behind_running.id: 1,
        behind_waiting.id: 1,
    }


async def test_in_progress_plus_older_queued_runs_are_ahead(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    running, first, second, third = await runs_of(uow_factory, runs_database, "tenant-a", 4)
    finished, cancelled = await runs_of(uow_factory, runs_database, "tenant-a", 2, start=-10)
    others = await runs_of(uow_factory, runs_database, "tenant-b", 3, start=-20)
    await set_status(session_factory, running.id, "RUNNING")
    await set_status(session_factory, finished.id, "COMPLETED")
    await set_status(session_factory, cancelled.id, "CANCELLED")
    await set_status(session_factory, others[0].id, "RUNNING")

    # Batch: several runs at once; non-QUEUED runs are left out of the result.
    assert await positions(uow_factory, running, first, second, third, finished, others[2]) == {
        first.id: 1,
        second.id: 2,
        third.id: 3,
        others[2].id: 2,
    }


async def test_same_created_at_is_ordered_by_id(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    runs = sorted(
        [new_run(runs_database, tenant_id="tenant-a", now=NOW) for _ in range(2)],
        key=lambda run: run.id,
    )
    for run in runs:
        await insert(uow_factory, run)

    assert await positions(uow_factory, *runs) == {runs[0].id: 0, runs[1].id: 1}


async def test_no_ids_and_unknown_ids_give_an_empty_result(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    async with uow_factory() as uow:
        assert await uow.runs.queue_positions([]) == {}
        assert await uow.runs.queue_positions([UUID(int=1)]) == {}


async def test_a_paused_run_counts_as_one_ahead(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """PAU-17: a run paused by the user holds the slot, so it is ahead of the queue."""
    paused, behind = await runs_of(uow_factory, runs_database, "tenant-a", 2)
    await set_status(session_factory, paused.id, "PAUSED")

    assert await positions(uow_factory, paused, behind) == {behind.id: 1}


async def test_a_rewinding_run_counts_as_one_ahead(
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """AD-18: a run being rewound holds the slot, so it is ahead of the queue."""
    rewinding, behind = await runs_of(uow_factory, runs_database, "tenant-a", 2)
    await set_status(session_factory, rewinding.id, "REWINDING")

    assert await positions(uow_factory, rewinding, behind) == {behind.id: 1}
