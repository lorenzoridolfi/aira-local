"""``PauseRun`` / ``UnpauseRun`` (spec ``api-ai-squad-v4-pausar-sessao``, PAU-02..PAU-13).

Pausing only MARKS the run ``PAUSED``, keeping the worker's lease (AD-2): the engine re-reads
the run before every model call and discards a result in flight once it left ``RUNNING``, so
the worker stops at its next safe point and releases the lease itself. The paused run holds
its tenant's slot (D-2), so nobody is woken.

Unpausing (AD-3) puts the run back to ``RUNNING`` while that worker has not stopped yet, or
back to the queue once it did, waking the workers: it held the slot, so it is the head of its
tenant's queue.

Both retry on a concurrent write of the engine, as :class:`CancelRunUseCase` does (PAU-09).
"""

import logging

from app.modules.orchestration.application.ports.inbound.runs import UnpauseResult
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
from app.shared.domain.errors import ConcurrentModificationError, InvalidTransitionError
from app.shared.domain.ids import EntityId

from ._common import RUNS_WRITE, load_owned_session, notify_quietly, queue_position_of

logger = logging.getLogger(__name__)

NOT_RUNNING = "sessão não está em execução"
NOT_PAUSED = "sessão não está pausada"
MAX_ATTEMPTS = 3
"""A running run is written by the engine after every step; when its write lands between
our read and our save, re-read and try again instead of answering 409."""


class PauseRunUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        events: RunEventPublisher,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._events = events
        self._clock = clock

    async def execute(self, run_id: EntityId, principal: Principal) -> Run:
        principal.require_scope(RUNS_WRITE)
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                run, changed = await self._pause(run_id, principal)
            except ConcurrentModificationError:
                if attempt == MAX_ATTEMPTS:
                    raise
                logger.info(
                    "pause raced with a concurrent write, retrying",
                    extra={"run_id": str(run_id), "attempt": attempt},
                )
                continue
            if changed:
                logger.info("session_paused", extra={"run_id": str(run.id)})
                await _announce(self._events, run, RunEventType.RUN_PAUSED, principal)
            return run
        raise AssertionError("unreachable")

    async def _pause(self, run_id: EntityId, principal: Principal) -> tuple[Run, bool]:
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, run_id, principal)
            if run.status is RunStatus.PAUSED:
                return run, False  # PAU-07: idempotent
            if run.status is not RunStatus.RUNNING:
                raise InvalidTransitionError(NOT_RUNNING)
            run.pause(now=self._clock.now())
            await uow.runs.save(run, owner=None)
            await uow.commit()
        return run, True


class UnpauseRunUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        events: RunEventPublisher,
        notifier: WorkNotifier,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._events = events
        self._notifier = notifier
        self._clock = clock

    async def execute(self, run_id: EntityId, principal: Principal) -> UnpauseResult:
        principal.require_scope(RUNS_WRITE)
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                result = await self._unpause(run_id, principal)
            except ConcurrentModificationError:
                if attempt == MAX_ATTEMPTS:
                    raise
                logger.info(
                    "unpause raced with a concurrent write, retrying",
                    extra={"run_id": str(run_id), "attempt": attempt},
                )
                continue
            run = result.run
            if run.status is RunStatus.QUEUED:
                await notify_quietly(self._notifier, run.id)
            logger.info(
                "session_unpaused", extra={"run_id": str(run.id), "status": str(run.status)}
            )
            await _announce(self._events, run, RunEventType.RUN_UNPAUSED, principal)
            return result
        raise AssertionError("unreachable")

    async def _unpause(self, run_id: EntityId, principal: Principal) -> UnpauseResult:
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, run_id, principal)
            if run.status is not RunStatus.PAUSED:
                raise InvalidTransitionError(NOT_PAUSED)
            run.unpause(now=self._clock.now())
            await uow.runs.save(run, owner=None)
            await uow.commit()
            position = await queue_position_of(uow, run.id, run.status)
        return UnpauseResult(run=run, queue_position=position)


async def _announce(
    events: RunEventPublisher, run: Run, event: RunEventType, principal: Principal
) -> None:
    """Wake the session streams; a lost event only delays them to their next poll."""
    try:
        await events.publish(
            run.id,
            event,
            {"status": str(run.status), "by": principal.sub},
            timestamp=run.updated_at,
        )
    except Exception:
        extra = {"run_id": str(run.id)}
        logger.warning("run event publication failed", extra=extra, exc_info=True)
