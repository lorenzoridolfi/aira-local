"""Adapters from the admin ports to the other modules (only the composition root sees both).

The admin never imports ``orchestration`` or ``dossiers`` (import-linter). Its integration
ports are implemented here:

- :class:`ExecutableWorkflowBridge` — the engine's projection of a squad version
  (``WorkflowRepository.get_by_id``) converted into the admin DTOs, without the LLM model;
- :class:`CatalogCacheListener` — a committed library write drops the engine's catalog cache;
- :class:`DossierSliceBridge` — slices that got a new version are ingested in the RAG as
  documents of the same dossier, slices that left it are forgotten, and the sheet shows its
  ingestion status;
- :class:`CastAdvisorBridge` — the Studio's cast suggestion as one structured-output call of
  the engine's ``LlmGateway`` (role ``AUTHORING``, one rate-limiter permit, AD-22).
"""

import logging
from collections.abc import Sequence

from app.modules.admin.application.ports.integrations import (
    CastAdvisorError,
    ExecutableMethod,
    ExecutableStep,
    ExecutableWorkflow,
)
from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.json_types import JsonObject
from app.modules.admin.domain.scope import LibraryScope
from app.modules.dossiers.application.use_cases.curated_documents import (
    AddCuratedDocuments,
    CuratedDocument,
    ForgetCuratedDocuments,
    GetIngestionStatus,
)
from app.modules.orchestration.application.ports.outbound.catalog import (
    CatalogCacheInvalidator,
    CatalogRepository,
    WorkflowRepository,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmMessage,
    LlmRateLimiter,
    LlmRequest,
    LlmResponseFormat,
    MessageRole,
)
from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.domain.errors import ValidationError

logger = logging.getLogger(__name__)

SHARED_ONLY_TENANT = ""
"""Tenant passed to the engine's catalog for the shared library: no ``tenant_id`` is the empty
string, so only shared items (``tenant_id IS NULL``) are visible — what the admin sees."""


def engine_tenant(scope: LibraryScope) -> str:
    return scope.tenant_id if scope.tenant_id is not None else SHARED_ONLY_TENANT


class ExecutableWorkflowBridge:
    """``ExecutableWorkflowView`` over the engine's own read models (not its cache: the admin
    must see what it just wrote).

    A squad has no library and its references resolve in the shared one (squad audience D-9),
    so the engine is always asked for the shared view, whatever ``x-customer-id`` says."""

    def __init__(self, *, workflows: WorkflowRepository, catalog: CatalogRepository) -> None:
        self._workflows = workflows
        self._catalog = catalog

    async def get(self, squad_version_id: int, scope: LibraryScope) -> ExecutableWorkflow | None:
        tenant = engine_tenant(LibraryScope.shared())  # D-9: the squad's references are shared
        try:
            workflow = await self._workflows.get_by_id(squad_version_id, tenant_id=tenant)
        except ValidationError:
            # The engine refuses to build it (e.g. no phase it can run): not executable.
            return None
        if workflow is None:
            return None
        participants = await self._participants(workflow, tenant)
        return ExecutableWorkflow(
            workflow_id=workflow.id,
            key=workflow.key,
            version=workflow.version,
            name=workflow.name,
            steps=tuple(
                ExecutableStep(
                    key=step.key,
                    name=step.name or step.key,
                    goal=step.goal,
                    completion_criteria=step.completion_criteria,
                    max_delegations=step.max_delegations,
                    methods=tuple(
                        self._method(participants, ref.participant_key, ref.method_key)
                        for ref in sorted(
                            step.allowed_methods, key=lambda r: (r.participant_key, r.method_key)
                        )
                        if self._has_method(participants, ref.participant_key, ref.method_key)
                    ),
                )
                for step in workflow.steps
            ),
        )

    async def _participants(self, workflow: Workflow, tenant: str) -> dict[str, Participant]:
        keys = {ref.participant_key for step in workflow.steps for ref in step.allowed_methods}
        found: dict[str, Participant] = {}
        for key in sorted(keys):
            participant = await self._catalog.get_participant(key, tenant_id=tenant)
            if participant is not None:
                found[key] = participant
        return found

    @staticmethod
    def _has_method(participants: dict[str, Participant], key: str, method_key: str) -> bool:
        participant = participants.get(key)
        return participant is not None and any(m.key == method_key for m in participant.methods)

    @staticmethod
    def _method(
        participants: dict[str, Participant], key: str, method_key: str
    ) -> ExecutableMethod:
        method = next(m for m in participants[key].methods if m.key == method_key)
        return ExecutableMethod(
            participant_key=key,
            method_key=method_key,
            method_name=method.name,
            output_schema=dict(method.output_schema),
        )


class CatalogCacheListener:
    """``CatalogChangeListener``: drop the engine's catalog cache (no-op without Redis).

    The cache invalidates by a global generation, so any call drops every cached entry; the
    workflow/participant distinction only documents what changed.
    """

    def __init__(self, invalidator: CatalogCacheInvalidator | None) -> None:
        self._invalidator = invalidator

    async def changed(self, kind: EntityKind, slug: str, scope: LibraryScope) -> None:
        if self._invalidator is None:
            return
        if kind is EntityKind.SQUAD:
            await self._invalidator.invalidate_workflow(slug)
        else:
            await self._invalidator.invalidate_participant(slug)


class DossierSliceBridge:
    """``DossierSliceSync`` over the internal curated-documents use cases of ``dossiers``."""

    def __init__(
        self,
        *,
        add: AddCuratedDocuments,
        forget: ForgetCuratedDocuments,
        status: GetIngestionStatus,
    ) -> None:
        self._add = add
        self._forget = forget
        self._status = status

    async def slices_changed(
        self, dossier_id: int, scope: LibraryScope, changes: Sequence[SliceChange]
    ) -> None:
        documents = [
            CuratedDocument(title=change.slice.filename, content=change.slice.body or "")
            for change in changes
        ]
        await self._add.execute(dossier_id, documents)

    async def slices_removed(self, dossier_id: int, filenames: Sequence[str]) -> None:
        await self._forget.execute(dossier_id, filenames)

    async def ingestion_status(self, dossier_id: int) -> str | None:
        status = await self._status.execute(dossier_id)
        return status.value if status is not None else None


class CastAdvisorBridge:
    """``CastAdvisor`` over the engine's ``LlmGateway``: same adapter, retries, timeout and
    concurrency permit as a run step. No route reveals which model answered (AD-22); the cost
    goes to the server log and to the api-app's usage ledger (``squad_studio_experts``, AD-27)."""

    def __init__(self, *, llm: LlmGateway, limiter: LlmRateLimiter) -> None:
        self._llm = llm
        self._limiter = limiter

    async def advise(
        self, system: str, user: str, schema_name: str, schema: JsonObject
    ) -> JsonObject:
        request = LlmRequest(
            call_role=LlmCallRole.AUTHORING,
            messages=(
                LlmMessage(MessageRole.SYSTEM, system),
                LlmMessage(MessageRole.USER, user),
            ),
            response_format=LlmResponseFormat(schema_name, schema),
        )
        try:
            async with self._limiter.slot():
                result = await self._llm.complete(request)
        except LlmError as exc:
            raise CastAdvisorError(f"{type(exc).__name__}: {exc}") from exc
        logger.info(
            "studio_cast_llm_call",
            extra={
                "deployment": result.deployment,
                "input_tokens": result.usage.input_tokens,
                "output_tokens": result.usage.output_tokens,
                "cost_usd": str(result.usage.cost_usd),
                "latency_ms": result.latency_ms,
            },
        )
        if result.output is None:
            raise CastAdvisorError("the model answered without a structured output")
        return result.output
