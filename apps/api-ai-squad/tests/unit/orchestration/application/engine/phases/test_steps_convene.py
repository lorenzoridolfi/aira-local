"""The phase convocation slot of ``PhaseSteps`` (CONV-05, CONV-17)."""

from app.modules.orchestration.application.engine.phases.steps import (
    PHASE_SEQUENCE_BLOCK,
    PhaseSteps,
    StepsSettings,
    convene_sequence,
    convene_slot,
    deliverable_sequence,
    lens_sequence,
    phase_sequence,
    turn_sequence,
)
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.step import StepKind, StepStatus

from .phase_harness import ANALISTA, OWNER, PhaseHarness, phase, plan


def test_convene_sequence_is_the_first_slot_of_the_phase_block() -> None:
    for index in (0, 1, 7):
        sequence = convene_sequence(index)
        assert sequence == index * PHASE_SEQUENCE_BLOCK
        assert sequence < lens_sequence(index, 0) < turn_sequence(index, 0) < phase_sequence(index)
        # Never the deliverable slot of the same run: that one is the first slot past the
        # LAST phase, and a run with phase ``index`` has more than ``index`` phases.
        for phase_count in (index + 1, index + 5):
            assert sequence != deliverable_sequence(phase_count)


def test_convene_slot_is_an_orchestration_step_keyed_by_phase() -> None:
    slot = convene_slot(2, "ideacao")

    assert slot.kind is StepKind.ORCHESTRATION
    assert slot.sequence == convene_sequence(2)
    assert slot.participant_key is None
    assert slot.idempotency_key("run-1") == "run-1:ideacao:orchestration:convene"  # type: ignore[arg-type]


async def test_convocation_step_is_begun_and_succeeds_with_its_artifact() -> None:
    harness = PhaseHarness(plan(phase("ideacao", "fanout", ANALISTA)))
    run_id = await harness.start_run()
    steps = PhaseSteps(
        uow_factory=harness.uow_factory,
        events=harness.events,
        clock=harness.clock,
        ids=harness.service._steps._ids,
        settings=StepsSettings(
            max_step_attempts=3, event_stream_ttl=harness.settings.event_stream_ttl
        ),
    )
    slot = convene_slot(0, "ideacao")

    begun = await steps.begin(run_id, owner=OWNER, slot=slot)
    assert begun.cached is None
    usage = Usage(input_tokens=10, output_tokens=3, llm_calls=1)
    assert await steps.succeed(
        run_id, owner=OWNER, slot=slot, content={"kind": "convocation"}, summary="convocados: x",
        usage=usage, prompt_version="convene_system.v1",
    )  # fmt: skip
    await steps.publish_decision(run_id, {"phase_key": "ideacao"})

    (step,) = harness.steps(run_id)
    assert (step.kind, step.status, step.sequence) == (
        StepKind.ORCHESTRATION,
        StepStatus.SUCCEEDED,
        0,
    )
    assert harness.artifact(step).content == {"kind": "convocation"}
    assert harness.run(run_id).usage.llm_calls == 1
    assert "decision.made" in harness.event_types(run_id)
    # A second begin returns the stored content: the convocation is never redone.
    again = await steps.begin(run_id, owner=OWNER, slot=slot)
    assert again.cached == {"kind": "convocation"}
