"""``RunStep``: one auditable step of a run.

A step is written as ``RUNNING`` and committed before the turn executes, then finished as
``SUCCEEDED`` or ``FAILED``. When the engine resumes a run it finds the step by its
``idempotency_key``, skips it if it already succeeded and re-runs it (``attempts + 1``) if it
was left ``RUNNING`` by a crashed instance.

Two families of kinds share the table:

* ``loop`` engine: ``ORCHESTRATION`` (orchestrator turn) and ``TASK`` (participant task),
  keyed ``"{run_id}:{sequence}"`` (:func:`idempotency_key_for`, :meth:`RunStep.begin`).
* ``graph`` engine (LG-03): ``LENS`` (one lens contribution of a phase), ``TURN`` (one
  round-robin speech) and ``PHASE`` (the phase artifact), keyed by phase
  ``"{run_id}:{phase_key}:{lens|turn|phase}[:{...}]"`` (:func:`phase_idempotency_key`,
  :meth:`RunStep.begin_phase_scoped`), so a resumed run finds every finished lens of a
  half-done phase by key. Their content lives in an ``orch_artifact``
  (:meth:`RunStep.succeed_with_artifact`). A ``LENS`` step records in ``citations`` the
  citable refs of the material that lens received (IN-02; :func:`lens_citable_refs`).
* ``graph`` engine, wave 2 (DLV-07): ``DELIVERABLE``, the one deliverable of the run, keyed
  ``"{run_id}:__deliverable__:deliverable"`` (:data:`DELIVERABLE_PHASE_KEY`), with the
  deliverable as its artifact.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum

from app.shared.domain.errors import InvalidTransitionError, ValidationError
from app.shared.domain.ids import EntityId

from .decision import OrchestratorDecision
from .run import Usage, require_aware

MAX_SUMMARY_CHARS = 800


class StepKind(StrEnum):
    ORCHESTRATION = "ORCHESTRATION"
    TASK = "TASK"
    LENS = "LENS"
    PHASE = "PHASE"
    TURN = "TURN"
    DELIVERABLE = "DELIVERABLE"


# Kinds written by the ``graph`` engine, keyed by phase instead of by sequence (LG-03).
PHASE_SCOPED_KINDS = frozenset({StepKind.LENS, StepKind.PHASE, StepKind.TURN, StepKind.DELIVERABLE})
# Kinds the ``graph`` engine may create keyed by phase: the phase-scoped ones plus the
# phase convocation, an ``ORCHESTRATION`` step (the kind the database already accepts) keyed
# ``"{run_id}:{phase_key}:orchestration:convene"``. ``ORCHESTRATION`` stays out of
# :data:`PHASE_SCOPED_KINDS`, so the ``loop`` engine still begins it by ``sequence``.
GRAPH_STEP_KINDS = PHASE_SCOPED_KINDS | {StepKind.ORCHESTRATION}
#: Key part of the phase convocation step.
CONVENE_KEY_PART = "convene"
#: Key part of the gate question step (``"{run_id}:{phase_key}:orchestration:gate_question"``).
GATE_QUESTION_KEY_PART = "gate_question"
# Kinds that speak as a participant and therefore name one.
_PARTICIPANT_KINDS = frozenset({StepKind.LENS, StepKind.TURN})
# Kinds with one step per phase key and no key parts.
_SINGLE_KINDS = frozenset({StepKind.PHASE, StepKind.DELIVERABLE})

#: Synthetic phase key of the ``DELIVERABLE`` step (the ``__deliverable__`` tail of the plan,
#: ST-02): its idempotency key is ``"{run_id}:__deliverable__:deliverable"``.
DELIVERABLE_PHASE_KEY = "__deliverable__"


class StepStatus(StrEnum):
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"


@dataclass(frozen=True, slots=True)
class StepError:
    reason: str
    message: str


def idempotency_key_for(run_id: EntityId, sequence: int) -> str:
    return f"{run_id}:{sequence}"


def phase_idempotency_key(
    run_id: EntityId, *, phase_key: str, kind: StepKind, parts: tuple[str | int, ...] = ()
) -> str:
    """Key of a ``graph`` step: ``"{run_id}:{phase_key}:{lens|turn|phase}[:{part}...]"``.

    ``parts`` tells apart the steps of one kind inside a phase: the lens (participant key)
    for ``LENS``, the round and the speaker for ``TURN``. ``PHASE`` has one step per phase
    and takes no parts; ``DELIVERABLE`` neither, and its phase key is
    :data:`DELIVERABLE_PHASE_KEY`. ``ORCHESTRATION`` (the phase convocation) takes
    :data:`CONVENE_KEY_PART`. The key never collides with ``"{run_id}:{sequence}"``:
    it always has at least three segments.
    """
    if kind not in GRAPH_STEP_KINDS:
        raise ValidationError(f"{kind} steps are keyed by sequence, not by phase")
    if not phase_key:
        raise ValidationError("phase_key is required")
    if kind is StepKind.DELIVERABLE and phase_key != DELIVERABLE_PHASE_KEY:
        raise ValidationError(f"a DELIVERABLE step is keyed by {DELIVERABLE_PHASE_KEY}")
    if kind in _SINGLE_KINDS and parts:
        raise ValidationError(f"a {kind} step key takes no parts")
    if kind not in _SINGLE_KINDS and not parts:
        raise ValidationError(f"a {kind} step key needs at least one part")
    rendered = [str(part) for part in parts]
    if any(not part for part in rendered):
        raise ValidationError("idempotency key parts must not be empty")
    return ":".join([str(run_id), phase_key, kind.value.lower(), *rendered])


@dataclass(slots=True)
class RunStep:
    id: EntityId
    run_id: EntityId
    sequence: int
    kind: StepKind
    workflow_step_key: str
    status: StepStatus
    idempotency_key: str
    attempts: int
    started_at: datetime
    prompt_version: str | None = None
    decision: OrchestratorDecision | None = None
    participant_key: str | None = None
    participant_version: int | None = None
    method_key: str | None = None
    result_summary: str | None = None
    citations: tuple[str, ...] = ()
    artifact_id: EntityId | None = None
    usage: Usage = field(default_factory=Usage.zero)
    error: StepError | None = None
    finished_at: datetime | None = None

    @classmethod
    def begin(
        cls,
        *,
        step_id: EntityId,
        run_id: EntityId,
        sequence: int,
        kind: StepKind,
        workflow_step_key: str,
        now: datetime,
        prompt_version: str | None = None,
        decision: OrchestratorDecision | None = None,
        participant_key: str | None = None,
        participant_version: int | None = None,
        method_key: str | None = None,
    ) -> "RunStep":
        """A new step in ``RUNNING``. TASK steps carry the delegation they execute."""
        require_aware(now, "now")
        if sequence < 0:
            raise ValidationError("step sequence must be >= 0")
        if kind in PHASE_SCOPED_KINDS:
            raise ValidationError(f"{kind} steps begin with begin_phase_scoped")
        if kind is StepKind.TASK and (participant_key is None or method_key is None):
            raise ValidationError("a TASK step needs participant_key and method_key")
        return cls(
            id=step_id,
            run_id=run_id,
            sequence=sequence,
            kind=kind,
            workflow_step_key=workflow_step_key,
            status=StepStatus.RUNNING,
            idempotency_key=idempotency_key_for(run_id, sequence),
            attempts=1,
            started_at=now,
            prompt_version=prompt_version,
            decision=decision,
            participant_key=participant_key,
            participant_version=participant_version,
            method_key=method_key,
        )

    @classmethod
    def begin_phase_scoped(
        cls,
        *,
        step_id: EntityId,
        run_id: EntityId,
        sequence: int,
        kind: StepKind,
        phase_key: str,
        now: datetime,
        key_parts: tuple[str | int, ...] = (),
        prompt_version: str | None = None,
        participant_key: str | None = None,
        participant_version: int | None = None,
        method_key: str | None = None,
    ) -> "RunStep":
        """A new ``graph`` step (LENS, TURN, PHASE, DELIVERABLE or the phase convocation,
        ORCHESTRATION) in ``RUNNING``, keyed by phase.

        ``workflow_step_key`` is the phase (:data:`DELIVERABLE_PHASE_KEY` for the
        deliverable). LENS and TURN steps name the participant that speaks; PHASE steps (the
        consolidated artifact) and the DELIVERABLE step name none.
        """
        require_aware(now, "now")
        if sequence < 0:
            raise ValidationError("step sequence must be >= 0")
        key = phase_idempotency_key(run_id, phase_key=phase_key, kind=kind, parts=key_parts)
        if kind in _PARTICIPANT_KINDS and not participant_key:
            raise ValidationError(f"a {kind} step needs participant_key")
        if (kind in _SINGLE_KINDS or kind is StepKind.ORCHESTRATION) and participant_key:
            raise ValidationError(f"a {kind} step has no participant")
        return cls(
            id=step_id,
            run_id=run_id,
            sequence=sequence,
            kind=kind,
            workflow_step_key=phase_key,
            status=StepStatus.RUNNING,
            idempotency_key=key,
            attempts=1,
            started_at=now,
            prompt_version=prompt_version,
            participant_key=participant_key,
            participant_version=participant_version,
            method_key=method_key,
        )

    @property
    def is_phase_scoped(self) -> bool:
        return self.kind in PHASE_SCOPED_KINDS

    @property
    def is_finished(self) -> bool:
        return self.status is not StepStatus.RUNNING

    def retry(self, *, now: datetime) -> None:
        """Re-run a step left ``RUNNING`` by an interrupted execution."""
        self._expect_running("retry")
        require_aware(now, "now")
        self.attempts += 1
        self.started_at = now

    def reopen_for_rerun(self) -> None:
        """``FAILED`` → ``RUNNING``: the run is rerun by the user (RT-05) and this step, cut by
        the failure or the cancellation, must be executed again instead of being read back as
        finished. ``attempts`` is kept: the engine's ``retry`` counts the new attempt, so
        ``MAX_STEP_ATTEMPTS`` still bounds a step that keeps failing across reruns."""
        if self.status is not StepStatus.FAILED:
            raise InvalidTransitionError(
                f"cannot reopen step {self.id}: status is {self.status}, expected FAILED"
            )
        self.status = StepStatus.RUNNING
        self.error = None
        self.finished_at = None

    def succeed_orchestration(
        self, decision: OrchestratorDecision, *, summary: str, usage: Usage, now: datetime
    ) -> None:
        self._expect_running("succeed_orchestration")
        if self.kind is not StepKind.ORCHESTRATION:
            raise InvalidTransitionError("only ORCHESTRATION steps record a decision")
        self.decision = decision
        self._finish(StepStatus.SUCCEEDED, summary=summary, usage=usage, now=now)

    def succeed_task(
        self,
        *,
        summary: str,
        citations: tuple[str, ...],
        artifact_id: EntityId,
        usage: Usage,
        now: datetime,
    ) -> None:
        self._expect_running("succeed_task")
        if self.kind is not StepKind.TASK:
            raise InvalidTransitionError("only TASK steps produce an artifact")
        self.citations = tuple(citations)
        self.artifact_id = artifact_id
        self._finish(StepStatus.SUCCEEDED, summary=summary, usage=usage, now=now)

    def succeed_with_artifact(
        self,
        *,
        summary: str,
        artifact_id: EntityId,
        usage: Usage,
        now: datetime,
        citations: tuple[str, ...] = (),
    ) -> None:
        """Finish a LENS, TURN, PHASE or DELIVERABLE step whose content is ``artifact_id``
        (LG-03, DLV-07)."""
        self._expect_running("succeed_with_artifact")
        if self.kind not in GRAPH_STEP_KINDS:
            raise InvalidTransitionError(
                "only LENS, TURN, PHASE, DELIVERABLE and the phase convocation (ORCHESTRATION)"
                " steps use this transition"
            )
        self.citations = tuple(citations)
        self.artifact_id = artifact_id
        self._finish(StepStatus.SUCCEEDED, summary=summary, usage=usage, now=now)

    def fail(
        self,
        reason: str,
        message: str,
        *,
        usage: Usage,
        now: datetime,
        summary: str | None = None,
    ) -> None:
        """Finish as ``FAILED``. ``summary`` lets the orchestrator see what went wrong."""
        self._expect_running("fail")
        self.error = StepError(reason=reason, message=message)
        self._finish(StepStatus.FAILED, summary=summary, usage=usage, now=now)

    def _finish(
        self, status: StepStatus, *, summary: str | None, usage: Usage, now: datetime
    ) -> None:
        require_aware(now, "now")
        if summary is not None and len(summary) > MAX_SUMMARY_CHARS:
            raise ValidationError(f"step summary exceeds {MAX_SUMMARY_CHARS} characters")
        self.status = status
        self.result_summary = summary
        self.usage = usage
        self.finished_at = now

    def _expect_running(self, action: str) -> None:
        if self.status is not StepStatus.RUNNING:
            raise InvalidTransitionError(
                f"cannot {action} step {self.idempotency_key}: status is {self.status}"
            )


def lens_citable_refs(steps: Iterable[RunStep]) -> frozenset[str]:
    """Union of the citable refs of the ``SUCCEEDED`` LENS steps of a run (IN-02, QG-05).

    Each LENS step records the refs of the dossier slices its lens really received (tool
    openings or pre-injection), in both citable forms (``'dossier/file.md'`` and
    ``'file.md'``). Empty when no lens had material.
    """
    return frozenset(
        ref
        for step in steps
        if step.kind is StepKind.LENS and step.status is StepStatus.SUCCEEDED
        for ref in step.citations
    )
