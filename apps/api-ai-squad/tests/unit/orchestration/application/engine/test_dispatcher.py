"""``EngineDispatcher`` (T11): each run goes to the executor of ``run.engine`` (D-7, LG-01)."""

from app.modules.orchestration.application.engine.dispatcher import EngineDispatcher
from app.modules.orchestration.application.engine.run_engine import (
    ExecutionEnd,
    ExecutionResult,
)
from app.modules.orchestration.application.engine.scheduler import RunExecutor
from app.modules.orchestration.domain.run import RunEngineKind, RunStatus
from app.shared.domain.ids import EntityId
from tests.fakes.orchestration_store import InMemoryUnitOfWorkFactory

from .helpers import make_run, uuid_n

OWNER = "worker-1"


class RecordingExecutor:
    def __init__(self, status: RunStatus) -> None:
        self.calls: list[tuple[EntityId, str]] = []
        self._status = status

    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult:
        self.calls.append((run_id, owner))
        return ExecutionResult(ExecutionEnd.STOPPED, self._status)


async def _setup() -> tuple[EngineDispatcher, RecordingExecutor, RecordingExecutor, list[EntityId]]:
    uow = InMemoryUnitOfWorkFactory()
    ids = []
    async with uow() as tx:
        for n, engine in enumerate((RunEngineKind.LOOP, RunEngineKind.GRAPH)):
            run = make_run(run_id=uuid_n(n + 1), engine=engine)
            await tx.runs.add(run)
            ids.append(run.id)
        await tx.commit()
    loop, graph = RecordingExecutor(RunStatus.COMPLETED), RecordingExecutor(RunStatus.FAILED)
    dispatcher = EngineDispatcher(uow_factory=uow, loop=loop, graph=graph)
    executor: RunExecutor = dispatcher  # static proof: the scheduler can run it
    assert executor is dispatcher
    return dispatcher, loop, graph, ids


async def test_each_run_goes_to_the_engine_recorded_on_it() -> None:
    dispatcher, loop, graph, (loop_run, graph_run) = await _setup()

    first = await dispatcher.execute(loop_run, owner=OWNER)
    second = await dispatcher.execute(graph_run, owner=OWNER)

    assert loop.calls == [(loop_run, OWNER)]
    assert graph.calls == [(graph_run, OWNER)]
    # The chosen executor's result is returned as is.
    assert first.status is RunStatus.COMPLETED
    assert second.status is RunStatus.FAILED


async def test_the_dispatcher_never_takes_the_lease_itself() -> None:
    uow = InMemoryUnitOfWorkFactory()
    run = make_run(engine=RunEngineKind.GRAPH)
    uow.state.runs[run.id] = run
    graph = RecordingExecutor(RunStatus.COMPLETED)
    dispatcher = EngineDispatcher(
        uow_factory=uow, loop=RecordingExecutor(RunStatus.COMPLETED), graph=graph
    )

    await dispatcher.execute(run.id, owner=OWNER)

    # Still QUEUED and unleased: the delegate acquires the lease in its own ``execute``.
    assert (run.status, run.lease_owner) == (RunStatus.QUEUED, None)
    assert graph.calls == [(run.id, OWNER)]


async def test_a_missing_run_is_not_acquired() -> None:
    dispatcher, loop, graph, _ = await _setup()

    result = await dispatcher.execute(uuid_n(99), owner=OWNER)

    assert result == ExecutionResult(ExecutionEnd.NOT_ACQUIRED)
    assert loop.calls == [] and graph.calls == []
