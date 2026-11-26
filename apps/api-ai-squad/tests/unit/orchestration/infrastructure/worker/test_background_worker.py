"""BackgroundWorker: lifecycle of the scheduler task and signal handling (WRK-05, ARCH-05)."""

import asyncio
import os
import signal
from datetime import timedelta

import pytest

from app.modules.orchestration.application.engine.scheduler import RunScheduler
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.infrastructure.worker.background_worker import BackgroundWorker
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts, build_fake_ports
from tests.unit.orchestration.application.engine.test_scheduler import (
    FakeExecutor,
    add_runs,
    until,
)

OWNER = "host:1:abc"


def make_worker(
    ports: FakePorts, executor: FakeExecutor, *, shutdown_grace: float = 1.0
) -> BackgroundWorker:
    return BackgroundWorker(
        RunScheduler(
            lease=ports.lease,
            engine=executor,
            notifier=ports.notifier,
            owner=OWNER,
            max_concurrent=2,
            poll_interval=0.01,
            lease_ttl=timedelta(seconds=120),
            recovery_interval=60.0,
            shutdown_grace=shutdown_grace,
        )
    )


async def test_start_runs_queued_work_and_stop_waits_for_the_scheduler() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()
    run_ids = await add_runs(ports, 3)
    worker = make_worker(ports, executor)

    worker.start()
    started = worker.is_running
    await until(lambda: len(executor.finished) == 3)
    await asyncio.wait_for(worker.stop(), 3)

    assert (started, worker.is_running) == (True, False)
    assert sorted(executor.finished) == sorted(run_ids)
    assert {owner for _, owner in executor.calls} == {OWNER}


async def test_start_is_idempotent_and_stop_without_start_is_a_noop() -> None:
    ports = build_fake_ports()
    worker = make_worker(ports, FakeExecutor())
    await worker.stop()

    worker.start()
    worker.start()
    tasks = [t for t in asyncio.all_tasks() if t.get_name() == "run-scheduler"]
    assert len(tasks) == 1
    await worker.stop()


async def test_stop_requeues_runs_that_outlive_the_grace() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()
    (run_id,) = await add_runs(ports, 1)
    blocked = asyncio.Event()

    async def forever(_: EntityId) -> None:
        blocked.set()
        await asyncio.Event().wait()

    executor.body = forever
    worker = make_worker(ports, executor, shutdown_grace=0.05)
    worker.start()
    await asyncio.wait_for(blocked.wait(), 2)

    await asyncio.wait_for(worker.stop(), 3)

    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
    assert run is not None
    assert run.status is RunStatus.QUEUED
    assert run.lease_owner is None


async def test_a_signal_stops_the_standalone_worker_gracefully() -> None:
    ports = build_fake_ports()
    executor = FakeExecutor()
    await add_runs(ports, 2)
    worker = make_worker(ports, executor)

    runner = asyncio.create_task(worker.run_until_signal([signal.SIGUSR1]))
    await until(lambda: len(executor.finished) == 2)
    os.kill(os.getpid(), signal.SIGUSR1)
    await asyncio.wait_for(runner, 3)

    assert not worker.is_running
    # The handler is removed: a second signal must not reach the (gone) worker.
    loop = asyncio.get_running_loop()
    assert not loop.remove_signal_handler(signal.SIGUSR1)


async def test_a_crashing_scheduler_is_logged_not_raised(
    caplog: pytest.LogCaptureFixture,
) -> None:
    ports = build_fake_ports()
    worker = make_worker(ports, FakeExecutor())

    async def boom(stop: asyncio.Event) -> None:
        raise RuntimeError("bug")

    worker._scheduler.run_forever = boom  # type: ignore[method-assign]
    worker.start()
    await asyncio.wait_for(worker.stop(), 3)

    assert "worker_crashed" in caplog.text
