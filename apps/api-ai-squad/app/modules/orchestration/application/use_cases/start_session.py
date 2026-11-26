"""``StartSession``: the web front's "create session" over :class:`StartRun` (SRUN-01..06).

The contract is the legacy ``POST /squad/v2/sessions`` (``{challenge, squad, client_key}``);
the execution is the v4 one: the squad is the ``workflow_key``, the challenge goes in the run
input under ``challenge`` (what ``GET /squad/v1/session`` reads back) and the run is queued for
the workers. ``client_key`` reuses a session only while it is ALIVE (``session_run``).

``attachment_ids`` (client corpus, RAG-02): every id must be an attachment of the caller's
tenant, checked BEFORE the run exists, so a foreign or unknown id creates nothing (404). The
ids go into the run input under ``attachments``, the space the lenses search (D-11, AD-35).

Challenge context (ANX-06, 07, 10): every attachment must also be ``READY`` (otherwise 409
``ATTACHMENT_NOT_READY``, nothing created); their summaries are composed ONCE, here, into
``challenge_context``, the fixed copy the prompts read next to the typed ``challenge``. The
key is left out when no attachment has a summary. ``rename_challenge`` touches only
``challenge``, so the context survives renames and reruns.

The answer says ``queued`` with the ``queue_position`` when the session waits behind other runs
of the tenant (FILA-10/11), so the home can open the canvas straight on the wait.
"""

import logging
from uuid import UUID

from app.modules.orchestration.application.ports.inbound.runs import (
    StartRun,
    StartRunCommand,
    StartSessionCommand,
    StartSessionResult,
)
from app.modules.orchestration.application.ports.outbound.knowledge import KnowledgeBase
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.challenge_context import (
    compose_context,
    require_ready,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.session_run import (
    session_idempotency_key,
    session_key_prefix,
)
from app.modules.orchestration.domain.session_summary import (
    ATTACHMENTS_KEY,
    CHALLENGE_CONTEXT_KEY,
    CHALLENGE_KEY,
    legacy_status,
)
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import IdGenerator
from app.shared.domain.errors import ValidationError

from ._common import RUNS_WRITE, queue_position_of
from .start_run import scoped_client_request_id

logger = logging.getLogger(__name__)


class StartSessionUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        start_run: StartRun,
        ids: IdGenerator,
        knowledge: KnowledgeBase | None = None,
        context_max_chars: int,
    ) -> None:
        self._uow_factory = uow_factory
        self._start_run = start_run
        self._ids = ids
        self._knowledge = knowledge
        self._context_max_chars = context_max_chars

    async def execute(
        self, command: StartSessionCommand, principal: Principal
    ) -> StartSessionResult:
        principal.require_scope(RUNS_WRITE)
        challenge = command.challenge.strip()
        if not challenge:
            raise ValidationError("challenge must not be blank")
        client_key = command.client_key or None
        attachments, context = await self._attachments(command, principal)

        if client_key is not None:
            prefix = scoped_client_request_id(principal.tenant_id, session_key_prefix(client_key))
            async with self._uow_factory() as uow:
                alive = await uow.runs.find_active_by_client_request_prefix(prefix)
                if alive is not None:
                    position = await queue_position_of(uow, alive.id, alive.status)
            if alive is not None:
                logger.info("session reused", extra={"run_id": str(alive.id)})
                return StartSessionResult(
                    run_id=alive.id,
                    status=legacy_status(alive.status, position),
                    reused=True,
                    queue_position=position,
                )

        started = await self._start_run.execute(
            StartRunCommand(
                workflow_key=command.squad,
                dossier_ids=(),
                input=_session_input(challenge, attachments, context),
                idempotency_key=(
                    session_idempotency_key(client_key, str(self._ids.new_id()))
                    if client_key is not None
                    else None
                ),
            ),
            principal,
        )
        async with self._uow_factory() as uow:
            position = await queue_position_of(uow, started.run_id, started.status)
        return StartSessionResult(
            run_id=started.run_id,
            status=legacy_status(started.status, position),
            reused=False,
            queue_position=position,
        )

    async def _attachments(
        self, command: StartSessionCommand, principal: Principal
    ) -> tuple[tuple[UUID, ...], str | None]:
        """The checked attachment ids and the challenge context composed from them."""
        if not command.attachment_ids:
            return (), None
        if self._knowledge is None:
            raise ValidationError("attachments are not available in this deployment")
        ids = await self._knowledge.check_attachments(
            command.attachment_ids, tenant_id=principal.tenant_id
        )
        summaries = await self._knowledge.attachment_summaries(ids, tenant_id=principal.tenant_id)
        require_ready(summaries)
        return ids, compose_context(summaries, max_chars=self._context_max_chars)


def _session_input(
    challenge: str, attachments: tuple[UUID, ...], context: str | None
) -> JsonObject:
    run_input: JsonObject = {CHALLENGE_KEY: challenge}
    if attachments:
        run_input[ATTACHMENTS_KEY] = [str(a) for a in attachments]
    if context is not None:
        run_input[CHALLENGE_CONTEXT_KEY] = context
    return run_input
