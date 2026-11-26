"""Human requests: list them and answer one, which resumes the run (HUM-02, HUM-03)."""

from app.modules.orchestration.application.ports.inbound.human import (
    AnswerHumanRequestCommand,
)
from app.modules.orchestration.application.ports.outbound.messaging import WorkNotifier
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import RunStatus
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock
from app.shared.domain.errors import InvalidTransitionError, NotFoundError
from app.shared.domain.ids import EntityId

from ._common import RUNS_READ, RUNS_WRITE, load_owned_run, notify_quietly


class ListHumanRequestsUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, run_id: EntityId, principal: Principal) -> list[HumanRequest]:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, run_id, principal)
            return await uow.human_requests.list_for_run(run.id)


class AnswerHumanRequestUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        notifier: WorkNotifier,
        clock: Clock,
    ) -> None:
        self._uow_factory = uow_factory
        self._notifier = notifier
        self._clock = clock

    async def execute(
        self, command: AnswerHumanRequestCommand, principal: Principal
    ) -> HumanRequest:
        principal.require_scope(RUNS_WRITE)
        async with self._uow_factory() as uow:
            run = await load_owned_run(uow, command.run_id, principal)
            request = await uow.human_requests.get(command.request_id)
            if request is None or request.run_id != run.id:
                raise NotFoundError(f"human request {command.request_id} not found")
            if run.status is not RunStatus.WAITING_HUMAN:
                raise InvalidTransitionError(
                    f"run {run.id} is {run.status}, not waiting for a human answer"
                )
            now = self._clock.now()
            request.answer_with(command.answer, answered_by=principal.sub, now=now)
            run.resume_after_human(now=now)
            await uow.human_requests.save(request)
            await uow.runs.save(run, owner=None)
            await uow.commit()
        await notify_quietly(self._notifier, run.id)
        return request
