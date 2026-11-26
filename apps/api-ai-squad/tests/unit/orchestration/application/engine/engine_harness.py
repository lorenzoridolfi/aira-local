"""A ``RunEngine`` wired to the in-memory fakes, plus scripting helpers for its tests."""

from dataclasses import replace
from datetime import timedelta
from decimal import Decimal

from app.modules.orchestration.application.engine.context_builder import ContextBuilder
from app.modules.orchestration.application.engine.dossier_policy import DossierContextPolicy
from app.modules.orchestration.application.engine.orchestrator_turn import OrchestratorTurn
from app.modules.orchestration.application.engine.participant_turn import ParticipantTurn
from app.modules.orchestration.application.engine.prompt_files import FilePromptRepository
from app.modules.orchestration.application.engine.run_engine import (
    EngineSettings,
    ExecutionResult,
    RunEngine,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole, LlmResult
from app.modules.orchestration.application.ports.outbound.llm_call_log import CallRecorder
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.run import Run, RunLimits, RunStatus, Usage
from app.modules.orchestration.domain.step import RunStep
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts, build_fake_ports
from tests.fakes.llm import ScriptedResponse, structured

from .helpers import make_method, make_participant, make_run, make_workflow

OWNER = "worker-1"
LEASE_TTL = timedelta(seconds=120)
EVENT_STREAM_TTL = timedelta(hours=24)
MAX_STEP_ATTEMPTS = 3

ANALISTA = make_participant("analista", make_method("swot", description="Matriz SWOT"))
ESTRATEGISTA = make_participant("estrategista", make_method("plano", description="Plano"))


def decision(
    action: str,
    *,
    participant: str | None = None,
    method: str | None = None,
    instructions: str | None = None,
    dossier_ids: tuple[int, ...] = (),
    rationale: str = "porque sim",
    usage: Usage | None = None,
) -> LlmResult:
    """A structured orchestrator answer."""
    return structured(
        {
            "action": action,
            "participant_key": participant,
            "method_key": method,
            "instructions": instructions,
            "dossier_ids": list[JsonValue](dossier_ids),
            "rationale": rationale,
        },
        usage=usage,
    )


def delegate_to(
    participant: str = "analista",
    method: str = "swot",
    instructions: str = "Faça o SWOT do Nordeste",
    dossier_ids: tuple[int, ...] = (1,),
    usage: Usage | None = None,
) -> LlmResult:
    return decision(
        "DELEGATE",
        participant=participant,
        method=method,
        instructions=instructions,
        dossier_ids=dossier_ids,
        usage=usage,
    )


def task_answer(
    text: str = "resultado",
    *,
    summary: str = "resumo da tarefa",
    citations: tuple[str, ...] = (),
    usage: Usage | None = None,
) -> LlmResult:
    """A structured participant answer in the default method schema."""
    output: JsonObject = {
        "result": {"text": text},
        "summary": summary,
        "citations": list[JsonValue](citations),
    }
    return structured(output, usage=usage)


class EngineHarness:
    def __init__(
        self,
        *,
        workflow: Workflow | None = None,
        full_context_max_tokens: int = 30_000,
        search_top_k: int = 8,
        history_max_chars: int = 12_000,
        call_recorder: CallRecorder | None = None,
    ) -> None:
        self.ports: FakePorts = build_fake_ports()
        self.workflow = workflow or make_workflow()
        self.ports.workflows.add(self.workflow)
        self.ports.catalog.add(ANALISTA)
        self.ports.catalog.add(ESTRATEGISTA)
        self.ports.dossiers.add_dossier(1, "Pesquisa Nordeste", ["Mercado cresce 12% ao ano."])
        self.ports.dossiers.add_dossier(2, "Concorrentes", ["Concorrente X lidera."])
        builder = ContextBuilder(FilePromptRepository(), history_max_chars=history_max_chars)
        self.orchestrator_turn = OrchestratorTurn(
            llm=self.ports.llm,
            rate_limiter=self.ports.rate_limiter,
            catalog=self.ports.catalog,
            dossiers=self.ports.dossiers,
            context_builder=builder,
        )
        self.participant_turn = ParticipantTurn(
            llm=self.ports.llm,
            rate_limiter=self.ports.rate_limiter,
            catalog=self.ports.catalog,
            dossier_policy=DossierContextPolicy(
                self.ports.dossiers,
                self.ports.dossiers,
                full_context_max_tokens=full_context_max_tokens,
                top_k=search_top_k,
            ),
            retriever=self.ports.dossiers,
            context_builder=builder,
            schema_validator=self.ports.schema_validator,
            search_top_k=search_top_k,
            call_recorder=call_recorder,
            clock=self.ports.clock.now,
        )
        self.engine = RunEngine(
            uow_factory=self.ports.uow_factory,
            lease=self.ports.lease,
            workflows=self.ports.workflows,
            events=self.ports.events,
            orchestrator_turn=self.orchestrator_turn,
            participant_turn=self.participant_turn,
            clock=self.ports.clock,
            ids=self.ports.ids,
            settings=EngineSettings(
                lease_ttl=LEASE_TTL,
                max_step_attempts=MAX_STEP_ATTEMPTS,
                event_stream_ttl=EVENT_STREAM_TTL,
            ),
        )

    # --- setup ------------------------------------------------------------------------------

    async def create_run(self, **overrides: object) -> EntityId:
        values: dict[str, object] = {"now": self.ports.clock.now()}
        values.update(overrides)
        run = make_run(**values)
        async with self.ports.uow_factory() as uow:
            await uow.runs.add(run)
            await uow.commit()
        return run.id

    async def create_run_with_limits(self, **limits: object) -> EntityId:
        base = RunLimits(
            max_steps=50,
            max_total_tokens=500_000,
            max_cost_usd=Decimal("5"),
            max_repeated_delegations=2,
        )
        return await self.create_run(limits=replace(base, **limits))  # type: ignore[arg-type]

    def orchestrator(self, *responses: ScriptedResponse) -> None:
        self.ports.llm.script(LlmCallRole.ORCHESTRATOR, *responses)

    def participant(self, *responses: ScriptedResponse) -> None:
        self.ports.llm.script(LlmCallRole.PARTICIPANT, *responses)

    async def execute(self, run_id: EntityId, owner: str = OWNER) -> ExecutionResult:
        return await self.engine.execute(run_id, owner=owner)

    # --- inspection -------------------------------------------------------------------------

    def run(self, run_id: EntityId) -> Run:
        return self.ports.uow_factory.state.runs[run_id]

    def steps(self, run_id: EntityId) -> list[RunStep]:
        return sorted(
            (s for s in self.ports.uow_factory.state.steps.values() if s.run_id == run_id),
            key=lambda s: s.sequence,
        )

    def artifacts(self) -> list[Artifact]:
        return list(self.ports.uow_factory.state.artifacts.values())

    def human_requests(self) -> list[HumanRequest]:
        return list(self.ports.uow_factory.state.human_requests.values())

    def event_types(self, run_id: EntityId) -> list[str]:
        return [str(t) for t in self.ports.events.types(run_id)]

    def status(self, run_id: EntityId) -> RunStatus:
        return self.run(run_id).status
