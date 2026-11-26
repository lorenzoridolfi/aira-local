"""``EngineDispatcher``: the scheduler's ``RunExecutor`` that hands each run to the engine
recorded on it (D-7, LG-01; design §2).

``orch_run.engine`` is written at creation (``RUN_ENGINE_DEFAULT``) and never changes, so a
run resumed after a restart goes back to the engine that started it. The dispatcher only
reads the run: the lease is taken, renewed and released by the chosen executor itself (both
``RunEngine`` and ``LangGraphRunExecutor`` acquire it in ``execute``), so it is never
acquired twice here.
"""

from app.modules.orchestration.application.engine.run_engine import (
    ExecutionEnd,
    ExecutionResult,
)
from app.modules.orchestration.application.engine.scheduler import RunExecutor
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.run import RunEngineKind
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.ids import EntityId


class EngineDispatcher:
    """``RunExecutor`` that delegates to ``loop`` or ``graph`` by ``run.engine``."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        loop: RunExecutor,
        graph: RunExecutor,
    ) -> None:
        self._uow_factory = uow_factory
        self._executors: dict[RunEngineKind, RunExecutor] = {
            RunEngineKind.LOOP: loop,
            RunEngineKind.GRAPH: graph,
        }

    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult:
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
        if run is None:
            return ExecutionResult(ExecutionEnd.NOT_ACQUIRED)
        return await self._executors[run.engine].execute(run_id, owner=owner)


__all__ = ["EngineDispatcher"]
