"""The ``Run`` aggregate: one execution of a workflow (FONTE §5).

State changes happen only through the methods of :class:`Run`. Each method checks the
transition against the state table and raises :class:`InvalidTransitionError` otherwise.
``COMPLETED``, ``FAILED`` and ``CANCELLED`` are terminal: every mutation on a terminal run
raises, so a late write from a stale worker can never revive it. Two exceptions, both user
actions through the API: :meth:`Run.requeue_for_rerun` (a ``FAILED``/``CANCELLED`` run goes
back to the queue, RT-05) and :meth:`Run.rename_challenge` (relabels the session, RT-03).

``version`` is the optimistic-locking counter. The domain never bumps it: the repository
does, when it persists the run with ``WHERE version = :read_version``.
"""

from dataclasses import dataclass, replace
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from app.shared.domain.errors import InvalidTransitionError, LeaseLostError, ValidationError
from app.shared.domain.ids import EntityId

from .json_types import JsonObject


class RunStatus(StrEnum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    WAITING_HUMAN = "WAITING_HUMAN"
    PAUSED = "PAUSED"
    #: The user chose to redo from an earlier phase while the run was running (CTX-09,
    #: AD-18): the worker stops at its next safe point and the run goes back to the queue,
    #: where the next claim removes the phases from ``rewind_from_phase`` on (AD-19).
    REWINDING = "REWINDING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class RunEngineKind(StrEnum):
    """Which engine executes the run (D-7, LG-01).

    Recorded at creation and never changed, so a run resumed after a restart goes back to
    the engine that started it. ``LOOP`` is the orchestrator/delegation loop; ``GRAPH`` is
    the phase graph (LangGraph).
    """

    LOOP = "loop"
    GRAPH = "graph"


TERMINAL_STATUSES = frozenset({RunStatus.COMPLETED, RunStatus.FAILED, RunStatus.CANCELLED})
ACTIVE_STATUSES = frozenset(
    {
        RunStatus.QUEUED,
        RunStatus.RUNNING,
        RunStatus.WAITING_HUMAN,
        RunStatus.PAUSED,
        RunStatus.REWINDING,
    }
)
#: Runs that hold their tenant's slot (FILA-04, PAU-06, AD-18): at most one per tenant.
IN_PROGRESS_STATUSES = frozenset(
    {RunStatus.RUNNING, RunStatus.WAITING_HUMAN, RunStatus.PAUSED, RunStatus.REWINDING}
)
#: Runs the user may rerun (RT-05): only the legacy ``error`` sessions. A cancelled session is
#: final (CAN-02, decision D-5 of spec ``api-ai-squad-v4-pausar-sessao``): pausing is the
#: reversible stop.
RERUNNABLE_STATUSES = frozenset({RunStatus.FAILED})

#: Input key of the user's challenge (``session_summary.CHALLENGE_KEY`` reads the same key).
CHALLENGE_INPUT_KEY = "challenge"


class FailureReason(StrEnum):
    """Machine-readable reason stored in ``Run.error.reason`` when a run fails."""

    MAX_STEPS_EXCEEDED = "max_steps_exceeded"
    MAX_TOTAL_TOKENS_EXCEEDED = "max_total_tokens_exceeded"
    MAX_COST_EXCEEDED = "max_cost_exceeded"
    LOOP_DETECTED = "loop_detected"
    INVALID_DECISION = "invalid_decision"
    MAX_STEP_ATTEMPTS_EXCEEDED = "max_step_attempts_exceeded"
    UNRECOVERABLE_ERROR = "unrecoverable_error"


def require_aware(value: datetime, name: str) -> None:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValidationError(f"{name} must be timezone-aware")


@dataclass(frozen=True, slots=True)
class Usage:
    """Accumulated LLM consumption. Adding two usages sums every field."""

    input_tokens: int = 0
    output_tokens: int = 0
    cached_tokens: int = 0
    cost_usd: Decimal = Decimal("0")
    llm_calls: int = 0

    def __post_init__(self) -> None:
        for name in ("input_tokens", "output_tokens", "cached_tokens", "llm_calls"):
            if getattr(self, name) < 0:
                raise ValidationError(f"usage.{name} must be >= 0")
        if self.cost_usd < 0:
            raise ValidationError("usage.cost_usd must be >= 0")

    @classmethod
    def zero(cls) -> "Usage":
        return cls()

    @property
    def total_tokens(self) -> int:
        """Input plus output tokens. Cached tokens are a subset of input tokens."""
        return self.input_tokens + self.output_tokens

    def __add__(self, other: "Usage") -> "Usage":
        return Usage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
            cached_tokens=self.cached_tokens + other.cached_tokens,
            cost_usd=self.cost_usd + other.cost_usd,
            llm_calls=self.llm_calls + other.llm_calls,
        )


@dataclass(frozen=True, slots=True)
class RunLimits:
    """Safety limits of one run. Defaults live in the configuration (FONTE §11)."""

    max_steps: int
    max_total_tokens: int
    max_cost_usd: Decimal
    max_repeated_delegations: int

    def __post_init__(self) -> None:
        if self.max_steps <= 0:
            raise ValidationError("limits.max_steps must be > 0")
        if self.max_total_tokens <= 0:
            raise ValidationError("limits.max_total_tokens must be > 0")
        if self.max_cost_usd <= 0:
            raise ValidationError("limits.max_cost_usd must be > 0")
        if self.max_repeated_delegations < 0:
            raise ValidationError("limits.max_repeated_delegations must be >= 0")

    def override(
        self,
        *,
        max_steps: int | None = None,
        max_total_tokens: int | None = None,
        max_cost_usd: Decimal | None = None,
        max_repeated_delegations: int | None = None,
    ) -> "RunLimits":
        """Return a copy with the given fields replaced; ``None`` keeps the current value."""
        return replace(
            self,
            max_steps=self.max_steps if max_steps is None else max_steps,
            max_total_tokens=(
                self.max_total_tokens if max_total_tokens is None else max_total_tokens
            ),
            max_cost_usd=self.max_cost_usd if max_cost_usd is None else max_cost_usd,
            max_repeated_delegations=(
                self.max_repeated_delegations
                if max_repeated_delegations is None
                else max_repeated_delegations
            ),
        )


@dataclass(frozen=True, slots=True)
class RunError:
    reason: str
    message: str


@dataclass(slots=True)
class Run:
    id: EntityId
    workflow_id: int
    workflow_key: str
    workflow_version: int
    tenant_id: str
    status: RunStatus
    current_step_index: int
    dossier_ids: tuple[int, ...]
    input: JsonObject
    limits: RunLimits
    usage: Usage
    version: int
    created_by: str
    created_at: datetime
    updated_at: datetime
    client_request_id: str | None = None
    lease_owner: str | None = None
    lease_expires_at: datetime | None = None
    error: RunError | None = None
    finished_at: datetime | None = None
    engine: RunEngineKind = RunEngineKind.LOOP
    #: Display name of who started the run (RL-10); ``None`` for older runs.
    created_by_name: str | None = None
    #: 0-based index of the first phase to redo (CTX-09, AD-18), pending until the worker
    #: holding the lease removes those phases (:meth:`apply_rewind`).
    rewind_from_phase: int | None = None

    @classmethod
    def create(
        cls,
        *,
        run_id: EntityId,
        workflow_id: int,
        workflow_key: str,
        workflow_version: int,
        tenant_id: str,
        dossier_ids: tuple[int, ...],
        input: JsonObject,
        limits: RunLimits,
        created_by: str,
        client_request_id: str | None,
        now: datetime,
        engine: RunEngineKind = RunEngineKind.LOOP,
        created_by_name: str | None = None,
    ) -> "Run":
        require_aware(now, "now")
        if len(set(dossier_ids)) != len(dossier_ids):
            raise ValidationError("dossier_ids must not contain duplicates")
        if not tenant_id:
            raise ValidationError("tenant_id is required")
        if engine not in tuple(RunEngineKind):
            raise ValidationError(f"unknown run engine {engine!r}")
        return cls(
            id=run_id,
            workflow_id=workflow_id,
            workflow_key=workflow_key,
            workflow_version=workflow_version,
            tenant_id=tenant_id,
            status=RunStatus.QUEUED,
            current_step_index=0,
            dossier_ids=tuple(dossier_ids),
            input=dict(input),
            limits=limits,
            usage=Usage.zero(),
            version=1,
            created_by=created_by,
            created_at=now,
            updated_at=now,
            client_request_id=client_request_id,
            engine=RunEngineKind(engine),
            created_by_name=created_by_name,
        )

    # --- queries ------------------------------------------------------------------------

    @property
    def is_terminal(self) -> bool:
        return self.status in TERMINAL_STATUSES

    def is_pausing(self, now: datetime) -> bool:
        """``PAUSED`` while the worker that ran it still holds a live lease (AD-2): the user
        asked for the pause but the engine has not stopped yet. An expired lease (dead worker)
        reads as paused, so the session never shows "pausing" forever."""
        return (
            self.status is RunStatus.PAUSED
            and self.lease_owner is not None
            and self.lease_expires_at is not None
            and self.lease_expires_at > now
        )

    # --- transitions --------------------------------------------------------------------

    def start(self, *, owner: str, lease_expires_at: datetime, now: datetime) -> None:
        """QUEUED → RUNNING: a worker took the lease."""
        self._expect(RunStatus.QUEUED, action="start")
        if not owner:
            raise ValidationError("lease owner is required")
        self.status = RunStatus.RUNNING
        self.lease_owner = owner
        self.lease_expires_at = lease_expires_at
        self._touch(now)

    def wait_for_human(self, *, now: datetime) -> None:
        """RUNNING → WAITING_HUMAN: the orchestrator asked for human input."""
        self._expect(RunStatus.RUNNING, action="wait_for_human")
        self.status = RunStatus.WAITING_HUMAN
        self._clear_lease()
        self._touch(now)

    def resume_after_human(self, *, now: datetime) -> None:
        """WAITING_HUMAN → QUEUED: the human answered."""
        self._expect(RunStatus.WAITING_HUMAN, action="resume_after_human")
        self.status = RunStatus.QUEUED
        self._touch(now)

    def complete(self, *, now: datetime) -> None:
        """RUNNING → COMPLETED."""
        self._expect(RunStatus.RUNNING, action="complete")
        self._finish(RunStatus.COMPLETED, now)

    def fail(self, reason: FailureReason | str, message: str, *, now: datetime) -> None:
        """RUNNING → FAILED, recording why."""
        self._expect(RunStatus.RUNNING, action="fail")
        self.error = RunError(reason=str(reason), message=message)
        self._finish(RunStatus.FAILED, now)

    def requeue(self, *, now: datetime) -> None:
        """RUNNING | REWINDING → QUEUED: lease expired (recovery), graceful shutdown or the
        worker letting go of a run being rewound (AD-18)."""
        self._ensure_not_terminal("requeue")
        if self.status not in (RunStatus.RUNNING, RunStatus.REWINDING):
            raise InvalidTransitionError(
                f"cannot requeue run {self.id}: status is {self.status}, expected RUNNING"
            )
        self.status = RunStatus.QUEUED
        self._clear_lease()
        self._touch(now)

    def pause(self, *, now: datetime) -> None:
        """RUNNING → PAUSED: the user paused the session (PAU-03).

        The lease is KEPT (AD-2): the worker still owns the run until it sees ``PAUSED`` at
        its next safe point and releases the lease itself. Clearing it here would let a quick
        unpause put a second worker on the run while the first one is still in its call."""
        self._expect(RunStatus.RUNNING, action="pause")
        self.status = RunStatus.PAUSED
        self._touch(now)

    def unpause(self, *, now: datetime) -> RunStatus:
        """PAUSED → RUNNING | REWINDING | QUEUED: the user resumed the session (PAU-11, AD-3).

        With the worker's lease still alive it never stopped, so the run is simply ``RUNNING``
        again and that worker goes on, unless a rewind is pending (AD-20): then it is
        ``REWINDING``, so that worker still stops and the next claim removes the phases.
        Otherwise the run goes back to the queue: it held its tenant's slot, so it is the head
        of the tenant's queue. Returns the new status."""
        self._expect(RunStatus.PAUSED, action="unpause")
        if self.is_pausing(now):
            pending = self.rewind_from_phase is not None
            self.status = RunStatus.REWINDING if pending else RunStatus.RUNNING
        else:
            self.status = RunStatus.QUEUED
            self._clear_lease()
        self._touch(now)
        return self.status

    def request_rewind(self, from_phase: int, *, now: datetime) -> None:
        """Ask to redo the session from the 0-based phase ``from_phase`` on (CTX-09, AD-18).

        ``RUNNING → REWINDING`` keeping the lease (as the pause, AD-2): the worker stops at its
        next safe point and lets go. A ``PAUSED`` run stays paused and only records the phase
        (CTX-11). A ``QUEUED`` run (back in the queue after a resume, or after the worker let go
        of a ``REWINDING`` one) keeps its status: the next claim applies the rewind before the
        first phase. With a rewind already pending the earliest phase wins. The phases
        themselves are removed by the worker (:meth:`apply_rewind`). The caller refuses a phase
        that has not started (422), so a fresh ``QUEUED`` run never gets this far."""
        self._ensure_not_terminal("request_rewind")
        if self.status not in (
            RunStatus.RUNNING,
            RunStatus.PAUSED,
            RunStatus.REWINDING,
            RunStatus.QUEUED,
        ):
            raise InvalidTransitionError(
                f"cannot request_rewind run {self.id}: status is {self.status}, "
                "expected RUNNING, PAUSED, REWINDING or QUEUED"
            )
        if from_phase < 0:
            raise ValidationError("rewind phase must be >= 0")
        pending = self.rewind_from_phase
        self.rewind_from_phase = from_phase if pending is None else min(pending, from_phase)
        if self.status is RunStatus.RUNNING:
            self.status = RunStatus.REWINDING
        self._touch(now)

    def apply_rewind(self, *, now: datetime) -> bool:
        """Move the run back to the pending rewind phase (AD-19): ``current_step_index = K``
        and the rewind is no longer pending. No-op without a pending rewind. Returns whether
        anything changed. The caller (the worker holding the lease) removes the steps."""
        self._ensure_not_terminal("apply_rewind")
        if self.rewind_from_phase is None:
            return False
        self.current_step_index = self.rewind_from_phase
        self.rewind_from_phase = None
        self._touch(now)
        return True

    def cancel(self, *, now: datetime) -> None:
        """QUEUED | RUNNING | WAITING_HUMAN | PAUSED | REWINDING → CANCELLED (final, CAN-02)."""
        self._ensure_not_terminal("cancel")
        self._finish(RunStatus.CANCELLED, now)

    def advance_step(self, *, total_steps: int, now: datetime) -> bool:
        """Move to the next workflow step; past the last one the run completes.

        Returns ``True`` when the run was completed by this call.
        """
        self._expect(RunStatus.RUNNING, action="advance_step")
        if total_steps <= 0:
            raise ValidationError("total_steps must be > 0")
        self.current_step_index += 1
        if self.current_step_index >= total_steps:
            self._finish(RunStatus.COMPLETED, now)
            return True
        self._touch(now)
        return False

    def requeue_for_rerun(self, *, now: datetime) -> None:
        """FAILED → QUEUED: the user reruns the session (RT-05, legacy v2 ``rerun``). The only
        way out of a terminal status: rerunning a ``COMPLETED`` run would overwrite a finished
        deliverable, and a ``CANCELLED`` one is final (CAN-02). The error and
        ``finished_at`` of the stopped execution are cleared; the steps stay, so the engine
        resumes from what already succeeded."""
        if self.status not in RERUNNABLE_STATUSES:
            raise InvalidTransitionError(
                f"cannot rerun run {self.id}: status is {self.status}, expected FAILED"
            )
        require_aware(now, "now")
        self.status = RunStatus.QUEUED
        self.error = None
        self.finished_at = None
        self._clear_lease()
        self.updated_at = now

    def rename_challenge(self, challenge: str, *, now: datetime) -> None:
        """Rewrite the challenge the session shows (RT-03, legacy ``rename_session``).

        Allowed in any status, terminal included: it only relabels the session, it never
        changes what the run does or revives it."""
        value = challenge.strip()
        if not value:
            raise ValidationError("challenge must not be blank")
        self.input = {**self.input, CHALLENGE_INPUT_KEY: value}
        self._touch(now)

    def add_usage(self, usage: Usage, *, now: datetime) -> None:
        self._ensure_not_terminal("add_usage")
        self.usage = self.usage + usage
        self._touch(now)

    def renew_lease(self, *, owner: str, lease_expires_at: datetime, now: datetime) -> None:
        self._ensure_not_terminal("renew_lease")
        if self.status is not RunStatus.RUNNING or self.lease_owner != owner:
            raise LeaseLostError(f"run {self.id} lease is not held by {owner}")
        self.lease_expires_at = lease_expires_at
        self._touch(now)

    # --- helpers ------------------------------------------------------------------------

    def _expect(self, expected: RunStatus, *, action: str) -> None:
        self._ensure_not_terminal(action)
        if self.status is not expected:
            raise InvalidTransitionError(
                f"cannot {action} run {self.id}: status is {self.status}, expected {expected}"
            )

    def _ensure_not_terminal(self, action: str) -> None:
        if self.is_terminal:
            raise InvalidTransitionError(
                f"cannot {action} run {self.id}: status {self.status} is terminal"
            )

    def _finish(self, status: RunStatus, now: datetime) -> None:
        require_aware(now, "now")
        self.status = status
        self.finished_at = now
        self._clear_lease()
        self.updated_at = now

    def _clear_lease(self) -> None:
        self.lease_owner = None
        self.lease_expires_at = None

    def _touch(self, now: datetime) -> None:
        require_aware(now, "now")
        self.updated_at = now
