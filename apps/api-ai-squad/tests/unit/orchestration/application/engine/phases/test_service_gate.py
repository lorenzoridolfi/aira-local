"""The session gate of the ``graph`` engine (HITL-02..05): a phase the Studio marked pauses
the run after it closes, and the approved adjustment reaches the next phases."""

from datetime import timedelta

import pytest

from app.modules.orchestration.application.engine.deliverable.inputs import (
    PriorSettings,
    deliverable_inputs,
)
from app.modules.orchestration.application.engine.phases.steps import PhaseSteps, StepsSettings
from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole
from app.modules.orchestration.domain.human import GATE_APPROVED, HumanRequestStatus
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_text import ADJUSTMENT_HEADING
from app.modules.orchestration.domain.workflow import HumanReview
from tests.fakes.clock import SequentialIdGenerator
from tests.fakes.llm import text

from .phase_harness import OWNER, PhaseHarness, phase, plan

FRAME = phase("enquadramento", "frame-challenge", human_review=HumanReview.MANUAL)
IDEAS = phase("ideias", "synthesis")
SYNTHESIS = phase("sintese", "synthesis")


async def _close(h: PhaseHarness, run_id, spec, reply: str) -> bool:  # type: ignore[no-untyped-def]
    h.orchestrator(text(reply))
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=spec)
    return await h.service.close_phase(run_id, owner=OWNER, phase=spec, content=content)


@pytest.mark.parametrize("review", [HumanReview.MANUAL, HumanReview.ALWAYS])
async def test_a_marked_phase_pauses_the_run_after_it_closes(review: HumanReview) -> None:
    marked = phase("enquadramento", "frame-challenge", human_review=review)
    h = PhaseHarness(plan(marked, IDEAS))
    run_id = await h.start_run()

    assert await _close(h, run_id, marked, "Briefing.") is True

    run = h.run(run_id)
    assert run.status is RunStatus.WAITING_HUMAN
    assert run.current_step_index == 1 and run.lease_owner is None
    [request] = h.uow_factory.state.human_requests.values()
    [step] = h.steps(run_id)
    assert request.status is HumanRequestStatus.OPEN and request.step_id == step.id
    assert request.question == "Revise a fase Fase enquadramento antes de seguir."
    assert h.event_types(run_id)[-2:] == ["step.completed", "human.requested"]


async def test_an_unmarked_phase_does_not_pause() -> None:
    h = PhaseHarness(plan(IDEAS, SYNTHESIS))
    run_id = await h.start_run()

    assert await _close(h, run_id, IDEAS, "Ideias.") is False

    assert h.status(run_id) is RunStatus.RUNNING
    assert h.uow_factory.state.human_requests == {}


async def test_the_marked_last_phase_pauses_before_the_deliverable() -> None:
    # HITL-03 revised (22/10): the author marked it, so it stops too. The run waits past
    # every phase (``index == len(phases)``); the approval routes to deliverable → finish.
    last = phase("sintese", "synthesis", human_review=HumanReview.ALWAYS)
    h = PhaseHarness(plan(IDEAS, last))
    run_id = await h.start_run()

    assert await _close(h, run_id, IDEAS, "Ideias.") is False
    assert await _close(h, run_id, last, "Readout.") is True

    run = h.run(run_id)
    assert run.status is RunStatus.WAITING_HUMAN
    assert run.current_step_index == 2
    [request] = h.uow_factory.state.human_requests.values()
    assert request.status is HumanRequestStatus.OPEN


async def test_the_approved_adjustment_follows_its_phase_in_the_next_priors() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS, SYNTHESIS))
    run_id = await h.start_run()
    await _close(h, run_id, FRAME, "## Resumo\nProblema X.\n## Resto\nlongo")

    await h.approve_gate(run_id, "O problema é Y.")
    state = await h.service.resume_state(run_id, owner=OWNER)
    assert state.current_step_index == 1
    assert state.briefing.endswith(f"{ADJUSTMENT_HEADING}\nO problema é Y.")

    assert await _close(h, run_id, IDEAS, "## Resumo\nIdeias.") is False
    h.orchestrator(text("Readout."))
    await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=SYNTHESIS)

    first, second, third = (r.messages[1].content for r in h.requests(LlmCallRole.ORCHESTRATOR))
    assert ADJUSTMENT_HEADING not in first
    # Every later phase reads it right after the framing (the summarized case is pinned by
    # ``test_compose_prior_keeps_the_gate_adjustment_of_a_summarized_phase``).
    assert f"{ADJUSTMENT_HEADING}\nO problema é Y." in second
    assert f"{ADJUSTMENT_HEADING}\nO problema é Y." in third


async def test_a_plain_approval_adds_nothing_to_the_prior() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()
    await _close(h, run_id, FRAME, "Briefing.")

    await h.approve_gate(run_id, GATE_APPROVED)
    await _close(h, run_id, IDEAS, "Ideias.")

    assert all(
        ADJUSTMENT_HEADING not in r.messages[1].content
        for r in h.requests(LlmCallRole.ORCHESTRATOR)
    )


async def test_closing_a_paused_phase_again_is_a_no_op() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()
    await _close(h, run_id, FRAME, "Briefing.")
    await h.approve_gate(run_id, "ok")

    content = PhaseArtifactContent(text="x", primitive="frame-challenge")
    # HITL-04: a replayed close of the paused phase neither re-closes nor pauses again.
    assert await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content) is False
    assert h.status(run_id) is RunStatus.RUNNING


async def test_the_deliverable_prior_carries_the_adjustment_after_its_phase() -> None:
    # HITL-05: the deliverable reads the same adjustments, from the run history.
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()
    await _close(h, run_id, FRAME, "Briefing.")
    await h.approve_gate(run_id, "O problema é Y.")
    await _close(h, run_id, IDEAS, "Ideias.")
    steps = PhaseSteps(
        uow_factory=h.uow_factory,
        events=h.events,
        clock=h.clock,
        ids=SequentialIdGenerator(),
        settings=StepsSettings(max_step_attempts=1, event_stream_ttl=timedelta(hours=1)),
    )

    _, history, contents, adjustments = await steps.history(run_id)
    inputs = deliverable_inputs(
        h.plan, history, contents, challenge="", prior=PriorSettings(), adjustments=adjustments
    )

    assert adjustments == {FRAME.key: "O problema é Y."}
    assert f"Briefing.\n\n{ADJUSTMENT_HEADING}\nO problema é Y.\n\n## Fase ideias" in inputs.prior
