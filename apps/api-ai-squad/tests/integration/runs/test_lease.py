"""WRK-01/02/04: PostgreSQL lease — SKIP LOCKED claiming, fencing, renewal and recovery."""

import asyncio
import logging
from datetime import timedelta
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.infrastructure.persistence.lease import PostgresRunLeaseManager
from app.shared.domain.errors import ConcurrentModificationError, LeaseLostError
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from tests.integration.conftest import PostgresServer
from tests.integration.runs.conftest import RunsDatabase
from tests.integration.runs.test_repositories import (
    NOW,
    UowFactory,
    insert,
    load,
    new_run,
    set_lease,
)

TTL = timedelta(seconds=120)


async def lease_row(
    session_factory: async_sessionmaker[AsyncSession], run_id: UUID
) -> tuple[str, str | None, int, bool]:
    """(status, lease_owner, version, lease still valid) straight from the table."""
    async with session_factory() as session:
        row = (
            await session.execute(
                text(
                    "SELECT status, lease_owner, version, lease_expires_at > now() AS valid "
                    "FROM ai_crew.orch_run WHERE id = :id"
                ),
                {"id": run_id},
            )
        ).one()
    return row.status, row.lease_owner, row.version, bool(row.valid)


async def expire_lease(session_factory: async_sessionmaker[AsyncSession], run_id: UUID) -> None:
    async with session_factory() as session:
        await session.execute(
            text(
                "UPDATE ai_crew.orch_run SET lease_expires_at = now() - interval '1 second' "
                "WHERE id = :id"
            ),
            {"id": run_id},
        )
        await session.commit()


async def test_claim_takes_oldest_queued_up_to_limit(
    lease: PostgresRunLeaseManager, uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    # One run per tenant: this test is about the limit, not the per-tenant queue (FILA-01).
    runs = [
        new_run(runs_database, now=NOW + timedelta(seconds=i), tenant_id=f"tenant-{i}")
        for i in range(3)
    ]
    for run in reversed(runs):
        await insert(uow_factory, run)

    assert await lease.claim(owner="w", limit=2, ttl=TTL) == [runs[0].id, runs[1].id]
    assert await lease.claim(owner="w2", limit=5, ttl=TTL) == [runs[2].id]
    assert await lease.claim(owner="w3", limit=5, ttl=TTL) == []
    assert await lease.claim(owner="w3", limit=0, ttl=TTL) == []

    claimed = await load(uow_factory, runs[0].id)
    assert claimed.status is RunStatus.RUNNING
    assert claimed.lease_owner == "w" and claimed.version == 2
    assert claimed.lease_expires_at is not None


async def test_lease_of_another_owner_cannot_be_taken_or_renewed(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)

    assert await lease.acquire(run.id, owner="a", ttl=TTL)
    assert (await lease_row(session_factory, run.id))[:3] == ("RUNNING", "a", 2)
    # Re-acquiring by the holder extends the lease without touching version.
    assert await lease.acquire(run.id, owner="a", ttl=TTL)
    assert (await lease_row(session_factory, run.id))[2] == 2
    assert not await lease.acquire(run.id, owner="b", ttl=TTL)
    assert not await lease.renew(run.id, owner="b", ttl=TTL)
    assert await lease.renew(run.id, owner="a", ttl=TTL)
    assert (await lease_row(session_factory, run.id))[2] == 2
    assert not await lease.acquire(UUID(int=0), owner="a", ttl=TTL)


async def test_terminal_run_cannot_be_acquired(
    lease: PostgresRunLeaseManager, uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    run.cancel(now=NOW)
    await insert(uow_factory, run)
    assert not await lease.acquire(run.id, owner="a", ttl=TTL)
    assert await lease.claim(owner="a", limit=5, ttl=TTL) == []


async def test_release_of_running_run_requeues_it(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)

    await lease.release(run.id, owner="b")  # not the holder: no effect
    assert (await lease_row(session_factory, run.id))[:3] == ("RUNNING", "a", 2)

    await lease.release(run.id, owner="a")
    status, owner, version, _ = await lease_row(session_factory, run.id)
    assert (status, owner, version) == ("QUEUED", None, 3)
    assert not await lease.renew(run.id, owner="a", ttl=TTL)


async def test_release_after_pausing_only_clears_what_the_owner_still_holds(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    paused = await load(uow_factory, run.id)
    paused.wait_for_human(now=NOW)
    async with uow_factory() as uow:
        await uow.runs.save(paused, owner="a")
        await uow.commit()

    await lease.release(run.id, owner="a")

    assert (await lease_row(session_factory, run.id))[:3] == ("WAITING_HUMAN", None, 3)


async def test_a_user_pause_keeps_the_lease_until_the_worker_releases_it(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """AD-2: saving ``PAUSED`` keeps the worker's lease ("pausing"); the worker's release
    clears it, keeps ``PAUSED`` and bumps the version, so an unpause that read the lease alive
    loses the race and re-reads."""
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    paused = await load(uow_factory, run.id)
    paused.pause(now=NOW)
    async with uow_factory() as uow:
        await uow.runs.save(paused, owner=None)
        await uow.commit()
    assert (await lease_row(session_factory, run.id)) == ("PAUSED", "a", 3, True)
    assert not await lease.renew(run.id, owner="a", ttl=TTL)  # no renewal while paused
    stale = await load(uow_factory, run.id)

    await lease.release(run.id, owner="a")

    assert (await lease_row(session_factory, run.id))[:3] == ("PAUSED", None, 4)
    assert not await lease.recover_expired()  # recovery never touches a paused run
    assert stale.is_pausing(NOW)
    stale.unpause(now=NOW)
    with pytest.raises(ConcurrentModificationError):
        async with uow_factory() as uow:
            await uow.runs.save(stale, owner=None)
            await uow.commit()
    fresh = await load(uow_factory, run.id)
    assert fresh.unpause(now=NOW) is RunStatus.QUEUED


async def rewind(uow_factory: UowFactory, run_id: UUID, from_phase: int = 0) -> None:
    """The user's "refazer" (AD-18): an API write, keeping the worker's lease."""
    run = await load(uow_factory, run_id)
    run.request_rewind(from_phase, now=NOW)
    async with uow_factory() as uow:
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def test_a_rewind_keeps_the_lease_and_the_release_requeues_the_run(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """AD-18: saving ``REWINDING`` keeps the worker's lease; its release takes the run back to
    the queue without lease (like ``RUNNING``), keeping the pending phase for the next claim."""
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    await rewind(uow_factory, run.id, 1)
    assert (await lease_row(session_factory, run.id)) == ("REWINDING", "a", 3, True)
    assert not await lease.renew(run.id, owner="a", ttl=TTL)
    assert not await lease.acquire(run.id, owner="a", ttl=TTL)

    await lease.release(run.id, owner="a")

    assert (await lease_row(session_factory, run.id))[:3] == ("QUEUED", None, 4)
    requeued = await load(uow_factory, run.id)
    assert requeued.rewind_from_phase == 1
    assert await lease.claim(owner="b", limit=1, ttl=TTL) == [run.id]


async def test_an_expired_rewinding_run_is_recovered(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    await rewind(uow_factory, run.id)
    assert await lease.recover_expired() == []

    await expire_lease(session_factory, run.id)

    assert await lease.recover_expired() == [run.id]
    assert (await lease_row(session_factory, run.id))[:3] == ("QUEUED", None, 4)


async def test_expired_lease_is_recovered_and_stale_owner_cannot_write(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    stale = await load(uow_factory, run.id)

    assert await lease.recover_expired() == []
    await expire_lease(session_factory, run.id)
    assert await lease.recover_expired() == [run.id]
    assert await lease.recover_expired() == []
    assert (await lease_row(session_factory, run.id))[:2] == ("QUEUED", None)

    async with uow_factory() as uow:
        with pytest.raises((ConcurrentModificationError, LeaseLostError)):
            await uow.runs.save(stale, owner="a")

    # Another instance takes it over; the old holder can no longer renew.
    assert await lease.claim(owner="b", limit=1, ttl=TTL) == [run.id]
    assert not await lease.renew(run.id, owner="a", ttl=TTL)


async def test_fencing_rejects_the_old_holder_after_a_takeover(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    await lease.acquire(run.id, owner="a", ttl=TTL)
    await expire_lease(session_factory, run.id)
    await lease.recover_expired()
    await lease.claim(owner="b", limit=1, ttl=TTL)

    # "a" re-reads the run (fresh version) but no longer holds the lease.
    current = await load(uow_factory, run.id)
    async with uow_factory() as uow:
        with pytest.raises(LeaseLostError):
            await uow.runs.save(current, owner="a")
        await uow.runs.save(current, owner="b")
        await uow.commit()


async def test_two_instances_never_claim_the_same_run(
    postgres_server: PostgresServer, uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    # One run per tenant: the per-tenant queue would otherwise serialize them (FILA-01).
    runs: list[Run] = [
        new_run(runs_database, now=NOW + timedelta(milliseconds=i), tenant_id=f"tenant-{i}")
        for i in range(200)
    ]
    async with uow_factory() as uow:
        for run in runs:
            await uow.runs.add(run)
        await uow.commit()

    # Two "instances": separate engines and pools, claiming concurrently in small batches.
    engines = [
        create_engine(DatabaseConfig(url=postgres_server.url(runs_database.name), pool_size=4))
        for _ in range(2)
    ]
    try:
        managers = [PostgresRunLeaseManager(create_session_factory(e)) for e in engines]

        async def drain(manager: PostgresRunLeaseManager, owner: str) -> list[UUID]:
            mine: list[UUID] = []
            while batch := await manager.claim(owner=owner, limit=7, ttl=TTL):
                mine.extend(batch)
                await asyncio.sleep(0)
            return mine

        results = await asyncio.gather(
            *(drain(m, f"instance-{i}-{w}") for i, m in enumerate(managers) for w in range(3))
        )
    finally:
        for engine in engines:
            await engine.dispose()

    claimed = [run_id for batch in results for run_id in batch]
    assert len(claimed) == len(set(claimed)) == 200
    assert set(claimed) == {run.id for run in runs}
    by_instance = [
        {run_id for w, batch in enumerate(results) if w // 3 == i for run_id in batch}
        for i in range(2)
    ]
    assert not by_instance[0] & by_instance[1]


# --- FILA: one run in progress per tenant, oldest first --------------------------------------

INDEX = "uq_orch_run_tenant_em_andamento"


async def set_status(
    session_factory: async_sessionmaker[AsyncSession], run_id: UUID, status: str
) -> None:
    async with session_factory() as session:
        await session.execute(
            text("UPDATE ai_crew.orch_run SET status = :status WHERE id = :id"),
            {"status": status, "id": run_id},
        )
        await session.commit()


async def queued(
    uow_factory: UowFactory, runs_database: RunsDatabase, tenant: str, count: int, start: int = 0
) -> list[Run]:
    runs = [
        new_run(runs_database, tenant_id=tenant, now=NOW + timedelta(seconds=start + i))
        for i in range(count)
    ]
    for run in reversed(runs):
        await insert(uow_factory, run)
    return runs


@pytest.mark.parametrize("in_progress", ["RUNNING", "WAITING_HUMAN", "PAUSED", "REWINDING"])
async def test_tenant_with_a_run_in_progress_is_not_claimed(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
    in_progress: str,
) -> None:
    """FILA-02 / D-1: a run paused on a HITL gate (or by the user, PAU-06) or being rewound
    (AD-18) still holds the tenant's slot."""
    busy, waiting = await queued(uow_factory, runs_database, "tenant-a", 2)
    await set_lease(session_factory, busy.id, "w")
    await set_status(session_factory, busy.id, in_progress)

    assert await lease.claim(owner="w2", limit=5, ttl=TTL) == []
    assert not await lease.acquire(waiting.id, owner="w2", ttl=TTL)
    assert (await lease_row(session_factory, waiting.id))[0] == "QUEUED"


async def test_only_the_head_of_a_tenant_queue_is_claimed_whatever_the_limit(
    lease: PostgresRunLeaseManager, uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    """FILA-01/02: oldest first (``created_at``, then ``id``); the next one waits."""
    first, second, third = await queued(uow_factory, runs_database, "tenant-a", 3)

    assert await lease.claim(owner="w", limit=5, ttl=TTL) == [first.id]
    assert await lease.claim(owner="w", limit=5, ttl=TTL) == []
    # Not the head, so not even a direct acquire takes it.
    assert not await lease.acquire(third.id, owner="w", ttl=TTL)
    assert (await load(uow_factory, second.id)).status is RunStatus.QUEUED


async def test_a_free_tenant_is_claimed_even_behind_an_older_busy_queue(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """FILA-05 / FILA-18: the queue is the ``tenant_id`` stored on each run."""
    running_a, waiting_a = await queued(uow_factory, runs_database, "tenant-a", 2)
    (b,) = await queued(uow_factory, runs_database, "tenant-b", 1, start=10)
    c, _ = await queued(uow_factory, runs_database, "tenant-c", 2, start=20)
    await set_lease(session_factory, running_a.id, "w")

    assert await lease.claim(owner="w", limit=5, ttl=TTL) == [b.id, c.id]
    assert (await load(uow_factory, waiting_a.id)).status is RunStatus.QUEUED


async def test_a_run_given_back_resumes_before_the_newer_runs_of_its_tenant(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """FILA-06/07: release, lease recovery and the HITL answer keep the order of arrival."""
    first, second = await queued(uow_factory, runs_database, "tenant-a", 2)
    assert await lease.claim(owner="a", limit=5, ttl=TTL) == [first.id]

    await lease.release(first.id, owner="a")  # graceful shutdown
    assert await lease.claim(owner="b", limit=5, ttl=TTL) == [first.id]

    await expire_lease(session_factory, first.id)  # the worker died
    assert await lease.recover_expired() == [first.id]
    assert await lease.claim(owner="c", limit=5, ttl=TTL) == [first.id]

    await set_status(session_factory, first.id, "WAITING_HUMAN")
    assert await lease.claim(owner="d", limit=5, ttl=TTL) == []
    await set_status(session_factory, first.id, "QUEUED")  # resume_after_human
    assert await lease.claim(owner="d", limit=5, ttl=TTL) == [first.id]
    assert (await load(uow_factory, second.id)).status is RunStatus.QUEUED


async def test_concurrent_claims_on_the_same_tenant_take_a_single_run(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """FILA-04: concurrent claimers (one session each) never start two runs of a tenant."""
    for round_ in range(10):
        runs = await queued(uow_factory, runs_database, f"tenant-{round_}", 5, start=round_ * 10)

        results = await asyncio.gather(
            *(lease.claim(owner=f"w{i}", limit=5, ttl=TTL) for i in range(8))
        )

        assert [run_id for batch in results for run_id in batch] == [runs[0].id]
    async with session_factory() as session:
        duplicated = (
            await session.execute(
                text(
                    "SELECT tenant_id FROM ai_crew.orch_run "
                    "WHERE status IN ('RUNNING', 'WAITING_HUMAN') GROUP BY tenant_id "
                    "HAVING count(*) > 1"
                )
            )
        ).all()
    assert duplicated == []


async def test_index_violation_makes_claim_and_acquire_take_nothing(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """FILA-04: a run of the tenant started by a transaction the claim could not see yet."""
    caplog.set_level(logging.INFO)
    for take in ("claim", "acquire"):
        head, other = await queued(uow_factory, runs_database, f"tenant-{take}", 2)
        async with session_factory() as racing:
            await racing.execute(
                text("UPDATE ai_crew.orch_run SET status = 'RUNNING' WHERE id = :id"),
                {"id": other.id},
            )  # uncommitted: the claim sees the tenant free and ``head`` as its head
            attempt: asyncio.Task[object] = asyncio.create_task(
                lease.claim(owner="w", limit=5, ttl=TTL)
                if take == "claim"
                else lease.acquire(head.id, owner="w", ttl=TTL)
            )
            await asyncio.sleep(0.5)  # it now waits on the unique index entry of ``other``
            assert not attempt.done()
            await racing.commit()

        assert not await attempt  # [] or False, and no exception
        assert (await lease_row(session_factory, head.id))[0] == "QUEUED"
    assert caplog.text.count("run_claim_tenant_busy") == 2


async def test_legacy_tenant_with_two_running_runs_gets_nothing_new(
    lease: PostgresRunLeaseManager,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
    runs_database: RunsDatabase,
) -> None:
    """FILA-17: before v4_0016 (no index) the duplicates finish and nothing new starts."""
    async with session_factory() as session:
        await session.execute(text(f"DROP INDEX ai_crew.{INDEX}"))
        await session.commit()
    first, second, waiting = await queued(uow_factory, runs_database, "tenant-a", 3)
    await set_lease(session_factory, first.id, "w1")
    await set_lease(session_factory, second.id, "w2")
    (other,) = await queued(uow_factory, runs_database, "tenant-b", 1, start=10)

    assert await lease.claim(owner="w3", limit=5, ttl=TTL) == [other.id]
    assert not await lease.acquire(waiting.id, owner="w3", ttl=TTL)
    assert (await load(uow_factory, waiting.id)).status is RunStatus.QUEUED
