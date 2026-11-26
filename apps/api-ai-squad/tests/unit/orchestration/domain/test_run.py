from collections.abc import Callable
from datetime import timedelta
from decimal import Decimal

import pytest

from app.modules.orchestration.domain.run import (
    FailureReason,
    Run,
    RunLimits,
    RunStatus,
    Usage,
)
from app.shared.domain.errors import InvalidTransitionError, LeaseLostError, ValidationError

from .conftest import OWNER, T0, make_limits, make_run, running_run

LATER = T0 + timedelta(seconds=5)


def waiting_run() -> Run:
    run = running_run()
    run.wait_for_human(now=LATER)
    return run


def completed_run() -> Run:
    run = running_run()
    run.complete(now=LATER)
    return run


def failed_run() -> Run:
    run = running_run()
    run.fail(FailureReason.UNRECOVERABLE_ERROR, "boom", now=LATER)
    return run


def cancelled_run() -> Run:
    run = make_run()
    run.cancel(now=LATER)
    return run


# --- creation -------------------------------------------------------------------------


def test_create_starts_queued_with_zero_usage() -> None:
    run = make_run()

    assert run.status is RunStatus.QUEUED
    assert run.current_step_index == 0
    assert run.usage == Usage.zero()
    assert run.version == 1
    assert run.lease_owner is None
    assert run.error is None
    assert run.finished_at is None
    assert run.created_at == run.updated_at == T0
    assert not run.is_terminal
    assert run.created_by_name is None


def test_create_records_the_display_name_of_who_started_it() -> None:
    run = make_run(created_by_name="Ana Souza")

    assert run.created_by == "user-1"
    assert run.created_by_name == "Ana Souza"


def test_create_rejects_duplicated_dossiers() -> None:
    with pytest.raises(ValidationError, match="dossier"):
        make_run(dossier_ids=(1, 1))


def test_create_rejects_naive_datetime() -> None:
    with pytest.raises(ValidationError, match="timezone"):
        make_run(now=T0.replace(tzinfo=None))


# --- state table (FONTE §5) ----------------------------------------------------------


def test_queued_to_running_when_worker_takes_lease() -> None:
    run = make_run()
    expires = T0 + timedelta(seconds=120)

    run.start(owner=OWNER, lease_expires_at=expires, now=LATER)

    assert run.status is RunStatus.RUNNING
    assert run.lease_owner == OWNER
    assert run.lease_expires_at == expires
    assert run.updated_at == LATER


def test_running_to_waiting_human_releases_lease() -> None:
    run = running_run()

    run.wait_for_human(now=LATER)

    assert run.status is RunStatus.WAITING_HUMAN
    assert run.lease_owner is None
    assert run.lease_expires_at is None


def test_waiting_human_to_queued_on_answer() -> None:
    run = waiting_run()

    run.resume_after_human(now=LATER)

    assert run.status is RunStatus.QUEUED


def test_running_to_completed() -> None:
    run = running_run()

    run.complete(now=LATER)

    assert run.status is RunStatus.COMPLETED
    assert run.finished_at == LATER
    assert run.lease_owner is None
    assert run.is_terminal


def test_running_to_failed_records_reason() -> None:
    run = running_run()

    run.fail(FailureReason.LOOP_DETECTED, "same delegation 3 times", now=LATER)

    assert run.status is RunStatus.FAILED
    assert run.error is not None
    assert run.error.reason == "loop_detected"
    assert run.error.message == "same delegation 3 times"
    assert run.finished_at == LATER
    assert run.lease_owner is None


def test_running_to_queued_on_lease_recovery() -> None:
    run = running_run()

    run.requeue(now=LATER)

    assert run.status is RunStatus.QUEUED
    assert run.lease_owner is None
    assert run.lease_expires_at is None


def paused_run() -> Run:
    run = running_run()
    run.pause(now=LATER)
    return run


@pytest.mark.parametrize("factory", [make_run, running_run, waiting_run, paused_run])
def test_cancel_from_active_states(factory: Callable[[], Run]) -> None:
    run = factory()

    run.cancel(now=LATER)

    assert run.status is RunStatus.CANCELLED
    assert run.finished_at == LATER
    assert run.lease_owner is None
    assert run.is_terminal


# --- pause / unpause (PAU-03, PAU-11, AD-2, AD-3) -----------------------------------


def test_pause_keeps_the_lease_until_the_worker_lets_go() -> None:
    run = paused_run()

    assert run.status is RunStatus.PAUSED
    assert run.lease_owner == OWNER  # AD-2: the worker still owns it
    assert run.updated_at == LATER
    assert not run.is_terminal
    assert run.is_pausing(LATER)


def test_a_paused_run_without_lease_is_paused_not_pausing() -> None:
    run = paused_run()
    run.lease_owner = None
    run.lease_expires_at = None

    assert not run.is_pausing(LATER)


def test_a_paused_run_whose_lease_expired_is_not_pausing() -> None:
    run = paused_run()  # lease until T0 + 120 s

    assert not run.is_pausing(T0 + timedelta(seconds=121))


def test_is_pausing_is_false_outside_paused() -> None:
    assert not running_run().is_pausing(LATER)


def test_unpause_with_live_lease_goes_on_running() -> None:
    run = paused_run()

    status = run.unpause(now=LATER)

    assert status is RunStatus.RUNNING
    assert run.status is RunStatus.RUNNING
    assert run.lease_owner == OWNER


def test_unpause_after_the_worker_stopped_goes_back_to_the_queue() -> None:
    run = paused_run()
    resumed_at = T0 + timedelta(seconds=121)  # lease expired

    status = run.unpause(now=resumed_at)

    assert status is RunStatus.QUEUED
    assert run.lease_owner is None and run.lease_expires_at is None
    assert run.updated_at == resumed_at


@pytest.mark.parametrize("factory", [make_run, waiting_run, paused_run])
def test_pause_only_from_running(factory: Callable[[], Run]) -> None:
    run = factory()
    before = run.status

    with pytest.raises(InvalidTransitionError, match="cannot pause"):
        run.pause(now=LATER)
    assert run.status is before


@pytest.mark.parametrize("factory", [make_run, running_run, waiting_run])
def test_unpause_only_from_paused(factory: Callable[[], Run]) -> None:
    run = factory()

    with pytest.raises(InvalidTransitionError, match="cannot unpause"):
        run.unpause(now=LATER)


@pytest.mark.parametrize("factory", [completed_run, failed_run, cancelled_run])
def test_terminal_runs_neither_pause_nor_unpause(factory: Callable[[], Run]) -> None:
    run = factory()

    with pytest.raises(InvalidTransitionError):
        run.pause(now=LATER)
    with pytest.raises(InvalidTransitionError):
        run.unpause(now=LATER)


# --- invalid transitions ------------------------------------------------------------

INVALID: list[tuple[str, Callable[[], Run], Callable[[Run], None]]] = [
    (
        "start from RUNNING",
        running_run,
        lambda r: r.start(owner=OWNER, lease_expires_at=LATER, now=LATER),
    ),
    (
        "start from WAITING_HUMAN",
        waiting_run,
        lambda r: r.start(owner=OWNER, lease_expires_at=LATER, now=LATER),
    ),
    ("wait from QUEUED", make_run, lambda r: r.wait_for_human(now=LATER)),
    ("resume from RUNNING", running_run, lambda r: r.resume_after_human(now=LATER)),
    ("resume from QUEUED", make_run, lambda r: r.resume_after_human(now=LATER)),
    ("complete from QUEUED", make_run, lambda r: r.complete(now=LATER)),
    ("complete from WAITING_HUMAN", waiting_run, lambda r: r.complete(now=LATER)),
    (
        "fail from QUEUED",
        make_run,
        lambda r: r.fail(FailureReason.UNRECOVERABLE_ERROR, "x", now=LATER),
    ),
    (
        "fail from WAITING_HUMAN",
        waiting_run,
        lambda r: r.fail(FailureReason.UNRECOVERABLE_ERROR, "x", now=LATER),
    ),
    ("requeue from QUEUED", make_run, lambda r: r.requeue(now=LATER)),
    ("requeue from WAITING_HUMAN", waiting_run, lambda r: r.requeue(now=LATER)),
    ("advance from QUEUED", make_run, lambda r: r.advance_step(total_steps=2, now=LATER)),
]


@pytest.mark.parametrize(("label", "factory", "action"), INVALID, ids=[i[0] for i in INVALID])
def test_invalid_transitions_raise(
    label: str, factory: Callable[[], Run], action: Callable[[Run], None]
) -> None:
    run = factory()
    before = (run.status, run.updated_at)

    with pytest.raises(InvalidTransitionError):
        action(run)

    assert (run.status, run.updated_at) == before


TERMINAL_FACTORIES = [completed_run, failed_run, cancelled_run]
EVERY_MUTATION: list[Callable[[Run], None]] = [
    lambda r: r.start(owner=OWNER, lease_expires_at=LATER, now=LATER),
    lambda r: r.wait_for_human(now=LATER),
    lambda r: r.resume_after_human(now=LATER),
    lambda r: r.complete(now=LATER),
    lambda r: r.fail(FailureReason.UNRECOVERABLE_ERROR, "x", now=LATER),
    lambda r: r.requeue(now=LATER),
    lambda r: r.cancel(now=LATER),
    lambda r: r.advance_step(total_steps=3, now=LATER),
    lambda r: r.add_usage(Usage(input_tokens=1), now=LATER),
    lambda r: r.renew_lease(owner=OWNER, lease_expires_at=LATER, now=LATER),
]


@pytest.mark.parametrize("factory", TERMINAL_FACTORIES)
@pytest.mark.parametrize("mutation", EVERY_MUTATION)
def test_terminal_runs_are_immutable(
    factory: Callable[[], Run], mutation: Callable[[Run], None]
) -> None:
    run = factory()
    snapshot = (run.status, run.usage, run.current_step_index, run.updated_at, run.error)

    with pytest.raises(InvalidTransitionError, match="terminal"):
        mutation(run)

    assert (run.status, run.usage, run.current_step_index, run.updated_at, run.error) == snapshot


# --- step index ---------------------------------------------------------------------


def test_advance_step_increments_index() -> None:
    run = running_run()

    finished = run.advance_step(total_steps=2, now=LATER)

    assert finished is False
    assert run.current_step_index == 1
    assert run.status is RunStatus.RUNNING


def test_advance_past_last_step_completes() -> None:
    run = running_run()
    run.advance_step(total_steps=2, now=LATER)

    finished = run.advance_step(total_steps=2, now=LATER)

    assert finished is True
    assert run.current_step_index == 2
    assert run.status is RunStatus.COMPLETED


def test_step_index_never_decreases() -> None:
    run = running_run()
    run.advance_step(total_steps=3, now=LATER)
    run.requeue(now=LATER)
    run.start(owner=OWNER, lease_expires_at=LATER, now=LATER)

    assert run.current_step_index == 1


def test_advance_rejects_non_positive_total() -> None:
    run = running_run()

    with pytest.raises(ValidationError):
        run.advance_step(total_steps=0, now=LATER)


# --- lease --------------------------------------------------------------------------


def test_renew_lease_by_owner() -> None:
    run = running_run()
    new_expiry = T0 + timedelta(seconds=240)

    run.renew_lease(owner=OWNER, lease_expires_at=new_expiry, now=LATER)

    assert run.lease_expires_at == new_expiry


def test_renew_lease_by_other_owner_is_lost() -> None:
    run = running_run()

    with pytest.raises(LeaseLostError):
        run.renew_lease(owner="other", lease_expires_at=LATER, now=LATER)


def test_renew_lease_when_not_running_is_lost() -> None:
    run = waiting_run()

    with pytest.raises(LeaseLostError):
        run.renew_lease(owner=OWNER, lease_expires_at=LATER, now=LATER)


# --- usage --------------------------------------------------------------------------


def test_usage_addition() -> None:
    a = Usage(
        input_tokens=10, output_tokens=5, cached_tokens=2, cost_usd=Decimal("0.01"), llm_calls=1
    )
    b = Usage(
        input_tokens=1, output_tokens=1, cached_tokens=0, cost_usd=Decimal("0.02"), llm_calls=1
    )

    total = a + b

    assert total == Usage(
        input_tokens=11, output_tokens=6, cached_tokens=2, cost_usd=Decimal("0.03"), llm_calls=2
    )
    assert total.total_tokens == 17


def test_usage_rejects_negative() -> None:
    with pytest.raises(ValidationError):
        Usage(input_tokens=-1)


def test_run_accumulates_usage() -> None:
    run = running_run()

    run.add_usage(Usage(input_tokens=100, output_tokens=20, llm_calls=1), now=LATER)
    run.add_usage(Usage(input_tokens=50, output_tokens=10, llm_calls=1), now=LATER)

    assert run.usage.total_tokens == 180
    assert run.usage.llm_calls == 2


# --- limits -------------------------------------------------------------------------


@pytest.mark.parametrize(
    "field",
    ["max_steps", "max_total_tokens", "max_cost_usd", "max_repeated_delegations"],
)
def test_limits_reject_non_positive(field: str) -> None:
    value: object = Decimal("0") if field == "max_cost_usd" else 0
    if field == "max_repeated_delegations":
        value = -1
    with pytest.raises(ValidationError, match=field):
        make_limits(**{field: value})


def test_limits_override_keeps_unspecified() -> None:
    base = make_limits()

    merged = base.override(max_steps=10)

    assert merged == RunLimits(
        max_steps=10,
        max_total_tokens=base.max_total_tokens,
        max_cost_usd=base.max_cost_usd,
        max_repeated_delegations=base.max_repeated_delegations,
    )
