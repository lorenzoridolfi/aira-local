"""Read use cases of runs: ``GetRun``, ``ListRuns``, ``ListRunSteps``, ``GetArtifact``
(RUN-03) and ``ListSessionSummaries`` (LIB-03). Every read is restricted to the caller's
tenant (RUN-06)."""

import logging
from collections.abc import Sequence

from app.modules.orchestration.application.ports.inbound.runs import ListRunsQuery, RunView
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.session_summaries import (
    SessionSummaryReader,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.run import Run
from app.modules.orchestration.domain.session_summary import SessionStatus, SessionSummary
from app.modules.orchestration.domain.step import RunStep
from app.shared.application.pagination import Page, PageRequest
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError
from app.shared.domain.ids import EntityId

from ._common import RUNS_READ, load_owned_run

logger = logging.getLogger(__name__)


class GetRunUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows

    async def execute(self, run_id: EntityId, principal: Principal) -> RunView:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
            open_request = await uow.human_requests.get_open_for_run(run.id)
        return RunView(
            run=run,
            current_step_key=await self._current_step_key(run),
            open_human_request=open_request,
        )

    async def _current_step_key(self, run: Run) -> str | None:
        """Key of the workflow step the run is at; ``None`` once past the last one."""
        workflow = await self._workflows.get_by_id(run.workflow_id, tenant_id=run.tenant_id)
        if workflow is None or run.current_step_index >= workflow.step_count:
            return None
        return workflow.step_at(run.current_step_index).key


class ListRunsUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, query: ListRunsQuery, principal: Principal) -> Page[Run]:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            return await uow.runs.list_for_tenant(
                tenant_id=principal.tenant_id,
                page=query.page,
                status=query.status,
                workflow_key=query.workflow_key,
            )


class ListRunStepsUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, run_id: EntityId, page: PageRequest, principal: Principal
    ) -> Page[RunStep]:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
            return await uow.steps.page_for_run(run.id, page)


class GetArtifactUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, run_id: EntityId, artifact_id: EntityId, principal: Principal
    ) -> Artifact:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
            artifact = await uow.artifacts.get(artifact_id)
        if artifact is None or artifact.run_id != run.id:
            raise NotFoundError(f"artifact {artifact_id} not found")
        return artifact


class ListSessionSummariesUseCase:
    """The session history of the web front (LIB-03): every run of the caller's tenant,
    newest first, unpaged. ``principal.tenant_id`` is already the effective tenant (the
    ``x-customer-id`` of a cross-tenant role included). Logs carry counts, never challenges.

    A run waiting behind others of its tenant comes out ``queued`` with its
    ``queue_position`` (FILA-10/11/14)."""

    def __init__(
        self,
        *,
        reader: SessionSummaryReader,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
    ) -> None:
        self._reader = reader
        self._uow_factory = uow_factory

    async def execute(self, principal: Principal) -> Sequence[SessionSummary]:
        principal.require_scope(RUNS_READ)
        summaries = await self._with_queue_positions(
            tuple(await self._reader.for_tenant(principal.tenant_id))
        )
        logger.info(
            "session summaries listed",
            extra={"tenant_id": principal.tenant_id, "sessions": len(summaries)},
        )
        return summaries

    async def _with_queue_positions(
        self, summaries: tuple[SessionSummary, ...]
    ) -> tuple[SessionSummary, ...]:
        # A QUEUED run is shown as ``running``: only those can be waiting in the queue.
        candidates = [s.id for s in summaries if s.status is SessionStatus.RUNNING]
        if not candidates:
            return summaries
        async with self._uow_factory() as uow:
            positions = await uow.runs.queue_positions(candidates)
        return tuple(s.queued_at(positions[s.id]) if s.id in positions else s for s in summaries)
