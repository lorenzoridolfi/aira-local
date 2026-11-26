"""``RunScheduler``: the background worker loop, expressed only with ports (FONTE §11).

- Waits for a ``WorkNotifier`` notification or the polling interval, whichever comes first
  (also wakes when a slot frees up or shutdown is requested).
- Claims up to the free slots of ``QUEUED`` runs through the lease (``SKIP LOCKED`` in the
  Postgres adapter) and runs each in its own task calling ``RunEngine.execute``; at most
  ``max_concurrent`` runs per instance.
- A heartbeat task per run renews the lease every ``lease_ttl / 3`` while the engine runs,
  model calls included.
- Recovery runs at start-up and every ``recovery_interval``: runs whose lease expired go back
  to ``QUEUED`` and workers are notified.
- The end of an execution (any outcome) notifies the workers: the tenant's next run (FILA)
  may be waiting for that slot.
- Shutdown (``stop`` set): stop claiming, wait up to ``shutdown_grace`` for the runs in
  progress, cancel the rest, give their leases up (a ``RUNNING`` run goes back to ``QUEUED``)
  and notify, so another instance resumes them from their last checkpoint.

The infrastructure adapter only wires this to the process (signals, lifespan).
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable
from datetime import timedelta
from typing import Protocol

from app.modules.orchestration.application.engine.run_engine import ExecutionResult
from app.modules.orchestration.application.ports.outbound.lease import RunLeaseManager
from app.modules.orchestration.application.ports.outbound.messaging import WorkNotifier
from app.shared.application.log_context import log_context
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)


class RunExecutor(Protocol):
    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult: ...


class RunScheduler:
    def __init__(
        self,
        *,
        lease: RunLeaseManager,
        engine: RunExecutor,
        notifier: WorkNotifier,
        owner: str,
        max_concurrent: int,
        poll_interval: float,
        lease_ttl: timedelta,
        recovery_interval: float,
        shutdown_grace: float,
    ) -> None:
        if max_concurrent < 1:
            raise ValueError("max_concurrent must be >= 1")
        if poll_interval <= 0 or recovery_interval <= 0:
            raise ValueError("intervals must be > 0")
        if lease_ttl <= timedelta(0):
            raise ValueError("lease_ttl must be > 0")
        if shutdown_grace < 0:
            raise ValueError("shutdown_grace must be >= 0")
        self._lease = lease
        self._engine = engine
        self._notifier = notifier
        self._owner = owner
        self._max_concurrent = max_concurrent
        self._poll_interval = poll_interval
        self._lease_ttl = lease_ttl
        self._heartbeat_interval = lease_ttl.total_seconds() / 3
        self._recovery_interval = recovery_interval
        self._shutdown_grace = shutdown_grace
        self._tasks: dict[EntityId, asyncio.Task[None]] = {}
        self._slot_freed = asyncio.Event()

    @property
    def owner(self) -> str:
        return self._owner

    @property
    def running(self) -> frozenset[EntityId]:
        return frozenset(self._tasks)

    async def run_forever(self, stop: asyncio.Event) -> None:
        """Run until ``stop`` is set, then shut down gracefully."""
        logger.info("scheduler_started", extra={"owner": self._owner})
        await self.recover()
        recovery = asyncio.create_task(self._recovery_loop(stop))
        try:
            while not stop.is_set():
                await self._claim()
                await self._wait(stop)
        finally:
            recovery.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await recovery
            await self._shutdown()
            logger.info("scheduler_stopped", extra={"owner": self._owner})

    async def recover(self) -> list[EntityId]:
        """Requeue runs whose lease expired and wake the workers. Never raises."""
        try:
            recovered = await self._lease.recover_expired()
        except Exception:
            logger.warning("lease_recovery_failed", exc_info=True)
            return []
        for run_id in recovered:
            logger.info("lease_recovered", extra={"run_id": str(run_id)})
            await self._notify(run_id)
        return recovered

    # --- claiming ---------------------------------------------------------------------------

    async def _claim(self) -> None:
        free = self._max_concurrent - len(self._tasks)
        if free <= 0:
            return
        try:
            claimed = await self._lease.claim(owner=self._owner, limit=free, ttl=self._lease_ttl)
        except Exception:
            logger.warning("run_claim_failed", exc_info=True)
            return
        for run_id in claimed:
            self._tasks[run_id] = asyncio.create_task(self._run_one(run_id))

    async def _wait(self, stop: asyncio.Event) -> None:
        """Until a notification, the polling interval, a freed slot or shutdown."""
        self._slot_freed.clear()
        waiters: list[asyncio.Task[object]] = [
            asyncio.create_task(_as_object(stop.wait())),
            asyncio.create_task(_as_object(self._slot_freed.wait())),
        ]
        if len(self._tasks) < self._max_concurrent:
            waiters.append(
                asyncio.create_task(_as_object(self._notifier.wait_for_work(self._poll_interval)))
            )
        else:
            waiters.append(asyncio.create_task(_as_object(asyncio.sleep(self._poll_interval))))
        try:
            done, _ = await asyncio.wait(waiters, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                if not task.cancelled() and task.exception() is not None:
                    logger.warning("work_wait_failed", exc_info=task.exception())
                    await asyncio.sleep(self._poll_interval)
        finally:
            for task in waiters:
                task.cancel()
            await asyncio.gather(*waiters, return_exceptions=True)

    # --- one run ----------------------------------------------------------------------------

    async def _run_one(self, run_id: EntityId) -> None:
        with log_context(run_id=str(run_id)):
            heartbeat = asyncio.create_task(self._heartbeat(run_id))
            try:
                await self._engine.execute(run_id, owner=self._owner)
            except Exception:
                logger.exception("run_execution_crashed")
            finally:
                heartbeat.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await heartbeat
                self._tasks.pop(run_id, None)
                self._slot_freed.set()
                # FILA-03: the run's tenant may have its next run waiting; any instance may
                # take it now instead of at its next poll.
                await self._notify(run_id)

    async def _heartbeat(self, run_id: EntityId) -> None:
        while True:
            await asyncio.sleep(self._heartbeat_interval)
            try:
                renewed = await self._lease.renew(run_id, owner=self._owner, ttl=self._lease_ttl)
            except Exception:
                logger.warning("lease_heartbeat_failed", exc_info=True)
                continue
            if not renewed:
                # The engine notices on its own renewal or through fencing.
                logger.info("lease_heartbeat_stopped")
                return

    # --- recovery and shutdown --------------------------------------------------------------

    async def _recovery_loop(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), self._recovery_interval)
            if not stop.is_set():
                await self.recover()

    async def _shutdown(self) -> None:
        tasks = dict(self._tasks)
        if not tasks:
            return
        _, pending = await asyncio.wait(tasks.values(), timeout=self._shutdown_grace)
        interrupted = [run_id for run_id, task in tasks.items() if task in pending]
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        for run_id in interrupted:
            try:
                await self._lease.release(run_id, owner=self._owner)
            except Exception:
                logger.warning("lease_release_failed", exc_info=True)
            await self._notify(run_id)
        if interrupted:
            logger.info("runs_requeued_on_shutdown", extra={"count": len(interrupted)})

    async def _notify(self, run_id: EntityId) -> None:
        try:
            await self._notifier.notify(run_id)
        except Exception:
            logger.warning("work_notify_failed", exc_info=True)


async def _as_object[T](awaitable: Awaitable[T]) -> object:
    return await awaitable
