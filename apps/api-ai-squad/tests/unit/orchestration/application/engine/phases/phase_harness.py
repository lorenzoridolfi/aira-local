"""A ``SessionPhaseService`` wired to the in-memory fakes, plus a session plan for its tests."""

from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import timedelta
from decimal import Decimal

from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.service import (
    PhaseServiceSettings,
    SessionPhaseService,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseExecutionApi,
)
from app.modules.orchestration.application.ports.outbound.knowledge import KnowledgeBase
from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole, LlmRequest
from app.modules.orchestration.application.ports.outbound.llm_call_log import CallRecorder
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, RunLimits, RunStatus
from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
)
from app.modules.orchestration.domain.step import RunStep
from app.modules.orchestration.domain.workflow import HumanReview
from app.shared.domain.ids import EntityId
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.lease import InMemoryLeaseManager
from tests.fakes.llm import FakeLlmGateway, ScriptedResponse
from tests.fakes.messaging import InMemoryRunEventStream
from tests.fakes.orchestration_store import InMemoryUnitOfWorkFactory
from tests.fakes.session_catalog import InMemorySessionCatalog, InMemorySessionMaterial
from tests.unit.orchestration.application.engine.helpers import make_run

OWNER = "worker-1"
WORKFLOW_ID = 10
TENANT = "tenant-a"
CHALLENGE = "Como crescer no Nordeste?"
WORD_CAP = 250

ANALISTA = Seat(
    expert_key="analista",
    version=2,
    name="Ana Analista",
    role_id="analyst",
    persona="Você é a analista.",
)
CRITICO = Seat(
    expert_key="critico",
    version=1,
    name="Caio Crítico",
    role_id="critic",
    persona="Você é o crítico.",
)
PESQUISADORA = Seat(
    expert_key="pesquisadora",
    version=1,
    name="Pia Pesquisadora",
    role_id="researcher",
    persona="Você pesquisa.",
    dossier_slices=(SeatSlice("mercado/nordeste.md", "dados do Nordeste"),),
    methods=(SeatMethod("swot", "matriz SWOT"),),
)
SINTETIZADOR = Seat(
    expert_key="sintetizador",
    version=1,
    name="Sil Sintetizador",
    role_id="synthesizer",
    persona="Você sintetiza.",
)


def phase(
    key: str,
    primitive: str,
    *members: Seat,
    ordinal: int = 0,
    consolidate: ConsolidateMode = ConsolidateMode.SYNTHESIZE,
    rounds: tuple[str, ...] = (),
    gate: str | None = None,
    tasks: dict[str, str] | None = None,
    participants: tuple[str, ...] = (),
    human_review: HumanReview = HumanReview.NEVER,
    inject_methods: int | None = None,
) -> PhaseSpec:
    return PhaseSpec(
        key=key,
        name=f"Fase {key}",
        ordinal=ordinal,
        primitive=primitive,
        members=members,
        consolidate=consolidate,
        rounds=rounds,
        gate=gate,
        tasks=tasks or {},
        participants=participants,
        human_review=human_review,
        inject_methods=inject_methods,
    )


def plan(*phases: PhaseSpec, synthesizer: Seat | None = None) -> SessionPlan:
    ordered = tuple(
        PhaseSpec(
            key=p.key,
            name=p.name,
            ordinal=index,
            primitive=p.primitive,
            members=p.members,
            tasks=p.tasks,
            rounds=p.rounds,
            variant=p.variant,
            consolidate=p.consolidate,
            gate=p.gate,
            participants=p.participants,
            artifact=p.artifact,
            human_review=p.human_review,
            inject_methods=p.inject_methods,
        )
        for index, p in enumerate(phases)
    )
    return SessionPlan(
        squad_name="Comitê",
        orchestrator_title="Facilitadora",
        language="pt-BR",
        synthesizer=synthesizer,
        phases=ordered,
    )


class CountingLimiter:
    """Counts the slots taken (one per model call)."""

    def __init__(self) -> None:
        self.slots = 0

    def slot(self) -> AbstractAsyncContextManager[None]:
        return self._slot()

    @asynccontextmanager
    async def _slot(self) -> AsyncIterator[None]:
        self.slots += 1
        yield


class PhaseHarness:
    def __init__(
        self,
        session_plan: SessionPlan,
        *,
        settings: PhaseServiceSettings | None = None,
        knowledge: KnowledgeBase | None = None,
        call_recorder: CallRecorder | None = None,
    ) -> None:
        self.plan = session_plan
        self.clock = FakeClock()
        self.uow_factory = InMemoryUnitOfWorkFactory()
        self.lease = InMemoryLeaseManager(self.uow_factory.state, self.clock)
        self.catalog = InMemorySessionCatalog()
        self.catalog.add(WORKFLOW_ID, session_plan)
        self.material = InMemorySessionMaterial()
        self.llm = FakeLlmGateway()
        self.limiter = CountingLimiter()
        self.events = InMemoryRunEventStream()
        self.settings = settings or PhaseServiceSettings(max_step_attempts=3)
        self.service = SessionPhaseService(
            uow_factory=self.uow_factory,
            catalog=self.catalog,
            material=self.material,
            llm=self.llm,
            rate_limiter=self.limiter,
            prompts=build_session_prompt_builder(SessionPromptConfig(spawn_word_cap=WORD_CAP)),
            events=self.events,
            clock=self.clock,
            ids=SequentialIdGenerator(),
            settings=self.settings,
            knowledge=knowledge,
            call_recorder=call_recorder,
        )
        # Static proof that the service implements the inbound port.
        self.api: PhaseExecutionApi = self.service

    async def start_run(
        self,
        *,
        limits: RunLimits | None = None,
        created_by_name: str | None = None,
        run_input: JsonObject | None = None,
    ) -> EntityId:
        overrides: dict[str, object] = {
            "workflow_id": WORKFLOW_ID,
            "tenant_id": TENANT,
            "input": run_input if run_input is not None else {"challenge": CHALLENGE},
            "created_by_name": created_by_name,
            "now": self.clock.now(),
        }
        if limits is not None:
            overrides["limits"] = limits
        run = make_run(**overrides)
        async with self.uow_factory() as uow:
            await uow.runs.add(run)
            await uow.commit()
        assert await self.lease.acquire(run.id, owner=OWNER, ttl=timedelta(seconds=60))
        return run.id

    def cancel(self, run_id: EntityId) -> None:
        """A concurrent ``CancelRun`` committed behind the service's back."""
        run = self.uow_factory.state.runs[run_id]
        run.cancel(now=self.clock.now())
        run.version += 1

    def pause(self, run_id: EntityId) -> None:
        """A concurrent ``PauseRun`` committed behind the service's back (PAU-03)."""
        run = self.uow_factory.state.runs[run_id]
        run.pause(now=self.clock.now())
        run.version += 1

    # --- scripting ----------------------------------------------------------------------

    def orchestrator(self, *responses: ScriptedResponse) -> None:
        self.llm.script(LlmCallRole.ORCHESTRATOR, *responses)

    def participant(self, *responses: ScriptedResponse) -> None:
        self.llm.script(LlmCallRole.PARTICIPANT, *responses)

    def requests(self, role: LlmCallRole) -> list[LlmRequest]:
        return self.llm.requests_for(role)

    # --- inspection ---------------------------------------------------------------------

    def run(self, run_id: EntityId) -> Run:
        return self.uow_factory.state.runs[run_id]

    def status(self, run_id: EntityId) -> RunStatus:
        return self.run(run_id).status

    def steps(self, run_id: EntityId) -> list[RunStep]:
        return sorted(
            (s for s in self.uow_factory.state.steps.values() if s.run_id == run_id),
            key=lambda s: s.sequence,
        )

    def artifact(self, step: RunStep) -> Artifact:
        assert step.artifact_id is not None
        return self.uow_factory.state.artifacts[step.artifact_id]

    async def approve_gate(self, run_id: EntityId, answer: str) -> None:
        """The user answers the open gate (``ApproveSessionGate``) and a worker takes the run
        again."""
        async with self.uow_factory() as uow:
            request = await uow.human_requests.get_open_for_run(run_id)
            run = await uow.runs.get(run_id)
            assert request is not None and run is not None
            request.answer_with(answer, answered_by="user-1", now=self.clock.now())
            run.resume_after_human(now=self.clock.now())
            await uow.human_requests.save(request)
            await uow.runs.save(run, owner=None)
            await uow.commit()
        assert await self.lease.acquire(run_id, owner=OWNER, ttl=timedelta(seconds=60))

    def event_types(self, run_id: EntityId) -> list[str]:
        return [str(t) for t in self.events.types(run_id)]


def limits(**overrides: object) -> RunLimits:
    values: dict[str, object] = {
        "max_steps": 50,
        "max_total_tokens": 500_000,
        "max_cost_usd": Decimal("5"),
        "max_repeated_delegations": 2,
    }
    values.update(overrides)
    return RunLimits(**values)  # type: ignore[arg-type]
