"""Canvas session actions (RT-02..RT-05): the source chip's slice, rename, delete and rerun.

Ports of the legacy routes the web front calls:

- knowledge: ``GET /squad/v2/knowledge/{dossie}/{arquivo}`` (``v2/routes/knowledge.py``) — the
  whole slice the tenant sees, cleaned like the material a lens reads, with its ``# Title``;
- rename: ``PATCH /squad/sessions/{id}`` (``routes/sessions.py:424``) — rewrites the challenge
  the session shows, in any status;
- delete: ``DELETE /squad/sessions/{id}`` (``routes/sessions.py:468``, ``store.delete_session``)
  — no status rule in the legacy: any session of the tenant goes, with everything under it;
- rerun: ``POST /squad/v2/sessions/{id}/rerun`` (``v2/routes/sessions.py:458``) — only
  ``error`` sessions (else 409; a cancelled one is final, CAN-02), the SAME run goes back to
  the queue and the engine resumes from what already succeeded;
- approve: ``POST /squad/sessions/{id}/approve`` (v1 ``routes/sessions.py:338``) — only a
  session waiting at a phase gate (else 409); the answer is stored on the gate and the run goes
  back to the queue, resuming at the next phase (HITL-09, HITL-10).
"""

import logging

from app.modules.orchestration.application.ports.inbound.session_actions import (
    ApproveGateCommand,
    KnowledgeSlice,
    RerunResult,
)
from app.modules.orchestration.application.ports.outbound.messaging import WorkNotifier
from app.modules.orchestration.application.ports.outbound.session_catalog import SessionMaterial
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.human import compose_gate_answer
from app.modules.orchestration.domain.run import (
    ACTIVE_STATUSES,
    RERUNNABLE_STATUSES,
    Run,
    RunEngineKind,
    RunStatus,
)
from app.modules.orchestration.domain.session_material import reader_slice_ref, slice_title
from app.modules.orchestration.domain.session_summary import SessionStatus, legacy_status
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock
from app.shared.domain.errors import (
    ConcurrentModificationError,
    InvalidTransitionError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId

from ._common import (
    RUNS_READ,
    RUNS_WRITE,
    load_owned_session,
    notify_quietly,
    queue_position_of,
)

logger = logging.getLogger(__name__)

NOT_RERUNNABLE = "sessão não está com erro"
CANCELLED_IS_FINAL = "sessão cancelada não pode ser retomada"
NOT_AWAITING = "sessão não está aguardando confirmação"
EMPTY_CHALLENGE = "challenge vazio"
MAX_ATTEMPTS = 3
"""A running run is written by the engine after every step; a rename that lands between our
read and our save re-reads and tries again instead of answering 409."""


class GetKnowledgeSliceUseCase:
    def __init__(self, *, material: SessionMaterial) -> None:
        self._material = material

    async def execute(
        self, dossier_slug: str, filename: str, principal: Principal
    ) -> KnowledgeSlice:
        principal.require_scope(RUNS_READ)
        missing = NotFoundError(f"slice '{dossier_slug}/{filename}' não encontrada")
        ref = reader_slice_ref(dossier_slug, filename)
        if ref is None:
            # A refused segment is a 404, not a 400: "missing" and "not allowed" must look
            # the same to the caller (legacy).
            raise missing
        body = await self._material.open_slice(ref, tenant_id=principal.tenant_id)
        if body is None:
            raise missing
        return KnowledgeSlice(
            ref=ref, dossie=dossier_slug, arquivo=filename, titulo=slice_title(body), markdown=body
        )


class RenameSessionUseCase:
    def __init__(
        self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork], clock: Clock
    ) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    async def execute(self, run_id: EntityId, challenge: str, principal: Principal) -> str:
        principal.require_scope(RUNS_WRITE)
        value = challenge.strip()
        if not value:
            raise ValidationError(EMPTY_CHALLENGE)
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                async with self._uow_factory() as uow:
                    run = await load_owned_session(uow, run_id, principal)
                    run.rename_challenge(value, now=self._clock.now())
                    await uow.runs.save(run, owner=None)
                    await uow.commit()
                return value
            except ConcurrentModificationError:
                if attempt == MAX_ATTEMPTS:
                    raise
                logger.info(
                    "rename raced with a concurrent write, retrying",
                    extra={"run_id": str(run_id), "attempt": attempt},
                )
        raise AssertionError("unreachable")


class DeleteSessionUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        notifier: WorkNotifier,
    ) -> None:
        self._uow_factory = uow_factory
        self._notifier = notifier

    async def execute(self, run_id: EntityId, principal: Principal) -> None:
        """Any status, as the legacy. A worker still executing the run finds it gone at its
        next write and stops (every engine write re-reads the run first).

        FILA-03: deleting an active run frees its tenant's slot at once, so the workers are
        woken now instead of when that worker notices (possibly a whole model call later)."""
        principal.require_scope(RUNS_WRITE)
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, run_id, principal)
            await uow.runs.delete(run.id)
            await uow.commit()
        if run.status in ACTIVE_STATUSES:
            await notify_quietly(self._notifier, run.id)
        logger.info("session_deleted", extra={"run_id": str(run_id), "status": str(run.status)})


class RerunSessionUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        notifier: WorkNotifier,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._notifier = notifier
        self._clock = clock

    async def execute(self, run_id: EntityId, principal: Principal) -> RerunResult:
        principal.require_scope(RUNS_WRITE)
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, run_id, principal)
            if run.status is RunStatus.CANCELLED:
                raise InvalidTransitionError(CANCELLED_IS_FINAL)  # CAN-02
            if run.status not in RERUNNABLE_STATUSES:
                raise InvalidTransitionError(NOT_RERUNNABLE)
            steps = await uow.steps.list_for_run(run.id)
            if run.engine is RunEngineKind.GRAPH:
                await _reopen_cut_steps(uow, steps)
            resumed = _resumed_phases(run, steps)
            run.requeue_for_rerun(now=self._clock.now())
            await uow.runs.save(run, owner=None)
            await uow.commit()
            # FILA-10/11: the tenant may have another run in progress or ahead.
            position = await queue_position_of(uow, run.id, run.status)
        await notify_quietly(self._notifier, run.id)
        logger.info("session_rerun", extra={"run_id": str(run.id), "resumed_from_phases": resumed})
        return RerunResult(
            run_id=run.id,
            status=legacy_status(run.status, position),
            resumed_from_phases=resumed,
            queue_position=position,
        )


class ApproveSessionGateUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        notifier: WorkNotifier,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._notifier = notifier
        self._clock = clock

    async def execute(self, command: ApproveGateCommand, principal: Principal) -> SessionStatus:
        """A second approval racing this one loses on the run version (409), so the run is
        never requeued twice (HITL-10)."""
        principal.require_scope(RUNS_WRITE)
        async with self._uow_factory() as uow:
            run = await load_owned_session(uow, command.run_id, principal)
            request = await uow.human_requests.get_open_for_run(run.id)
            if run.status is not RunStatus.WAITING_HUMAN or request is None:
                raise InvalidTransitionError(NOT_AWAITING)
            now = self._clock.now()
            answer = compose_gate_answer(adjustment=command.adjustment, winner=command.winner)
            request.answer_with(answer, answered_by=principal.sub, now=now)
            run.resume_after_human(now=now)
            await uow.human_requests.save(request)
            # A concurrent approval bumped the version: ConcurrentModificationError → 409.
            await uow.runs.save(run, owner=None)
            await uow.commit()
        await notify_quietly(self._notifier, run.id)
        logger.info("session_gate_approved", extra={"run_id": str(run.id)})
        return SessionStatus.RUNNING


# SPEC_DEVIATION (design "Rerun": "keep steps"): the steps are kept, but the ones the stop
# closed as FAILED are reopened; without it the graph engine would read them back as finished
# and degrade them ("attempts exhausted") instead of executing them again.
async def _reopen_cut_steps(uow: OrchestrationUnitOfWork, steps: list[RunStep]) -> None:
    """``graph`` runs: the steps the failure or the cancellation closed as ``FAILED`` (the
    lens, turn or phase in flight) go back to ``RUNNING``, so the engine executes them again
    (``retry``) instead of reading them back as finished and degrading them. Only steps of
    phases not closed yet: a closed phase is never executed again. Steps that succeeded —
    lenses already answered, closed phases — are kept and never called again.

    ``loop`` runs need nothing: their engine follows a ``FAILED`` step with a new
    orchestrator turn."""
    closed = _closed_phase_keys(steps)
    for step in steps:
        if step.status is StepStatus.FAILED and step.workflow_step_key not in closed:
            step.reopen_for_rerun()
            await uow.steps.save(step)


def _closed_phase_keys(steps: list[RunStep]) -> set[str]:
    return {
        step.workflow_step_key
        for step in steps
        if step.kind is StepKind.PHASE and step.status is StepStatus.SUCCEEDED
    }


# SPEC_DEVIATION (RT-05): ``resumed_from_phases`` is a COUNT, as the legacy route answers
# (``len(feitas)``) and the front types it (``number``), not the list of phase keys.
def _resumed_phases(run: Run, steps: list[RunStep]) -> int:
    """Phases already done that the rerun does not execute again (legacy: the count of the
    session's phase artifacts): the closed ``PHASE`` steps of a ``graph`` run, the workflow
    steps the ``loop`` run moved past."""
    if run.engine is RunEngineKind.GRAPH:
        return len(_closed_phase_keys(steps))
    return run.current_step_index
