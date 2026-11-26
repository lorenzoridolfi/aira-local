"""Session stream: a run as the web front's live session view reads it (SSC-06..09).

The front's ``streamSquadSession`` (``apps/web/.../squad-engine.ts``) was born on the legacy
engine, whose SSE sends four frames:

* ``plan``     — the script: one entry per phase, with its status when the plan was sent;
* ``progress`` — a phase started (``running``) or finished (``done``);
* ``phase``    — the text of a finished phase and who contributed to it;
* ``ended``    — the run is over: status plus the readout (or the error).

PAU-05/11 (spec ``api-ai-squad-v4-pausar-sessao``) adds ``pause``: ``{status: "pausing"}`` once
the user paused and the worker has not stopped yet, ``{status: "paused"}`` once it did, and
``{status: "running"}`` once when the session is resumed. The plan keeps the current phase
``running`` (it did not finish) and the stream stays open, as at a gate.

CTX-09/12 (AD-21) adds ``rewind``: ``{desde_fase, fase}`` (1-based phase and its key) once per
request to redo the session from a phase K. While the rewind is pending on a run not over, the
phases from K on and the ``__deliverable__`` tail read as ``pending`` (closed ones are hidden),
so the view is the same before and after the worker removes their steps. A ``REWINDING`` run
reads as ``running``; one cancelled while ``REWINDING`` shows what exists, unmasked.

FILA-12/13 adds ``queue``: a run waiting behind others of its tenant gets ``{status: "queued",
position}`` instead of the plan, again whenever the position changes, and ``{status:
"running", position: 0}`` once when it leaves the queue (then the frames above). A client that
does not listen to it keeps the legacy behaviour.

The v4 answers the same frames from its own state. A phase is a WORKFLOW STEP (decision D-1 of
spec ``api-ai-squad-v4-session-stream-cancel``): its text is the result of every succeeded task
of that step, in ``sequence`` order, and it is closed once the run moved past it (or completed).

Everything is derived from a :class:`SessionSnapshot` of the stored run, never from the event
that woke the stream, so a late subscriber and a live one see the same thing.

A run of the ``graph`` engine (LG-50, LG-51) closes each phase with a ``PHASE`` artifact
(:class:`~.phase_artifact.PhaseArtifactContent`): its ``phase`` frame is that artifact, with the
degradation fields of the legacy v2 ``PhaseArtifact`` (``contributors_ok``,
``contributors_total``, ``phase_ok``), and its readout is the text of the synthesis phase in
``markdown``. Runs of the ``loop`` engine keep the TASK-based view above.

Wave 2 (ST-01, ST-02, E-8): a ``graph`` run whose squad has a readout template gets the
synthetic tail phase ``__deliverable__`` ("Entregável") in its plan — ``running`` while the
deliverable is built (the run sits ``RUNNING`` past its last phase), ``done`` once the run
completed — and, when its ``DELIVERABLE`` artifact rendered, ends with the ``html`` readout plus
``degraded``/``panel_ok``/``panel_total``/``data`` (the legacy v2 ``ended``). Without a template,
or with a render failure, it keeps the markdown readout. The tail never becomes a ``phase``
frame nor an entry of the detail's ``artifacts``.
:class:`FrameTracker` turns successive snapshots into the frames not sent yet.

⚠ Frames never carry the provider, the model, tokens, cost, the tenant nor the raw input: the
stream is opened by a ticket, without a JWT.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum

from app.shared.domain.ids import EntityId

from .deliverable_artifact import DeliverableArtifactContent
from .gate_question import GateQuestion
from .json_types import JsonObject, JsonValue
from .phase_artifact import PhaseArtifactContent
from .run import Run, RunEngineKind, RunStatus
from .session_plan import PRIMITIVE_SYNTHESIS
from .session_summary import (
    CHALLENGE_CONTEXT_KEY,
    SessionStatus,
    challenge_from_input,
    legacy_status,
)
from .step import DELIVERABLE_PHASE_KEY
from .workflow import Workflow

#: ``readout_format`` of a readout made of the phases in order (the legacy fallback when the
#: recipe has no template). The v4 builds no other deliverable.
ARTIFACTS_FORMAT = "artefatos"
#: ``readout_format`` of every ``graph`` run: the legacy v2 default (``SessionResult``).
MARKDOWN_FORMAT = "markdown"
#: ``readout_format`` of a ``graph`` run whose template deliverable rendered (E-8).
HTML_FORMAT = "html"
#: Name of the synthetic tail phase of the plan (legacy v2 ``_montar_plano``, ST-02).
DELIVERABLE_PHASE_NAME = "Entregável"


@dataclass(frozen=True, slots=True)
class StreamGrant:
    """What a redeemed stream ticket allows: reading the run ``run_id`` of ``tenant_id``."""

    run_id: EntityId
    tenant_id: str


class PhaseStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"


@dataclass(frozen=True, slots=True)
class TaskOutput:
    """The result of one succeeded participant task of the run."""

    workflow_step_key: str
    sequence: int
    participant_key: str
    method_key: str
    result: JsonValue


@dataclass(frozen=True, slots=True)
class PlanPhase:
    phase_id: str
    name: str
    #: 1-based position in the plan.
    index: int
    status: PhaseStatus


@dataclass(frozen=True, slots=True)
class PhaseHealth:
    """Degradation of a ``graph`` phase: who answered of who was expected, and whether the
    orchestration call of the phase succeeded (legacy v2 ``PhaseArtifact``)."""

    contributors_ok: int
    contributors_total: int
    phase_ok: bool


@dataclass(frozen=True, slots=True)
class SessionPhase:
    phase_id: str
    name: str
    primitive: str
    text: str
    contributors: tuple[str, ...]
    #: Only on ``graph`` runs; ``loop`` phases have no degradation tracking.
    health: PhaseHealth | None = None
    #: ``graph`` runs: the methods each lens used in the phase, per contributor (MET-17).
    used_methods: tuple[tuple[str, tuple[str, ...]], ...] = ()
    #: ``graph`` runs: the document version of the phase, 1 + the superseded versions kept
    #: when the user redid it (VER-02).
    version: int = 1


@dataclass(frozen=True, slots=True)
class SessionEnded:
    status: SessionStatus
    readout: str | None = None
    error: str | None = None
    readout_format: str = ARTIFACTS_FORMAT
    #: The rendered template deliverable of a ``graph`` run (``readout`` is its html).
    deliverable: DeliverableArtifactContent | None = None


@dataclass(frozen=True, slots=True)
class SessionGate:
    """The open session gate: the phase that paused and the ``kind`` the canvas renders
    (``framing``, ``winner`` or ``review``, HITL-07). ``request_id`` tells two gates apart.
    ``question`` is what the orchestrator asks the user about the phase, with 2 to 4 options
    (``None`` when the generation is off or degraded: the card only approves or adjusts)."""

    kind: str
    phase_id: str
    request_id: EntityId
    question: GateQuestion | None = None

    def to_json(self) -> JsonObject:
        data: JsonObject = {"kind": self.kind, "phase_id": self.phase_id}
        if self.question is not None:
            data["question"] = self.question.to_json()
        return data


class PauseState(StrEnum):
    """Where a ``PAUSED`` run is (AD-2): the worker still holds the lease, or it let go."""

    PAUSING = "pausing"
    PAUSED = "paused"


def pause_state(run: Run, now: datetime) -> PauseState | None:
    """The pause of ``run`` at ``now``; ``None`` when it is not ``PAUSED``."""
    if run.status is not RunStatus.PAUSED:
        return None
    return PauseState.PAUSING if run.is_pausing(now) else PauseState.PAUSED


@dataclass(frozen=True, slots=True)
class SessionSnapshot:
    session_id: str
    plan: tuple[PlanPhase, ...]
    #: Phases already closed, in plan order.
    closed: tuple[SessionPhase, ...]
    ended: SessionEnded | None
    #: The gate the run waits on (a ``graph`` run ``WAITING_HUMAN``, HITL-06).
    gate: SessionGate | None = None
    #: Runs of the tenant ahead of this ``QUEUED`` run (FILA-11); 0 out of the queue.
    queue_position: int = 0
    #: The user's pause (PAU-05), ``None`` when the run is not ``PAUSED``.
    pause: PauseState | None = None
    #: The pending rewind (0-based phase K, AD-21) of a run not over, else ``None``: the plan
    #: already shows the phases from K on as ``pending``.
    rewind_from: int | None = None


@dataclass(frozen=True, slots=True)
class Frame:
    """One SSE message: ``event`` is the frame name the front listens to."""

    event: str
    data: JsonObject


def build_snapshot(
    *,
    run: Run,
    workflow: Workflow,
    tasks: Sequence[TaskOutput],
    phase_artifacts: Mapping[str, PhaseArtifactContent] | None = None,
    phase_versions: Mapping[str, int] | None = None,
    deliverable: DeliverableArtifactContent | None = None,
    deliverable_tail: bool = False,
    gate: SessionGate | None = None,
    queue_position: int = 0,
    pause: PauseState | None = None,
) -> SessionSnapshot:
    """The session view of ``run`` executing ``workflow``.

    A ``loop`` run builds its phases from the succeeded ``tasks``; a ``graph`` run from
    ``phase_artifacts`` (the ``PHASE`` artifact of each closed phase, by phase key), with the
    ``__deliverable__`` tail in the plan when ``deliverable_tail`` (the squad has a readout
    template, ST-02) and the ``html`` readout when ``deliverable`` rendered (ST-01). Both are
    ignored on ``loop`` runs. ``phase_versions`` counts the superseded versions of each redone
    phase (VER-02). ``gate`` is the open gate of a ``graph`` run waiting for the
    user: the next phase stays ``pending`` until the approval (HITL-15). ``queue_position`` is
    how many runs of the tenant are ahead of a ``QUEUED`` run (FILA-11); ``pause`` the
    :func:`pause_state` of the run (PAU-05).
    """
    graph = run.engine is RunEngineKind.GRAPH
    rewind = pending_rewind(run)
    plan = tuple(
        PlanPhase(
            phase_id=step.key,
            name=_phase_name(step.name, step.key),
            index=position + 1,
            status=_phase_status(run, position, gated=graph, rewind=rewind),
        )
        for position, step in enumerate(workflow.steps)
    )
    done = [entry for entry in plan if entry.status is PhaseStatus.DONE]
    if graph:
        artifacts = phase_artifacts or {}
        superseded = phase_versions or {}
        closed = tuple(
            _graph_phase(
                entry,
                artifacts.get(entry.phase_id),
                version=superseded.get(entry.phase_id, 0) + 1,
            )
            for entry in done
        )
        if deliverable_tail:
            plan = (*plan, _deliverable_entry(run, len(plan), rewind))
        return SessionSnapshot(
            session_id=str(run.id),
            plan=plan,
            closed=closed,
            ended=_graph_ended(run, closed, deliverable),
            gate=gate if run.status is RunStatus.WAITING_HUMAN else None,
            queue_position=queue_position,
            pause=pause if run.status is RunStatus.PAUSED else None,
            rewind_from=rewind,
        )
    by_step: dict[str, list[TaskOutput]] = {}
    for task in sorted(tasks, key=lambda t: t.sequence):
        by_step.setdefault(task.workflow_step_key, []).append(task)
    closed = tuple(_phase(entry, by_step.get(entry.phase_id, [])) for entry in done)
    return SessionSnapshot(
        session_id=str(run.id),
        plan=plan,
        closed=closed,
        ended=_ended(run, closed),
        queue_position=queue_position,
        pause=pause if run.status is RunStatus.PAUSED else None,
        rewind_from=rewind,
    )


def pending_rewind(run: Run) -> int | None:
    """The phase (0-based) a rewind is pending from (AD-21), ``None`` when there is none or the
    run is over: a run cancelled while ``REWINDING`` shows what exists."""
    return None if run.is_terminal else run.rewind_from_phase


@dataclass(frozen=True, slots=True)
class SessionDetail:
    """One session as the canvas opens it (``GET /squad/v1/session/{id}``): the same phases
    and readout the stream sends, plus who ran and what was asked."""

    session_id: str
    squad: str
    squad_slug: str
    challenge: str
    status: SessionStatus
    error: str | None
    phases: tuple[SessionPhase, ...]
    readout: str
    readout_format: str | None
    #: The rendered template deliverable of a done ``graph`` run (ST-01), else ``None``.
    deliverable: DeliverableArtifactContent | None = None
    #: The gate the session waits on (``status`` ``awaiting``, HITL-08), else ``None``.
    paused_gate: SessionGate | None = None
    #: The deliverable layout the squad's author chose (v4_0013), else ``None``.
    deliverable_layout: Mapping[str, object] | None = None
    # SPEC_DEVIATION: design.md types it ``int | None``; its HTTP contract says "0 out of the
    # queue", which is what this is (no ``None`` state to tell apart).
    #: Runs of the tenant ahead (``status`` ``queued``, FILA-11), else 0.
    queue_position: int = 0
    #: The attachments' context the engine reads with the challenge, the fixed copy written at
    #: start (SDC-01, A-2 of ``home-anexos-resumo-no-desafio``), else ``None``.
    challenge_context: str | None = None
    #: ``status`` ``paused`` while the worker has not stopped yet (PAU-15, AD-7).
    pausing: bool = False


def build_detail(*, run: Run, workflow: Workflow, snapshot: SessionSnapshot) -> SessionDetail:
    """The detail of ``run``: closed phases, the readout once done, the error once failed."""
    ended = snapshot.ended
    readout = ended.readout if ended is not None and ended.readout is not None else ""
    return SessionDetail(
        session_id=snapshot.session_id,
        squad=workflow.name,
        squad_slug=run.workflow_key,
        challenge=challenge_from_input(run.input),
        status=legacy_status(run.status, snapshot.queue_position),
        error=ended.error if ended is not None else None,
        phases=snapshot.closed,
        readout=readout,
        readout_format=ended.readout_format if ended is not None and readout else None,
        deliverable=ended.deliverable if ended is not None else None,
        paused_gate=snapshot.gate,
        deliverable_layout=workflow.deliverable_layout,
        queue_position=snapshot.queue_position,
        challenge_context=_challenge_context(run.input),
        pausing=snapshot.pause is PauseState.PAUSING,
    )


def _challenge_context(run_input: Mapping[str, JsonValue]) -> str | None:
    context = run_input.get(CHALLENGE_CONTEXT_KEY)
    if isinstance(context, str) and context.strip():
        return context.strip()
    return None


def deliverable_data(deliverable: DeliverableArtifactContent) -> JsonObject:
    """The detail's ``deliverable`` (ST-01): the html and the degradation fields plus ``data``
    (the template context). ``degraded_reason`` and ``missing_slots`` stay out, as in the
    legacy v2 (no column there). ⚠ Never the provider, the model nor tokens (LG-52)."""
    return {
        "html": deliverable.html,
        "degraded": deliverable.degraded,
        "panel_ok": deliverable.panel_ok,
        "panel_total": deliverable.panel_total,
        "data": deliverable.data,
    }


def phase_data(phase: SessionPhase) -> JsonObject:
    """The ``phase`` frame of ``phase`` — also an entry of the detail's ``artifacts``.

    ``graph`` phases add the degradation fields, as the legacy v2 ``PhaseArtifact``, and the
    document ``version`` (VER-02)."""
    data: JsonObject = {
        "phase_id": phase.phase_id,
        "name": phase.name,
        "primitive": phase.primitive,
        "text": phase.text,
        "contributors": list(phase.contributors),
    }
    if phase.health is not None:
        # VER-02: only ``graph`` phases can be redone, so only they carry the version.
        data["version"] = phase.version
        data["contributors_ok"] = phase.health.contributors_ok
        data["contributors_total"] = phase.health.contributors_total
        data["phase_ok"] = phase.health.phase_ok
    if phase.used_methods:
        data["used_methods"] = {name: list(slugs) for name, slugs in phase.used_methods}
    return data


def render_markdown(value: JsonValue) -> str:
    """A participant's structured ``result`` as readable markdown (``""`` when empty)."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, bool):
        return "sim" if value else "não"
    if isinstance(value, int | float):
        return str(value)
    if isinstance(value, list):
        items = [render_markdown(item) for item in value]
        return "\n".join(f"- {_indent(item)}" for item in items if item)
    blocks = []
    for key, item in value.items():
        rendered = render_markdown(item)
        if not rendered:
            continue
        if isinstance(item, dict | list):
            blocks.append(f"**{key}:**\n\n{rendered}")
        else:
            blocks.append(f"**{key}:** {rendered}")
    return "\n\n".join(blocks)


def artifacts_readout(phases: Sequence[SessionPhase]) -> str:
    """The phases in order, as the legacy ``artefatos`` readout."""
    return "\n\n".join(
        f"## {phase.name}\n\n{phase.text}" if phase.text else f"## {phase.name}" for phase in phases
    )


@dataclass(slots=True)
class FrameTracker:
    """Turns successive snapshots into the frames the client has not received yet.

    The first call sends the plan (with the current status of every phase), the phases already
    closed and the ``progress`` of the running one: the catch-up of a late subscriber. Later
    calls send, per phase that changed, the ``phase`` text when it closed followed by its
    ``progress`` — then the ``progress`` of the phase that started. ``ended`` goes once, last.

    While the run waits in its tenant's queue only ``queue`` frames go (FILA-12/13). A run
    cancelled in the queue never started: it gets no ``queue`` ``running``, just what any
    cancelled run gets.
    """

    _statuses: dict[str, PhaseStatus] = field(default_factory=dict)
    _sent_phases: set[str] = field(default_factory=set)
    _plan_sent: bool = False
    _sent_gate: EntityId | None = None
    #: The position last sent in a ``queue`` frame; 0 while the run is not waiting.
    _queue_position: int = 0
    #: The pause last sent in a ``pause`` frame; ``None`` while the run is not paused.
    _pause: PauseState | None = None
    #: The pending rewind last sent in a ``rewind`` frame; ``None`` once it was applied.
    _rewind: int | None = None
    finished: bool = False

    def frames(self, snapshot: SessionSnapshot) -> list[Frame]:
        if self.finished:
            return []
        out = self._queue_frames(snapshot)
        if snapshot.queue_position > 0:
            return out
        closed = {phase.phase_id: phase for phase in snapshot.closed}
        total = len(snapshot.plan)
        if not self._plan_sent:
            out.append(Frame("plan", _plan_data(snapshot)))
            self._plan_sent = True
            out += self._rewind_frames(snapshot)
            for phase in snapshot.closed:
                out.append(self._phase_frame(phase))
            out += [
                Frame("progress", _progress_data(entry, total))
                for entry in snapshot.plan
                if entry.status is PhaseStatus.RUNNING
            ]
        else:
            # Before the diff: the room clears the phases from K on, then gets them again.
            out += self._rewind_frames(snapshot)
            started: list[Frame] = []
            for entry in snapshot.plan:
                if self._statuses.get(entry.phase_id) is entry.status:
                    continue
                if entry.status is PhaseStatus.DONE:
                    if entry.phase_id in closed and entry.phase_id not in self._sent_phases:
                        out.append(self._phase_frame(closed[entry.phase_id]))
                    out.append(Frame("progress", _progress_data(entry, total)))
                elif entry.status is PhaseStatus.RUNNING:
                    started.append(Frame("progress", _progress_data(entry, total)))
            out += started
        self._statuses = {entry.phase_id: entry.status for entry in snapshot.plan}
        # HITL-06: the gate goes once, after the paused phase; the stream stays open (no
        # ``ended``) until the approval moves the run on.
        if snapshot.gate is not None and snapshot.gate.request_id != self._sent_gate:
            out.append(Frame("gate", snapshot.gate.to_json()))
            self._sent_gate = snapshot.gate.request_id
        out += self._pause_frames(snapshot)
        if snapshot.ended is not None:
            out.append(Frame("ended", _ended_data(snapshot.ended)))
            self.finished = True
        return out

    def _queue_frames(self, snapshot: SessionSnapshot) -> list[Frame]:
        """``queued`` when the position changed; ``running`` once on leaving the queue."""
        if snapshot.queue_position > 0:
            if snapshot.queue_position == self._queue_position:
                return []
            self._queue_position = snapshot.queue_position
            return [_queue_frame(SessionStatus.QUEUED, snapshot.queue_position)]
        if self._queue_position == 0:
            return []
        self._queue_position = 0
        ended = snapshot.ended
        if ended is not None and ended.status is SessionStatus.INTERRUPTED:
            return []
        return [_queue_frame(SessionStatus.RUNNING, 0)]

    def _rewind_frames(self, snapshot: SessionSnapshot) -> list[Frame]:
        """CTX-12 (AD-21): ``rewind`` once per request — when a pending rewind first shows up,
        or a lower K replaces it. A rewind the worker already applied before this read (no
        longer pending) still shows: a phase sent ``done`` that is not done anymore. The phases
        from K on are forgotten, so their ``phase`` frames go again once redone."""
        pending = snapshot.rewind_from
        since = pending
        if since is None:
            regressed = [
                entry.index - 1
                for entry in snapshot.plan
                if self._statuses.get(entry.phase_id) is PhaseStatus.DONE
                and entry.status is not PhaseStatus.DONE
            ]
            since = min(regressed, default=None)
        sent, self._rewind = self._rewind, pending
        if since is None or (sent is not None and since >= sent):
            return []
        for entry in snapshot.plan[since:]:
            self._sent_phases.discard(entry.phase_id)
        return [Frame("rewind", _rewind_data(snapshot, since))]

    def _pause_frames(self, snapshot: SessionSnapshot) -> list[Frame]:
        """PAU-05/11: the pause whenever it changes; ``running`` once when it is lifted. A
        paused session that ends (cancelled) only gets its ``ended``."""
        if snapshot.pause is self._pause:
            return []
        previous, self._pause = self._pause, snapshot.pause
        if snapshot.pause is not None:
            return [Frame("pause", {"status": snapshot.pause.value})]
        if previous is None or snapshot.ended is not None:
            return []
        return [Frame("pause", {"status": SessionStatus.RUNNING.value})]

    def _phase_frame(self, phase: SessionPhase) -> Frame:
        self._sent_phases.add(phase.phase_id)
        return Frame("phase", phase_data(phase))


def _phase_name(name: str, key: str) -> str:
    return name.strip() or key


def _phase_status(
    run: Run, position: int, *, gated: bool = False, rewind: int | None = None
) -> PhaseStatus:
    """``gated``: a ``graph`` run waits for the user BETWEEN phases (the gate opens after the
    paused phase closes), so its current phase has not started yet. A ``loop`` run waits
    inside its current step. ``rewind``: the pending rewind (:func:`pending_rewind`), from
    which every phase is ``pending`` again (AD-21)."""
    if rewind is not None and position >= rewind:
        return PhaseStatus.PENDING
    if run.status is RunStatus.COMPLETED or position < run.current_step_index:
        return PhaseStatus.DONE
    waiting = gated and run.status is RunStatus.WAITING_HUMAN
    if position == run.current_step_index and not run.is_terminal and not waiting:
        return PhaseStatus.RUNNING
    return PhaseStatus.PENDING


def _phase(entry: PlanPhase, tasks: Sequence[TaskOutput]) -> SessionPhase:
    contributors = tuple(dict.fromkeys(task.participant_key for task in tasks))
    blocks = []
    for task in tasks:
        body = render_markdown(task.result)
        blocks.append(
            f"### {task.participant_key}\n\n{body}" if body else f"### {task.participant_key}"
        )
    return SessionPhase(
        phase_id=entry.phase_id,
        name=entry.name,
        primitive=tasks[0].method_key if tasks else "",
        text="\n\n".join(blocks),
        contributors=contributors,
    )


def _deliverable_entry(run: Run, position: int, rewind: int | None = None) -> PlanPhase:
    """The ``__deliverable__`` tail (legacy v2 ``_montar_plano``): ``running`` while the run
    sits past its last phase, ``done`` once it completed, ``pending`` under a rewind."""
    return PlanPhase(
        phase_id=DELIVERABLE_PHASE_KEY,
        name=DELIVERABLE_PHASE_NAME,
        index=position + 1,
        status=_phase_status(run, position, rewind=rewind),
    )


def _graph_phase(
    entry: PlanPhase, artifact: PhaseArtifactContent | None, *, version: int = 1
) -> SessionPhase:
    """A closed ``graph`` phase from its ``PHASE`` artifact. Without one (not expected: the
    engine writes it before moving past the phase) the phase is shown empty and degraded."""
    content = artifact or PhaseArtifactContent(text="", primitive="", phase_ok=False)
    return SessionPhase(
        phase_id=entry.phase_id,
        name=entry.name,
        primitive=content.primitive,
        text=content.text,
        contributors=content.contributors,
        health=PhaseHealth(
            contributors_ok=content.contributors_ok,
            contributors_total=content.contributors_total,
            phase_ok=content.phase_ok,
        ),
        used_methods=content.used_methods,
        version=version,
    )


def synthesis_readout(phases: Sequence[SessionPhase]) -> str:
    """The readout of a ``graph`` run (LG-17, LG-51): the text of the last ``synthesis``
    phase; without one, the phases in order (as the ``loop`` readout)."""
    for phase in reversed(phases):
        if phase.primitive == PRIMITIVE_SYNTHESIS:
            return phase.text
    return artifacts_readout(phases)


def _graph_ended(
    run: Run, closed: Sequence[SessionPhase], deliverable: DeliverableArtifactContent | None
) -> SessionEnded | None:
    """A done ``graph`` run ends with the rendered deliverable (E-8), else with the markdown
    readout of the synthesis (DLV-08; a render failure too, as the legacy ``None``)."""
    ended = _ended(run, closed)
    if ended is None or ended.status is not SessionStatus.DONE:
        return ended
    if deliverable is not None and deliverable.html is not None:
        return SessionEnded(
            status=ended.status,
            readout=deliverable.html,
            readout_format=HTML_FORMAT,
            deliverable=deliverable,
        )
    return SessionEnded(
        status=ended.status, readout=synthesis_readout(closed), readout_format=MARKDOWN_FORMAT
    )


def _ended(run: Run, closed: Sequence[SessionPhase]) -> SessionEnded | None:
    if not run.is_terminal:
        return None
    status = legacy_status(run.status)
    if status is SessionStatus.DONE:
        return SessionEnded(status=status, readout=artifacts_readout(closed))
    if status is SessionStatus.ERROR:
        message = run.error.message if run.error is not None else "a execução falhou"
        return SessionEnded(status=status, error=message)
    return SessionEnded(status=status)


def _plan_data(snapshot: SessionSnapshot) -> JsonObject:
    return {
        "session_id": snapshot.session_id,
        "total": len(snapshot.plan),
        "phases": [
            {
                "phase_id": entry.phase_id,
                "name": entry.name,
                "index": entry.index,
                "status": entry.status.value,
            }
            for entry in snapshot.plan
        ],
    }


def _rewind_data(snapshot: SessionSnapshot, since: int) -> JsonObject:
    """``{desde_fase, fase}``: the 1-based phase redone from and its key (the tail's key when
    K is past the phases)."""
    entry = snapshot.plan[since] if since < len(snapshot.plan) else None
    return {
        "desde_fase": since + 1,
        "fase": entry.phase_id if entry is not None else DELIVERABLE_PHASE_KEY,
    }


def _queue_frame(status: SessionStatus, position: int) -> Frame:
    return Frame("queue", {"status": status.value, "position": position})


def _progress_data(entry: PlanPhase, total: int) -> JsonObject:
    return {
        "phase_id": entry.phase_id,
        "name": entry.name,
        "index": entry.index,
        "total": total,
        "status": entry.status.value,
    }


def _ended_data(ended: SessionEnded) -> JsonObject:
    data: JsonObject = {"status": ended.status.value}
    if ended.readout is not None:
        data["readout"] = ended.readout
        data["readout_format"] = ended.readout_format
    if ended.error is not None:
        data["error"] = ended.error
    if ended.deliverable is not None:
        # The legacy v2 ``ended`` (``_ended_payload``): what keeps the UI from taking a partial
        # deliverable for a full one, and ``data``, the native deliverable of the canvas.
        data["degraded"] = ended.deliverable.degraded
        data["panel_ok"] = ended.deliverable.panel_ok
        data["panel_total"] = ended.deliverable.panel_total
        data["data"] = ended.deliverable.data
    return data


def _indent(text: str) -> str:
    return text.replace("\n", "\n  ")
