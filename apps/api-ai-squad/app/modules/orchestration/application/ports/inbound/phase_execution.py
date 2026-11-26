"""Inbound port of the ``graph`` session engine (design §2, §3; LG-03 to LG-06, LG-11 to LG-17).

The LangGraph executor (``infrastructure/engine/graph``, T10) knows the phase service only
through :class:`PhaseExecutionApi`: the graph owns the topology (route, fan-out, round-robin
loop) and every node calls one method here. Each method is a checkpoint of its own: it reads
the run, writes its ``orch_run_step`` (+ ``orch_artifact``) and returns what the next node
needs. A run that is no longer ``RUNNING`` (cancelled, failed by a limit or by a terminal
provider error) surfaces as :class:`RunStopped`, which ends the graph without writing the
result in flight. ``LeaseLostError`` and ``ConcurrentModificationError`` propagate unchanged.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from types import MappingProxyType
from typing import Protocol

from app.modules.orchestration.application.engine.phases.prompts import DebateTurn
from app.modules.orchestration.domain.convocation import Convocation
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_plan import (
    PRIMITIVE_FRAME_CHALLENGE,
    PRIMITIVE_ROUND_ROBIN,
    PRIMITIVE_SYNTHESIS,
    PhaseSpec,
    Seat,
    SessionPlan,
)
from app.modules.orchestration.domain.session_text import LensContribution, with_adjustment
from app.shared.domain.ids import EntityId


class RunStopped(Exception):  # noqa: N818 - a control-flow signal, not an error to report
    """The run left ``RUNNING`` (or was just failed by the engine): stop the graph.

    ``status`` is the run status seen when stopping (``None`` if the run vanished).
    """

    def __init__(self, status: RunStatus | None, reason: str = "") -> None:
        super().__init__(
            f"run stopped ({status}): {reason}" if reason else f"run stopped ({status})"
        )
        self.status = status
        self.reason = reason


class PhaseRoute(StrEnum):
    """Which path a phase takes in the graph (legacy ``_run_phase`` order)."""

    ORCHESTRATOR = "orchestrator"
    """``frame-challenge``, ``synthesis`` or a memberless phase: ``run_orchestrator_phase``."""
    LENSES = "lenses"
    """Members in parallel (:meth:`run_lens` per seat) then :meth:`consolidate`."""
    ROUND_ROBIN = "round_robin"
    """Sequential debate (:meth:`round_robin_turn`) then :meth:`consolidate_debate`."""
    SKIP = "skip"
    """``round-robin`` with no member: the legacy produces no artifact (:meth:`skip_phase`)."""


def phase_route(phase: PhaseSpec) -> PhaseRoute:
    """The path of ``phase``, in the legacy precedence: orchestrator primitives first, then
    round-robin, then members (no member → orchestrator, which may bind the synthesizer)."""
    if phase.primitive in (PRIMITIVE_FRAME_CHALLENGE, PRIMITIVE_SYNTHESIS):
        return PhaseRoute.ORCHESTRATOR
    if phase.primitive == PRIMITIVE_ROUND_ROBIN:
        return PhaseRoute.ROUND_ROBIN if phase.has_members else PhaseRoute.SKIP
    return PhaseRoute.LENSES if phase.has_members else PhaseRoute.ORCHESTRATOR


def seat_key(seat: Seat) -> str:
    """Identity of a seat inside a phase: ``'<role_id>/<expert_key>'``."""
    return f"{seat.role_id}/{seat.expert_key}"


@dataclass(frozen=True, slots=True)
class ClosedPhase:
    """A phase whose ``PHASE`` step already ``SUCCEEDED``."""

    key: str
    name: str
    content: PhaseArtifactContent
    #: The user's adjustment approved at the gate of this phase (HITL-05), if any.
    adjustment: str | None = None

    @property
    def text(self) -> str:
        """The phase text followed by its gate adjustment (the session framing, briefing)."""
        return with_adjustment(self.content.text, self.adjustment)


def _empty_lenses() -> Mapping[str, LensContribution]:
    return MappingProxyType({})


def _empty_turns() -> Mapping[tuple[int, str], DebateTurn]:
    return MappingProxyType({})


@dataclass(frozen=True, slots=True)
class SessionState:
    """What the graph needs to start or resume a run (LG-03), read from ``orch_*``."""

    run_id: EntityId
    status: RunStatus
    current_step_index: int
    plan: SessionPlan
    challenge: str
    closed_phases: tuple[ClosedPhase, ...] = ()
    #: The first closed artifact (the session framing, legacy ``_briefing_text``).
    briefing: str = ""
    #: Current phase: lens contributions already persisted, by :func:`seat_key`.
    lenses_done: Mapping[str, LensContribution] = field(default_factory=_empty_lenses)
    #: Current phase: round-robin turns already persisted, by ``(round_index, seat_key)``.
    turns_done: Mapping[tuple[int, str], DebateTurn] = field(default_factory=_empty_turns)
    #: Who pays and who started the run: the identity of its LLM usage events (LU-06).
    tenant_id: str = ""
    created_by: str = ""
    #: Display name of who started the run (RL-10), for the LLM call log.
    created_by_name: str | None = None

    @property
    def current_phase(self) -> PhaseSpec | None:
        """The phase at ``current_step_index``; ``None`` past the last one (→ ``deliverable``
        → ``finish``)."""
        return self.plan.phase_at(self.current_step_index)


class PhaseExecutionApi(Protocol):
    """The methods the LangGraph nodes call. ``owner`` is the lease owner (fencing)."""

    async def resume_state(self, run_id: EntityId, *, owner: str) -> SessionState:
        """Plan, closed phases and the half-done current phase. ``RunStopped`` when the run is
        not ``RUNNING`` (or its plan is gone, which fails the run)."""
        ...

    async def run_orchestrator_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec
    ) -> PhaseArtifactContent:
        """``frame-challenge``, ``synthesis`` or a memberless phase (synthesizer bind first,
        else the "fase sem membros" consolidation)."""
        ...

    async def convene(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> Convocation:
        """Which seats of a lens phase work on it and with which methods (CONV-01..17): one
        orchestrator decision, stored as the phase's ``ORCHESTRATION`` step (read back on
        resume). Falls back to every seat; a terminal provider error fails the run."""
        ...

    async def run_lens(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, seat: Seat
    ) -> LensContribution:
        """One lens contribution (cached when already persisted). Fail-soft on provider
        errors; a terminal provider error fails the run (``RunStopped``)."""
        ...

    async def consolidate(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        contributions: Sequence[LensContribution],
    ) -> PhaseArtifactContent:
        """The phase artifact per ``consolidate`` (``none`` / ``record`` / ``synthesize``)."""
        ...

    async def round_robin_turn(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        round_index: int,
        seat: Seat,
        transcript: Sequence[DebateTurn],
    ) -> DebateTurn:
        """One debate turn of round ``round_index`` (cached when already persisted)."""
        ...

    async def consolidate_debate(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, turns: Sequence[DebateTurn]
    ) -> PhaseArtifactContent:
        """The round-robin artifact: the orchestrator's faithful record of the debate."""
        ...

    async def close_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, content: PhaseArtifactContent
    ) -> bool:
        """Persist the ``PHASE`` artifact and advance the run in one transaction. The last
        phase leaves the run ``RUNNING`` at ``current_step_index == len(plan.phases)`` (the
        deliverable and :meth:`finish` come next). Idempotent for an already closed phase.

        A phase that pauses (``PhaseSpec.pauses``, not the last one) also opens the session
        gate and leaves the run ``WAITING_HUMAN``: returns ``True`` and the graph stops
        (HITL-02, HITL-03)."""
        ...

    async def skip_phase(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> None:
        """Advance past a phase that produced no artifact (:attr:`PhaseRoute.SKIP`)."""
        ...

    async def build_deliverable(
        self, run_id: EntityId, *, owner: str
    ) -> DeliverableArtifactContent | None:
        """The template deliverable of the run, after its last phase (wave 2, DLV-01, DLV-07).

        ``None`` when the squad version has no readout template (DLV-08: the run keeps the
        markdown readout). Persisted as the run's ``DELIVERABLE`` step; a step that already
        ``SUCCEEDED`` is returned without rebuilding. Requires a ``RUNNING`` run; a terminal
        provider error while structuring fails it (``RunStopped``).
        """
        ...

    async def finish(self, run_id: EntityId, *, owner: str) -> None:
        """Complete the run, after :meth:`build_deliverable`. ``RunStopped`` when the run is no
        longer ``RUNNING``."""
        ...


__all__ = [
    "ClosedPhase",
    "PhaseExecutionApi",
    "PhaseRoute",
    "RunStopped",
    "SessionState",
    "phase_route",
    "seat_key",
]
