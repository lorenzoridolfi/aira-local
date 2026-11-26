from datetime import timedelta
from decimal import Decimal
from uuid import UUID

import pytest

from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.run import FailureReason, Usage
from app.modules.orchestration.domain.services.run_limits import (
    attempts_exhausted,
    check_limits,
    count_delegations,
    delegation_hashes,
    detect_loop,
)
from app.modules.orchestration.domain.step import RunStep, StepKind

from .conftest import RUN_ID, T0, make_limits, make_run, running_run

LATER = T0 + timedelta(seconds=1)


def delegate(instructions: str = "Resuma") -> OrchestratorDecision:
    return OrchestratorDecision(
        action=DecisionAction.DELEGATE,
        participant_key="analista",
        method_key="resumir",
        instructions=instructions,
    )


def orchestration(
    sequence: int, decision: OrchestratorDecision | None, step_key: str = "a", *, done: bool = True
) -> RunStep:
    step = RunStep.begin(
        step_id=UUID(int=sequence + 1),
        run_id=RUN_ID,
        sequence=sequence,
        kind=StepKind.ORCHESTRATION,
        workflow_step_key=step_key,
        now=T0,
    )
    if done and decision is not None:
        step.succeed_orchestration(decision, summary="s", usage=Usage(), now=LATER)
    return step


# --- check_limits (ENG-09) ----------------------------------------------------------


def test_no_limit_reached() -> None:
    assert check_limits(running_run(), steps_executed=0) is None


def test_max_steps() -> None:
    run = make_run(limits=make_limits(max_steps=3))

    assert check_limits(run, steps_executed=2) is None
    assert check_limits(run, steps_executed=3) is FailureReason.MAX_STEPS_EXCEEDED


def test_max_total_tokens() -> None:
    run = running_run()
    run.limits = make_limits(max_total_tokens=100)
    run.add_usage(Usage(input_tokens=60, output_tokens=39), now=LATER)
    assert check_limits(run, steps_executed=1) is None

    run.add_usage(Usage(output_tokens=1), now=LATER)

    assert check_limits(run, steps_executed=1) is FailureReason.MAX_TOTAL_TOKENS_EXCEEDED


def test_max_cost() -> None:
    run = running_run()
    run.limits = make_limits(max_cost_usd=Decimal("0.10"))
    run.add_usage(Usage(cost_usd=Decimal("0.0999")), now=LATER)
    assert check_limits(run, steps_executed=1) is None

    run.add_usage(Usage(cost_usd=Decimal("0.0001")), now=LATER)

    assert check_limits(run, steps_executed=1) is FailureReason.MAX_COST_EXCEEDED


def test_steps_checked_before_tokens() -> None:
    run = running_run()
    run.limits = make_limits(max_steps=1, max_total_tokens=1)
    run.add_usage(Usage(input_tokens=5), now=LATER)

    assert check_limits(run, steps_executed=1) is FailureReason.MAX_STEPS_EXCEEDED


# --- attempts -----------------------------------------------------------------------


def test_attempts_exhausted() -> None:
    step = orchestration(0, None, done=False)
    assert not attempts_exhausted(step, max_attempts=3)
    step.retry(now=LATER)
    step.retry(now=LATER)

    assert attempts_exhausted(step, max_attempts=3)


# --- delegations per step (ENG-05) --------------------------------------------------


def test_count_delegations_only_succeeded_delegates_of_the_step() -> None:
    steps = [
        orchestration(0, delegate(), "a"),
        orchestration(2, OrchestratorDecision(action=DecisionAction.ADVANCE_STEP), "a"),
        orchestration(3, delegate(), "b"),
        orchestration(5, delegate(), "b"),
        orchestration(7, delegate(), "b", done=False),
    ]

    assert count_delegations(steps, "a") == 1
    assert count_delegations(steps, "b") == 2
    assert count_delegations(steps, "c") == 0


# --- loop detection (ENG-04) --------------------------------------------------------


def test_delegation_hashes_skip_non_delegations() -> None:
    steps = [
        orchestration(0, delegate("x")),
        orchestration(2, OrchestratorDecision(action=DecisionAction.FINISH)),
        orchestration(3, delegate("y"), done=False),
    ]

    assert delegation_hashes(steps) == [delegate("x").delegation_hash()]


@pytest.mark.parametrize(("previous", "expected"), [(0, False), (1, False), (2, False), (3, True)])
def test_loop_after_more_repeats_than_allowed(previous: int, expected: bool) -> None:
    history = [delegate().delegation_hash()] * previous

    assert detect_loop(history, delegate(), max_repeated=2) is expected


def test_different_delegations_never_loop() -> None:
    history = [delegate(f"tarefa {i}").delegation_hash() for i in range(10)]

    assert detect_loop(history, delegate("nova"), max_repeated=0) is False


def test_zero_repeats_allowed() -> None:
    history = [delegate().delegation_hash()]

    assert detect_loop(history, delegate(), max_repeated=0) is True


def test_non_delegation_never_loops() -> None:
    history = [OrchestratorDecision(action=DecisionAction.FINISH).delegation_hash()] * 10

    assert detect_loop(history, OrchestratorDecision(action=DecisionAction.FINISH), 0) is False


def test_loop_reason_value() -> None:
    assert FailureReason.LOOP_DETECTED == "loop_detected"
