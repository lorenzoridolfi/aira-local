"""``StartRun``: validate the request, create a ``QUEUED`` run and wake the workers (RUN-01,
RUN-02). The engine never runs inside the request: this use case only writes the run.

Squad audience (AUD-10, D-10): before resolving the workflow, the ``SquadAudienceGate`` says
whether the caller's tenant may run the squad — not in its audience → 403
``squad_indisponivel_para_o_cliente``; no such squad → 404. "MJV sem cliente"
(``Principal.unscoped``) runs any squad. An idempotent replay of an existing run is answered
before the gate: reads of an existing run never re-check the audience (AUD-11)."""

import json
import logging
from collections.abc import Sequence
from datetime import timedelta

from app.modules.orchestration.application.ports.inbound.runs import (
    RunLimitsOverride,
    StartRunCommand,
    StartRunResult,
)
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.dossiers import DossierCatalog
from app.modules.orchestration.application.ports.outbound.messaging import (
    IdempotencyStore,
    WorkNotifier,
)
from app.modules.orchestration.application.ports.outbound.squad_audience import (
    SquadAudienceGate,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.errors import SquadUnavailableError
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, RunEngineKind, RunLimits
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import (
    ConflictError,
    NotFoundError,
    PayloadTooLargeError,
    ValidationError,
)

from ._common import RUNS_WRITE, notify_quietly

logger = logging.getLogger(__name__)

IDEMPOTENCY_TTL = timedelta(hours=24)
MAX_IDEMPOTENCY_KEY_CHARS = 255


class StartRunUseCase:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        workflows: WorkflowRepository,
        audience: SquadAudienceGate,
        dossiers: DossierCatalog,
        notifier: WorkNotifier,
        idempotency: IdempotencyStore,
        clock: Clock,
        ids: IdGenerator,
        default_limits: RunLimits,
        max_input_bytes: int,
        engine_default: RunEngineKind,
        idempotency_ttl: timedelta = IDEMPOTENCY_TTL,
    ) -> None:
        self._uow_factory = uow_factory
        self._workflows = workflows
        self._audience = audience
        self._dossiers = dossiers
        self._notifier = notifier
        self._idempotency = idempotency
        self._clock = clock
        self._ids = ids
        self._default_limits = default_limits
        self._max_input_bytes = max_input_bytes
        # D-7/LG-01: every new run records the engine from RUN_ENGINE_DEFAULT.
        self._engine_default = RunEngineKind(engine_default)
        self._idempotency_ttl = idempotency_ttl

    async def execute(self, command: StartRunCommand, principal: Principal) -> StartRunResult:
        principal.require_scope(RUNS_WRITE)
        self._check_input_size(command.input)
        client_request_id = _client_request_id(command.idempotency_key, principal)

        if client_request_id is not None:
            existing = await self._find_existing(client_request_id, principal)
            if existing is not None:
                return StartRunResult(run_id=existing.id, status=existing.status, created=False)

        await self._check_audience(command.workflow_key, principal)
        workflow = await self._workflows.get_active(
            command.workflow_key, tenant_id=principal.tenant_id
        )
        if workflow is None:
            raise NotFoundError(f"workflow {command.workflow_key} not found")
        if not workflow.all_method_refs():
            # MAP-1: an orchestrator-only step is fine, a workflow without any is not.
            raise ValidationError(
                f"workflow {workflow.key} has no step with a participant method to delegate"
            )
        await self._check_dossiers(command.dossier_ids, principal.tenant_id)

        run = Run.create(
            run_id=self._ids.new_id(),
            workflow_id=workflow.id,
            workflow_key=workflow.key,
            workflow_version=workflow.version,
            tenant_id=principal.tenant_id,
            dossier_ids=tuple(command.dossier_ids),
            input=command.input,
            limits=self._limits(command.limits),
            created_by=principal.sub,
            created_by_name=principal.name,
            client_request_id=client_request_id,
            now=self._clock.now(),
            engine=self._engine_default,
        )
        try:
            async with self._uow_factory() as uow:
                await uow.runs.add(run)
                await uow.commit()
        except ConflictError:
            # A concurrent request with the same key won the unique constraint.
            if client_request_id is None:
                raise
            winner = await self._find_in_database(client_request_id, principal)
            if winner is None:
                raise
            return StartRunResult(run_id=winner.id, status=winner.status, created=False)

        if client_request_id is not None:
            await self._remember(client_request_id, run)
        await notify_quietly(self._notifier, run.id)
        logger.info(
            "run queued",
            extra={"run_id": str(run.id), "workflow_key": workflow.key, "engine": run.engine},
        )
        return StartRunResult(run_id=run.id, status=run.status, created=True)

    async def _check_audience(self, workflow_key: str, principal: Principal) -> None:
        allowed = await self._audience.can_run(
            workflow_key, tenant_id=principal.tenant_id, unscoped=principal.unscoped
        )
        if allowed is None:
            raise NotFoundError(f"workflow {workflow_key} not found")
        if not allowed:
            logger.info(
                "run refused: squad out of the tenant's audience",
                extra={"workflow_key": workflow_key, "tenant_id": principal.tenant_id},
            )
            raise SquadUnavailableError(
                f"squad {workflow_key} is not available to the selected customer"
            )

    def _check_input_size(self, data: JsonObject) -> None:
        size = len(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        if size > self._max_input_bytes:
            raise PayloadTooLargeError(
                f"run input has {size} bytes; the limit is {self._max_input_bytes}"
            )

    def _limits(self, override: RunLimitsOverride | None) -> RunLimits:
        if override is None:
            return self._default_limits
        return self._default_limits.override(
            max_steps=override.max_steps,
            max_total_tokens=override.max_total_tokens,
            max_cost_usd=override.max_cost_usd,
            max_repeated_delegations=override.max_repeated_delegations,
        )

    async def _check_dossiers(self, dossier_ids: Sequence[int], tenant_id: str) -> None:
        if not dossier_ids:
            return
        if len(set(dossier_ids)) != len(dossier_ids):
            raise ValidationError("dossier_ids must not contain duplicates")
        summaries = {
            s.id: s for s in await self._dossiers.get_summaries(dossier_ids, tenant_id=tenant_id)
        }
        missing = [str(i) for i in dossier_ids if i not in summaries]
        if missing:
            raise ValidationError(f"dossiers not found: {', '.join(missing)}")
        not_ready = [str(i) for i in dossier_ids if not summaries[i].ready]
        if not_ready:
            raise ValidationError(f"dossiers not ready: {', '.join(not_ready)}")

    async def _find_existing(self, client_request_id: str, principal: Principal) -> Run | None:
        """Redis first (fast path), then the unique column in Postgres (source of truth)."""
        try:
            cached_id = await self._idempotency.get(client_request_id)
        except Exception:
            logger.warning("idempotency lookup failed", exc_info=True)
            cached_id = None
        async with self._uow_factory() as uow:
            if cached_id is not None:
                run = await uow.runs.get(cached_id)
                if (
                    run is not None
                    and run.tenant_id == principal.tenant_id
                    and run.client_request_id == client_request_id
                ):
                    return run
            found = await uow.runs.get_by_client_request_id(client_request_id)
        return found if found is not None and found.tenant_id == principal.tenant_id else None

    async def _find_in_database(self, client_request_id: str, principal: Principal) -> Run | None:
        async with self._uow_factory() as uow:
            found = await uow.runs.get_by_client_request_id(client_request_id)
        return found if found is not None and found.tenant_id == principal.tenant_id else None

    async def _remember(self, client_request_id: str, run: Run) -> None:
        try:
            await self._idempotency.put_if_absent(
                client_request_id, run.id, ttl=self._idempotency_ttl
            )
        except Exception:
            logger.warning("idempotency store failed", exc_info=True)


def _client_request_id(idempotency_key: str | None, principal: Principal) -> str | None:
    """The ``Idempotency-Key`` scoped by tenant, so two tenants never collide."""
    if idempotency_key is None:
        return None
    key = idempotency_key.strip()
    if not key:
        raise ValidationError("Idempotency-Key must not be blank")
    if len(key) > MAX_IDEMPOTENCY_KEY_CHARS:
        raise ValidationError(
            f"Idempotency-Key must have at most {MAX_IDEMPOTENCY_KEY_CHARS} chars"
        )
    return scoped_client_request_id(principal.tenant_id, key)


def scoped_client_request_id(tenant_id: str, key: str) -> str:
    """How an ``Idempotency-Key`` is stored in ``orch_run.client_request_id``."""
    return f"{tenant_id}:{key}"
