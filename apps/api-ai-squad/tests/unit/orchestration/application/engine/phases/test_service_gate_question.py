"""The question a paused phase asks at its gate: one structured orchestrator call before the
phase closes, stored as its own step and read back on a resume; anything wrong pauses the run
without a question, never fails it (a terminal provider error does, as every call)."""

import pytest

from app.modules.orchestration.application.engine.phases.service import PhaseServiceSettings
from app.modules.orchestration.application.ports.inbound.phase_execution import RunStopped
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmTerminalError,
)
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.modules.orchestration.domain.workflow import HumanReview
from app.shared.domain.ids import EntityId
from tests.fakes.llm import ScriptedResponse, structured, text

from .phase_harness import OWNER, PhaseHarness, phase, plan

FRAME = phase("enquadramento", "frame-challenge", human_review=HumanReview.MANUAL)
IDEAS = phase("ideias", "synthesis")
ASKING = PhaseServiceSettings(max_step_attempts=3, gate_question=True)
QUESTION: JsonObject = {
    "prompt": "Qual recorte seguimos?",
    "multi": False,
    "options": [
        {"id": "a", "label": "Foco em PJ", "description": "O painel lê só PJ."},
        {"id": "b", "label": "Foco em PF", "description": "O painel lê só PF."},
    ],
}


def _question_steps(h: PhaseHarness, run_id: EntityId) -> list[RunStep]:
    return [
        s
        for s in h.steps(run_id)
        if s.kind is StepKind.ORCHESTRATION and s.sequence % 10_000 == 9_998
    ]


def _request(h: PhaseHarness) -> HumanRequest | None:
    requests = list(h.uow_factory.state.human_requests.values())
    return requests[0] if requests else None


def _user(h: PhaseHarness, index: int) -> str:
    return h.requests(LlmCallRole.ORCHESTRATOR)[index].messages[1].content


async def _close_frame(h: PhaseHarness, run_id: EntityId, *answers: ScriptedResponse) -> bool:
    h.orchestrator(text("Briefing."), *answers)
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)
    return await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)


async def test_a_phase_that_pauses_asks_the_question_before_closing() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS), settings=ASKING)
    run_id = await h.start_run()

    assert await _close_frame(h, run_id, structured(QUESTION)) is True

    (step,) = _question_steps(h, run_id)
    assert step.status is StepStatus.SUCCEEDED
    assert h.artifact(step).content["question"] == QUESTION
    request = _request(h)
    assert request is not None and request.question == "Qual recorte seguimos?"
    assert h.status(run_id) is RunStatus.WAITING_HUMAN
    asked = h.requests(LlmCallRole.ORCHESTRATOR)[-1]
    assert asked.response_format is not None
    assert asked.response_format.name == "pergunta_do_gate"
    assert asked.max_output_tokens == 600
    assert "## Pergunta do gate" in _user(h, -1) and "Briefing." in _user(h, -1)


async def test_an_invalid_question_pauses_without_one() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS), settings=ASKING)
    run_id = await h.start_run()
    one_option = {**QUESTION, "options": QUESTION["options"][:1]}  # type: ignore[index]

    assert await _close_frame(h, run_id, structured(one_option)) is True

    (step,) = _question_steps(h, run_id)
    assert h.artifact(step).content["question"] is None
    assert h.artifact(step).content["reason"] == "invalid_output"
    request = _request(h)
    assert request is not None
    assert request.question == "Revise a fase Fase enquadramento antes de seguir."


async def test_a_provider_error_pauses_without_a_question() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS), settings=ASKING)
    run_id = await h.start_run()

    assert await _close_frame(h, run_id, LlmError("timeout")) is True

    assert h.status(run_id) is RunStatus.WAITING_HUMAN
    (step,) = _question_steps(h, run_id)
    assert h.artifact(step).content["question"] is None


async def test_a_terminal_provider_error_fails_the_run() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS), settings=ASKING)
    run_id = await h.start_run()

    with pytest.raises(RunStopped) as stop:
        await _close_frame(h, run_id, LlmTerminalError("quota"))

    assert stop.value.status is RunStatus.FAILED
    assert _request(h) is None


async def test_a_stored_question_is_read_back_without_a_new_call() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS), settings=ASKING)
    run_id = await h.start_run()
    h.orchestrator(text("Briefing."), structured(QUESTION))
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)
    # The question was stored, then the worker died before closing the phase.
    ctx = await h.service._context(run_id, OWNER)
    await h.service._gate_question(ctx, OWNER, FRAME, content)
    calls = len(h.requests(LlmCallRole.ORCHESTRATOR))

    assert await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)

    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == calls
    request = _request(h)
    assert request is not None and request.question == "Qual recorte seguimos?"


async def test_a_phase_that_does_not_pause_asks_nothing() -> None:
    h = PhaseHarness(plan(IDEAS, FRAME), settings=ASKING)
    run_id = await h.start_run()
    h.orchestrator(text("Ideias."))
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=IDEAS)

    assert await h.service.close_phase(run_id, owner=OWNER, phase=IDEAS, content=content) is False

    assert _question_steps(h, run_id) == []
    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == 1


async def test_the_question_switched_off_pauses_with_the_review_text() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()

    assert await _close_frame(h, run_id) is True

    assert _question_steps(h, run_id) == []
    request = _request(h)
    assert request is not None
    assert request.question == "Revise a fase Fase enquadramento antes de seguir."
