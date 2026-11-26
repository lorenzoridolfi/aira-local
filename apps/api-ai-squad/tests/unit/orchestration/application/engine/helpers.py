"""Builders shared by the engine tests."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from app.modules.orchestration.application.ports.outbound.dossiers import RetrievedChunk
from app.modules.orchestration.domain.catalog import DEFAULT_OUTPUT_SCHEMA, Method, Participant
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Run, RunLimits, Usage
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.modules.orchestration.domain.workflow import MethodRef, Workflow, WorkflowStep

T0 = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)
RUN_ID = UUID("01920000-0000-7000-8000-000000000001")


def uuid_n(n: int) -> UUID:
    return UUID(int=(0x01920000_0000_7000_8000 << 48) + n)


def make_method(key: str, *, description: str = "", uses_dossier: bool = True) -> Method:
    return Method(
        id=sum(map(ord, key)),
        key=key,
        name=key.title(),
        description=description or f"descricao de {key}",
        instructions=f"instrucoes do metodo {key}",
        output_schema=DEFAULT_OUTPUT_SCHEMA,
        uses_dossier=uses_dossier,
    )


def make_participant(key: str, *methods: Method, system_prompt: str = "") -> Participant:
    return Participant(
        id=sum(map(ord, key)),
        key=key,
        version=1,
        name=f"Agente {key}",
        description=f"perfil de {key}",
        system_prompt=system_prompt or f"Voce e o agente {key}.",
        max_tool_calls=3,
        methods=methods,
    )


def make_workflow(*, max_delegations: int = 3) -> Workflow:
    return Workflow(
        id=10,
        key="squad-exemplo",
        version=1,
        name="Squad exemplo",
        steps=(
            WorkflowStep(
                ordinal=1,
                key="diagnostico",
                goal="Diagnosticar o mercado",
                allowed_methods=frozenset({MethodRef("analista", "swot")}),
                completion_criteria="Ha um SWOT completo",
                max_delegations=max_delegations,
            ),
            WorkflowStep(
                ordinal=2,
                key="recomendacao",
                goal="Recomendar o caminho",
                allowed_methods=frozenset({MethodRef("estrategista", "plano")}),
                completion_criteria="Ha um plano",
                max_delegations=max_delegations,
            ),
        ),
        is_active=True,
    )


def make_run(**overrides: object) -> Run:
    values: dict[str, object] = {
        "run_id": RUN_ID,
        "workflow_id": 10,
        "workflow_key": "squad-exemplo",
        "workflow_version": 1,
        "tenant_id": "tenant-a",
        "dossier_ids": (1, 2),
        "input": {"briefing": "Avaliar expansao para o Nordeste"},
        "limits": RunLimits(
            max_steps=50,
            max_total_tokens=500_000,
            max_cost_usd=Decimal("5"),
            max_repeated_delegations=2,
        ),
        "created_by": "user-1",
        "client_request_id": None,
        "now": T0,
    }
    values.update(overrides)
    return Run.create(**values)  # type: ignore[arg-type]


def delegate(
    participant: str = "analista", method: str = "swot", text: str = "faca"
) -> OrchestratorDecision:
    return OrchestratorDecision(
        action=DecisionAction.DELEGATE,
        rationale="porque sim",
        participant_key=participant,
        method_key=method,
        instructions=text,
        dossier_ids=(1,),
    )


def orchestration_step(sequence: int, decision: OrchestratorDecision, summary: str) -> RunStep:
    step = RunStep.begin(
        step_id=uuid_n(sequence + 100),
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="diagnostico",
        now=T0 + timedelta(seconds=sequence),
    )
    step.succeed_orchestration(decision, summary=summary, usage=Usage.zero(), now=T0)
    return step


def task_step(sequence: int, summary: str, *, failed: bool = False) -> RunStep:
    step = RunStep.begin(
        step_id=uuid_n(sequence + 100),
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.TASK,
        workflow_step_key="diagnostico",
        now=T0 + timedelta(seconds=sequence),
        participant_key="analista",
        method_key="swot",
    )
    if failed:
        step.fail("schema_invalid", "bad output", usage=Usage.zero(), now=T0, summary=summary)
    else:
        step.succeed_task(
            summary=summary,
            citations=("d1-c0",),
            artifact_id=uuid_n(sequence + 500),
            usage=Usage.zero(),
            now=T0,
        )
    return step


def answered_request(step: RunStep, question: str, answer: str) -> HumanRequest:
    request = HumanRequest.open(
        request_id=uuid_n(900), run_id=RUN_ID, step_id=step.id, question=question, now=T0
    )
    request.answer_with(answer, answered_by="user-2", now=T0)
    return request


def chunk(chunk_id: str, content: str, *, dossier_id: int = 1) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id,
        dossier_id=dossier_id,
        document_id="doc-1",
        section_path=("Mercado", "Nordeste"),
        content=content,
        score=0.9,
    )
