"""Explicit conversion between ``orch_*`` rows and orchestration domain entities.

JSONB shapes written here are the persistence contract of ``limits``, ``usage``, ``error``,
``decision`` and ``citations``. Money travels as a decimal *string* so no precision is lost
through JSON floats.
"""

from collections.abc import Mapping
from decimal import Decimal
from typing import Any

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import (
    Run,
    RunEngineKind,
    RunError,
    RunLimits,
    RunStatus,
    Usage,
)
from app.modules.orchestration.domain.run_context import (
    ContextChoice,
    RunContext,
    RunContextStatus,
)
from app.modules.orchestration.domain.step import RunStep, StepError, StepKind, StepStatus

type Row = Mapping[Any, Any]


# --- value objects ------------------------------------------------------------------------


def limits_to_json(limits: RunLimits) -> dict[str, Any]:
    return {
        "max_steps": limits.max_steps,
        "max_total_tokens": limits.max_total_tokens,
        "max_cost_usd": str(limits.max_cost_usd),
        "max_repeated_delegations": limits.max_repeated_delegations,
    }


def limits_from_json(data: Mapping[str, Any]) -> RunLimits:
    return RunLimits(
        max_steps=int(data["max_steps"]),
        max_total_tokens=int(data["max_total_tokens"]),
        max_cost_usd=Decimal(str(data["max_cost_usd"])),
        max_repeated_delegations=int(data["max_repeated_delegations"]),
    )


def usage_to_json(usage: Usage) -> dict[str, Any]:
    return {
        "input_tokens": usage.input_tokens,
        "output_tokens": usage.output_tokens,
        "cached_tokens": usage.cached_tokens,
        "cost_usd": str(usage.cost_usd),
        "llm_calls": usage.llm_calls,
    }


def usage_from_json(data: Mapping[str, Any] | None) -> Usage:
    if not data:
        return Usage.zero()
    return Usage(
        input_tokens=int(data.get("input_tokens", 0)),
        output_tokens=int(data.get("output_tokens", 0)),
        cached_tokens=int(data.get("cached_tokens", 0)),
        cost_usd=Decimal(str(data.get("cost_usd", "0"))),
        llm_calls=int(data.get("llm_calls", 0)),
    )


def _error_to_json(reason: str, message: str) -> dict[str, Any]:
    return {"reason": reason, "message": message}


def decision_to_json(decision: OrchestratorDecision) -> dict[str, Any]:
    return {
        "action": decision.action.value,
        "rationale": decision.rationale,
        "participant_key": decision.participant_key,
        "method_key": decision.method_key,
        "instructions": decision.instructions,
        "dossier_ids": list(decision.dossier_ids),
    }


def decision_from_json(data: Mapping[str, Any]) -> OrchestratorDecision:
    return OrchestratorDecision(
        action=DecisionAction(data["action"]),
        rationale=str(data.get("rationale") or ""),
        participant_key=data.get("participant_key"),
        method_key=data.get("method_key"),
        instructions=data.get("instructions"),
        dossier_ids=tuple(int(value) for value in data.get("dossier_ids") or ()),
    )


# --- runs -------------------------------------------------------------------------------


def run_values(run: Run) -> dict[str, Any]:
    """Columns written by ``add``/``save`` (lease columns and ``squad_id`` excluded)."""
    return {
        "squad_version_id": run.workflow_id,
        "workflow_key": run.workflow_key,
        "workflow_version": run.workflow_version,
        "tenant_id": run.tenant_id,
        "status": run.status.value,
        "current_step_index": run.current_step_index,
        "dossier_ids": list(run.dossier_ids),
        "input": run.input,
        "limits": limits_to_json(run.limits),
        "usage": usage_to_json(run.usage),
        "error": _error_to_json(run.error.reason, run.error.message) if run.error else None,
        "created_by": run.created_by,
        "created_by_name": run.created_by_name,
        "client_request_id": run.client_request_id,
        "created_at": run.created_at,
        "updated_at": run.updated_at,
        "finished_at": run.finished_at,
        "engine": run.engine.value,
        "rewind_from_phase": run.rewind_from_phase,
    }


def run_from_row(row: Row) -> Run:
    error = row["error"]
    return Run(
        id=row["id"],
        workflow_id=int(row["squad_version_id"]),
        workflow_key=row["workflow_key"],
        workflow_version=int(row["workflow_version"]),
        tenant_id=row["tenant_id"],
        status=RunStatus(row["status"]),
        current_step_index=int(row["current_step_index"]),
        dossier_ids=tuple(int(value) for value in row["dossier_ids"]),
        input=dict(row["input"]),
        limits=limits_from_json(row["limits"]),
        usage=usage_from_json(row["usage"]),
        version=int(row["version"]),
        created_by=row["created_by"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        client_request_id=row["client_request_id"],
        lease_owner=row["lease_owner"],
        lease_expires_at=row["lease_expires_at"],
        error=RunError(reason=error["reason"], message=error["message"]) if error else None,
        finished_at=row["finished_at"],
        engine=RunEngineKind(row["engine"]),
        created_by_name=row["created_by_name"],
        rewind_from_phase=row["rewind_from_phase"],
    )


# --- steps ------------------------------------------------------------------------------


def step_values(step: RunStep) -> dict[str, Any]:
    error = step.error
    return {
        "run_id": step.run_id,
        "sequence": step.sequence,
        "kind": step.kind.value,
        "workflow_step_key": step.workflow_step_key,
        "status": step.status.value,
        "idempotency_key": step.idempotency_key,
        "decision": decision_to_json(step.decision) if step.decision else None,
        "participant_key": step.participant_key,
        "participant_version": step.participant_version,
        "method_key": step.method_key,
        "result_summary": step.result_summary,
        "citations": list(step.citations),
        "artifact_id": step.artifact_id,
        "usage": usage_to_json(step.usage),
        "attempts": step.attempts,
        "error": _error_to_json(error.reason, error.message) if error else None,
        "prompt_version": step.prompt_version,
        "started_at": step.started_at,
        "finished_at": step.finished_at,
    }


def step_from_row(row: Row) -> RunStep:
    decision = row["decision"]
    error = row["error"]
    return RunStep(
        id=row["id"],
        run_id=row["run_id"],
        sequence=int(row["sequence"]),
        kind=StepKind(row["kind"]),
        workflow_step_key=row["workflow_step_key"],
        status=StepStatus(row["status"]),
        idempotency_key=row["idempotency_key"],
        attempts=int(row["attempts"]),
        started_at=row["started_at"],
        prompt_version=row["prompt_version"],
        decision=decision_from_json(decision) if decision else None,
        participant_key=row["participant_key"],
        participant_version=row["participant_version"],
        method_key=row["method_key"],
        result_summary=row["result_summary"],
        citations=tuple(str(value) for value in row["citations"] or ()),
        artifact_id=row["artifact_id"],
        usage=usage_from_json(row["usage"]),
        error=StepError(reason=error["reason"], message=error["message"]) if error else None,
        finished_at=row["finished_at"],
    )


# --- artifacts and human requests -------------------------------------------------------------


def artifact_values(artifact: Artifact) -> dict[str, Any]:
    return {
        "id": artifact.id,
        "run_id": artifact.run_id,
        "step_id": artifact.step_id,
        "content_type": artifact.content_type,
        "content": artifact.content,
        "size_bytes": artifact.size_bytes,
        "created_at": artifact.created_at,
    }


def artifact_from_row(row: Row) -> Artifact:
    content: JsonObject = dict(row["content"])
    return Artifact(
        id=row["id"],
        run_id=row["run_id"],
        step_id=row["step_id"],
        content_type=row["content_type"],
        content=content,
        size_bytes=int(row["size_bytes"]),
        created_at=row["created_at"],
    )


def human_values(request: HumanRequest) -> dict[str, Any]:
    return {
        "run_id": request.run_id,
        "step_id": request.step_id,
        "question": request.question,
        "answer": request.answer,
        "status": request.status.value,
        "answered_by": request.answered_by,
        "created_at": request.created_at,
        "answered_at": request.answered_at,
    }


def human_from_row(row: Row) -> HumanRequest:
    return HumanRequest(
        id=row["id"],
        run_id=row["run_id"],
        step_id=row["step_id"],
        question=row["question"],
        status=HumanRequestStatus(row["status"]),
        created_at=row["created_at"],
        answer=row["answer"],
        answered_by=row["answered_by"],
        answered_at=row["answered_at"],
    )


# --- new context of a session in course (AD-13) ---------------------------------------------


def context_values(context: RunContext) -> dict[str, Any]:
    return {
        "run_id": context.run_id,
        "text": context.text,
        "summary": context.summary,
        "suggested_phase_key": context.suggested_phase_key,
        "reason": context.reason,
        "phase_index_at_proposal": context.phase_index_at_proposal,
        "status": context.status.value,
        "choice": context.choice.value if context.choice is not None else None,
        "since_phase": context.since_phase,
        "created_at": context.created_at,
        "accepted_at": context.accepted_at,
        "accepted_by": context.accepted_by,
    }


def context_from_row(row: Row) -> RunContext:
    choice = row["choice"]
    since = row["since_phase"]
    return RunContext(
        id=row["id"],
        run_id=row["run_id"],
        text=row["text"],
        summary=row["summary"],
        suggested_phase_key=row["suggested_phase_key"],
        reason=row["reason"],
        phase_index_at_proposal=int(row["phase_index_at_proposal"]),
        status=RunContextStatus(row["status"]),
        created_at=row["created_at"],
        choice=ContextChoice(choice) if choice is not None else None,
        since_phase=int(since) if since is not None else None,
        accepted_at=row["accepted_at"],
        accepted_by=row["accepted_by"],
    )
