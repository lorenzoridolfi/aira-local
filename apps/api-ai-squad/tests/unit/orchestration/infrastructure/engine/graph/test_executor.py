"""``LangGraphRunExecutor`` (T10) over a scripted ``PhaseExecutionApi``: routing, parallel
fan-out, seat order, resume, stop/cancel/lease semantics (LG-02, LG-03, LG-04, LG-12)."""

import asyncio
from collections import Counter
from collections.abc import Awaitable, Callable, Sequence
from datetime import timedelta

import pytest

from app.modules.orchestration.application.engine.phases.prompts import DebateTurn
from app.modules.orchestration.application.engine.phases.service import PhaseServiceSettings
from app.modules.orchestration.application.engine.run_engine import (
    ExecutionEnd,
    ExecutionResult,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseExecutionApi,
    RunStopped,
    SessionState,
    seat_key,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole
from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.domain.convocation import ConvenedSeat, Convocation
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import FailureReason, Run, RunEngineKind, RunStatus
from app.modules.orchestration.domain.session_plan import PhaseSpec, Seat, SessionPlan
from app.modules.orchestration.domain.session_text import LensContribution
from app.modules.orchestration.domain.step import StepKind, StepStatus
from app.modules.orchestration.domain.workflow import HumanReview
from app.modules.orchestration.infrastructure.engine.graph.executor import (
    GraphExecutorSettings,
    LangGraphRunExecutor,
)
from app.modules.orchestration.infrastructure.engine.graph.topology import recursion_limit
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.shared.application.llm_call_context import challenge_digest, current_call_context
from app.shared.domain.errors import ConcurrentModificationError, LeaseLostError
from app.shared.domain.ids import EntityId
from tests.fakes.clock import FakeClock
from tests.fakes.lease import InMemoryLeaseManager
from tests.fakes.llm import structured, text
from tests.fakes.orchestration_store import InMemoryUnitOfWorkFactory
from tests.unit.orchestration.application.engine.deliverable.deliverable_harness import (
    DeliverableHarness,
)
from tests.unit.orchestration.application.engine.deliverable.test_deliverable_service import (
    EXAMPLE as DELIVERABLE_EXAMPLE,
)
from tests.unit.orchestration.application.engine.deliverable.test_deliverable_service import (
    PHASES as DELIVERABLE_PHASES,
)
from tests.unit.orchestration.application.engine.deliverable.test_deliverable_service import (
    script_sections,
)
from tests.unit.orchestration.application.engine.helpers import make_run
from tests.unit.orchestration.application.engine.phases.phase_harness import (
    ANALISTA,
    CHALLENGE,
    CRITICO,
    OWNER,
    PESQUISADORA,
    PhaseHarness,
    phase,
    plan,
)

FRAME = phase("enquadramento", "frame-challenge")
INQUIRY = phase("leituras", "parallel-inquiry", ANALISTA, CRITICO, PESQUISADORA)
DEBATE = phase("debate", "round-robin", ANALISTA, CRITICO, rounds=("abertura", "réplica"))
EMPTY_DEBATE = phase("debate-vazio", "round-robin")
SYNTHESIS = phase("sintese", "synthesis")
SESSION_PLAN = plan(FRAME, INQUIRY, DEBATE, EMPTY_DEBATE, SYNTHESIS)

type Hook = Callable[[Seat], Awaitable[None]]


def _content(phase: PhaseSpec, text_: str) -> PhaseArtifactContent:
    return PhaseArtifactContent(text=text_, primitive=phase.primitive)


class ScriptedPhaseApi:
    """Records every call; ``lens_hook`` runs inside ``run_lens`` (delay, block, raise)."""

    def __init__(self, world: "World", state: SessionState) -> None:
        self._world = world
        self.state = state
        self.calls: list[tuple[str, ...]] = []
        self.consolidated: list[list[str]] = []
        self.transcripts: list[int] = []
        self.lens_hook: Hook | None = None
        self.close_errors: list[Exception] = []
        self.resume_error: Exception | None = None
        self.deliverable_error: Exception | None = None
        #: Seat keys convened per phase key; a phase not listed convenes every member.
        self.convened: dict[str, frozenset[str]] = {}
        self.in_flight = 0
        self.peak = 0

    async def resume_state(self, run_id: EntityId, *, owner: str) -> SessionState:
        self.calls.append(("resume",))
        if self.resume_error is not None:
            raise self.resume_error
        return self.state

    async def run_orchestrator_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec
    ) -> PhaseArtifactContent:
        self.calls.append(("orchestrator", phase.key))
        return _content(phase, f"orq {phase.key}")

    async def convene(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> Convocation:
        self.calls.append(("convene", phase.key))
        keys = self.convened.get(phase.key, frozenset(seat_key(s) for s in phase.members))
        return Convocation(convened=tuple(ConvenedSeat(k) for k in sorted(keys)))

    async def run_lens(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, seat: Seat
    ) -> LensContribution:
        self.calls.append(("lens", phase.key, seat.expert_key))
        self.in_flight += 1
        self.peak = max(self.peak, self.in_flight)
        try:
            if self.lens_hook is not None:
                await self.lens_hook(seat)
        finally:
            self.in_flight -= 1
        return LensContribution(seat.name, seat.role_id, f"lente {seat.expert_key}")

    async def consolidate(
        self,
        run_id: EntityId,
        *,
        owner: str,
        phase: PhaseSpec,
        contributions: Sequence[LensContribution],
    ) -> PhaseArtifactContent:
        self.calls.append(("consolidate", phase.key))
        self.consolidated.append([c.agent_name for c in contributions])
        return _content(phase, f"consolidado {phase.key}")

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
        self.calls.append(("turn", phase.key, str(round_index), seat.expert_key))
        self.transcripts.append(len(transcript))
        return DebateTurn(str(round_index), seat.name, seat.role_id, f"fala {seat.expert_key}")

    async def consolidate_debate(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, turns: Sequence[DebateTurn]
    ) -> PhaseArtifactContent:
        self.calls.append(("debate", phase.key, str(len(turns))))
        return _content(phase, f"debate {phase.key}")

    async def close_phase(
        self, run_id: EntityId, *, owner: str, phase: PhaseSpec, content: PhaseArtifactContent
    ) -> None:
        if self.close_errors:
            raise self.close_errors.pop(0)
        self.calls.append(("close", phase.key, content.text))

    async def skip_phase(self, run_id: EntityId, *, owner: str, phase: PhaseSpec) -> None:
        self.calls.append(("skip", phase.key))

    async def build_deliverable(
        self, run_id: EntityId, *, owner: str
    ) -> DeliverableArtifactContent | None:
        self.calls.append(("deliverable",))
        if self.deliverable_error is not None:
            raise self.deliverable_error
        return None

    async def finish(self, run_id: EntityId, *, owner: str) -> None:
        self.calls.append(("finish",))
        run = self._world.run
        run.complete(now=self._world.clock.now())
        run.version += 1

    def of(self, kind: str) -> list[tuple[str, ...]]:
        return [call for call in self.calls if call[0] == kind]


class RecordingFailer:
    def __init__(self, world: "World") -> None:
        self._world = world
        self.failures: list[str] = []

    async def fail_run(
        self, run_id: EntityId, *, owner: str, reason: FailureReason | str, message: str
    ) -> None:
        self.failures.append(str(reason))
        self._world.run.fail(reason, message, now=self._world.clock.now())


class CountingLease(InMemoryLeaseManager):
    renewals = 0

    async def renew(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        self.renewals += 1
        return await super().renew(run_id, owner=owner, ttl=ttl)


class World:
    def __init__(
        self,
        session_plan: SessionPlan = SESSION_PLAN,
        *,
        index: int = 0,
        lenses_done: dict[str, LensContribution] | None = None,
        turns_done: dict[tuple[int, str], DebateTurn] | None = None,
        lens_concurrency: int = 4,
        renew_interval: timedelta | None = None,
    ) -> None:
        self.clock = FakeClock()
        self.uow = InMemoryUnitOfWorkFactory()
        self.lease = CountingLease(self.uow.state, self.clock)
        self.run_id = make_run(engine=RunEngineKind.GRAPH).id
        self.uow.state.runs[self.run_id] = make_run(engine=RunEngineKind.GRAPH)
        state = SessionState(
            run_id=self.run_id,
            status=RunStatus.RUNNING,
            current_step_index=index,
            plan=session_plan,
            challenge="desafio",
            lenses_done=lenses_done or {},
            turns_done=turns_done or {},
        )
        self.api = ScriptedPhaseApi(self, state)
        self.failer = RecordingFailer(self)
        port: PhaseExecutionApi = self.api
        self.executor = LangGraphRunExecutor(
            api=port,
            lease=self.lease,
            uow_factory=self.uow,
            failer=self.failer,
            settings=GraphExecutorSettings(
                lease_ttl=timedelta(seconds=60),
                lens_concurrency=lens_concurrency,
                renew_interval=renew_interval,
            ),
        )

    @property
    def run(self) -> Run:
        return self.uow.state.runs[self.run_id]

    async def execute(self) -> ExecutionResult:
        return await self.executor.execute(self.run_id, owner=OWNER)


# --- routing --------------------------------------------------------------------------------


async def test_a_run_walks_every_phase_by_its_route_and_finishes() -> None:
    world = World()

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    calls = world.api.calls
    assert calls[0] == ("resume",)
    assert calls[1:3] == [
        ("orchestrator", "enquadramento"),
        ("close", "enquadramento", "orq enquadramento"),
    ]
    lenses = [c for c in calls if c[0] == "lens"]
    assert sorted(c[2] for c in lenses) == ["analista", "critico", "pesquisadora"]
    assert ("consolidate", "leituras") in calls
    # Round-robin: rounds x members in order, each turn sees the transcript so far.
    assert world.api.of("turn") == [
        ("turn", "debate", "0", "analista"),
        ("turn", "debate", "0", "critico"),
        ("turn", "debate", "1", "analista"),
        ("turn", "debate", "1", "critico"),
    ]
    assert world.api.transcripts == [0, 1, 2, 3]
    assert ("debate", "debate", "4") in calls
    # A round-robin with no member produces no artifact: skipped.
    assert ("skip", "debate-vazio") in calls
    assert [c[1] for c in world.api.of("close")] == [
        "enquadramento",
        "leituras",
        "debate",
        "sintese",
    ]
    # W6: the deliverable node runs after the last phase, then finish completes the run.
    assert calls[-2:] == [("deliverable",), ("finish",)]
    assert world.run.lease_owner is None  # released


async def test_a_run_resumed_past_its_last_phase_builds_the_deliverable_then_finishes() -> None:
    # Crashed between the last close_phase and finish: the run sits RUNNING at
    # index == len(phases) and the route goes straight to the deliverable.
    world = World(index=len(SESSION_PLAN.phases))

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    assert world.api.calls == [("resume",), ("deliverable",), ("finish",)]


async def test_a_run_stopped_in_the_deliverable_is_not_finished() -> None:
    world = World(plan(FRAME))
    world.api.deliverable_error = RunStopped(RunStatus.FAILED, "llm_provider_unavailable")

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.FAILED)
    assert world.api.of("finish") == []


async def test_lenses_run_in_parallel_up_to_the_lens_concurrency() -> None:
    world = World(plan(INQUIRY), lens_concurrency=2)
    started = asyncio.Event()

    async def overlap(seat: Seat) -> None:
        if world.api.in_flight >= 2:
            started.set()
        await asyncio.wait_for(started.wait(), timeout=2)

    world.api.lens_hook = overlap

    result = await world.execute()

    assert result.status is RunStatus.COMPLETED
    assert world.api.peak == 2  # parallel, but never above SESSION_LENS_CONCURRENCY


async def test_consolidation_keeps_the_plan_seat_order_not_the_completion_order() -> None:
    world = World(plan(INQUIRY))
    delays = {"analista": 0.06, "critico": 0.03, "pesquisadora": 0.0}

    async def slow_first(seat: Seat) -> None:
        await asyncio.sleep(delays[seat.expert_key])

    world.api.lens_hook = slow_first

    await world.execute()

    assert world.api.consolidated == [[ANALISTA.name, CRITICO.name, PESQUISADORA.name]]


# --- resume (LG-03) -------------------------------------------------------------------------


async def test_resume_mid_fan_out_does_not_send_the_cached_lenses_again() -> None:
    cached = LensContribution(ANALISTA.name, ANALISTA.role_id, "já gravada")
    world = World(index=1, lenses_done={seat_key(ANALISTA): cached})

    result = await world.execute()

    assert result.status is RunStatus.COMPLETED
    assert ("orchestrator", "enquadramento") not in world.api.calls  # phase 0 already closed
    assert sorted(c[2] for c in world.api.of("lens")) == ["critico", "pesquisadora"]
    assert world.api.consolidated[0] == [ANALISTA.name, CRITICO.name, PESQUISADORA.name]


async def test_resume_with_every_lens_cached_goes_straight_to_consolidation() -> None:
    done = {seat_key(s): LensContribution(s.name, s.role_id, "ok") for s in INQUIRY.members}
    world = World(plan(INQUIRY), lenses_done=done)

    await world.execute()

    assert world.api.of("lens") == []
    assert world.api.of("consolidate") == [("consolidate", "leituras")]


async def test_resume_mid_debate_reuses_the_persisted_turns() -> None:
    first = DebateTurn("0", ANALISTA.name, ANALISTA.role_id, "fala gravada")
    world = World(plan(DEBATE), turns_done={(0, seat_key(ANALISTA)): first})

    await world.execute()

    assert [c[2:] for c in world.api.of("turn")] == [
        ("0", "critico"),
        ("1", "analista"),
        ("1", "critico"),
    ]
    assert world.api.transcripts == [1, 2, 3]  # the cached turn is in the transcript


def test_recursion_limit_follows_the_design_formula() -> None:
    # frame 3 + inquiry 3+3 (+1 convene) + debate 3+2*2 + empty debate 3 + synthesis 3 + 10
    assert recursion_limit(SESSION_PLAN) == 3 + 7 + 7 + 3 + 3 + 10


# --- the phase convocation (CONV-03) --------------------------------------------------------


async def test_only_the_convened_seats_run_and_are_consolidated_in_plan_order() -> None:
    world = World(plan(INQUIRY))
    world.api.convened["leituras"] = frozenset({seat_key(PESQUISADORA), seat_key(ANALISTA)})

    result = await world.execute()

    assert result.status is RunStatus.COMPLETED
    assert world.api.of("convene") == [("convene", "leituras")]
    assert sorted(c[2] for c in world.api.of("lens")) == ["analista", "pesquisadora"]
    assert world.api.consolidated == [[ANALISTA.name, PESQUISADORA.name]]


async def test_only_lens_phases_are_convened() -> None:
    world = World()

    await world.execute()

    assert world.api.of("convene") == [("convene", "leituras")]
    calls = world.api.calls
    assert calls.index(("convene", "leituras")) < min(calls.index(c) for c in world.api.of("lens"))


async def test_resume_mid_fan_out_reconvenes_from_the_store_and_skips_cached_lenses() -> None:
    cached = LensContribution(ANALISTA.name, ANALISTA.role_id, "já gravada")
    world = World(plan(INQUIRY), lenses_done={seat_key(ANALISTA): cached})
    world.api.convened["leituras"] = frozenset({seat_key(ANALISTA), seat_key(CRITICO)})

    await world.execute()

    assert [c[2] for c in world.api.of("lens")] == ["critico"]
    assert world.api.consolidated == [[ANALISTA.name, CRITICO.name]]


# --- stop, cancel, lease (LG-04) ------------------------------------------------------------


async def test_run_stopped_in_a_lens_stops_the_graph_without_closing_the_phase() -> None:
    world = World(plan(INQUIRY))
    blocked = asyncio.Event()
    cancelled: list[str] = []

    async def stop_on_critic(seat: Seat) -> None:
        if seat.expert_key == "critico":
            await asyncio.sleep(0.01)
            raise RunStopped(RunStatus.CANCELLED, "run_not_running")
        try:
            blocked.set()
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(seat.expert_key)
            raise

    world.api.lens_hook = stop_on_critic

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.CANCELLED)
    assert world.api.of("consolidate") == [] and world.api.of("close") == []
    assert sorted(cancelled) == ["analista", "pesquisadora"]  # siblings cancelled
    assert world.failer.failures == []


async def test_resume_of_a_run_that_is_not_running_is_not_acquired() -> None:
    world = World()
    world.api.resume_error = RunStopped(RunStatus.CANCELLED, "run_not_running")

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.NOT_ACQUIRED, RunStatus.CANCELLED)


async def test_a_run_held_by_another_worker_is_not_acquired() -> None:
    world = World()
    assert await world.lease.acquire(world.run_id, owner="other", ttl=timedelta(seconds=60))

    result = await world.execute()

    assert result.end is ExecutionEnd.NOT_ACQUIRED
    assert world.api.calls == []


async def test_shutdown_cancellation_propagates_and_releases_the_lease() -> None:
    world = World(plan(INQUIRY))
    blocked = asyncio.Event()
    cancelled: list[str] = []

    async def block(seat: Seat) -> None:
        try:
            blocked.set()
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(seat.expert_key)
            raise

    world.api.lens_hook = block
    task = asyncio.create_task(world.execute())
    await asyncio.wait_for(blocked.wait(), timeout=2)
    await asyncio.sleep(0.01)
    task.cancel()

    with pytest.raises(asyncio.CancelledError):
        await task
    assert sorted(cancelled) == ["analista", "critico", "pesquisadora"]
    # Released: the RUNNING run went back to QUEUED for another worker to resume.
    assert world.run.status is RunStatus.QUEUED
    assert world.run.lease_owner is None
    assert world.failer.failures == []


async def test_the_lease_is_renewed_while_the_graph_runs() -> None:
    world = World(plan(INQUIRY), renew_interval=timedelta(milliseconds=5))

    async def slow(seat: Seat) -> None:
        await asyncio.sleep(0.05)

    world.api.lens_hook = slow

    result = await world.execute()

    assert result.status is RunStatus.COMPLETED
    assert world.lease.renewals >= 3


async def test_a_refused_renewal_cancels_the_graph_as_lease_lost() -> None:
    world = World(plan(INQUIRY), renew_interval=timedelta(milliseconds=5))
    cancelled: list[str] = []

    async def block(seat: Seat) -> None:
        world.run.lease_owner = "thief"  # another worker took the run over
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(seat.expert_key)
            raise

    world.api.lens_hook = block

    result = await asyncio.wait_for(world.execute(), timeout=2)

    assert result.end is ExecutionEnd.LEASE_LOST
    assert len(cancelled) == 3
    assert world.run.lease_owner == "thief"  # never released on behalf of the new owner


async def test_a_renewal_refused_by_a_pause_is_not_a_lost_lease() -> None:
    """PAU-03: the pause keeps the lease but stops its renewal; the keeper must not take that
    for a takeover. The graph stops through the phase service (``RunStopped``), not here."""
    world = World(plan(INQUIRY), renew_interval=timedelta(milliseconds=5))
    released = asyncio.Event()

    async def pause_then_wait(seat: Seat) -> None:
        if world.run.status is RunStatus.RUNNING:
            world.run.pause(now=world.clock.now())
        await asyncio.sleep(0.05)  # several refused renewals
        released.set()
        # What the phase service raises at its next safe point (PhaseSteps.guard).
        raise RunStopped(RunStatus.PAUSED, "run_not_running")

    world.api.lens_hook = pause_then_wait

    result = await asyncio.wait_for(world.execute(), timeout=2)

    assert released.is_set()
    assert result.end is ExecutionEnd.STOPPED
    assert result.status is RunStatus.PAUSED
    assert world.run.status is RunStatus.PAUSED
    assert world.run.lease_owner is None  # released by the worker, as a running run would be


async def test_lease_lost_inside_a_node_ends_as_lease_lost() -> None:
    world = World()
    world.api.close_errors = [LeaseLostError("fenced")]

    result = await world.execute()

    assert result.end is ExecutionEnd.LEASE_LOST
    assert world.failer.failures == []


async def test_a_concurrent_change_restarts_the_graph_from_the_database() -> None:
    world = World(plan(FRAME, SYNTHESIS))
    world.api.close_errors = [ConcurrentModificationError("version")]

    result = await world.execute()

    assert result.status is RunStatus.COMPLETED
    assert len(world.api.of("resume")) == 2
    assert world.api.of("orchestrator") == [
        ("orchestrator", "enquadramento"),  # interrupted by the conflict
        ("orchestrator", "enquadramento"),  # replayed (the service answers it from the db)
        ("orchestrator", "sintese"),
    ]


async def test_an_unexpected_error_fails_the_run_as_unrecoverable() -> None:
    world = World()
    world.api.close_errors = [RuntimeError("bug")]

    result = await world.execute()

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.FAILED)
    assert world.failer.failures == [FailureReason.UNRECOVERABLE_ERROR]
    assert world.run.lease_owner is None


def test_settings_are_validated() -> None:
    with pytest.raises(ValueError, match="lens_concurrency"):
        GraphExecutorSettings(lease_ttl=timedelta(seconds=1), lens_concurrency=0)
    with pytest.raises(ValueError, match="lease_ttl"):
        GraphExecutorSettings(lease_ttl=timedelta(0), lens_concurrency=1)
    with pytest.raises(ValueError, match="renew_interval"):
        GraphExecutorSettings(
            lease_ttl=timedelta(seconds=1), lens_concurrency=1, renew_interval=timedelta(0)
        )
    assert (
        GraphExecutorSettings(lease_ttl=timedelta(seconds=3), lens_concurrency=1).renew_every == 1
    )


# --- over the real phase service (in-memory fakes) ------------------------------------------


async def test_the_real_phase_service_completes_a_session_with_a_phase_artifact_each() -> None:
    harness = PhaseHarness(plan(FRAME, INQUIRY, DEBATE, SYNTHESIS))
    harness.orchestrator(*(text(f"orq {n}") for n in range(4)))
    harness.participant(*(text(f"lente {n}") for n in range(7)))
    run_id = await harness.start_run()
    executor = LangGraphRunExecutor(
        api=harness.service,
        lease=harness.lease,
        uow_factory=harness.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )

    result = await executor.execute(run_id, owner=OWNER)

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    phases = [s for s in harness.steps(run_id) if s.kind is StepKind.PHASE]
    assert [s.workflow_step_key for s in phases] == [
        "enquadramento",
        "leituras",
        "debate",
        "sintese",
    ]
    assert all(s.status is StepStatus.SUCCEEDED for s in harness.steps(run_id))
    assert len([s for s in harness.steps(run_id) if s.kind is StepKind.LENS]) == 3
    assert len([s for s in harness.steps(run_id) if s.kind is StepKind.TURN]) == 4
    assert harness.run(run_id).current_step_index == 4
    # No template (no deliverable service): no DELIVERABLE step, the run still completes.
    assert [s for s in harness.steps(run_id) if s.kind is StepKind.DELIVERABLE] == []


async def test_a_marked_phase_ends_the_graph_waiting_and_the_approval_resumes_the_next_one() -> (
    None
):
    # HITL-02/04: the graph stops right after the paused phase, the lease is released, and the
    # run resumed by the approval goes on from the next phase without redoing the paused one.
    gated = phase(FRAME.key, FRAME.primitive, human_review=HumanReview.MANUAL)
    harness = PhaseHarness(plan(gated, SYNTHESIS))
    harness.orchestrator(text("Briefing."), text("Readout."))
    run_id = await harness.start_run()
    executor = LangGraphRunExecutor(
        api=harness.service,
        lease=harness.lease,
        uow_factory=harness.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )

    first = await executor.execute(run_id, owner=OWNER)

    assert (first.end, first.status) == (ExecutionEnd.STOPPED, RunStatus.WAITING_HUMAN)
    assert [s.workflow_step_key for s in harness.steps(run_id)] == [FRAME.key]
    assert len(harness.requests(LlmCallRole.ORCHESTRATOR)) == 1

    await harness.approve_gate(run_id, "Foque em PMEs.")
    second = await executor.execute(run_id, owner=OWNER)

    assert (second.end, second.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    assert [s.workflow_step_key for s in harness.steps(run_id)] == [FRAME.key, SYNTHESIS.key]
    assert len(harness.requests(LlmCallRole.ORCHESTRATOR)) == 2


class _UsageRecorder:
    def __init__(self) -> None:
        self.events: list[UsageEvent] = []

    def publish(self, event: UsageEvent) -> None:
        self.events.append(event)


async def test_every_llm_call_of_a_graph_run_reaches_the_usage_ledger() -> None:
    """LU-01/05/06: the scope opened around the run crosses the LangGraph nodes, the
    parallel lenses included; the operation follows the call site."""
    harness = PhaseHarness(plan(FRAME, INQUIRY, DEBATE, SYNTHESIS))
    harness.orchestrator(*(text(f"orq {n}") for n in range(4)))
    harness.participant(*(text(f"lente {n}") for n in range(7)))
    recorder = _UsageRecorder()
    harness.service._llm = UsageReportingLlmGateway(harness.llm, recorder)
    run_id = await harness.start_run()
    executor = LangGraphRunExecutor(
        api=harness.service,
        lease=harness.lease,
        uow_factory=harness.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )

    result = await executor.execute(run_id, owner=OWNER)

    assert result.status is RunStatus.COMPLETED
    run = harness.run(run_id)
    assert len(recorder.events) == len(harness.llm.requests)
    assert {(e.tenant_id, e.correlation_id) for e in recorder.events} == {
        (run.tenant_id, str(run_id))
    }
    # ``created_by`` of the fake run is not a UUID: the ledger gets no user (RN-035).
    assert {e.user_id for e in recorder.events} == {None}
    operations = Counter(e.operation for e in recorder.events)
    assert operations["squad_spawn"] == 3
    assert operations["squad_round_robin"] == 4
    assert operations["squad_orchestration"] == len(harness.requests(LlmCallRole.ORCHESTRATOR))
    assert set(operations) == {"squad_spawn", "squad_round_robin", "squad_orchestration"}


async def test_every_llm_call_of_a_graph_run_carries_the_call_log_context() -> None:
    """RL-11/12/13 and RL-07: the context bound before the graph task reaches every node (the
    parallel lenses included) and each unit call says its phase, kind and seat."""
    harness = PhaseHarness(plan(FRAME, INQUIRY, DEBATE, SYNTHESIS))
    harness.orchestrator(*(text(f"orq {n}") for n in range(4)))
    harness.participant(*(text(f"lente {n}") for n in range(7)))
    run_id = await harness.start_run(created_by_name="Ana Lima")
    executor = LangGraphRunExecutor(
        api=harness.service,
        lease=harness.lease,
        uow_factory=harness.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )

    result = await executor.execute(run_id, owner=OWNER)

    assert result.status is RunStatus.COMPLETED
    contexts = harness.llm.contexts
    assert len(contexts) == len(harness.llm.requests)
    assert all(c is not None for c in contexts)
    bound = {(c.run_id, c.user_name, c.challenge_digest) for c in contexts if c is not None}
    assert bound == {(str(run_id), "Ana Lima", challenge_digest(CHALLENGE))}
    details = [c.detail or "" for c in contexts if c is not None]
    lenses = [d for d in details if d.startswith("fase leituras · lente · ")]
    assert len(lenses) == 3
    assert not any(" · prompt " in d for d in details)
    assert any(d.startswith("fase debate · turno de debate · ") for d in details)
    assert current_call_context() is None


async def test_the_real_phase_service_convenes_the_lens_phase_before_its_lenses() -> None:
    harness = PhaseHarness(
        plan(FRAME, INQUIRY), settings=PhaseServiceSettings(max_step_attempts=3, convene=True)
    )
    convocation = {
        "convocados": [
            {"assento": seat_key(CRITICO)},
            {"assento": seat_key(PESQUISADORA)},
        ],
        "dispensados": [{"assento": seat_key(ANALISTA), "motivo": "redundante"}],
        "justificativa": "duas lentes bastam",
    }
    harness.orchestrator(text("orq frame"), structured(convocation), text("consolidado"))
    harness.participant(text("lente crítico"), text("lente pesquisadora"))
    run_id = await harness.start_run()
    executor = LangGraphRunExecutor(
        api=harness.service,
        lease=harness.lease,
        uow_factory=harness.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )

    result = await executor.execute(run_id, owner=OWNER)

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    steps = harness.steps(run_id)
    lenses = [s.participant_key for s in steps if s.kind is StepKind.LENS]
    assert sorted(lenses) == ["critico", "pesquisadora"]
    (convene,) = [s for s in steps if s.kind is StepKind.ORCHESTRATION]
    assert convene.workflow_step_key == "leituras"
    assert convene.sequence < min(s.sequence for s in steps if s.kind is StepKind.LENS)
    assert all(s.status is StepStatus.SUCCEEDED for s in steps)


def _deliverable_executor(h: DeliverableHarness) -> LangGraphRunExecutor:
    return LangGraphRunExecutor(
        api=h.api,
        lease=h.lease,
        uow_factory=h.uow_factory,
        failer=_HarnessFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )


async def test_resume_after_the_last_phase_builds_the_deliverable_and_completes() -> None:
    # The real phase + deliverable services: the run is seeded as a crash right after the
    # last close_phase left it (RUNNING, index == len(phases)).
    h = DeliverableHarness(phases=DELIVERABLE_PHASES, example=DELIVERABLE_EXAMPLE)
    script_sections(h)
    run_id = await h.start_run()

    result = await _deliverable_executor(h).execute(run_id, owner=OWNER)

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.SUCCEEDED
    assert DeliverableArtifactContent.from_json(h.stored(step)).rendered


async def test_resume_after_the_deliverable_finishes_without_calling_the_llm() -> None:
    # Crashed between the deliverable and finish: the SUCCEEDED step is returned cached.
    h = DeliverableHarness(phases=DELIVERABLE_PHASES, example=DELIVERABLE_EXAMPLE)
    script_sections(h)
    run_id = await h.start_run()
    built = await h.build(run_id)
    calls = len(h.llm.requests)

    result = await _deliverable_executor(h).execute(run_id, owner=OWNER)

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    assert len(h.llm.requests) == calls and len(h.renderer.calls) == 1
    (step,) = h.deliverable_steps(run_id)
    assert DeliverableArtifactContent.from_json(h.stored(step)) == built


class _HarnessFailer:
    async def fail_run(
        self, run_id: EntityId, *, owner: str, reason: FailureReason | str, message: str
    ) -> None:
        raise AssertionError(f"unexpected failure: {reason} {message}")
