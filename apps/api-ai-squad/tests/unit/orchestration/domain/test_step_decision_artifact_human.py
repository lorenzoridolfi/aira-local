from datetime import timedelta
from uuid import UUID

import pytest

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.step import (
    MAX_SUMMARY_CHARS,
    RunStep,
    StepKind,
    StepStatus,
    idempotency_key_for,
)
from app.modules.orchestration.domain.workflow import MethodRef
from app.shared.domain.errors import InvalidTransitionError, ValidationError

from .conftest import RUN_ID, T0

STEP_ID = UUID("01920000-0000-7000-8000-0000000000aa")
LATER = T0 + timedelta(seconds=3)
USAGE = Usage(input_tokens=10, output_tokens=2, llm_calls=1)


def delegate(instructions: str = "Resuma o dossiê") -> OrchestratorDecision:
    return OrchestratorDecision(
        action=DecisionAction.DELEGATE,
        participant_key="analista",
        method_key="resumir",
        instructions=instructions,
        dossier_ids=(1,),
        rationale="precisa de resumo",
    )


def orchestration_step(sequence: int = 0) -> RunStep:
    return RunStep.begin(
        step_id=STEP_ID,
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key="descoberta",
        now=T0,
        prompt_version="orchestrator_system@v1",
    )


def task_step() -> RunStep:
    return RunStep.begin(
        step_id=STEP_ID,
        run_id=RUN_ID,
        sequence=1,
        kind=StepKind.TASK,
        workflow_step_key="descoberta",
        now=T0,
        decision=delegate(),
        participant_key="analista",
        participant_version=4,
        method_key="resumir",
    )


# --- decision -----------------------------------------------------------------------


def test_method_ref_of_delegation() -> None:
    assert delegate().method_ref == MethodRef("analista", "resumir")
    assert OrchestratorDecision(action=DecisionAction.FINISH).method_ref is None


def test_delegation_hash_is_stable_and_whitespace_insensitive() -> None:
    a = delegate("Resuma   o dossiê\n")
    b = delegate(" resuma o DOSSIÊ")

    assert a.delegation_hash() == b.delegation_hash()
    assert len(a.delegation_hash()) == 64


def test_delegation_hash_changes_with_target_or_instructions() -> None:
    base = delegate()
    other_method = OrchestratorDecision(
        action=DecisionAction.DELEGATE,
        participant_key="analista",
        method_key="revisar",
        instructions=base.instructions,
    )

    assert base.delegation_hash() != other_method.delegation_hash()
    assert base.delegation_hash() != delegate("Outra coisa").delegation_hash()


# --- step ---------------------------------------------------------------------------


def test_idempotency_key_format() -> None:
    assert idempotency_key_for(RUN_ID, 7) == f"{RUN_ID}:7"
    assert orchestration_step(3).idempotency_key == f"{RUN_ID}:3"


def test_begin_is_running_with_one_attempt() -> None:
    step = orchestration_step()

    assert step.status is StepStatus.RUNNING
    assert step.attempts == 1
    assert not step.is_finished
    assert step.prompt_version == "orchestrator_system@v1"


def test_task_step_requires_participant_and_method() -> None:
    with pytest.raises(ValidationError, match="TASK"):
        RunStep.begin(
            step_id=STEP_ID,
            run_id=RUN_ID,
            sequence=1,
            kind=StepKind.TASK,
            workflow_step_key="x",
            now=T0,
        )


def test_negative_sequence_rejected() -> None:
    with pytest.raises(ValidationError):
        orchestration_step(-1)


def test_retry_increments_attempts() -> None:
    step = orchestration_step()

    step.retry(now=LATER)

    assert step.attempts == 2
    assert step.started_at == LATER


def test_succeed_orchestration_records_decision() -> None:
    step = orchestration_step()
    decision = delegate()

    step.succeed_orchestration(decision, summary="delegou", usage=USAGE, now=LATER)

    assert step.status is StepStatus.SUCCEEDED
    assert step.decision == decision
    assert step.result_summary == "delegou"
    assert step.usage == USAGE
    assert step.finished_at == LATER
    assert step.is_finished


def test_succeed_task_keeps_only_summary_citations_and_artifact() -> None:
    step = task_step()
    artifact_id = UUID("01920000-0000-7000-8000-0000000000bb")

    step.succeed_task(
        summary="ok", citations=("c1", "c2"), artifact_id=artifact_id, usage=USAGE, now=LATER
    )

    assert step.status is StepStatus.SUCCEEDED
    assert step.citations == ("c1", "c2")
    assert step.artifact_id == artifact_id


def test_kind_mismatch_is_rejected() -> None:
    with pytest.raises(InvalidTransitionError):
        orchestration_step().succeed_task(
            summary="x", citations=(), artifact_id=STEP_ID, usage=USAGE, now=LATER
        )
    with pytest.raises(InvalidTransitionError):
        task_step().succeed_orchestration(delegate(), summary="x", usage=USAGE, now=LATER)


def test_fail_records_error_and_summary() -> None:
    step = task_step()

    step.fail("schema_invalid", "result did not match", usage=USAGE, now=LATER, summary="falhou")

    assert step.status is StepStatus.FAILED
    assert step.error is not None
    assert step.error.reason == "schema_invalid"
    assert step.result_summary == "falhou"


def test_summary_limit() -> None:
    step = orchestration_step()

    with pytest.raises(ValidationError, match=str(MAX_SUMMARY_CHARS)):
        step.succeed_orchestration(
            delegate(), summary="x" * (MAX_SUMMARY_CHARS + 1), usage=USAGE, now=LATER
        )
    assert step.status is StepStatus.RUNNING


def test_finished_step_is_immutable() -> None:
    step = orchestration_step()
    step.succeed_orchestration(delegate(), summary="ok", usage=USAGE, now=LATER)

    with pytest.raises(InvalidTransitionError):
        step.retry(now=LATER)
    with pytest.raises(InvalidTransitionError):
        step.fail("x", "y", usage=USAGE, now=LATER)


# --- artifact -----------------------------------------------------------------------


def test_artifact_size_is_utf8_json_length() -> None:
    artifact = Artifact.create(
        artifact_id=STEP_ID, run_id=RUN_ID, step_id=STEP_ID, content={"text": "ação"}, now=T0
    )

    assert artifact.content_type == "application/json"
    assert artifact.size_bytes == len('{"text":"ação"}'.encode())


# --- human request ------------------------------------------------------------------


def open_request() -> HumanRequest:
    return HumanRequest.open(
        request_id=STEP_ID, run_id=RUN_ID, step_id=STEP_ID, question="Qual o prazo?", now=T0
    )


def test_open_request() -> None:
    request = open_request()

    assert request.status is HumanRequestStatus.OPEN
    assert request.answer is None


def test_blank_question_rejected() -> None:
    with pytest.raises(ValidationError):
        HumanRequest.open(request_id=STEP_ID, run_id=RUN_ID, step_id=STEP_ID, question=" ", now=T0)


def test_answer_request() -> None:
    request = open_request()

    request.answer_with("30 dias", answered_by="user-1", now=LATER)

    assert request.status is HumanRequestStatus.ANSWERED
    assert request.answer == "30 dias"
    assert request.answered_by == "user-1"
    assert request.answered_at == LATER


def test_answer_twice_is_conflict() -> None:
    request = open_request()
    request.answer_with("30 dias", answered_by="user-1", now=LATER)

    with pytest.raises(InvalidTransitionError):
        request.answer_with("60 dias", answered_by="user-2", now=LATER)


def test_blank_answer_rejected() -> None:
    with pytest.raises(ValidationError):
        open_request().answer_with("  ", answered_by="u", now=LATER)


def test_cancel_open_request_only() -> None:
    request = open_request()
    request.cancel()

    assert request.status is HumanRequestStatus.CANCELLED
    with pytest.raises(InvalidTransitionError):
        request.answer_with("tarde", answered_by="u", now=LATER)
