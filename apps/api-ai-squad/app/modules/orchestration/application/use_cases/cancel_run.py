"""``CancelRun`` (RUN-04): mark the run ``CANCELLED``. The engine re-reads the run before
each step, so it stops before the next one.

FILA-03/08 (PAU-14): cancelling a ``WAITING_HUMAN``, ``PAUSED`` or ``REWINDING`` run frees its
tenant's slot and cancelling a ``QUEUED`` one moves the tenant's queue, so the workers are woken
up (AD-20: nothing of a pending rewind is removed). A ``RUNNING`` run is let go by its worker,
which notifies when the execution ends. A cancelled run is final: it is never rerun (CAN-02).
The cards of new context still open expire in the same commit (AD-23, CTX-14)."""

import logging
from datetime import timedelta

from app.modules.orchestration.application.ports.outbound.messaging import (
    RunEventPublisher,
    RunEventType,
    WorkNotifier,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.run import Run, RunStatus
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock
from app.shared.domain.errors import ConcurrentModificationError
from app.shared.domain.ids import EntityId

from ._common import RUNS_WRITE, load_owned_run, notify_quietly

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
"""A running run is written by the engine after every step; when its write lands between
our read and our save, re-read and try again instead of answering 409."""

_FREES_THE_QUEUE = frozenset(
    {RunStatus.WAITING_HUMAN, RunStatus.QUEUED, RunStatus.PAUSED, RunStatus.REWINDING}
)


class CancelRunUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        events: RunEventPublisher,
        notifier: WorkNotifier,
        clock: Clock,
        event_stream_ttl: timedelta,
    ) -> None:
        self._uow_factory = uow_factory
        self._events = events
        self._notifier = notifier
        self._clock = clock
        self._event_stream_ttl = event_stream_ttl

    async def execute(self, run_id: EntityId, principal: Principal) -> Run:
        principal.require_scope(RUNS_WRITE)
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                run, previous = await self._cancel(run_id, principal)
            except ConcurrentModificationError:
                if attempt == MAX_ATTEMPTS:
                    raise
                logger.info(
                    "cancel raced with a concurrent write, retrying",
                    extra={"run_id": str(run_id), "attempt": attempt},
                )
                continue
            if previous in _FREES_THE_QUEUE:
                await notify_quietly(self._notifier, run.id)
            await self._announce(run, principal)
            return run
        raise AssertionError("unreachable")

    async def _cancel(self, run_id: EntityId, principal: Principal) -> tuple[Run, RunStatus]:
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
            previous = run.status
            now = self._clock.now()
            run.cancel(now=now)
            await uow.runs.save(run, owner=None)
            open_request = await uow.human_requests.get_open_for_run(run.id)
            if open_request is not None:
                open_request.cancel()
                await uow.human_requests.save(open_request)
            await uow.contexts.expire_open(run.id, now=now)
            await uow.commit()
        return run, previous

    async def _announce(self, run: Run, principal: Principal) -> None:
        try:
            await self._events.publish(
                run.id,
                RunEventType.RUN_CANCELLED,
                {"status": str(run.status), "cancelled_by": principal.sub},
                timestamp=run.updated_at,
            )
            await self._events.expire(run.id, after=self._event_stream_ttl)
        except Exception:
            logger.warning(
                "run event publication failed", extra={"run_id": str(run.id)}, exc_info=True
            )
