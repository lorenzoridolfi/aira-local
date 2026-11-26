"""PauseRun / UnpauseRun (spec ``api-ai-squad-v4-pausar-sessao``, PAU-02..PAU-14)."""

from datetime import timedelta

import pytest

from app.modules.orchestration.application.ports.outbound.messaging import RunEventType
from app.modules.orchestration.application.use_cases.pause_run import (
    PauseRunUseCase,
    UnpauseRunUseCase,
)
from app.modules.orchestration.domain.run import RunStatus, Usage
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
)
from app.shared.domain.ids import EntityId
from tests.fakes.orchestration_store import InMemoryUnitOfWork

from .conftest import OTHER_TENANT, UseCases, principal
from .test_cancel_and_human import (
    OWNER,
    _RacingUnitOfWork,
    make_running,
    make_waiting_human,
    start,
    stored,
)

LEASE_TTL = 120  # seconds, as ``make_running`` claims


@pytest.fixture
def pause(uc: UseCases) -> PauseRunUseCase:
    return PauseRunUseCase(
        uow_factory=uc.ports.uow_factory, events=uc.ports.events, clock=uc.ports.clock
    )


@pytest.fixture
def unpause(uc: UseCases) -> UnpauseRunUseCase:
    return UnpauseRunUseCase(
        uow_factory=uc.ports.uow_factory,
        events=uc.ports.events,
        notifier=uc.ports.notifier,
        clock=uc.ports.clock,
    )


async def running(uc: UseCases) -> EntityId:
    run_id = await start(uc)
    await make_running(uc, run_id)
    return run_id


async def worker_stops(uc: UseCases, run_id: EntityId) -> None:
    """What the worker does once it sees ``PAUSED``: it lets the lease go."""
    await uc.ports.lease.release(run_id, owner=OWNER)


# --- PauseRun -------------------------------------------------------------------------------


async def test_pause_marks_the_running_run_and_keeps_the_lease(
    uc: UseCases, pause: PauseRunUseCase
) -> None:
    run_id = await running(uc)

    run = await pause.execute(run_id, principal())

    assert run.status is RunStatus.PAUSED
    persisted = stored(uc, run_id)
    assert persisted.status is RunStatus.PAUSED
    assert persisted.lease_owner == OWNER  # AD-2: "pausing" until the worker lets go
    assert persisted.is_pausing(uc.ports.clock.now())
    assert uc.ports.events.types(run_id)[-1] is RunEventType.RUN_PAUSED
    assert run_id not in uc.ports.events.expirations  # the stream stays open (PAU-05)
    assert uc.ports.notifier.notified == []  # D-2: the slot stays taken


async def test_pausing_a_paused_run_is_a_no_op(uc: UseCases, pause: PauseRunUseCase) -> None:
    run_id = await running(uc)
    await pause.execute(run_id, principal())
    version = stored(uc, run_id).version
    events = len(uc.ports.events.types(run_id))

    run = await pause.execute(run_id, principal())

    assert run.status is RunStatus.PAUSED
    assert stored(uc, run_id).version == version
    assert len(uc.ports.events.types(run_id)) == events


@pytest.mark.parametrize("state", ["queued", "waiting_human", "cancelled"])
async def test_pause_outside_running_is_a_conflict(
    uc: UseCases, pause: PauseRunUseCase, state: str
) -> None:
    run_id = await start(uc)
    if state == "waiting_human":
        await make_waiting_human(uc, run_id)
    elif state == "cancelled":
        await uc.cancel.execute(run_id, principal())
    before = stored(uc, run_id).status

    with pytest.raises(InvalidTransitionError, match="não está em execução"):
        await pause.execute(run_id, principal())
    assert stored(uc, run_id).status is before


async def test_pause_of_another_tenant_is_not_found(uc: UseCases, pause: PauseRunUseCase) -> None:
    run_id = await running(uc)

    with pytest.raises(NotFoundError):
        await pause.execute(run_id, principal(tenant_id=OTHER_TENANT))
    assert stored(uc, run_id).status is RunStatus.RUNNING


async def test_pause_requires_write_scope(uc: UseCases, pause: PauseRunUseCase) -> None:
    run_id = await running(uc)

    with pytest.raises(ForbiddenError):
        await pause.execute(run_id, principal(scopes=frozenset({"runs:read"})))


def _racing_factory(uc: UseCases, races: int) -> tuple[object, list[int]]:
    """A factory whose first ``races`` units of work let the engine write in between."""
    state = uc.ports.uow_factory.state
    count = [0]

    async def engine_write(target: EntityId) -> None:
        async with uc.ports.uow_factory() as uow:
            current = await uow.runs.get(target)
            assert current is not None
            current.add_usage(Usage(input_tokens=10), now=uc.ports.clock.now())
            await uow.runs.save(current, owner=None)
            await uow.commit()

    def factory() -> InMemoryUnitOfWork:
        if count[0] < races:
            count[0] += 1
            return _RacingUnitOfWork(state, engine_write)
        return InMemoryUnitOfWork(state)

    return factory, count


async def test_pause_retries_when_the_engine_wrote_concurrently(uc: UseCases) -> None:
    """PAU-09."""
    run_id = await running(uc)
    factory, count = _racing_factory(uc, races=1)
    pause = PauseRunUseCase(uow_factory=factory, events=uc.ports.events, clock=uc.ports.clock)  # type: ignore[arg-type]

    run = await pause.execute(run_id, principal())

    assert count[0] == 1
    assert run.status is RunStatus.PAUSED
    assert stored(uc, run_id).usage.input_tokens == 10


async def test_pause_gives_up_after_three_races(uc: UseCases) -> None:
    run_id = await running(uc)
    factory, _ = _racing_factory(uc, races=3)
    pause = PauseRunUseCase(uow_factory=factory, events=uc.ports.events, clock=uc.ports.clock)  # type: ignore[arg-type]

    with pytest.raises(ConcurrentModificationError):
        await pause.execute(run_id, principal())
    assert stored(uc, run_id).status is RunStatus.RUNNING


# --- UnpauseRun -----------------------------------------------------------------------------


async def test_unpause_before_the_worker_stopped_goes_on_running(
    uc: UseCases, pause: PauseRunUseCase, unpause: UnpauseRunUseCase
) -> None:
    """AD-3: the worker never stopped, so it simply goes on; nobody is woken."""
    run_id = await running(uc)
    await pause.execute(run_id, principal())

    result = await unpause.execute(run_id, principal())

    assert (result.run.status, result.queue_position) == (RunStatus.RUNNING, 0)
    persisted = stored(uc, run_id)
    assert persisted.status is RunStatus.RUNNING and persisted.lease_owner == OWNER
    assert uc.ports.notifier.notified == []
    assert uc.ports.events.types(run_id)[-1] is RunEventType.RUN_UNPAUSED


async def test_unpause_after_the_worker_stopped_requeues_and_wakes_the_workers(
    uc: UseCases, pause: PauseRunUseCase, unpause: UnpauseRunUseCase
) -> None:
    """PAU-11: it held the tenant's slot, so it is the head of the queue (position 0) and is
    taken before a run of the same tenant that queued during the pause."""
    run_id = await running(uc)
    await pause.execute(run_id, principal())
    await worker_stops(uc, run_id)
    behind = await start(uc)
    assert await uc.ports.lease.claim(owner="w2", limit=5, ttl=timedelta(seconds=60)) == []

    result = await unpause.execute(run_id, principal())

    assert (result.run.status, result.queue_position) == (RunStatus.QUEUED, 0)
    assert stored(uc, run_id).lease_owner is None
    assert uc.ports.notifier.notified == [run_id]
    claimed = await uc.ports.lease.claim(owner="w2", limit=5, ttl=timedelta(seconds=60))
    assert claimed == [run_id]
    assert stored(uc, behind).status is RunStatus.QUEUED


async def test_unpause_with_an_expired_lease_requeues(
    uc: UseCases, pause: PauseRunUseCase, unpause: UnpauseRunUseCase
) -> None:
    """A dead worker never releases: its expired lease reads as stopped."""
    run_id = await running(uc)
    await pause.execute(run_id, principal())
    uc.ports.clock.advance(LEASE_TTL + 1)

    result = await unpause.execute(run_id, principal())

    assert result.run.status is RunStatus.QUEUED


@pytest.mark.parametrize("state", ["queued", "running", "cancelled"])
async def test_unpause_outside_paused_is_a_conflict(
    uc: UseCases, unpause: UnpauseRunUseCase, state: str
) -> None:
    """PAU-13."""
    run_id = await start(uc)
    if state == "running":
        await make_running(uc, run_id)
    elif state == "cancelled":
        await uc.cancel.execute(run_id, principal())

    with pytest.raises(InvalidTransitionError, match="não está pausada"):
        await unpause.execute(run_id, principal())


async def test_unpause_of_another_tenant_is_not_found(
    uc: UseCases, pause: PauseRunUseCase, unpause: UnpauseRunUseCase
) -> None:
    run_id = await running(uc)
    await pause.execute(run_id, principal())

    with pytest.raises(NotFoundError):
        await unpause.execute(run_id, principal(tenant_id=OTHER_TENANT))
    assert stored(uc, run_id).status is RunStatus.PAUSED


async def test_unpause_that_lost_the_race_with_the_release_rereads_and_requeues(
    uc: UseCases, pause: PauseRunUseCase
) -> None:
    """The unpause read the lease alive, the worker released it meanwhile (version + 1): the
    retry sees the worker stopped and queues the run instead of reviving a dead lease."""
    run_id = await running(uc)
    await pause.execute(run_id, principal())
    state = uc.ports.uow_factory.state
    first = [True]

    async def release(target: EntityId) -> None:
        await worker_stops(uc, target)

    def factory() -> InMemoryUnitOfWork:
        if first[0]:
            first[0] = False
            return _RacingUnitOfWork(state, release)
        return InMemoryUnitOfWork(state)

    unpause = UnpauseRunUseCase(
        uow_factory=factory,  # type: ignore[arg-type]
        events=uc.ports.events,
        notifier=uc.ports.notifier,
        clock=uc.ports.clock,
    )

    result = await unpause.execute(run_id, principal())

    assert result.run.status is RunStatus.QUEUED
    assert stored(uc, run_id).lease_owner is None


# --- CancelRun of a paused run (PAU-14, CAN-02) ---------------------------------------------


async def test_cancelling_a_paused_run_ends_it_and_frees_the_tenant_slot(
    uc: UseCases, pause: PauseRunUseCase
) -> None:
    run_id = await running(uc)
    await pause.execute(run_id, principal())
    await worker_stops(uc, run_id)
    behind = await start(uc)

    run = await uc.cancel.execute(run_id, principal())

    assert run.status is RunStatus.CANCELLED
    assert uc.ports.notifier.notified == [run_id]
    claimed = await uc.ports.lease.claim(owner="w2", limit=5, ttl=timedelta(seconds=60))
    assert claimed == [behind]
