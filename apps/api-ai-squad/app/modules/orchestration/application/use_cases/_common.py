"""Helpers shared by the run use cases: scopes, tenant-scoped run loading and best-effort
notifications."""

import logging

from app.modules.orchestration.application.ports.outbound.messaging import WorkNotifier
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.run import Run, RunStatus
from app.shared.application.principal import Principal
from app.shared.domain.errors import NotFoundError
from app.shared.domain.ids import EntityId

RUNS_READ = "runs:read"
RUNS_WRITE = "runs:write"
SESSION_NOT_FOUND = "sessão não encontrada"

logger = logging.getLogger(__name__)


async def load_owned_run(
    uow: OrchestrationUnitOfWork, run_id: EntityId, principal: Principal
) -> Run:
    """The run, if it belongs to the caller's tenant. A run of another tenant is reported as
    not found, so its existence never leaks (RUN-06)."""
    run = await uow.runs.get(run_id)
    if run is None or run.tenant_id != principal.tenant_id:
        raise NotFoundError(f"run {run_id} not found")
    return run


async def load_owned_session(
    uow: OrchestrationUnitOfWork, run_id: EntityId, principal: Principal
) -> Run:
    """:func:`load_owned_run` for the session routes of the web front, whose 404 speaks the
    legacy words (``sessão não encontrada``)."""
    run = await uow.runs.get(run_id)
    if run is None or run.tenant_id != principal.tenant_id:
        raise NotFoundError(SESSION_NOT_FOUND)
    return run


async def notify_quietly(notifier: WorkNotifier, run_id: EntityId) -> None:
    """Wake the workers. The run is already committed as ``QUEUED``: if the notification is
    lost, the worker polling picks it up, so a failure here must not fail the request."""
    try:
        await notifier.notify(run_id)
    except Exception:
        logger.warning("work notification failed", extra={"run_id": str(run_id)}, exc_info=True)


async def queue_position_of(
    uow: OrchestrationUnitOfWork, run_id: EntityId, status: RunStatus
) -> int:
    """FILA-11: how many runs of its tenant are ahead of a ``QUEUED`` run; 0 otherwise."""
    if status is not RunStatus.QUEUED:
        return 0
    return (await uow.runs.queue_positions([run_id])).get(run_id, 0)
