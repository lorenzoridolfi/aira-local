"""``REWINDING`` and the pending rewind of a run (CTX-09, CTX-11, AD-18..AD-20)."""

from collections.abc import Callable
from datetime import timedelta

import pytest

from app.modules.orchestration.domain.run import (
    ACTIVE_STATUSES,
    IN_PROGRESS_STATUSES,
    TERMINAL_STATUSES,
    FailureReason,
    Run,
    RunStatus,
)
from app.modules.orchestration.domain.session_summary import SessionStatus, legacy_status
from app.shared.domain.errors import InvalidTransitionError, LeaseLostError, ValidationError

from .conftest import OWNER, T0, make_run, running_run

LATER = T0 + timedelta(seconds=5)
LEASE_UNTIL = T0 + timedelta(seconds=120)


def paused_run() -> Run:
    run = running_run()
    run.pause(now=LATER)
    return run


def rewinding_run(from_phase: int = 1) -> Run:
    run = running_run()
    run.current_step_index = 3
    run.request_rewind(from_phase, now=LATER)
    return run


def waiting_run() -> Run:
    run = running_run()
    run.wait_for_human(now=LATER)
    return run


def test_rewinding_is_active_and_holds_the_slot() -> None:
    assert RunStatus.REWINDING in ACTIVE_STATUSES
    assert RunStatus.REWINDING in IN_PROGRESS_STATUSES
    assert RunStatus.REWINDING not in TERMINAL_STATUSES


def test_rewinding_is_shown_running() -> None:
    assert legacy_status(RunStatus.REWINDING) is SessionStatus.RUNNING


# --- request_rewind ---------------------------------------------------------------------


def test_request_rewind_from_running_keeps_the_lease() -> None:
    run = running_run()

    run.request_rewind(1, now=LATER)

    assert run.status is RunStatus.REWINDING
    assert run.rewind_from_phase == 1
    assert run.lease_owner == OWNER
    assert run.lease_expires_at == LEASE_UNTIL
    assert run.updated_at == LATER


def test_request_rewind_on_a_paused_run_stays_paused() -> None:
    run = paused_run()

    run.request_rewind(2, now=LATER)

    assert run.status is RunStatus.PAUSED
    assert run.rewind_from_phase == 2


@pytest.mark.parametrize(("first", "second", "kept"), [(2, 1, 1), (1, 2, 1), (0, 0, 0)])
def test_a_second_rewind_keeps_the_earliest_phase(first: int, second: int, kept: int) -> None:
    run = running_run()
    run.request_rewind(first, now=LATER)

    run.request_rewind(second, now=LATER)

    assert run.status is RunStatus.REWINDING
    assert run.rewind_from_phase == kept


def test_a_queued_run_with_a_pending_rewind_takes_the_earliest() -> None:
    run = rewinding_run(2)
    run.requeue(now=LATER)  # the worker let go before applying it

    run.request_rewind(1, now=LATER)

    assert run.status is RunStatus.QUEUED
    assert run.rewind_from_phase == 1


def test_a_queued_run_without_pending_rewind_records_it() -> None:
    # Card opened in the pause, Retomar sent the run back to the queue, then "refazer":
    # the next claim applies it (the use case refuses a phase that has not started).
    run = make_run()

    run.request_rewind(1, now=LATER)

    assert run.status is RunStatus.QUEUED
    assert run.rewind_from_phase == 1


def _completed() -> Run:
    run = running_run()
    run.complete(now=LATER)
    return run


def _failed() -> Run:
    run = running_run()
    run.fail(FailureReason.UNRECOVERABLE_ERROR, "x", now=LATER)
    return run


def _cancelled() -> Run:
    run = make_run()
    run.cancel(now=LATER)
    return run


@pytest.mark.parametrize("factory", [waiting_run, _completed, _failed, _cancelled])
def test_request_rewind_from_other_statuses_raises(factory: Callable[[], Run]) -> None:
    run = factory()
    before = (run.status, run.rewind_from_phase, run.updated_at)

    with pytest.raises(InvalidTransitionError, match="request_rewind"):
        run.request_rewind(0, now=LATER)

    assert (run.status, run.rewind_from_phase, run.updated_at) == before


def test_request_rewind_rejects_a_negative_phase() -> None:
    with pytest.raises(ValidationError):
        running_run().request_rewind(-1, now=LATER)


# --- apply_rewind -----------------------------------------------------------------------


def test_apply_rewind_moves_back_to_the_phase() -> None:
    run = rewinding_run(1)
    run.requeue(now=LATER)
    run.start(owner=OWNER, lease_expires_at=LEASE_UNTIL, now=LATER)

    assert run.apply_rewind(now=LATER) is True

    assert run.current_step_index == 1
    assert run.rewind_from_phase is None
    assert run.status is RunStatus.RUNNING


def test_apply_rewind_without_pending_is_a_no_op() -> None:
    run = running_run()
    run.current_step_index = 2

    assert run.apply_rewind(now=LATER) is False

    assert run.current_step_index == 2
    assert run.updated_at == T0


# --- the stop of a rewinding run ---------------------------------------------------------


def test_requeue_takes_a_rewinding_run_back_to_the_queue_without_lease() -> None:
    run = rewinding_run()

    run.requeue(now=LATER)

    assert run.status is RunStatus.QUEUED
    assert run.lease_owner is None
    assert run.rewind_from_phase == 1


def test_a_rewinding_run_cannot_be_paused() -> None:
    with pytest.raises(InvalidTransitionError, match="cannot pause"):
        rewinding_run().pause(now=LATER)


def test_a_rewinding_run_can_be_cancelled() -> None:
    run = rewinding_run()

    run.cancel(now=LATER)

    assert run.status is RunStatus.CANCELLED
    assert run.lease_owner is None


def test_a_rewinding_run_does_not_renew_its_lease() -> None:
    with pytest.raises(LeaseLostError):
        rewinding_run().renew_lease(owner=OWNER, lease_expires_at=LEASE_UNTIL, now=LATER)


# --- unpause with a pending rewind (AD-20) -------------------------------------------------


def test_unpause_with_pending_rewind_and_live_lease_is_rewinding() -> None:
    run = paused_run()
    run.request_rewind(0, now=LATER)

    status = run.unpause(now=LATER)

    assert status is RunStatus.REWINDING
    assert run.lease_owner == OWNER
    assert run.rewind_from_phase == 0


def test_unpause_with_pending_rewind_without_lease_is_queued() -> None:
    run = paused_run()
    run.request_rewind(0, now=LATER)
    run.lease_owner = None
    run.lease_expires_at = None

    status = run.unpause(now=LATER)

    assert status is RunStatus.QUEUED
    assert run.rewind_from_phase == 0


def test_unpause_with_pending_rewind_and_expired_lease_is_queued() -> None:
    run = paused_run()
    run.request_rewind(0, now=LATER)

    status = run.unpause(now=LEASE_UNTIL + timedelta(seconds=1))

    assert status is RunStatus.QUEUED
    assert run.lease_owner is None
