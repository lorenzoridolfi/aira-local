"""``ChooseContext``: the user's option on the card of new context (CTX-08..15, AD-16..AD-18).

- **Só dali em diante** (``adiante``, CTX-08, AD-17): the context is accepted from the first
  plan phase with no step at the instant of the choice (``len(phases)`` = only the
  deliverable). The run is saved in the same transaction (``version + 1``): when the engine
  begins a phase in between, one of the two loses on ``version`` and the use case re-reads
  and recomputes, so no advisory lock is needed (achado 6).
- **Refazer** (``refazer``, CTX-09/11, AD-18) from the 1-based ``desde_fase`` K: the context is
  accepted from K and the run asked to rewind (:meth:`Run.request_rewind`): ``RUNNING`` →
  ``REWINDING`` keeping the lease, so the worker stops at its next safe point and the next claim
  removes the phases from K on; a ``PAUSED`` run stays paused with K recorded. The stream is
  woken with ``RUN_REWIND_REQUESTED``.

The chat confirms in the history (CTX-12). 404 for a session of another tenant or a context of
another run (CTX-15); 409 when the session is not in course any more (end, gate) or the card
was already chosen or expired (CTX-14/15); 422 when ``desde_fase`` is missing, out of the plan
or names a phase with no step yet. Retries 3 times on a concurrent write, then 409.
"""

import logging

from app.modules.orchestration.application.ports.inbound.session_actions import (
    ContextChoiceCommand,
    ContextChoiceResult,
)
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.messaging import (
    RunEventPublisher,
    RunEventType,
    WorkNotifier,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.chat import (
    MOMENT_CHANGED_ANSWER,
    ChatIntent,
    ChatMessage,
    ChatRole,
    accepted_ahead_answer,
    accepted_redo_answer,
)
from app.modules.orchestration.domain.run import RunEngineKind, RunStatus
from app.modules.orchestration.domain.run_context import ContextChoice
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock
from app.shared.domain.errors import (
    ConflictError,
    InvalidTransitionError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId

from ._common import RUNS_WRITE, load_owned_session, notify_quietly
from ._context_card import accepted_effect, ahead_since, plan_phases, wire_phase

logger = logging.getLogger(__name__)

CONTEXT_NOT_FOUND = "contexto não encontrado"
CONTEXT_ALREADY_CHOSEN = "este contexto já foi escolhido ou expirou"
FROM_PHASE_REQUIRED = "desde_fase é obrigatório para refazer"
FROM_PHASE_OUT_OF_PLAN = "desde_fase fora do plano da sessão"
FROM_PHASE_NOT_STARTED = "desde_fase aponta uma fase que ainda não começou"
MAX_ATTEMPTS = 3
"""The engine writes the run after every step; a write that lands between our read and our save
makes us re-read and recompute instead of answering 409 (AD-17)."""

_IN_COURSE = frozenset({RunStatus.QUEUED, RunStatus.RUNNING, RunStatus.PAUSED, RunStatus.REWINDING})
"""Where a choice still applies (CTX-14): not ended, not at the gate."""


class ChooseContextUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
        events: RunEventPublisher,
        notifier: WorkNotifier,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows
        self._events = events
        self._notifier = notifier
        self._clock = clock

    async def execute(
        self, run_id: EntityId, command: ContextChoiceCommand, principal: Principal
    ) -> ContextChoiceResult:
        principal.require_scope(RUNS_WRITE)
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                result = await self._choose(run_id, command, principal)
            except ConflictError as exc:
                # A state conflict is the answer (409); a lost race on ``version`` (or on the
                # chat's ``ordinal``) is retried.
                if isinstance(exc, InvalidTransitionError) or attempt == MAX_ATTEMPTS:
                    raise
                logger.info(
                    "context choice raced with a concurrent write, retrying",
                    extra={"run_id": str(run_id), "attempt": attempt},
                )
                continue
            logger.info(
                "session_context_chosen",
                extra={
                    "run_id": str(run_id),
                    "context_id": str(command.context_id),
                    "choice": command.choice.value,
                    "from_phase": result.from_phase,
                    "status": str(result.run.status),
                },
            )
            if command.choice is ContextChoice.REDO:
                if result.run.status is RunStatus.QUEUED:
                    await notify_quietly(self._notifier, result.run.id)
                await self._announce(result, principal)
            return result
        raise AssertionError("unreachable")

    async def _choose(
        self, run_id: EntityId, command: ContextChoiceCommand, principal: Principal
    ) -> ContextChoiceResult:
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, run_id, principal)
            context = await uow.contexts.get_for_run(run.id, command.context_id)
            if context is None:
                raise NotFoundError(CONTEXT_NOT_FOUND)
            if run.engine is not RunEngineKind.GRAPH or run.status not in _IN_COURSE:
                raise InvalidTransitionError(MOMENT_CHANGED_ANSWER)
            if not context.is_open:
                raise InvalidTransitionError(CONTEXT_ALREADY_CHOSEN)
            workflow = await self._workflows.get_by_id(run.workflow_id, tenant_id=run.tenant_id)
            if workflow is None:
                raise NotFoundError(CONTEXT_NOT_FOUND)
            phases = plan_phases(workflow)
            keys = [phase.key for phase in phases]
            steps = await uow.steps.list_for_run(run.id)
            now = self._clock.now()
            if command.choice is ContextChoice.AHEAD:
                since = ahead_since(run, keys, steps)
                context.accept_ahead(since, by=principal.sub, now=now)
                number = wire_phase(since, len(phases))
                name = phases[number - 1].name if number is not None else None
                message = accepted_ahead_answer(number, name)
                shown = since
            else:
                since = _redo_from(command.from_phase, keys, {s.workflow_step_key for s in steps})
                run.request_rewind(since, now=now)
                context.accept_redo(since, by=principal.sub, now=now)
                # An earlier rewind still pending wins (AD-18): the session redoes from there.
                shown = run.rewind_from_phase if run.rewind_from_phase is not None else since
                message = accepted_redo_answer(shown + 1, phases[shown].name)
            # Saved even when unchanged (``adiante``): ``version + 1`` fences the engine's
            # ``begin`` of a phase in between (AD-17).
            await uow.runs.save(run, owner=None)
            await uow.contexts.save(context)
            await uow.chats.append(
                run.id,
                (
                    ChatMessage(
                        ChatRole.ASSISTANT,
                        message,
                        intent=ChatIntent.CONTEXTO_NOVO,
                        effect=accepted_effect(context, phases, command.choice),
                    ),
                ),
            )
            await uow.commit()
        number = wire_phase(shown, len(phases))
        return ContextChoiceResult(
            run=run,
            choice=command.choice,
            from_phase=number,
            phase_key=keys[number - 1] if number is not None else None,
            message=message,
        )

    async def _announce(self, result: ContextChoiceResult, principal: Principal) -> None:
        """Wake the session streams (the ``rewind`` frame, AD-21); a lost event only delays
        them to their next poll, whose mask already shows the phases pending."""
        run = result.run
        try:
            await self._events.publish(
                run.id,
                RunEventType.RUN_REWIND_REQUESTED,
                {
                    "status": str(run.status),
                    "desde_fase": result.from_phase,
                    "fase": result.phase_key,
                    "by": principal.sub,
                },
                timestamp=run.updated_at,
            )
        except Exception:
            logger.warning(
                "run event publication failed", extra={"run_id": str(run.id)}, exc_info=True
            )


def _redo_from(from_phase: int | None, keys: list[str], started: set[str]) -> int:
    """0-based phase of the 1-based ``desde_fase`` of a redo (422 when missing, out of the
    plan or on a phase with no step yet)."""
    if from_phase is None:
        raise ValidationError(FROM_PHASE_REQUIRED)
    index = from_phase - 1
    if not 0 <= index < len(keys):
        raise ValidationError(FROM_PHASE_OUT_OF_PLAN)
    if keys[index] not in started:
        raise ValidationError(FROM_PHASE_NOT_STARTED)
    return index
