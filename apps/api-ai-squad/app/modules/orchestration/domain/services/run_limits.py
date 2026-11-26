"""Safety limits and loop detection (ENG-04, ENG-05, ENG-09, FONTE §11).

Pure functions over the run and its step history. The engine calls them before each step
and when an orchestrator decision arrives; the run is failed with the returned reason.
"""

from collections.abc import Iterable, Sequence

from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.run import FailureReason, Run
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus


def check_limits(run: Run, *, steps_executed: int) -> FailureReason | None:
    """Return the first limit reached, or ``None``. Checked before starting a new step.

    A limit counts as reached when the value is equal to or above it: with
    ``max_steps = 50`` the 51st step never starts.
    """
    limits = run.limits
    if steps_executed >= limits.max_steps:
        return FailureReason.MAX_STEPS_EXCEEDED
    if run.usage.total_tokens >= limits.max_total_tokens:
        return FailureReason.MAX_TOTAL_TOKENS_EXCEEDED
    if run.usage.cost_usd >= limits.max_cost_usd:
        return FailureReason.MAX_COST_EXCEEDED
    return None


def attempts_exhausted(step: RunStep, *, max_attempts: int) -> bool:
    """Whether a step left ``RUNNING`` may not be re-run again (``MAX_STEP_ATTEMPTS``)."""
    return step.attempts >= max_attempts


def _succeeded_delegations(
    steps: Iterable[RunStep],
) -> Iterable[tuple[RunStep, OrchestratorDecision]]:
    for step in steps:
        if (
            step.kind is StepKind.ORCHESTRATION
            and step.status is StepStatus.SUCCEEDED
            and step.decision is not None
            and step.decision.action is DecisionAction.DELEGATE
        ):
            yield step, step.decision


def count_delegations(steps: Iterable[RunStep], workflow_step_key: str) -> int:
    """Delegations already decided in the given workflow step."""
    return sum(
        1
        for step, _ in _succeeded_delegations(steps)
        if step.workflow_step_key == workflow_step_key
    )


def delegation_hashes(steps: Iterable[RunStep]) -> list[str]:
    """Fingerprints of every delegation decided in the run, in order."""
    return [decision.delegation_hash() for _, decision in _succeeded_delegations(steps)]


def detect_loop(
    previous_hashes: Sequence[str], candidate: OrchestratorDecision, max_repeated: int
) -> bool:
    """Whether ``candidate`` repeats an earlier delegation more times than allowed.

    The first occurrence is not a repetition; each later identical delegation is one. With
    ``max_repeated = 2`` the same delegation may happen three times, the fourth is a loop.
    """
    if candidate.action is not DecisionAction.DELEGATE:
        return False
    repetitions = previous_hashes.count(candidate.delegation_hash())
    return repetitions > max_repeated
