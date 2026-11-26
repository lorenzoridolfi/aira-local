"""RunScheduler: claiming, heartbeat, recovery and graceful shutdown (WRK-01, WRK-03..05).

Intervals are tens of milliseconds so the tests run fast without fake event loops.
"""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import timedelta

import pytest

from app.modules.orchestration.application.engine.run_engine import (
    ExecutionEnd,
    ExecutionResult,
)
from app.modules.orchestration.application.engine.scheduler import RunScheduler
from app.modules.orchestration.domain.run import RunStatus
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts, build_fake_ports

from .engine_harness import EngineHarness, decision
from .helpers import make_run, uuid_n

OWNER = "worker-1"
FAST_TTL = timedelta(seconds=0.03)  # heartbeat every 10 ms


class FakeExecutor:
    """Records executions; each one runs ``body`` (default: return immediately)."""

    def __init__(self) -> None:
        self.calls: list[tuple[EntityId, str]] = []
        self.in_flight = 0
        self.peak = 0
        self.body: Callable[[EntityId], Awaitable[None]] | None = None
        self.finished: list[EntityId] = []

    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult:
        self.calls.append((run_id, owner))
        self.in_flight += 1
        self.peak = max(self.peak, self.in_flight)
        try:
            if self.body is not None:
                await self.body(run_id)
        finally:
            self.in_flight -= 1
        self.finished.append(run_id)
        return ExecutionResult(ExecutionEnd.STOPPED, RunStatus.COMPLETED)


async def add_runs(ports: FakePorts, count: int) -> list[EntityId]:
    ids = []
    async with ports.uow_factory() as uow:
        for n in range(count):
            # One run per tenant: the per-tenant queue (FILA) would serialize them.
            run = make_run(run_id=uuid_n(n + 1), now=ports.clock.now(), tenant_id=f"tenant-{n}")
            await uow.runs.add(run)
            ids.append(run.id)
        await uow.commit()
    return ids


def scheduler(
    ports: FakePorts,
    executor: FakeExecutor,
    *,
    max_concurrent: int = 4,
    poll_interval: float = 0.01,
    lease_ttl: timedelta = timedelta(seconds=120),
    recovery_interval: float = 60.0,
    shutdown_grace: float = 1.0,
) -> RunScheduler:
    return RunScheduler(
        lease=ports.lease,
        engine=executor,
        notifier=ports.notifier,
        owner=OWNER,
        max_concurrent=max_concurrent,
        poll_interval=poll_interval,
        lease_ttl=lease_ttl,
        recovery_interval=recovery_interval,
        shutdown_grace=shutdown_grace,
    )


async def until(condition: Callable[[], bool], within: float = 2.0) -> None:
    """Poll ``condition`` (test helper: the code under test exposes no event to await)."""
    async with asyncio.timeout(within):
        while not condition():  # noqa: ASYNC110
            await asyncio.sleep(0.005)


async def start(sched: RunScheduler) -> tuple[asyncio.Event, asyncio.Task[None]]:
    stop = asyncio.Event()
    task = asyncio.create_task(sched.run_forever(stop))
    await asyncio.sleep(0)
    return stop, task


async def finish(stop: asyncio.Event, task: asyncio.Task[None]) -> None:
    stop.set()
    await asyncio.wait_for(task, 3)


# --- claiming --------------------------------------------------------------------------------


async def test_claims_queued_runs_and_executes_each_with_its_owner() -> None:
    ports = build_fake_ports()
    ids = await add_runs(ports, 3)
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor))

    await until(lambda: len(executor.finished) == 3)
    await finish(stop, task)

    assert sorted(run_id for run_id, _ in executor.calls) == sorted(ids)
    assert {owner for _, owner in executor.calls} == {OWNER}
    assert all(ports.uow_factory.state.runs[i].lease_owner == OWNER for i in ids)


async def test_never_runs_more_than_max_concurrent() -> None:
    ports = build_fake_ports()
    await add_runs(ports, 6)
    executor = FakeExecutor()

    async def slow(run_id: EntityId) -> None:
        await asyncio.sleep(0.03)

    executor.body = slow
    stop, task = await start(scheduler(ports, executor, max_concurrent=2))

    await until(lambda: len(executor.finished) == 6)
    await finish(stop, task)

    assert executor.peak == 2


async def test_notification_wakes_the_scheduler_before_the_poll_interval() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor, poll_interval=30))
    await asyncio.sleep(0.02)  # first claim found nothing; now waiting up to 30 s

    [run_id] = await add_runs(ports, 1)
    await ports.notifier.notify(run_id)

    await until(lambda: len(executor.finished) == 1, within=1)
    await finish(stop, task)


async def test_without_notifications_polling_finds_new_runs() -> None:
    ports = build_fake_ports()
    ports.notifier.available = False  # Redis down: wait_for_work just sleeps
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor, poll_interval=0.01))

    await add_runs(ports, 1)

    await until(lambda: len(executor.finished) == 1)
    await finish(stop, task)


async def test_a_crashing_execution_does_not_stop_the_scheduler() -> None:
    ports = build_fake_ports()
    first, second = await add_runs(ports, 2)
    executor = FakeExecutor()

    async def crash_first(run_id: EntityId) -> None:
        if run_id == first:
            raise RuntimeError("boom")

    executor.body = crash_first
    stop, task = await start(scheduler(ports, executor, max_concurrent=1))

    await until(lambda: second in executor.finished)
    await finish(stop, task)


# --- freeing the tenant's slot (FILA-03) -----------------------------------------------------


async def test_the_end_of_an_execution_wakes_every_worker() -> None:
    """The tenant's next run may be claimed by another instance: notify, do not wait polling."""
    ports = build_fake_ports()
    done, crashed = await add_runs(ports, 2)
    executor = FakeExecutor()

    async def crash(run_id: EntityId) -> None:
        if run_id == crashed:
            raise RuntimeError("boom")

    executor.body = crash
    stop, task = await start(scheduler(ports, executor))

    await until(lambda: done in ports.notifier.notified and crashed in ports.notifier.notified)
    await finish(stop, task)

    assert executor.finished == [done]  # the crashed one notified all the same


async def test_a_failing_notifier_at_the_end_does_not_stop_the_scheduler() -> None:
    ports = build_fake_ports()
    first, second = await add_runs(ports, 2)
    executor = FakeExecutor()
    failures: list[EntityId] = []

    async def broken(run_id: EntityId) -> None:
        failures.append(run_id)
        raise RuntimeError("redis down")

    ports.notifier.notify = broken  # type: ignore[method-assign]
    stop, task = await start(scheduler(ports, executor, max_concurrent=1))

    await until(lambda: second in executor.finished)
    await finish(stop, task)

    assert executor.finished == [first, second]
    assert failures[:2] == [first, second]


# --- heartbeat -------------------------------------------------------------------------------


async def test_heartbeat_renews_the_lease_while_the_engine_runs() -> None:
    ports = build_fake_ports()
    [run_id] = await add_runs(ports, 1)
    renewals: list[EntityId] = []
    original_renew = ports.lease.renew

    async def counting_renew(run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        renewals.append(run_id)
        return await original_renew(run_id, owner=owner, ttl=ttl)

    ports.lease.renew = counting_renew  # type: ignore[method-assign]
    executor = FakeExecutor()
    release = asyncio.Event()

    async def long_llm_call(run_id: EntityId) -> None:
        await release.wait()

    executor.body = long_llm_call
    stop, task = await start(scheduler(ports, executor, lease_ttl=FAST_TTL))

    await until(lambda: len(renewals) >= 3)
    count_while_running = len(renewals)
    release.set()
    await until(lambda: len(executor.finished) == 1)
    await asyncio.sleep(0.05)
    await finish(stop, task)

    assert count_while_running >= 3
    assert set(renewals) == {run_id}
    assert len(renewals) <= count_while_running + 1  # the heartbeat stops with the run


# --- recovery --------------------------------------------------------------------------------


async def test_recovery_at_start_requeues_expired_runs_and_runs_them() -> None:
    ports = build_fake_ports()
    [run_id] = await add_runs(ports, 1)
    await ports.lease.claim(owner="dead-worker", limit=1, ttl=timedelta(seconds=10))
    ports.clock.advance(11)  # the dead worker's lease expired
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor))

    await until(lambda: len(executor.finished) == 1)
    await finish(stop, task)

    assert ports.lease.recovered == [run_id]
    assert run_id in ports.notifier.notified
    assert executor.calls == [(run_id, OWNER)]


async def test_recovery_runs_periodically() -> None:
    ports = build_fake_ports()
    [run_id] = await add_runs(ports, 1)
    await ports.lease.claim(owner="dead-worker", limit=1, ttl=timedelta(seconds=10))
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor, recovery_interval=0.01))
    await asyncio.sleep(0.03)
    assert executor.calls == []  # the lease is still valid at start-up

    ports.clock.advance(11)  # now it expires; the periodic recovery requeues it

    await until(lambda: run_id in executor.finished)
    await finish(stop, task)

    assert ports.lease.recovered == [run_id]


async def test_failed_recovery_is_logged_and_ignored() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()

    async def broken() -> list[EntityId]:
        raise RuntimeError("db down")

    ports.lease.recover_expired = broken  # type: ignore[method-assign]
    sched = scheduler(ports, executor)

    assert await sched.recover() == []


# --- shutdown --------------------------------------------------------------------------------


async def test_shutdown_waits_for_runs_that_finish_within_the_grace() -> None:
    ports = build_fake_ports()
    [run_id] = await add_runs(ports, 1)
    executor = FakeExecutor()

    async def short(run_id: EntityId) -> None:
        await asyncio.sleep(0.03)

    executor.body = short
    stop, task = await start(scheduler(ports, executor, shutdown_grace=1.0))
    await until(lambda: len(executor.calls) == 1)

    await finish(stop, task)

    assert executor.finished == [run_id]


async def test_shutdown_requeues_unfinished_runs_and_notifies() -> None:
    ports = build_fake_ports()
    [run_id] = await add_runs(ports, 1)
    executor = FakeExecutor()
    cancelled = asyncio.Event()

    async def forever(run_id: EntityId) -> None:
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.set()
            raise

    executor.body = forever
    stop, task = await start(scheduler(ports, executor, shutdown_grace=0.02))
    await until(lambda: len(executor.calls) == 1)
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.RUNNING

    await finish(stop, task)

    assert cancelled.is_set()
    run = ports.uow_factory.state.runs[run_id]
    assert run.status is RunStatus.QUEUED
    assert run.lease_owner is None
    assert run_id in ports.notifier.notified


async def test_no_new_claims_after_stop() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()
    stop, task = await start(scheduler(ports, executor))
    await finish(stop, task)

    [run_id] = await add_runs(ports, 1)
    await asyncio.sleep(0.03)

    assert executor.calls == []
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.QUEUED


@pytest.mark.parametrize(
    "kwargs",
    [
        {"max_concurrent": 0},
        {"poll_interval": 0},
        {"recovery_interval": 0},
        {"lease_ttl": timedelta(0)},
        {"shutdown_grace": -1},
    ],
)
def test_rejects_invalid_configuration(kwargs: dict[str, object]) -> None:
    with pytest.raises(ValueError, match=">"):
        scheduler(build_fake_ports(), FakeExecutor(), **kwargs)  # type: ignore[arg-type]


# --- with the real engine --------------------------------------------------------------------


async def test_scheduler_drives_the_real_engine_to_completion() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("FINISH"))
    sched = RunScheduler(
        lease=h.ports.lease,
        engine=h.engine,
        notifier=h.ports.notifier,
        owner=OWNER,
        max_concurrent=2,
        poll_interval=0.01,
        lease_ttl=timedelta(seconds=120),
        recovery_interval=60,
        shutdown_grace=1,
    )
    stop, task = await start(sched)

    await until(lambda: h.status(run_id) is RunStatus.COMPLETED)
    await finish(stop, task)

    assert h.run(run_id).lease_owner is None
    assert sched.running == frozenset()
