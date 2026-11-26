"""HTTP request/response schemas of the orchestration module (Pydantic, interfaces only).

They are separate from the domain entities: ``from_domain`` converters build them, and
request models turn into use case commands. Money is serialized as a decimal string.
"""

from datetime import datetime
from decimal import Decimal
from typing import Any, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.orchestration.application.ports.inbound.runs import (
    RunLimitsOverride,
    RunView,
    StartRunCommand,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import Run, RunLimits, RunStatus, Usage
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus

RUN_ID_EXAMPLE = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
STEP_ID_EXAMPLE = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60"
ARTIFACT_ID_EXAMPLE = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61"
HUMAN_ID_EXAMPLE = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62"


TS_EXAMPLE = "2026-10-05T14:00:00Z"
TS_LATER_EXAMPLE = "2026-10-05T14:02:30Z"
USAGE_EXAMPLE: dict[str, Any] = {
    "input_tokens": 18_400,
    "output_tokens": 2_150,
    "cached_tokens": 9_200,
    "cost_usd": "0.0523",
    "llm_calls": 6,
}
LINKS_EXAMPLE: dict[str, Any] = {
    "self": f"/api/v1/runs/{RUN_ID_EXAMPLE}",
    "steps": f"/api/v1/runs/{RUN_ID_EXAMPLE}/steps",
    "events": f"/api/v1/runs/{RUN_ID_EXAMPLE}/events",
}
RUN_SUMMARY_EXAMPLE: dict[str, Any] = {
    "id": RUN_ID_EXAMPLE,
    "workflow_key": "opportunity-committee",
    "workflow_version": 3,
    "status": "COMPLETED",
    "current_step_index": 2,
    "usage": USAGE_EXAMPLE,
    "error": None,
    "created_by": "0199a0f0-0000-7000-8000-000000000001",
    "created_at": TS_EXAMPLE,
    "updated_at": TS_LATER_EXAMPLE,
    "finished_at": TS_LATER_EXAMPLE,
}
HUMAN_REQUEST_EXAMPLE: dict[str, Any] = {
    "id": HUMAN_ID_EXAMPLE,
    "run_id": RUN_ID_EXAMPLE,
    "step_id": STEP_ID_EXAMPLE,
    "question": "Qual é o apetite de risco do comitê?",
    "status": "ANSWERED",
    "answer": "Moderado: até 5% da carteira.",
    "answered_by": "0199a0f0-0000-7000-8000-000000000001",
    "created_at": TS_EXAMPLE,
    "answered_at": TS_LATER_EXAMPLE,
}
STEP_EXAMPLE: dict[str, Any] = {
    "id": STEP_ID_EXAMPLE,
    "sequence": 1,
    "kind": "TASK",
    "workflow_step_key": "analise",
    "status": "SUCCEEDED",
    "attempts": 1,
    "prompt_version": "participant_envelope@v1",
    "decision": None,
    "participant_key": "analista-de-credito",
    "participant_version": 2,
    "method_key": "swot",
    "result_summary": "SWOT com 3 forças e 2 ameaças regulatórias.",
    "citations": ["0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a70"],
    "artifact_id": ARTIFACT_ID_EXAMPLE,
    "usage": USAGE_EXAMPLE,
    "error": None,
    "started_at": TS_EXAMPLE,
    "finished_at": TS_LATER_EXAMPLE,
}


def runs_path(run_id: UUID) -> str:
    return f"/api/v1/runs/{run_id}"


class _Schema(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ── Value objects ────────────────────────────────────────────────────────────


class LimitsIn(_Schema):
    """Per-run overrides; omitted fields keep the configured defaults."""

    max_steps: int | None = Field(default=None, ge=1, examples=[30])
    max_total_tokens: int | None = Field(default=None, ge=1, examples=[200_000])
    max_cost_usd: Decimal | None = Field(default=None, gt=0, examples=["2.50"])
    max_repeated_delegations: int | None = Field(default=None, ge=1, examples=[2])

    def to_override(self) -> RunLimitsOverride:
        return RunLimitsOverride(
            max_steps=self.max_steps,
            max_total_tokens=self.max_total_tokens,
            max_cost_usd=self.max_cost_usd,
            max_repeated_delegations=self.max_repeated_delegations,
        )


class LimitsOut(BaseModel):
    max_steps: int
    max_total_tokens: int
    max_cost_usd: str
    max_repeated_delegations: int

    @classmethod
    def from_domain(cls, limits: RunLimits) -> Self:
        return cls(
            max_steps=limits.max_steps,
            max_total_tokens=limits.max_total_tokens,
            max_cost_usd=str(limits.max_cost_usd),
            max_repeated_delegations=limits.max_repeated_delegations,
        )


class UsageOut(BaseModel):
    input_tokens: int
    output_tokens: int
    cached_tokens: int
    cost_usd: str = Field(examples=["0.0123"])
    llm_calls: int

    @classmethod
    def from_domain(cls, usage: Usage) -> Self:
        return cls(
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            cached_tokens=usage.cached_tokens,
            cost_usd=str(usage.cost_usd),
            llm_calls=usage.llm_calls,
        )


class ErrorOut(BaseModel):
    reason: str = Field(examples=["loop_detected"])
    message: str


class Links(BaseModel):
    self: str = Field(examples=[f"/api/v1/runs/{RUN_ID_EXAMPLE}"])
    steps: str = Field(examples=[f"/api/v1/runs/{RUN_ID_EXAMPLE}/steps"])
    events: str = Field(examples=[f"/api/v1/runs/{RUN_ID_EXAMPLE}/events"])

    @classmethod
    def for_run(cls, run_id: UUID) -> Self:
        base = runs_path(run_id)
        return cls(self=base, steps=f"{base}/steps", events=f"{base}/events")


# ── Runs ─────────────────────────────────────────────────────────────────────


class StartRunRequest(_Schema):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "examples": [
                {
                    "workflow_key": "opportunity-committee",
                    "dossier_ids": [12],
                    "input": {"pergunta": "Vale entrar no crédito rural em 2027?"},
                    "limits": {"max_steps": 30, "max_cost_usd": "2.50"},
                }
            ]
        },
    )

    workflow_key: str = Field(min_length=1, max_length=200, description="Slug do squad")
    dossier_ids: list[int] = Field(default_factory=list, max_length=50)
    input: dict[str, Any] = Field(default_factory=dict)
    limits: LimitsIn | None = None

    def to_command(self, idempotency_key: str | None) -> StartRunCommand:
        return StartRunCommand(
            workflow_key=self.workflow_key,
            dossier_ids=tuple(self.dossier_ids),
            input=self.input,
            limits=self.limits.to_override() if self.limits else None,
            idempotency_key=idempotency_key,
        )


class StartRunResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [{"run_id": RUN_ID_EXAMPLE, "status": "QUEUED", "links": LINKS_EXAMPLE}]
        }
    )

    run_id: UUID = Field(examples=[RUN_ID_EXAMPLE])
    status: RunStatus = Field(examples=[RunStatus.QUEUED])
    links: Links


class HumanRequestOut(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [HUMAN_REQUEST_EXAMPLE]})

    id: UUID = Field(examples=[HUMAN_ID_EXAMPLE])
    run_id: UUID
    step_id: UUID
    question: str = Field(examples=["Qual é o apetite de risco do comitê?"])
    status: HumanRequestStatus
    answer: str | None = None
    answered_by: str | None = None
    created_at: datetime
    answered_at: datetime | None = None

    @classmethod
    def from_domain(cls, request: HumanRequest) -> Self:
        return cls(
            id=request.id,
            run_id=request.run_id,
            step_id=request.step_id,
            question=request.question,
            status=request.status,
            answer=request.answer,
            answered_by=request.answered_by,
            created_at=request.created_at,
            answered_at=request.answered_at,
        )


class RunSummaryOut(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [RUN_SUMMARY_EXAMPLE]})

    id: UUID = Field(examples=[RUN_ID_EXAMPLE])
    workflow_key: str = Field(examples=["opportunity-committee"])
    workflow_version: int = Field(examples=[3])
    status: RunStatus
    current_step_index: int
    usage: UsageOut
    error: ErrorOut | None = None
    created_by: str
    created_at: datetime
    updated_at: datetime
    finished_at: datetime | None = None

    @classmethod
    def from_domain(cls, run: Run) -> Self:
        return cls(
            id=run.id,
            workflow_key=run.workflow_key,
            workflow_version=run.workflow_version,
            status=run.status,
            current_step_index=run.current_step_index,
            usage=UsageOut.from_domain(run.usage),
            error=ErrorOut(reason=run.error.reason, message=run.error.message)
            if run.error
            else None,
            created_by=run.created_by,
            created_at=run.created_at,
            updated_at=run.updated_at,
            finished_at=run.finished_at,
        )


class RunOut(RunSummaryOut):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    **RUN_SUMMARY_EXAMPLE,
                    "current_step_key": None,
                    "dossier_ids": [12],
                    "input": {"tema": "crédito rural"},
                    "limits": {
                        "max_steps": 50,
                        "max_total_tokens": 500_000,
                        "max_cost_usd": "5.00",
                        "max_repeated_delegations": 2,
                    },
                    "open_human_request": None,
                    "links": LINKS_EXAMPLE,
                }
            ]
        }
    )

    current_step_key: str | None = Field(default=None, examples=["analise"])
    dossier_ids: list[int]
    input: dict[str, Any]
    limits: LimitsOut
    open_human_request: HumanRequestOut | None = None
    links: Links

    @classmethod
    def from_view(cls, view: RunView) -> Self:
        run = view.run
        summary = RunSummaryOut.from_domain(run)
        return cls(
            **summary.model_dump(),
            current_step_key=view.current_step_key,
            dossier_ids=list(run.dossier_ids),
            input=dict(run.input),
            limits=LimitsOut.from_domain(run.limits),
            open_human_request=HumanRequestOut.from_domain(view.open_human_request)
            if view.open_human_request
            else None,
            links=Links.for_run(run.id),
        )


class RunPage(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {"items": [RUN_SUMMARY_EXAMPLE], "next_cursor": "eyJjIjoiMjAyNi0xMC0wNSJ9"}
            ]
        }
    )

    items: list[RunSummaryOut]
    next_cursor: str | None = Field(default=None, description="Cursor opaco da próxima página")


class CancelRunResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"run_id": RUN_ID_EXAMPLE, "status": "CANCELLED"}]}
    )

    run_id: UUID = Field(examples=[RUN_ID_EXAMPLE])
    status: RunStatus = Field(examples=[RunStatus.CANCELLED])


# ── Steps and artifacts ──────────────────────────────────────────────────────


class DecisionOut(BaseModel):
    action: DecisionAction
    participant_key: str | None = None
    method_key: str | None = None
    instructions: str | None = None
    dossier_ids: list[int] = Field(default_factory=list)
    rationale: str = ""

    @classmethod
    def from_domain(cls, decision: OrchestratorDecision) -> Self:
        return cls(
            action=decision.action,
            participant_key=decision.participant_key,
            method_key=decision.method_key,
            instructions=decision.instructions,
            dossier_ids=list(decision.dossier_ids),
            rationale=decision.rationale,
        )


class StepOut(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [STEP_EXAMPLE]})

    id: UUID = Field(examples=[STEP_ID_EXAMPLE])
    sequence: int = Field(examples=[1])
    kind: StepKind
    workflow_step_key: str = Field(examples=["analise"])
    status: StepStatus
    attempts: int
    prompt_version: str | None = Field(default=None, examples=["participant_envelope@v1"])
    decision: DecisionOut | None = None
    participant_key: str | None = Field(default=None, examples=["analista-de-credito"])
    participant_version: int | None = None
    method_key: str | None = Field(default=None, examples=["swot"])
    result_summary: str | None = None
    citations: list[str] = Field(default_factory=list)
    artifact_id: UUID | None = None
    usage: UsageOut
    error: ErrorOut | None = None
    started_at: datetime
    finished_at: datetime | None = None

    @classmethod
    def from_domain(cls, step: RunStep) -> Self:
        return cls(
            id=step.id,
            sequence=step.sequence,
            kind=step.kind,
            workflow_step_key=step.workflow_step_key,
            status=step.status,
            attempts=step.attempts,
            prompt_version=step.prompt_version,
            decision=DecisionOut.from_domain(step.decision) if step.decision else None,
            participant_key=step.participant_key,
            participant_version=step.participant_version,
            method_key=step.method_key,
            result_summary=step.result_summary,
            citations=list(step.citations),
            artifact_id=step.artifact_id,
            usage=UsageOut.from_domain(step.usage),
            error=ErrorOut(reason=step.error.reason, message=step.error.message)
            if step.error
            else None,
            started_at=step.started_at,
            finished_at=step.finished_at,
        )


class StepPage(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={"examples": [{"items": [STEP_EXAMPLE], "next_cursor": None}]}
    )

    items: list[StepOut]
    next_cursor: str | None = None


class ArtifactOut(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "id": ARTIFACT_ID_EXAMPLE,
                    "run_id": RUN_ID_EXAMPLE,
                    "step_id": STEP_ID_EXAMPLE,
                    "content_type": "application/json",
                    "content": {
                        "result": {"forcas": ["Base de clientes fiel"]},
                        "summary": "SWOT com 3 forças e 2 ameaças regulatórias.",
                        "citations": [],
                    },
                    "size_bytes": 412,
                    "created_at": TS_LATER_EXAMPLE,
                }
            ]
        }
    )

    id: UUID = Field(examples=[ARTIFACT_ID_EXAMPLE])
    run_id: UUID
    step_id: UUID
    content_type: str = Field(examples=["application/json"])
    content: dict[str, Any] = Field(
        examples=[{"result": {"text": "..."}, "summary": "...", "citations": []}]
    )
    size_bytes: int
    created_at: datetime

    @classmethod
    def from_domain(cls, artifact: Artifact) -> Self:
        return cls(
            id=artifact.id,
            run_id=artifact.run_id,
            step_id=artifact.step_id,
            content_type=artifact.content_type,
            content=dict(artifact.content),
            size_bytes=artifact.size_bytes,
            created_at=artifact.created_at,
        )


# ── Human requests and events ────────────────────────────────────────────────


class AnswerRequest(_Schema):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"examples": [{"answer": "Apetite moderado; teto de R$ 50 mi."}]},
    )

    answer: str = Field(min_length=1, max_length=20_000)


class RunEventOut(BaseModel):
    """``data`` of each SSE message; the SSE ``id`` is the same ``id`` (use it as
    ``Last-Event-ID`` to resume)."""

    id: str = Field(examples=["1759700000000-0"])
    type: str = Field(examples=["step.completed"])
    run_id: UUID
    timestamp: datetime
    data: dict[str, Any]
