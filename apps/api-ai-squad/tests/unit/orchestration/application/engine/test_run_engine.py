"""RunEngine with in-memory adapters (ENG-01..10, HUM-01, RUN-04, FONTE §6)."""

from dataclasses import replace
from decimal import Decimal
from uuid import UUID

import pytest

from app.modules.orchestration.application.engine.run_engine import ExecutionEnd
from app.modules.orchestration.application.ports.inbound.human import AnswerHumanRequestCommand
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmRequest,
    LlmResult,
    MessageRole,
)
from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.application.use_cases.human_requests import (
    AnswerHumanRequestUseCase,
)
from app.modules.orchestration.domain.human import HumanRequestStatus
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.run_context import RunContext, RunContextStatus
from app.modules.orchestration.domain.step import StepKind, StepStatus
from app.modules.orchestration.domain.workflow import Workflow, WorkflowStep
from app.shared.application.llm_call_context import challenge_digest, current_call_context
from app.shared.application.principal import Principal
from app.shared.domain.ids import EntityId
from tests.fakes.call_log import RecordingCallRecorder
from tests.fakes.llm import fake_usage, tool_calls

from .engine_harness import (
    EVENT_STREAM_TTL,
    LEASE_TTL,
    EngineHarness,
    decision,
    delegate_to,
    task_answer,
)
from .helpers import make_workflow

PRINCIPAL = Principal(
    sub="user-1", tenant_id="tenant-a", scopes=frozenset({"runs:read", "runs:write"})
)


class Crash(BaseException):
    """Simulates the process dying in the middle of a turn (not an ``Exception``)."""


def all_messages(request: LlmRequest) -> str:
    return "\n".join(m.content for m in request.messages)


# --- happy paths -----------------------------------------------------------------------------


async def test_full_workflow_alternates_turns_and_completes() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(
        delegate_to("analista", "swot"),
        decision("ADVANCE_STEP"),
        delegate_to("estrategista", "plano", instructions="Monte o plano"),
        decision("ADVANCE_STEP"),
    )
    h.participant(
        task_answer("swot pronto", summary="SWOT feito", citations=("d1-c0",)),
        task_answer("plano pronto", summary="Plano feito"),
    )

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.STOPPED
    assert result.status is RunStatus.COMPLETED
    run = h.run(run_id)
    assert run.finished_at is not None
    assert run.lease_owner is None
    steps = h.steps(run_id)
    assert [(s.sequence, s.kind) for s in steps] == [
        (0, StepKind.ORCHESTRATION),
        (1, StepKind.TASK),
        (2, StepKind.ORCHESTRATION),
        (3, StepKind.ORCHESTRATION),
        (4, StepKind.TASK),
        (5, StepKind.ORCHESTRATION),
    ]
    assert all(s.status is StepStatus.SUCCEEDED for s in steps)
    assert [s.workflow_step_key for s in steps] == [
        "diagnostico",
        "diagnostico",
        "diagnostico",
        "recomendacao",
        "recomendacao",
        "recomendacao",
    ]
    assert steps[0].idempotency_key == f"{run_id}:0"
    assert steps[0].prompt_version == "orchestrator_system@v1"
    assert steps[1].prompt_version == "participant_envelope@v1"
    assert steps[1].participant_key == "analista"
    assert steps[1].participant_version == 1
    assert steps[1].result_summary == "SWOT feito"
    assert steps[1].citations == ("d1-c0",)
    assert steps[1].artifact_id is not None
    artifacts = {a.id: a for a in h.artifacts()}
    assert artifacts[steps[1].artifact_id].content == {
        "result": {"text": "swot pronto"},
        "summary": "SWOT feito",
        "citations": ["d1-c0"],
    }
    assert run.usage == fake_usage() + fake_usage() + fake_usage() + fake_usage() + fake_usage() + (
        fake_usage()
    )
    assert run.usage.llm_calls == 6
    assert steps[1].usage == fake_usage()


async def test_events_are_published_in_order_and_stream_expires() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    assert h.event_types(run_id) == [
        "run.started",
        "step.started",
        "decision.made",
        "step.completed",
        "step.started",
        "step.completed",
        "step.started",
        "decision.made",
        "step.completed",
        "run.completed",
    ]
    assert h.ports.events.expirations[run_id] == EVENT_STREAM_TTL
    decision_event = h.ports.events.events[run_id][2]
    assert decision_event.data["action"] == "DELEGATE"
    assert decision_event.data["participant_key"] == "analista"


async def test_finish_completes_the_run_immediately() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    assert len(h.steps(run_id)) == 1
    assert h.run(run_id).current_step_index == 0


async def test_finishing_the_run_expires_its_open_context_cards() -> None:
    """AD-23: the engine's terminal close expires the open cards in the same commit."""
    h = EngineHarness()
    run_id = await h.create_run()
    card = RunContext.propose(
        context_id=UUID(int=77),
        run_id=run_id,
        text="Contexto novo.",
        summary="Contexto novo.",
        suggested_phase_key=None,
        reason=None,
        phase_index_at_proposal=0,
        now=h.run(run_id).created_at,
    )
    h.ports.uow_factory.state.contexts[card.id] = card
    h.orchestrator(decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    expired = h.ports.uow_factory.state.contexts[card.id]
    assert expired.status is RunContextStatus.EXPIRED


async def test_advance_past_the_last_step_completes() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("ADVANCE_STEP"), decision("ADVANCE_STEP"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    assert h.run(run_id).current_step_index == 2


async def test_every_llm_call_holds_a_rate_limiter_slot() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    assert h.ports.rate_limiter.peak == 1
    assert h.ports.rate_limiter.in_flight == 0
    assert len(h.ports.llm.requests) == 3


# --- decision control ------------------------------------------------------------------------


async def test_decision_outside_the_step_catalog_never_runs_a_task() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    not_allowed = delegate_to("estrategista", "plano")  # allowed only in the second step
    h.orchestrator(not_allowed, not_allowed, not_allowed)

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "invalid_decision"
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []
    steps = h.steps(run_id)
    assert len(steps) == 1
    assert steps[0].status is StepStatus.FAILED
    assert steps[0].error is not None
    assert steps[0].error.reason == "invalid_decision"
    assert run.usage.llm_calls == 3  # 1 call + 2 retries, all accounted
    assert h.event_types(run_id)[-2:] == ["step.failed", "run.failed"]


async def test_invalid_decision_is_retried_with_the_error_message() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to("analista", "segredo"), decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    retry = h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[1]
    assert retry.messages[-2].role is MessageRole.ASSISTANT
    assert "analista.segredo" in retry.messages[-1].content
    assert "not allowed" in retry.messages[-1].content
    assert h.run(run_id).usage.llm_calls == 2


async def test_decision_with_foreign_dossier_is_rejected() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    foreign = delegate_to(dossier_ids=(99,))
    h.orchestrator(foreign, foreign, foreign)

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


async def test_answer_without_structured_output_counts_as_invalid() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(tool_calls(("x", {})), decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    assert "No structured decision" in all_messages(
        h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[1]
    )


async def test_pair_missing_from_the_catalog_is_not_offered_nor_accepted() -> None:
    h = EngineHarness()
    del h.ports.catalog.participants[(None, "analista")]
    run_id = await h.create_run()
    missing = delegate_to("analista", "swot")
    h.orchestrator(missing, missing, missing)

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    first = h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[0]
    assert "analista.swot" not in first.messages[1].content
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


async def test_repeated_delegation_beyond_the_limit_is_a_loop() -> None:
    h = EngineHarness(workflow=make_workflow(max_delegations=10))
    run_id = await h.create_run()
    same = delegate_to(instructions="Faça o SWOT")
    h.orchestrator(same, same, same, same)
    h.participant(task_answer(), task_answer(), task_answer())

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "loop_detected"
    assert len(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)) == 3
    last = h.steps(run_id)[-1]
    assert last.kind is StepKind.ORCHESTRATION
    assert last.status is StepStatus.FAILED
    assert last.error is not None
    assert last.error.reason == "loop_detected"


async def test_exhausted_delegations_only_allow_non_delegating_actions() -> None:
    h = EngineHarness(workflow=make_workflow(max_delegations=1))
    run_id = await h.create_run()
    h.orchestrator(
        delegate_to(instructions="primeira"),
        delegate_to(instructions="segunda"),
        decision("ADVANCE_STEP"),
        decision("FINISH"),
    )
    h.participant(task_answer())

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    retry = h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[2]
    assert "no delegations left" in retry.messages[-1].content
    assert len(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)) == 1


async def test_step_without_methods_only_advances() -> None:
    base = make_workflow()
    empty = WorkflowStep(
        ordinal=0,
        key="abertura",
        goal="Abrir",
        allowed_methods=frozenset(),
        completion_criteria="Aberto",
        max_delegations=3,
    )
    workflow = Workflow(
        id=base.id,
        key=base.key,
        version=base.version,
        name=base.name,
        steps=(empty, *base.steps),
        is_active=True,
    )
    h = EngineHarness(workflow=workflow)
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), delegate_to(), decision("ADVANCE_STEP"), decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    first = h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[0]
    assert "Nenhum método disponível nesta etapa" in first.messages[1].content
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


# --- human in the loop -----------------------------------------------------------------------


async def test_request_human_pauses_and_the_answer_resumes_until_completed() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("REQUEST_HUMAN", instructions="Qual o orçamento?"))

    paused = await h.execute(run_id)

    assert paused.status is RunStatus.WAITING_HUMAN
    run = h.run(run_id)
    assert run.lease_owner is None
    [request] = h.human_requests()
    assert request.question == "Qual o orçamento?"
    assert request.status is HumanRequestStatus.OPEN
    assert request.step_id == h.steps(run_id)[0].id
    assert h.event_types(run_id)[-1] == "human.requested"

    answer = AnswerHumanRequestUseCase(
        uow_factory=h.ports.uow_factory, notifier=h.ports.notifier, clock=h.ports.clock
    )
    await answer.execute(
        AnswerHumanRequestCommand(run_id=run_id, request_id=request.id, answer="R$ 2 milhões"),
        PRINCIPAL,
    )
    assert h.status(run_id) is RunStatus.QUEUED
    h.orchestrator(decision("FINISH"))

    resumed = await h.execute(run_id)

    assert resumed.status is RunStatus.COMPLETED
    context = all_messages(h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[1])
    assert "Qual o orçamento?" in context
    assert "R$ 2 milhões" in context
    assert "run.started" not in h.event_types(run_id)[1:]  # only once, on the first start


async def test_request_human_without_question_is_invalid() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("REQUEST_HUMAN"), decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    assert h.human_requests() == []


# --- cancellation, leases and resumption -----------------------------------------------------


async def test_cancel_during_a_turn_stops_before_the_next_step() -> None:
    h = EngineHarness()
    run_id = await h.create_run()

    def cancel_meanwhile(request: LlmRequest) -> LlmResult:
        # What CancelRun commits while the model is thinking: CANCELLED, version + 1.
        run = h.run(run_id)
        run.cancel(now=h.ports.clock.now())
        run.version += 1
        return delegate_to()

    h.orchestrator(cancel_meanwhile)

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.STOPPED
    assert result.status is RunStatus.CANCELLED
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []
    [step] = h.steps(run_id)
    assert step.status is StepStatus.FAILED  # closed, not left RUNNING
    assert step.error is not None
    assert step.error.reason == "run_not_running"
    assert h.run(run_id).lease_owner is None


async def test_pause_during_a_turn_stops_and_the_unpaused_run_redoes_the_cut_step() -> None:
    """PAU-03/04/12 on the loop engine: the result in flight is discarded, the step stays
    ``RUNNING`` (not closed: the run is not terminal), the worker lets the lease go and the
    run stays ``PAUSED``; once unpaused it goes back to the queue and the step is redone."""
    h = EngineHarness()
    run_id = await h.create_run()

    def pause_meanwhile(request: LlmRequest) -> LlmResult:
        # What PauseRun commits while the model is thinking: PAUSED, version + 1.
        run = h.run(run_id)
        run.pause(now=h.ports.clock.now())
        run.version += 1
        return delegate_to()

    h.orchestrator(pause_meanwhile, delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.STOPPED
    assert result.status is RunStatus.PAUSED
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []
    [cut] = h.steps(run_id)
    assert cut.status is StepStatus.RUNNING
    paused = h.run(run_id)
    assert paused.status is RunStatus.PAUSED and paused.lease_owner is None

    assert paused.unpause(now=h.ports.clock.now()) is RunStatus.QUEUED
    paused.version += 1
    done = await h.execute(run_id)

    assert done.status is RunStatus.COMPLETED
    assert h.steps(run_id)[0].id == cut.id
    assert h.steps(run_id)[0].status is StepStatus.SUCCEEDED


async def test_cancelled_run_is_not_executed() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    cancel = CancelRunUseCase(
        uow_factory=h.ports.uow_factory,
        events=h.ports.events,
        notifier=h.ports.notifier,
        clock=h.ports.clock,
        event_stream_ttl=EVENT_STREAM_TTL,
    )
    await cancel.execute(run_id, PRINCIPAL)

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.NOT_ACQUIRED
    assert h.ports.llm.requests == []


async def test_run_held_by_another_instance_is_left_alone() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    assert await h.ports.lease.acquire(run_id, owner="other", ttl=LEASE_TTL)

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.NOT_ACQUIRED
    assert h.ports.llm.requests == []
    assert h.run(run_id).lease_owner == "other"


async def test_resume_after_crash_does_not_rerun_succeeded_steps() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to())
    h.participant(Crash())

    with pytest.raises(Crash):
        await h.execute(run_id)

    assert h.status(run_id) is RunStatus.QUEUED  # lease released on the way out
    steps = h.steps(run_id)
    assert [(s.kind, s.status) for s in steps] == [
        (StepKind.ORCHESTRATION, StepStatus.SUCCEEDED),
        (StepKind.TASK, StepStatus.RUNNING),
    ]

    h.orchestrator(decision("FINISH"))
    h.participant(task_answer())
    result = await h.execute(run_id, owner="worker-2")

    assert result.status is RunStatus.COMPLETED
    assert len(h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)) == 2  # not re-asked
    steps = h.steps(run_id)
    assert steps[1].attempts == 2
    assert steps[1].status is StepStatus.SUCCEEDED
    assert len(steps) == 3


async def test_provider_error_retries_the_step_with_more_attempts() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(LlmError("throttled"), task_answer())

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    assert h.steps(run_id)[1].attempts == 2


async def test_step_failing_max_attempts_fails_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to())
    h.participant(LlmError("a"), LlmError("b"), LlmError("c"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "max_step_attempts_exceeded"
    task = h.steps(run_id)[1]
    assert task.attempts == 3
    assert task.status is StepStatus.FAILED
    assert len(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)) == 3


async def test_losing_the_lease_mid_turn_stops_without_writing() -> None:
    h = EngineHarness()
    run_id = await h.create_run()

    def steal_lease(request: LlmRequest) -> LlmResult:
        h.run(run_id).lease_owner = "intruder"
        return decision("FINISH")

    h.orchestrator(steal_lease)

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.LEASE_LOST
    run = h.run(run_id)
    assert run.status is RunStatus.RUNNING
    assert run.lease_owner == "intruder"
    [step] = h.steps(run_id)
    assert step.status is StepStatus.RUNNING  # the result was not written
    assert run.usage.llm_calls == 0


async def test_failed_lease_renewal_stops_after_the_step() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to())

    async def no_renew(run_id: EntityId, *, owner: str, ttl: object) -> bool:
        return False

    h.ports.lease.renew = no_renew  # type: ignore[method-assign]

    result = await h.execute(run_id)

    assert result.end is ExecutionEnd.LEASE_LOST
    assert len(h.steps(run_id)) == 1
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


# --- limits ----------------------------------------------------------------------------------


async def test_token_limit_fails_the_run_before_the_next_step() -> None:
    h = EngineHarness()
    run_id = await h.create_run_with_limits(max_total_tokens=100)
    h.orchestrator(delegate_to(usage=fake_usage(input_tokens=80, output_tokens=40)))

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "max_total_tokens_exceeded"
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


async def test_cost_limit_fails_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run_with_limits(max_cost_usd=Decimal("0.01"))
    h.orchestrator(delegate_to(usage=fake_usage(cost_usd="0.02")))

    result = await h.execute(run_id)

    run = h.run(run_id)
    assert result.status is RunStatus.FAILED
    assert run.error is not None
    assert run.error.reason == "max_cost_exceeded"


async def test_step_limit_fails_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run_with_limits(max_steps=2)
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    result = await h.execute(run_id)

    run = h.run(run_id)
    assert result.status is RunStatus.FAILED
    assert run.error is not None
    assert run.error.reason == "max_steps_exceeded"
    assert len(h.steps(run_id)) == 2


# --- participant turn ------------------------------------------------------------------------


async def test_participant_sees_only_its_task_and_never_the_orchestrator_history() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(
        decision("ADVANCE_STEP", rationale="RACIOCINIO-SECRETO-DO-ORQUESTRADOR"),
        delegate_to("estrategista", "plano", instructions="Monte o plano"),
        decision("FINISH"),
    )
    h.participant(task_answer())

    await h.execute(run_id)

    [request] = h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)
    text = all_messages(request)
    assert "Monte o plano" in text
    assert "RACIOCINIO-SECRETO-DO-ORQUESTRADOR" not in text
    assert "Histórico dos passos" not in text
    assert request.response_format.name == "participant_output"


async def test_small_dossier_is_given_whole_to_the_participant() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(dossier_ids=(1, 2)), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    text = all_messages(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[0])
    assert "Você recebeu o dossiê completo" in text
    assert "Mercado cresce 12%" in text
    assert "Concorrente X lidera" in text
    assert h.ports.dossiers.queries == []


async def test_large_dossier_is_retrieved_by_the_instructions() -> None:
    h = EngineHarness(full_context_max_tokens=1)
    run_id = await h.create_run()
    h.orchestrator(delegate_to(instructions="mercado", dossier_ids=(1,)), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    assert h.ports.dossiers.queries == [("mercado", (1,))]
    text = all_messages(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[0])
    assert "Trechos recuperados" in text


async def test_search_tool_is_limited_and_restricted_to_the_decision_dossiers() -> None:
    h = EngineHarness(full_context_max_tokens=1)
    h.ports.catalog.add(replace(h.ports.catalog.participants[(None, "analista")], max_tool_calls=1))
    run_id = await h.create_run()
    h.orchestrator(delegate_to(dossier_ids=(2,)), decision("FINISH"))
    h.participant(
        tool_calls(("search_dossier", {"query": "concorrente"})),
        task_answer(citations=("d2-c0",)),
    )

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    first, second = h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)
    assert [t.name for t in first.tools] == ["search_dossier"]
    assert second.tools == ()  # budget spent: answer without tools
    tool_reply = second.messages[-1]
    assert tool_reply.role is MessageRole.TOOL
    assert tool_reply.tool_call_id == "call_0"
    assert '<trecho id="d2-c0"' in tool_reply.content
    assert ("concorrente", (2,)) in h.ports.dossiers.queries
    assert all(ids == (2,) for _, ids in h.ports.dossiers.queries)
    assert h.steps(run_id)[1].usage.llm_calls == 2


async def test_the_dossier_search_tool_is_call_logged_with_the_run() -> None:
    """CLT-01/04 in the loop engine: the row carries the run's tenant and id."""
    recorder = RecordingCallRecorder()
    h = EngineHarness(full_context_max_tokens=1, call_recorder=recorder)
    h.ports.catalog.add(replace(h.ports.catalog.participants[(None, "analista")], max_tool_calls=1))
    run_id = await h.create_run()
    h.orchestrator(delegate_to(dossier_ids=(2,)), decision("FINISH"))
    h.participant(
        tool_calls(("search_dossier", {"query": "concorrente"})),
        task_answer(citations=("d2-c0",)),
    )

    await h.execute(run_id)

    (entry,) = recorder.by_role("tool")
    assert entry.operation == "squad_tool" and entry.status == "ok"
    assert entry.request_meta == {"tool": "search_dossier"}
    assert entry.run_id == str(run_id)
    assert entry.tenant_id == h.run(run_id).tenant_id
    assert entry.output is not None and '<trecho id="d2-c0"' in str(entry.output["text"])


async def test_extra_tool_calls_beyond_the_budget_get_a_limit_reply() -> None:
    h = EngineHarness(full_context_max_tokens=1)
    h.ports.catalog.add(replace(h.ports.catalog.participants[(None, "analista")], max_tool_calls=1))
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(
        tool_calls(("search_dossier", {"query": "a"}), ("search_dossier", {"query": "b"})),
        task_answer(),
    )

    await h.execute(run_id)

    second = h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[1]
    assert "Limite de buscas atingido" in second.messages[-1].content


async def test_method_without_dossier_gets_no_tool_and_no_chunks() -> None:
    h = EngineHarness()
    analista = h.ports.catalog.participants[(None, "analista")]
    method = replace(analista.methods[0], uses_dossier=False)
    h.ports.catalog.add(replace(analista, methods=(method,)))
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    request = h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[0]
    assert request.tools == ()
    assert "Nenhum trecho de dossiê" in all_messages(request)


async def test_invalid_result_is_retried_once_with_the_errors() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    bad = task_answer()
    assert bad.output is not None
    bad_output = dict(bad.output)
    bad_output["result"] = {"texto": "campo errado"}
    h.participant(replace(bad, output=bad_output), task_answer("ok"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    retry = h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[1]
    assert "does not match the method schema" in retry.messages[-1].content
    assert h.steps(run_id)[1].status is StepStatus.SUCCEEDED


async def test_persistently_invalid_result_fails_the_task_but_not_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    bad = task_answer()
    assert bad.output is not None
    bad_output = dict(bad.output)
    bad_output["result"] = {"texto": "campo errado"}
    invalid = replace(bad, output=bad_output)
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(invalid, invalid)

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    task = h.steps(run_id)[1]
    assert task.status is StepStatus.FAILED
    assert task.error is not None
    assert task.error.reason == "invalid_output"
    assert task.result_summary is not None
    assert task.result_summary.startswith("Tarefa falhou (invalid_output)")
    assert h.artifacts() == []
    next_context = all_messages(h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[1])
    assert "Tarefa falhou (invalid_output)" in next_context
    assert "step.failed" in h.event_types(run_id)


async def test_participant_removed_from_catalog_fails_only_the_task() -> None:
    h = EngineHarness()
    run_id = await h.create_run()

    def delegate_then_remove(request: LlmRequest) -> LlmResult:
        del h.ports.catalog.participants[(None, "analista")]
        return delegate_to()

    h.orchestrator(delegate_then_remove, decision("FINISH"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED
    task = h.steps(run_id)[1]
    assert task.error is not None
    assert task.error.reason == "participant_unavailable"
    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT) == []


async def test_step_guidance_reaches_orchestrator_and_participant() -> None:
    base = make_workflow()
    first = replace(
        base.steps[0],
        role_guidance={"orchestrator": "GUIA-ORQ", "analista": "GUIA-ANALISTA"},
    )
    h = EngineHarness(workflow=replace(base, steps=(first, base.steps[1])))
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    assert "GUIA-ORQ" in all_messages(h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[0])
    assert "GUIA-ANALISTA" in all_messages(h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[0])


async def test_participant_names_no_model_to_the_gateway() -> None:
    """MAP-3: ``expert_version.model`` is never read; the adapter picks the deployment."""
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(delegate_to(), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    assert h.ports.llm.requests_for(LlmCallRole.PARTICIPANT)[0].model_id is None
    assert h.ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)[0].model_id is None


# --- robustness ------------------------------------------------------------------------------


async def test_event_publisher_failure_does_not_break_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(decision("FINISH"))

    async def boom(*args: object, **kwargs: object) -> None:
        raise RuntimeError("redis down")

    h.ports.events.publish = boom  # type: ignore[method-assign]

    result = await h.execute(run_id)

    assert result.status is RunStatus.COMPLETED


async def test_unavailable_workflow_fails_the_run() -> None:
    h = EngineHarness()
    run_id = await h.create_run(workflow_id=999)

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "workflow_unavailable"
    assert h.ports.llm.requests == []


async def test_unexpected_error_fails_the_run_instead_of_requeueing_it() -> None:
    h = EngineHarness()
    run_id = await h.create_run()
    h.orchestrator(RuntimeError("bug"))

    result = await h.execute(run_id)

    assert result.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.error is not None
    assert run.error.reason == "unrecoverable_error"
    assert run.error.message == "unexpected error: RuntimeError"
    [step] = h.steps(run_id)
    assert step.status is StepStatus.FAILED


async def test_unknown_run_is_not_acquired() -> None:
    h = EngineHarness()

    result = await h.execute(UUID(int=42))

    assert result.end is ExecutionEnd.NOT_ACQUIRED


async def test_every_call_of_a_loop_run_carries_the_call_log_context() -> None:
    """RL-07/11/12/13: the run, its starter's name and challenge; each call says its step."""
    h = EngineHarness()
    run_id = await h.create_run(input={"challenge": "Crescer no Nordeste"}, created_by_name="Ana")
    h.orchestrator(delegate_to("analista", "swot"), decision("FINISH"))
    h.participant(task_answer())

    await h.execute(run_id)

    contexts = h.ports.llm.contexts
    assert len(contexts) == 3
    assert {(c.run_id, c.user_name, c.challenge_digest) for c in contexts if c} == {
        (str(run_id), "Ana", challenge_digest("Crescer no Nordeste"))
    }
    assert [c.detail for c in contexts if c] == [
        "passo 0 · decisão · tentativa 1",
        "passo 0 · analista · swot",
        "passo 0 · decisão · tentativa 1",
    ]
    assert current_call_context() is None
