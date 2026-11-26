"""The session SSE of the web front: the ticket and the frames (SSC-03..10).

``IssueStreamTicket`` is the authenticated half: it checks the run belongs to the caller's
tenant and stores a single-use grant. ``SessionStream`` is the half opened by the browser's
``EventSource`` without a JWT: it consumes the ticket, then rebuilds the session view from the
database at every wake-up and sends what changed (``domain/session_stream.py``). The run's
events in Redis only wake it up; without them it polls.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.modules.orchestration.application.ports.inbound.session_stream import StreamTicket
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
)
from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEventReader,
)
from app.modules.orchestration.application.ports.outbound.repositories import ArtifactStore
from app.modules.orchestration.application.ports.outbound.stream_tickets import (
    StreamTicketStore,
    StreamTicketsUnavailableError,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.gate_question import GateQuestion, stored_gate_question
from app.modules.orchestration.domain.human import HumanRequest, gate_kind
from app.modules.orchestration.domain.json_types import JsonValue
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import Run, RunEngineKind, RunStatus
from app.modules.orchestration.domain.session_stream import (
    Frame,
    FrameTracker,
    SessionDetail,
    SessionGate,
    SessionSnapshot,
    StreamGrant,
    TaskOutput,
    build_detail,
    build_snapshot,
    pause_state,
)
from app.modules.orchestration.domain.step import (
    GATE_QUESTION_KEY_PART,
    RunStep,
    StepKind,
    StepStatus,
    phase_idempotency_key,
)
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import (
    NotFoundError,
    ServiceUnavailableError,
    UnauthorizedError,
    ValidationError,
)
from app.shared.domain.ids import EntityId

from ._common import RUNS_READ, load_owned_run

logger = logging.getLogger(__name__)

TICKET_TTL = timedelta(seconds=60)
BLOCK_SECONDS = 5.0
POLL_SECONDS = 2.0

INVALID_TICKET = "ticket inválido ou expirado"
TICKETS_UNAVAILABLE = "stream da sessão indisponível agora"
SESSION_NOT_FOUND = "sessão não encontrada"


@dataclass(frozen=True, slots=True)
class LoadedSession:
    run: Run
    workflow: Workflow
    snapshot: SessionSnapshot
    #: Whether the plan carries the ``__deliverable__`` tail (ST-02); ``None`` when not asked
    #: (a ``loop`` run, or no catalog given). The stream keeps it between wake-ups.
    deliverable_tail: bool | None = None


async def load_session(
    uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
    workflows: WorkflowRepository,
    grant: StreamGrant,
    *,
    workflow: Workflow | None = None,
    results: dict[EntityId, JsonValue] | None = None,
    deliverables: DeliverableCatalog | None = None,
    deliverable_tail: bool | None = None,
    now: datetime | None = None,
) -> LoadedSession | None:
    """The session view of the run of ``grant``; ``None`` when it is not the tenant's (or its
    workflow version vanished). ``workflow``, ``results`` and ``deliverable_tail`` are caches
    the stream keeps between wake-ups: the version a run executes, an artifact's content and
    whether that version has a readout template never change.

    A ``loop`` run reads the result of its TASK steps; a ``graph`` run the ``PHASE`` artifact
    of each closed phase (LG-50) and its ``DELIVERABLE`` artifact (ST-01). The plan of a
    ``graph`` run gets the ``__deliverable__`` tail when the run has a ``DELIVERABLE`` step or,
    asked to ``deliverables``, its squad version has a readout template (ST-02). A ``QUEUED``
    run also reads how many runs of its tenant are ahead (FILA-11)."""
    cache = results if results is not None else {}
    phases: dict[str, PhaseArtifactContent] = {}
    versions: dict[str, int] = {}
    deliverable: DeliverableArtifactContent | None = None
    tasks: list[TaskOutput] = []
    open_request: HumanRequest | None = None
    question: GateQuestion | None = None
    queue_position = 0
    async with uow_factory() as uow:
        run = await uow.runs.get(grant.run_id)
        if run is None or run.tenant_id != grant.tenant_id:
            return None
        if run.status is RunStatus.QUEUED:
            queue_position = (await uow.runs.queue_positions([run.id])).get(run.id, 0)
        steps = await uow.steps.list_for_run(run.id)
        if run.engine is RunEngineKind.GRAPH:
            phases = await _phase_artifacts(uow.artifacts, steps, cache)
            versions = await uow.phase_versions.counts(run.id)
            deliverable = await _deliverable_artifact(uow.artifacts, steps, cache)
            if run.status is RunStatus.WAITING_HUMAN:
                open_request = await uow.human_requests.get_open_for_run(run.id)
                if open_request is not None:
                    question = await _gate_question(uow.artifacts, steps, open_request, cache)
        for step in steps:
            if (
                step.kind is not StepKind.TASK
                or step.status is not StepStatus.SUCCEEDED
                or step.artifact_id is None
                or step.participant_key is None
            ):
                continue
            if step.artifact_id not in cache:
                artifact = await uow.artifacts.get(step.artifact_id)
                cache[step.artifact_id] = (
                    artifact.content.get("result") if artifact is not None else None
                )
            tasks.append(
                TaskOutput(
                    workflow_step_key=step.workflow_step_key,
                    sequence=step.sequence,
                    participant_key=step.participant_key,
                    method_key=step.method_key or "",
                    result=cache[step.artifact_id],
                )
            )
    if workflow is None:
        workflow = await workflows.get_by_id(run.workflow_id, tenant_id=run.tenant_id)
        if workflow is None:
            logger.warning("session_workflow_missing", extra={"run_id": str(run.id)})
            return None
    if run.engine is RunEngineKind.GRAPH:
        deliverable_tail = await _deliverable_tail(run, steps, deliverables, deliverable_tail)
    snapshot = build_snapshot(
        run=run,
        workflow=workflow,
        tasks=tasks,
        phase_artifacts=phases,
        phase_versions=versions,
        deliverable=deliverable,
        deliverable_tail=bool(deliverable_tail),
        gate=_open_gate(open_request, steps, workflow, question),
        queue_position=queue_position,
        # PAU-05: "pausing" vs "paused" reads the lease against the wall clock, as the
        # database does with ``now()`` (``now`` only fixes it in tests).
        pause=pause_state(run, now or datetime.now(UTC)),
    )
    return LoadedSession(
        run=run, workflow=workflow, snapshot=snapshot, deliverable_tail=deliverable_tail
    )


def _open_gate(
    request: HumanRequest | None,
    steps: Sequence[RunStep],
    workflow: Workflow,
    question: GateQuestion | None = None,
) -> SessionGate | None:
    """The gate of a ``graph`` run waiting for the user: the phase of the request's ``PHASE``
    step, the ``kind`` of its ``squad_phase.gate`` (HITL-07) and the question stored for it."""
    if request is None:
        return None
    phase_key = _gate_phase_key(request, steps)
    if phase_key is None:
        return None
    step = next((w for w in workflow.steps if w.key == phase_key), None)
    return SessionGate(
        kind=gate_kind(step.gate if step is not None else None),
        phase_id=phase_key,
        request_id=request.id,
        question=question,
    )


def _gate_phase_key(request: HumanRequest, steps: Sequence[RunStep]) -> str | None:
    """The phase a gate request validates: the key of the ``PHASE`` step it was opened on."""
    return next(
        (
            s.workflow_step_key
            for s in steps
            if s.id == request.step_id and s.kind is StepKind.PHASE
        ),
        None,
    )


async def _gate_question(
    artifacts: ArtifactStore,
    steps: Sequence[RunStep],
    request: HumanRequest,
    cache: dict[EntityId, JsonValue],
) -> GateQuestion | None:
    """The question stored for the gate of ``request`` (the ``gate_question`` step of the
    paused phase), or ``None``: no step (the question switched off), a degraded one, or an
    unreadable artifact. A client that arrives mid-session reads the same question."""
    phase_key = _gate_phase_key(request, steps)
    if phase_key is None:
        return None
    for step in steps:
        if (
            step.kind is not StepKind.ORCHESTRATION
            or step.workflow_step_key != phase_key
            or step.status is not StepStatus.SUCCEEDED
            or step.artifact_id is None
            or step.idempotency_key != _question_key(step.run_id, phase_key)
        ):
            continue
        if step.artifact_id not in cache:
            artifact = await artifacts.get(step.artifact_id)
            cache[step.artifact_id] = artifact.content if artifact is not None else None
        return stored_gate_question(cache[step.artifact_id])
    return None


def _question_key(run_id: EntityId, phase_key: str) -> str:
    return phase_idempotency_key(
        run_id, phase_key=phase_key, kind=StepKind.ORCHESTRATION, parts=(GATE_QUESTION_KEY_PART,)
    )


async def _deliverable_artifact(
    artifacts: ArtifactStore, steps: list[RunStep], cache: dict[EntityId, JsonValue]
) -> DeliverableArtifactContent | None:
    """The ``DELIVERABLE`` artifact of a ``graph`` run once its step ``SUCCEEDED`` (ST-01).
    An unreadable one is logged and ignored, like a ``PHASE`` artifact: the run then ends with
    the markdown readout instead of breaking the stream."""
    for step in steps:
        if (
            step.kind is not StepKind.DELIVERABLE
            or step.status is not StepStatus.SUCCEEDED
            or step.artifact_id is None
        ):
            continue
        if step.artifact_id not in cache:
            artifact = await artifacts.get(step.artifact_id)
            cache[step.artifact_id] = artifact.content if artifact is not None else None
        content = cache[step.artifact_id]
        if not isinstance(content, dict):
            return None
        try:
            return DeliverableArtifactContent.from_json(content)
        except ValidationError:
            logger.warning("session_deliverable_artifact_invalid", extra={"step_id": str(step.id)})
            return None
    return None


async def _deliverable_tail(
    run: Run,
    steps: list[RunStep],
    deliverables: DeliverableCatalog | None,
    known: bool | None,
) -> bool | None:
    """Whether the plan shows the ``__deliverable__`` tail (ST-02, legacy ``_montar_plano``:
    only when the recipe has a readout template). A ``DELIVERABLE`` step settles it; otherwise
    the readout bundle of the squad version (an unusable template counts as none, as the
    deliverable service does). ``None`` when it cannot be told (no catalog given)."""
    if any(step.kind is StepKind.DELIVERABLE for step in steps):
        return True
    if known is not None or deliverables is None:
        return known
    try:
        bundle = await deliverables.load(run.workflow_id, tenant_id=run.tenant_id)
    except ValidationError:
        logger.warning("session_readout_bundle_unusable", extra={"run_id": str(run.id)})
        return False
    return bundle is not None


async def _phase_artifacts(
    artifacts: ArtifactStore, steps: list[RunStep], cache: dict[EntityId, JsonValue]
) -> dict[str, PhaseArtifactContent]:
    """The ``PHASE`` artifact of every closed phase of a ``graph`` run, by phase key (the
    last one in ``sequence`` order wins). An unreadable artifact is logged and left out: the
    phase then shows empty and degraded instead of breaking the stream."""
    phases: dict[str, PhaseArtifactContent] = {}
    for step in sorted(steps, key=lambda s: s.sequence):
        if (
            step.kind is not StepKind.PHASE
            or step.status is not StepStatus.SUCCEEDED
            or step.artifact_id is None
        ):
            continue
        if step.artifact_id not in cache:
            artifact = await artifacts.get(step.artifact_id)
            cache[step.artifact_id] = artifact.content if artifact is not None else None
        content = cache[step.artifact_id]
        if not isinstance(content, dict):
            continue
        try:
            phases[step.workflow_step_key] = PhaseArtifactContent.from_json(content)
        except ValidationError:
            logger.warning("session_phase_artifact_invalid", extra={"step_id": str(step.id)})
    return phases


class GetSessionDetailUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
        deliverables: DeliverableCatalog | None = None,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows
        self._deliverables = deliverables

    async def execute(self, run_id: EntityId, principal: Principal) -> SessionDetail:
        principal.require_scope(RUNS_READ)
        grant = StreamGrant(run_id=run_id, tenant_id=principal.tenant_id)
        loaded = await load_session(
            self._uow_factory, self._workflows, grant, deliverables=self._deliverables
        )
        if loaded is None:
            raise NotFoundError(SESSION_NOT_FOUND)
        return build_detail(run=loaded.run, workflow=loaded.workflow, snapshot=loaded.snapshot)


class IssueStreamTicketUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        tickets: StreamTicketStore,
        ttl: timedelta = TICKET_TTL,
    ) -> None:
        self._uow_factory = uow_factory
        self._tickets = tickets
        self._ttl = ttl

    async def execute(self, run_id: EntityId, principal: Principal) -> StreamTicket:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
        grant = StreamGrant(run_id=run.id, tenant_id=run.tenant_id)
        try:
            ticket = await self._tickets.issue(grant, ttl=self._ttl)
        except StreamTicketsUnavailableError:
            raise ServiceUnavailableError(TICKETS_UNAVAILABLE) from None
        return StreamTicket(ticket=ticket, expires_in=int(self._ttl.total_seconds()))


class SessionStreamUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
        events: RunEventReader,
        tickets: StreamTicketStore,
        deliverables: DeliverableCatalog | None = None,
        block_seconds: float = BLOCK_SECONDS,
        poll_seconds: float = POLL_SECONDS,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows
        self._deliverables = deliverables
        self._events = events
        self._tickets = tickets
        self._block_seconds = block_seconds
        self._poll_seconds = poll_seconds

    async def redeem(self, run_id: EntityId, ticket: str) -> StreamGrant:
        if not ticket:
            raise UnauthorizedError(INVALID_TICKET)
        try:
            grant = await self._tickets.redeem(ticket)
        except StreamTicketsUnavailableError:
            raise ServiceUnavailableError(TICKETS_UNAVAILABLE) from None
        if grant is None or grant.run_id != run_id:
            raise UnauthorizedError(INVALID_TICKET)
        return grant

    async def frames(self, grant: StreamGrant) -> AsyncIterator[Frame]:
        tracker = FrameTracker()
        results: dict[EntityId, JsonValue] = {}
        workflow: Workflow | None = None
        tail: bool | None = None
        after: str | None = None
        while True:
            loaded = await load_session(
                self._uow_factory,
                self._workflows,
                grant,
                workflow=workflow,
                results=results,
                deliverables=self._deliverables,
                deliverable_tail=tail,
            )
            if loaded is None:
                yield Frame("ended", {"status": "error", "error": SESSION_NOT_FOUND})
                return
            workflow = loaded.workflow
            tail = loaded.deliverable_tail
            for frame in tracker.frames(loaded.snapshot):
                yield frame
            if tracker.finished:
                return
            after = await self._wait(grant.run_id, after)

    async def _wait(self, run_id: EntityId, after: str | None) -> str | None:
        """Block until the run publishes something (or the timeout); poll when degraded."""
        try:
            events = await self._events.read(
                run_id, after_id=after, block_seconds=self._block_seconds
            )
        except EventStreamUnavailableError:
            await asyncio.sleep(self._poll_seconds)
            return after
        return events[-1].id if events else after
