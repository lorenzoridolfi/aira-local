"""Composition root: the only place that knows every layer of every module (FONTE §4).

``build_container(settings)`` turns validated ``Settings`` into the objects the process needs:

- one ``AsyncEngine`` per process and the session factory;
- Redis (optional): with ``REDIS_URL``/``REDIS_SECRET_ARN`` the Redis adapters are used behind
  one circuit breaker; without it the degraded adapters are wired directly (polling, no SSE,
  idempotency only through Postgres), the same behaviour as a Redis outage (FONTE §9);
- LLM and search providers chosen by ``LLM_PROVIDER``/``SEARCH_PROVIDER``;
- the use cases the HTTP routes call, the run engine and, in ``worker``/``all`` mode, the
  background worker.

``Container.start()`` and ``Container.aclose()`` own the background tasks (worker, ingestion,
key rotation) and every client, so the FastAPI lifespan and ``python -m app.worker`` share
exactly the same start and shutdown sequence.
"""

import json
import logging
import os
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from datetime import timedelta
from enum import StrEnum
from typing import Protocol, cast, runtime_checkable
from uuid import uuid4

import asyncpg
import boto3
import httpx
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.bootstrap.admin_bridge import (
    CastAdvisorBridge,
    CatalogCacheListener,
    DossierSliceBridge,
    ExecutableWorkflowBridge,
)
from app.bootstrap.attachment_tickets_bridge import NAMESPACE as ATTACHMENT_TICKETS
from app.bootstrap.attachment_tickets_bridge import AttachmentTicketsBridge
from app.bootstrap.client_layer_bridge import ClientLayerBridge
from app.bootstrap.dossier_bridge import DossierPortsBridge
from app.bootstrap.knowledge_bridge import KnowledgePortsBridge
from app.bootstrap.rotating_secret import RotatingSecret
from app.bootstrap.search_call_log import CallLoggingEmbeddingGateway, CallLoggingReranker
from app.bootstrap.secrets import (
    Boto3SecretFetcher,
    SecretFetcher,
    fetch_cohere_api_key,
    fetch_litellm_api_key,
    fetch_llm_api_key,
    litellm_key_secret_arn,
    llm_key_secret_arn,
    region_from_arn,
    resolve_secrets,
)
from app.bootstrap.settings import AppMode, LlmProvider, SearchProvider, Settings
from app.bootstrap.summary_bridge import AttachmentSummaryBridge
from app.modules.admin.application.use_cases.audience import (
    GetAudienceMapUseCase,
    ReplaceSquadAudienceUseCase,
    SetSquadPersonalizarUseCase,
)
from app.modules.admin.application.use_cases.cast import SuggestCastUseCase
from app.modules.admin.application.use_cases.catalog import (
    ListCatalogExpertsUseCase,
    ListCatalogSquadsUseCase,
)
from app.modules.admin.application.use_cases.client_layer import ClientLayerService
from app.modules.admin.application.use_cases.entities import (
    ArchiveEntityUseCase,
    GetEntityUseCase,
    GetUsageUseCase,
    ListArchivedEntitiesUseCase,
    ListEntitiesUseCase,
    ListReadoutsUseCase,
    PurgeEntityUseCase,
    RestoreEntityUseCase,
    SaveEntityUseCase,
)
from app.modules.admin.application.use_cases.participants import (
    ListParticipantGroupsUseCase,
    ListParticipantsUseCase,
)
from app.modules.admin.application.use_cases.slices import SliceUseCase
from app.modules.admin.application.use_cases.workflows import (
    ActivateWorkflowVersionUseCase,
    GetWorkflowUseCase,
    GetWorkflowVersionUseCase,
    PublishWorkflowVersionUseCase,
    UnpublishWorkflowUseCase,
)
from app.modules.admin.infrastructure.persistence.audience import (
    SqlAlchemySquadAudienceRepository,
)
from app.modules.admin.infrastructure.persistence.catalog import SqlAlchemyCatalogCardReader
from app.modules.admin.infrastructure.persistence.client_layer import (
    SqlAlchemyClientLayerRepository,
)
from app.modules.admin.infrastructure.persistence.participants import (
    SqlAlchemyParticipantReader,
)
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from app.modules.admin.infrastructure.schema_checker import JsonSchemaChecker
from app.modules.admin.infrastructure.web.page_fetcher import HttpxPageFetcher
from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.facade import DossierRetrieverFacade, KnowledgeFacade
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.providers import DocumentSummarizer, ObjectStorage
from app.modules.dossiers.application.use_cases.add_document import AddDocument
from app.modules.dossiers.application.use_cases.attachment_events import (
    AttachmentEventsUseCase,
    IssueAttachmentTicket,
)
from app.modules.dossiers.application.use_cases.attachments import StreamAttachment
from app.modules.dossiers.application.use_cases.curated_documents import (
    AddCuratedDocuments,
    ForgetCuratedDocuments,
    GetIngestionStatus,
)
from app.modules.dossiers.application.use_cases.get_dossier import GetDossier
from app.modules.dossiers.application.use_cases.ingest_document import (
    IngestDocument,
    ResumePendingIngestions,
)
from app.modules.dossiers.application.use_cases.knowledge import (
    DeleteKnowledgeDocument,
    GetKnowledgeDocument,
    IndexDeliverable,
    ListKnowledgeDocuments,
    ResolveAttachments,
    SearchKnowledge,
    SessionDeliverableKnowledge,
)
from app.modules.dossiers.application.use_cases.search_dossiers import SearchDossiers
from app.modules.dossiers.infrastructure.extraction.text_extractor import LibraryTextExtractor
from app.modules.dossiers.infrastructure.ingestion.scheduler import InProcessIngestionScheduler
from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.modules.dossiers.infrastructure.providers.cohere import CohereConfig
from app.modules.dossiers.infrastructure.providers.factory import (
    SearchProviders,
    build_search_providers,
)
from app.modules.dossiers.infrastructure.storage.s3 import S3ObjectStorage
from app.modules.dossiers.infrastructure.summary import attachment_summary_prompts
from app.modules.orchestration.application.engine.chat.intent import ChatIntentClassifier
from app.modules.orchestration.application.engine.client_layer import PersonalizedSessionCatalog
from app.modules.orchestration.application.engine.context_builder import ContextBuilder
from app.modules.orchestration.application.engine.deliverable.inputs import PriorSettings
from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    PromptCaps,
    build_deliverable_prompts,
)
from app.modules.orchestration.application.engine.deliverable.service import (
    DeliverableService,
    DeliverableSettings,
)
from app.modules.orchestration.application.engine.dispatcher import EngineDispatcher
from app.modules.orchestration.application.engine.dossier_policy import DossierContextPolicy
from app.modules.orchestration.application.engine.orchestrator_turn import OrchestratorTurn
from app.modules.orchestration.application.engine.participant_turn import ParticipantTurn
from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.service import (
    PhaseServiceSettings,
    SessionPhaseService,
)
from app.modules.orchestration.application.engine.phases.steps import PhaseSteps, StepsSettings
from app.modules.orchestration.application.engine.prompt_files import (
    FilePromptRepository,
    deliverable_prompt_repository,
)
from app.modules.orchestration.application.engine.run_engine import EngineSettings, RunEngine
from app.modules.orchestration.application.engine.scheduler import RunExecutor, RunScheduler
from app.modules.orchestration.application.ports.outbound.catalog import (
    CatalogCacheInvalidator,
    CatalogRepository,
    WorkflowRepository,
)
from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
    SourceCatalog,
    TemplateRenderer,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmGateway, LlmRateLimiter
from app.modules.orchestration.application.ports.outbound.messaging import (
    IdempotencyStore,
    RunEventPublisher,
    RunEventReader,
    WorkNotifier,
)
from app.modules.orchestration.application.ports.outbound.session_catalog import (
    SessionCatalog,
    SessionMaterial,
)
from app.modules.orchestration.application.ports.outbound.stream_tickets import StreamTicketStore
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.application.use_cases.choose_context import ChooseContextUseCase
from app.modules.orchestration.application.use_cases.human_requests import (
    AnswerHumanRequestUseCase,
    ListHumanRequestsUseCase,
)
from app.modules.orchestration.application.use_cases.llm_usage_report import (
    ExportLlmUsageReportUseCase,
)
from app.modules.orchestration.application.use_cases.pause_run import (
    PauseRunUseCase,
    UnpauseRunUseCase,
)
from app.modules.orchestration.application.use_cases.phase_versions import (
    ListPhaseVersionsUseCase,
)
from app.modules.orchestration.application.use_cases.run_queries import (
    GetArtifactUseCase,
    GetRunUseCase,
    ListRunStepsUseCase,
    ListRunsUseCase,
    ListSessionSummariesUseCase,
)
from app.modules.orchestration.application.use_cases.session_actions import (
    ApproveSessionGateUseCase,
    DeleteSessionUseCase,
    GetKnowledgeSliceUseCase,
    RenameSessionUseCase,
    RerunSessionUseCase,
)
from app.modules.orchestration.application.use_cases.session_chat import (
    AskSessionChatUseCase,
    GetSessionChatUseCase,
)
from app.modules.orchestration.application.use_cases.session_stream import (
    GetSessionDetailUseCase,
    IssueStreamTicketUseCase,
    SessionStreamUseCase,
)
from app.modules.orchestration.application.use_cases.start_run import StartRunUseCase
from app.modules.orchestration.application.use_cases.start_session import StartSessionUseCase
from app.modules.orchestration.application.use_cases.triage import (
    GetTriageScriptUseCase,
    SuggestSquadsUseCase,
)
from app.modules.orchestration.domain.run import RunLimits
from app.modules.orchestration.infrastructure.cache.catalog_cache import (
    CatalogReadThrough,
    RedisCatalogCache,
)
from app.modules.orchestration.infrastructure.cache.degraded import (
    DisabledIdempotencyStore,
    DisabledRunEventPublisher,
    DisabledRunEventReader,
    PollingWorkNotifier,
)
from app.modules.orchestration.infrastructure.cache.deliverable_cache import (
    RedisDeliverableCatalogCache,
    RedisSourceCatalogCache,
)
from app.modules.orchestration.infrastructure.cache.idempotency import RedisIdempotencyStore
from app.modules.orchestration.infrastructure.cache.llm_rate_limiter import RedisLlmRateLimiter
from app.modules.orchestration.infrastructure.cache.run_events import (
    RedisRunEventPublisher,
    RedisRunEventReader,
)
from app.modules.orchestration.infrastructure.cache.session_cache import (
    RedisSessionCatalogCache,
    RedisSessionMaterialCache,
)
from app.modules.orchestration.infrastructure.cache.stream_tickets import (
    DisabledStreamTicketStore,
    RedisStreamTicketStore,
)
from app.modules.orchestration.infrastructure.cache.work_notifier import RedisWorkNotifier
from app.modules.orchestration.infrastructure.engine.graph.executor import (
    GraphExecutorSettings,
    LangGraphRunExecutor,
)
from app.modules.orchestration.infrastructure.llm.azure_openai import AzureOpenAiConfig
from app.modules.orchestration.infrastructure.llm.call_logging import (
    CallLoggingLlmGateway,
    ScheduledCallRecorder,
)
from app.modules.orchestration.infrastructure.llm.factory import build_llm_gateway
from app.modules.orchestration.infrastructure.llm.litellm import LiteLlmConfig
from app.modules.orchestration.infrastructure.llm.local_limiter import LocalLlmRateLimiter
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable, TokenPrice
from app.modules.orchestration.infrastructure.llm.system_logging import SystemLoggingLlmGateway
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.modules.orchestration.infrastructure.persistence.deliverable_catalog import (
    SqlAlchemyDeliverableCatalog,
    SqlAlchemySourceCatalog,
)
from app.modules.orchestration.infrastructure.persistence.lease import PostgresRunLeaseManager
from app.modules.orchestration.infrastructure.persistence.llm_call_log import SqlLlmCallLog
from app.modules.orchestration.infrastructure.persistence.llm_usage_report import (
    SqlLlmUsageReportReader,
)
from app.modules.orchestration.infrastructure.persistence.mappers_catalog import CatalogDefaults
from app.modules.orchestration.infrastructure.persistence.session_catalog import (
    SqlAlchemySessionCatalog,
    SqlAlchemySessionMaterial,
)
from app.modules.orchestration.infrastructure.persistence.session_summaries import (
    SqlAlchemySessionSummaryReader,
)
from app.modules.orchestration.infrastructure.persistence.squad_audience_gate import (
    SqlAlchemySquadAudienceGate,
)
from app.modules.orchestration.infrastructure.persistence.triage_candidates import (
    SqlAlchemyTriageCandidateReader,
)
from app.modules.orchestration.infrastructure.persistence.unit_of_work import (
    orchestration_uow_factory,
)
from app.modules.orchestration.infrastructure.persistence.workflow_projection import (
    SqlAlchemyCatalogRepository,
    SqlAlchemyWorkflowRepository,
)
from app.modules.orchestration.infrastructure.render.jinja_renderer import JinjaTemplateRenderer
from app.modules.orchestration.infrastructure.schema.jsonschema_validator import (
    JsonSchemaValidator,
)
from app.modules.orchestration.infrastructure.usage.api_app_publisher import (
    ApiAppUsagePublisher,
)
from app.modules.orchestration.infrastructure.worker.background_worker import BackgroundWorker
from app.modules.web_search.application.service import WebSearchService
from app.modules.web_search.infrastructure.dispatcher import SqsClient, SqsDispatcher
from app.modules.web_search.infrastructure.repository import PostgresRepository
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands, create_redis_client
from app.shared.infrastructure.cache.keys import KeyBuilder
from app.shared.infrastructure.clock import SystemClock, UuidV7Generator
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)

logger = logging.getLogger(__name__)

EVENT_STREAM_TTL = timedelta(hours=24)
"""How long a run's event stream lives after the run ends (FONTE §9)."""
LLM_PERMIT_MARGIN_SECONDS = 30.0


class RedisHealth(StrEnum):
    OK = "ok"
    DEGRADED = "degraded"
    DISABLED = "disabled"


@runtime_checkable
class _Closeable(Protocol):
    async def aclose(self) -> None: ...


def new_worker_owner() -> str:
    """Unique id of this instance in ``lease_owner``: hostname + PID + a random suffix."""
    return f"{socket.gethostname()}:{os.getpid()}:{uuid4().hex[:12]}"


@dataclass(frozen=True, slots=True)
class OrchestrationUseCases:
    start_run: StartRunUseCase
    get_run: GetRunUseCase
    list_runs: ListRunsUseCase
    list_run_steps: ListRunStepsUseCase
    get_artifact: GetArtifactUseCase
    cancel_run: CancelRunUseCase
    pause_run: PauseRunUseCase
    unpause_run: UnpauseRunUseCase
    list_human_requests: ListHumanRequestsUseCase
    answer_human_request: AnswerHumanRequestUseCase
    events: RunEventReader
    list_session_summaries: ListSessionSummariesUseCase
    get_triage_script: GetTriageScriptUseCase
    suggest_squads: SuggestSquadsUseCase
    start_session: StartSessionUseCase
    issue_stream_ticket: IssueStreamTicketUseCase
    session_stream: SessionStreamUseCase
    get_session_detail: GetSessionDetailUseCase
    ask_session_chat: AskSessionChatUseCase
    get_session_chat: GetSessionChatUseCase
    list_phase_versions: ListPhaseVersionsUseCase
    choose_context: ChooseContextUseCase
    get_knowledge_slice: GetKnowledgeSliceUseCase
    rename_session: RenameSessionUseCase
    delete_session: DeleteSessionUseCase
    rerun_session: RerunSessionUseCase
    approve_session_gate: ApproveSessionGateUseCase
    export_llm_usage_report: ExportLlmUsageReportUseCase


@dataclass(frozen=True, slots=True)
class DossierUseCases:
    add_document: AddDocument
    get_dossier: GetDossier
    search_dossiers: SearchDossiers
    stream_attachment: StreamAttachment
    list_knowledge_documents: ListKnowledgeDocuments
    get_knowledge_document: GetKnowledgeDocument
    delete_knowledge_document: DeleteKnowledgeDocument
    search_knowledge: SearchKnowledge
    issue_attachment_ticket: IssueAttachmentTicket
    attachment_events: AttachmentEventsUseCase


@dataclass(frozen=True, slots=True)
class AdminUseCases:
    list_entities: ListEntitiesUseCase
    get_entity: GetEntityUseCase
    save_entity: SaveEntityUseCase
    archive_entity: ArchiveEntityUseCase
    restore_entity: RestoreEntityUseCase
    list_archived: ListArchivedEntitiesUseCase
    list_readouts: ListReadoutsUseCase
    dossier_slices: SliceUseCase
    purge_entity: PurgeEntityUseCase
    get_usage: GetUsageUseCase
    get_workflow: GetWorkflowUseCase
    get_workflow_version: GetWorkflowVersionUseCase
    publish_workflow_version: PublishWorkflowVersionUseCase
    activate_workflow_version: ActivateWorkflowVersionUseCase
    unpublish_workflow: UnpublishWorkflowUseCase
    list_participants: ListParticipantsUseCase
    list_participant_groups: ListParticipantGroupsUseCase
    list_catalog_experts: ListCatalogExpertsUseCase
    list_catalog_squads: ListCatalogSquadsUseCase
    suggest_cast: SuggestCastUseCase
    get_audience_map: GetAudienceMapUseCase
    replace_squad_audience: ReplaceSquadAudienceUseCase
    set_squad_personalizar: SetSquadPersonalizarUseCase
    client_layer: ClientLayerService


@dataclass
class Container:
    settings: Settings
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    redis: RedisCommands | None
    redis_breaker: CircuitBreaker | None
    orchestration: OrchestrationUseCases
    dossiers: DossierUseCases
    admin: AdminUseCases
    run_engine: RunEngine
    # The ``graph`` engine (LangGraph) and the scheduler's executor, which dispatches each
    # run to ``run_engine`` or ``graph_engine`` by ``orch_run.engine`` (D-7, LG-01).
    graph_engine: LangGraphRunExecutor
    run_executor: RunExecutor
    worker: BackgroundWorker | None
    ingestion: InProcessIngestionScheduler | None
    resume_ingestions: ResumePendingIngestions | None
    # Session engine (``graph``) catalog and material, consumed from T9 on (LG-13, LG-32).
    session_catalog: SessionCatalog
    session_material: SessionMaterial
    # Template deliverable (wave 2): readout bundle, source collection and Jinja renderer.
    deliverable: "DeliverablePorts"
    secrets: tuple[RotatingSecret, ...] = ()
    closers: tuple[Callable[[], Awaitable[None]], ...] = ()
    web_search: WebSearchService | None = None
    _started: bool = field(default=False, init=False)

    async def start(self) -> None:
        """Start the background work of this process (idempotent)."""
        if self._started:
            return
        self._started = True
        for secret in self.secrets:
            secret.start_refresh()
        if self.resume_ingestions is not None:
            try:
                resumed = await self.resume_ingestions.execute()
            except Exception as error:
                logger.warning(
                    "ingestion_resume_failed", extra={"error_type": type(error).__name__}
                )
            else:
                if resumed:
                    logger.info("ingestions_resumed", extra={"count": resumed})
        if self.worker is not None:
            self.worker.start()

    async def aclose(self) -> None:
        """Graceful shutdown: worker (with its grace), ingestion, key refresh, clients."""
        grace = self.settings.shutdown_grace_seconds
        if self.worker is not None:
            await _guarded("worker", self.worker.stop())
        if self.ingestion is not None:
            await _guarded("ingestion", self.ingestion.aclose(grace_seconds=grace))
        for secret in self.secrets:
            await _guarded("secret_refresh", secret.aclose())
        for close in self.closers:
            await _guarded("client", close())
        if self.redis is not None:
            await _guarded("redis", self.redis.aclose())
        await _guarded("database", self.engine.dispose())
        self._started = False

    async def check_database(self) -> bool:
        try:
            async with self.engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
        except Exception as error:
            logger.warning("database_unavailable", extra={"error_type": type(error).__name__})
            return False
        return True

    async def check_redis(self) -> RedisHealth:
        if self.redis is None or self.redis_breaker is None:
            return RedisHealth.DISABLED
        redis = self.redis

        async def ping() -> bool:
            await redis.ping()
            return True

        async def degraded() -> bool:
            return False

        healthy = await self.redis_breaker.call(ping, degraded)
        return RedisHealth.OK if healthy else RedisHealth.DEGRADED


async def _guarded(what: str, closing: Awaitable[object]) -> None:
    try:
        await closing
    except Exception as error:
        logger.warning(
            "shutdown_step_failed", extra={"step": what, "error_type": type(error).__name__}
        )


@dataclass(frozen=True, slots=True)
class _CacheAdapters:
    notifier: WorkNotifier
    events: RunEventPublisher
    event_reader: RunEventReader
    idempotency: IdempotencyStore
    stream_tickets: StreamTicketStore
    # The attachment events SSE: the same store under its own namespace (design §3.7).
    attachment_tickets: StreamTicketStore
    rate_limiter: LlmRateLimiter
    workflows: WorkflowRepository
    catalog: CatalogRepository
    invalidator: CatalogCacheInvalidator | None
    session_catalog: SessionCatalog
    session_material: SessionMaterial
    # The catalog generation read-through, shared by the deliverable caches (None degraded).
    read_through: CatalogReadThrough | None = None


@dataclass(frozen=True, slots=True)
class DeliverablePorts:
    """Outbound ports of the template deliverable (DLV-02, QG-04, QG-05)."""

    catalog: DeliverableCatalog
    sources: SourceCatalog
    renderer: TemplateRenderer


def _deliverable_ports(
    sessions: async_sessionmaker[AsyncSession], cache: _CacheAdapters
) -> DeliverablePorts:
    """SQL adapters behind the catalog cache generation (same as the session catalog)."""
    catalog: DeliverableCatalog = SqlAlchemyDeliverableCatalog(sessions)
    sources: SourceCatalog = SqlAlchemySourceCatalog(sessions)
    if cache.read_through is not None:
        catalog = RedisDeliverableCatalogCache(inner=catalog, read_through=cache.read_through)
        sources = RedisSourceCatalogCache(inner=sources, read_through=cache.read_through)
    return DeliverablePorts(catalog=catalog, sources=sources, renderer=JinjaTemplateRenderer())


def _cache_adapters(
    settings: Settings,
    redis: RedisCommands | None,
    breaker: CircuitBreaker | None,
    *,
    workflows: WorkflowRepository,
    catalog: CatalogRepository,
    session_catalog: SessionCatalog,
    session_material: SessionMaterial,
) -> _CacheAdapters:
    if redis is None or breaker is None:
        return _CacheAdapters(
            notifier=PollingWorkNotifier(),
            events=DisabledRunEventPublisher(),
            event_reader=DisabledRunEventReader(),
            idempotency=DisabledIdempotencyStore(),
            stream_tickets=DisabledStreamTicketStore(),
            attachment_tickets=DisabledStreamTicketStore(),
            rate_limiter=LocalLlmRateLimiter(settings.llm_max_concurrency),
            workflows=workflows,
            catalog=catalog,
            invalidator=None,
            session_catalog=session_catalog,
            session_material=session_material,
        )
    keys = KeyBuilder(settings.redis_key_prefix)
    cache = RedisCatalogCache(
        workflows=workflows, catalog=catalog, client=redis, keys=keys, breaker=breaker
    )
    # A permit outlives the longest possible call (every retry timing out) plus a margin, so
    # an instance that dies holding it gives it back on its own.
    permit_ttl = (
        settings.llm_timeout_seconds * (settings.llm_max_retries + 1) + LLM_PERMIT_MARGIN_SECONDS
    )
    return _CacheAdapters(
        notifier=RedisWorkNotifier(redis, keys, breaker),
        events=RedisRunEventPublisher(redis, keys, breaker),
        event_reader=RedisRunEventReader(redis, keys, breaker),
        idempotency=RedisIdempotencyStore(redis, keys, breaker),
        stream_tickets=RedisStreamTicketStore(redis, keys, breaker),
        attachment_tickets=RedisStreamTicketStore(
            redis, keys, breaker, namespace=ATTACHMENT_TICKETS
        ),
        rate_limiter=RedisLlmRateLimiter(
            redis,
            keys,
            breaker,
            max_concurrency=settings.llm_max_concurrency,
            permit_ttl_seconds=permit_ttl,
        ),
        workflows=cache,
        catalog=cache,
        invalidator=cache,
        session_catalog=RedisSessionCatalogCache(
            inner=session_catalog, read_through=cache.read_through
        ),
        session_material=RedisSessionMaterialCache(
            inner=session_material, read_through=cache.read_through
        ),
        read_through=cache.read_through,
    )


def _price_table(settings: Settings) -> PriceTable:
    return PriceTable(
        {
            name: TokenPrice(
                input_per_million=price.input_per_million,
                cached_input_per_million=price.cached_input_per_million,
                output_per_million=price.output_per_million,
            )
            for name, price in settings.model_pricing.items()
        }
    )


def _required[T](value: T | None, name: str) -> T:
    """A value ``Settings`` validation already guarantees for the selected provider."""
    if value is None:
        raise RuntimeError(f"{name} is not configured")
    return value


def _azure_config(settings: Settings) -> AzureOpenAiConfig:
    return AzureOpenAiConfig(
        endpoint=_required(settings.azure_openai_endpoint, "AZURE_OPENAI_ENDPOINT"),
        api_version=_required(settings.azure_openai_api_version, "AZURE_OPENAI_API_VERSION"),
        orchestrator_deployment=_required(
            settings.azure_openai_orchestrator_deployment, "AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT"
        ),
        participant_deployment=_required(
            settings.azure_openai_participant_deployment, "AZURE_OPENAI_PARTICIPANT_DEPLOYMENT"
        ),
        use_responses=settings.azure_openai_use_responses,
        orchestrator_reasoning_effort=settings.orchestrator_reasoning_effort,
        participant_reasoning_effort=settings.participant_reasoning_effort,
        timeout_seconds=settings.llm_timeout_seconds,
        max_retries=settings.llm_max_retries,
        named_model_deployment=settings.llm_model,
        log_payloads=settings.log_llm_payloads,
    )


def _litellm_config(settings: Settings) -> LiteLlmConfig:
    return LiteLlmConfig(
        base_url=_required(settings.litellm_base_url, "LITELLM_BASE_URL"),
        orchestrator_model=_required(
            settings.litellm_orchestrator_model, "LITELLM_ORCHESTRATOR_MODEL"
        ),
        participant_model=_required(
            settings.litellm_participant_model, "LITELLM_PARTICIPANT_MODEL"
        ),
        use_responses=settings.litellm_use_responses,
        api_version=settings.litellm_api_version,
        orchestrator_reasoning_effort=settings.orchestrator_reasoning_effort,
        participant_reasoning_effort=settings.participant_reasoning_effort,
        timeout_seconds=settings.llm_timeout_seconds,
        max_retries=settings.llm_max_retries,
        log_payloads=settings.log_llm_payloads,
    )


def _cohere_config(settings: Settings) -> CohereConfig:
    return CohereConfig(
        embed_model=_required(settings.cohere_embed_model, "COHERE_EMBED_MODEL"),
        rerank_model=_required(settings.cohere_rerank_model, "COHERE_RERANK_MODEL"),
        dimensions=settings.embedding_dimensions,
        timeout_seconds=settings.cohere_timeout_seconds,
    )


def _default_limits(settings: Settings) -> RunLimits:
    return RunLimits(
        max_steps=settings.default_max_steps,
        max_total_tokens=settings.default_max_total_tokens,
        max_cost_usd=settings.default_max_cost_usd,
        max_repeated_delegations=settings.default_max_repeated_delegations,
    )


def _needs_fetcher(settings: Settings) -> bool:
    return any(
        (
            settings.db_secret_arn and settings.database_url is None,
            settings.redis_secret_arn and settings.redis_url is None,
            settings.azure_openai_secret_arn,
            settings.aws_secret_arn,
            settings.cohere_secret_arn,
            settings.web_search_database_secret_arn,
        )
    )


@dataclass
class _Resources:
    """Keys and clients collected while composing, handed to the container to close."""

    fetcher: SecretFetcher | None
    secrets: list[RotatingSecret] = field(default_factory=list)
    closers: list[Callable[[], Awaitable[None]]] = field(default_factory=list)


def _redis(settings: Settings) -> tuple[RedisCommands | None, CircuitBreaker | None]:
    if settings.redis_url is None:
        return None, None
    client = create_redis_client(
        settings.redis_url.get_secret_value(),
        cluster_mode=settings.redis_cluster_mode,
        tls=settings.redis_tls,
        timeout_seconds=settings.redis_timeout_seconds,
    )
    breaker = CircuitBreaker(
        name="redis",
        failure_threshold=settings.redis_breaker_failures,
        cooldown_seconds=settings.redis_breaker_cooldown_seconds,
        operation_timeout_seconds=settings.redis_timeout_seconds,
    )
    return client, breaker


async def _llm(
    settings: Settings, resources: _Resources, *, recorder: ScheduledCallRecorder
) -> LlmGateway:
    if settings.llm_provider is LlmProvider.LITELLM:
        llm = await _litellm(settings, resources)
    elif settings.llm_provider is LlmProvider.AZURE_OPENAI:
        llm = await _azure_openai(settings, resources)
    else:
        llm = build_llm_gateway(LlmProvider.FAKE.value)
    llm = _with_usage(llm, settings, resources)
    logger.info("llm_call_log_on", extra={"provider": settings.llm_provider.value})
    # The call log (spec RL-01..06) around the ledger gateway, ALWAYS, for every provider
    # (spec CLS-01: the usage report depends on it).
    return CallLoggingLlmGateway(llm, recorder)


async def _azure_openai(settings: Settings, resources: _Resources) -> LlmGateway:
    key = _rotating_key(
        "azure_openai",
        settings,
        fetcher=resources.fetcher,
        read_key=fetch_llm_api_key,
        static=settings.azure_openai_api_key,
        arn=llm_key_secret_arn(settings),
    )
    await key.load()
    resources.secrets.append(key)
    llm = build_llm_gateway(
        LlmProvider.AZURE_OPENAI.value,
        azure=_azure_config(settings),
        api_key=key.aget,
        pricing=_price_table(settings),
        client=settings.llm_client.value,
    )
    if isinstance(llm, _Closeable):
        resources.closers.append(llm.aclose)
    return llm


USAGE_PROVIDER: dict[LlmProvider, str] = {
    LlmProvider.AZURE_OPENAI: "azure",
    LlmProvider.LITELLM: "litellm",
    LlmProvider.FAKE: "fake",
}
"""The ledger's ``provider`` per ``LLM_PROVIDER``: ``azure`` as ``api-ai-squad-old`` wrote
it, ``litellm`` as the quali service writes it."""


def _with_usage(llm: LlmGateway, settings: Settings, resources: _Resources) -> LlmGateway:
    """The api-app's cost ledger around every provider (spec LU-01, LU-11). ``Settings``
    requires the URL for every real provider; only ``fake`` without it runs unreported."""
    if not (settings.api_app_internal_url or "").strip():
        return llm
    return UsageReportingLlmGateway(
        llm,
        _usage_publisher(settings, resources),
        provider=USAGE_PROVIDER[settings.llm_provider],
    )


def _call_recorder(
    resources: _Resources, sessions: async_sessionmaker[AsyncSession], ids: UuidV7Generator
) -> ScheduledCallRecorder:
    """The ONE call-log recorder of the process: the LLM gateway, the tool runs of both
    engines and the search providers share it (spec CLT-05). Only its ``drain`` is
    registered; the closers run before the database engine is disposed, so the last records
    still land."""
    recorder = ScheduledCallRecorder(SqlLlmCallLog(sessions, ids))
    resources.closers.append(recorder.drain)
    return recorder


def _logged_search(
    providers: SearchProviders, settings: Settings, recorder: ScheduledCallRecorder
) -> SearchProviders:
    """Every embedding and rerank call in the call log (spec CLT-02, CLT-03, CLT-06)."""
    rerank_model = (
        settings.cohere_rerank_model
        if settings.search_provider is SearchProvider.COHERE and settings.cohere_rerank_model
        else settings.search_provider.value
    )
    return SearchProviders(
        embeddings=CallLoggingEmbeddingGateway(providers.embeddings, recorder),
        reranker=CallLoggingReranker(providers.reranker, recorder, model=rerank_model),
    )


def _usage_publisher(settings: Settings, resources: _Resources) -> ApiAppUsagePublisher:
    """The api-app's LLM usage ledger (spec LU-09). The URL is required by ``Settings`` with
    Azure; the effective one goes to the log, so a wrong environment shows on the first line.
    Closed after the worker stops (``closers`` run after ``worker.stop()``), draining the
    events of the last calls (LU-10)."""
    url = (settings.api_app_internal_url or "").strip()
    publisher = ApiAppUsagePublisher(url)
    resources.closers.append(publisher.aclose)
    logger.info("llm_usage_on", extra={"url": publisher.url})
    return publisher


async def _litellm(settings: Settings, resources: _Resources) -> LlmGateway:
    key = _rotating_key(
        "litellm",
        settings,
        fetcher=resources.fetcher,
        read_key=fetch_litellm_api_key,
        static=settings.litellm_api_key,
        arn=litellm_key_secret_arn(settings),
    )
    await key.load()
    resources.secrets.append(key)
    llm = build_llm_gateway(
        LlmProvider.LITELLM.value,
        litellm=_litellm_config(settings),
        api_key=key.aget,
        pricing=_price_table(settings),
    )
    if isinstance(llm, _Closeable):
        resources.closers.append(llm.aclose)
    return llm


async def _search_providers(settings: Settings, resources: _Resources) -> SearchProviders:
    if settings.search_provider is not SearchProvider.COHERE:
        return build_search_providers(
            SearchProvider.FAKE.value, dimensions=settings.embedding_dimensions
        )
    key = _rotating_key(
        "cohere",
        settings,
        fetcher=resources.fetcher,
        read_key=fetch_cohere_api_key,
        static=settings.cohere_api_key,
        arn=settings.cohere_secret_arn,
    )
    await key.load()
    resources.secrets.append(key)
    http_client = httpx.AsyncClient(timeout=settings.cohere_timeout_seconds)
    resources.closers.append(http_client.aclose)
    return build_search_providers(
        SearchProvider.COHERE.value,
        dimensions=settings.embedding_dimensions,
        cohere=_cohere_config(settings),
        api_key=key.current,
        embed_batch_size=settings.cohere_embed_batch_size,
        http_client=http_client,
    )


@dataclass(frozen=True, slots=True)
class _DossierParts:
    uow: SqlAlchemyDossierUnitOfWorkFactory
    settings: DossierSettings
    search: HybridSearch
    ingestion: InProcessIngestionScheduler
    bridge: DossierPortsBridge
    knowledge: KnowledgePortsBridge
    storage: ObjectStorage | None
    # The attachment summary (ANX-18, ANX-41), consumed by the ingestion of attachments (S9).
    summarizer: DocumentSummarizer


def _knowledge_storage(settings: Settings) -> ObjectStorage | None:
    """The attachments' object storage (D-3), or ``None`` when no bucket is configured: the
    upload then answers 503 and the rest of the RAG works (RAG-11)."""
    if not settings.knowledge_bucket:
        logger.warning("knowledge_attachments_disabled", extra={"reason": "no KNOWLEDGE_BUCKET"})
        return None
    return S3ObjectStorage(
        bucket=settings.knowledge_bucket,
        region=settings.knowledge_bucket_region,
        endpoint_url=settings.knowledge_s3_endpoint_url or settings.aws_endpoint_url,
    )


def _attachment_summarizer(
    settings: Settings, llm: LlmGateway, limiter: LlmRateLimiter
) -> DocumentSummarizer:
    return AttachmentSummaryBridge(
        llm=llm,
        limiter=limiter,
        prompts=attachment_summary_prompts(),
        window_chars=settings.attachment_summary_window_chars,
        fanin=settings.attachment_summary_fanin,
        max_chars=settings.attachment_summary_max_chars,
    )


def _dossier_parts(
    settings: Settings,
    sessions: async_sessionmaker[AsyncSession],
    providers: SearchProviders,
    ids: UuidV7Generator,
    summarizer: DocumentSummarizer,
) -> _DossierParts:
    dossier_settings = DossierSettings(
        max_bytes=settings.dossier_max_bytes,
        embed_batch_size=settings.cohere_embed_batch_size,
        default_top_k=settings.retrieval_top_k,
        attachment_max_bytes=settings.attachment_max_bytes,
        attachment_part_bytes=settings.attachment_part_bytes,
        attachment_url_ttl_seconds=settings.attachment_url_ttl_seconds,
        knowledge_top_k=settings.knowledge_top_k,
    )
    uow = SqlAlchemyDossierUnitOfWorkFactory(sessions)
    search = HybridSearch(
        uow_factory=uow,
        embeddings=providers.embeddings,
        reranker=providers.reranker,
        settings=dossier_settings,
    )
    storage = _knowledge_storage(settings)
    ingest = IngestDocument(
        uow_factory=uow,
        embeddings=providers.embeddings,
        ids=ids,
        settings=dossier_settings,
        storage=storage,
        extractor=LibraryTextExtractor(),
        summarizer=summarizer,
    )
    # Every process ingests what it creates: the API the documents and attachments of its
    # routes, the worker the deliverables of the sessions it finishes (RAG-04). Documents
    # left PENDING by a restart are resumed by the API process only (``resume_ingestions``).
    ingestion = InProcessIngestionScheduler(
        ingest.execute, max_concurrency=settings.ingestion_concurrency
    )
    bridge = DossierPortsBridge(
        DossierRetrieverFacade(uow_factory=uow, search=search, embeddings=providers.embeddings)
    )
    knowledge = KnowledgePortsBridge(
        KnowledgeFacade(
            uow_factory=uow,
            search=search,
            index_deliverable=IndexDeliverable(
                uow_factory=uow,
                ids=ids,
                clock=SystemClock(),
                scheduler=ingestion,
                settings=dossier_settings,
            ),
            resolve_attachments=ResolveAttachments(uow),
            session_knowledge=SessionDeliverableKnowledge(
                uow_factory=uow, search=search, scheduler=ingestion, settings=dossier_settings
            ),
        )
    )
    return _DossierParts(
        uow,
        dossier_settings,
        search,
        ingestion,
        bridge,
        knowledge,
        storage,
        summarizer,
    )


def _run_engine(
    settings: Settings,
    *,
    uow: UnitOfWorkFactory[OrchestrationUnitOfWork],
    lease: PostgresRunLeaseManager,
    cache: _CacheAdapters,
    llm: LlmGateway,
    bridge: DossierPortsBridge,
    clock: SystemClock,
    ids: UuidV7Generator,
    recorder: ScheduledCallRecorder,
) -> RunEngine:
    builder = ContextBuilder(
        FilePromptRepository(), history_max_chars=settings.orchestrator_history_max_chars
    )
    return RunEngine(
        uow_factory=uow,
        lease=lease,
        workflows=cache.workflows,
        events=cache.events,
        orchestrator_turn=OrchestratorTurn(
            llm=llm,
            rate_limiter=cache.rate_limiter,
            catalog=cache.catalog,
            dossiers=bridge,
            context_builder=builder,
        ),
        participant_turn=ParticipantTurn(
            llm=llm,
            rate_limiter=cache.rate_limiter,
            catalog=cache.catalog,
            dossier_policy=DossierContextPolicy(
                bridge,
                bridge,
                full_context_max_tokens=settings.dossier_full_context_max_tokens,
                top_k=settings.retrieval_top_k,
            ),
            retriever=bridge,
            context_builder=builder,
            schema_validator=JsonSchemaValidator(),
            search_top_k=settings.retrieval_top_k,
            call_recorder=recorder,
            clock=clock.now,
        ),
        clock=clock,
        ids=ids,
        settings=EngineSettings(
            lease_ttl=timedelta(seconds=settings.lease_ttl_seconds),
            max_step_attempts=settings.max_step_attempts,
            event_stream_ttl=EVENT_STREAM_TTL,
        ),
    )


def _session_prompt_config(settings: Settings) -> SessionPromptConfig:
    return SessionPromptConfig(
        spawn_word_cap=settings.spawn_word_cap,
        orch_section_max_chars=settings.orch_section_max_chars,
        orch_context_max_chars=settings.orch_context_max_chars,
        dossier_file_max_chars=settings.dossier_file_max_chars,
        dossier_agent_max_chars=settings.dossier_agent_max_chars,
        method_file_max_chars=settings.method_file_max_chars,
        method_agent_max_chars=settings.method_agent_max_chars,
    )


def _phase_service_settings(settings: Settings) -> PhaseServiceSettings:
    return PhaseServiceSettings(
        max_step_attempts=settings.max_step_attempts,
        event_stream_ttl=EVENT_STREAM_TTL,
        llm_max_tokens=settings.session_llm_max_tokens,
        spawn_token_headroom=settings.session_spawn_token_headroom,
        spawn_tools=settings.session_spawn_tools,
        tool_rounds=settings.session_tool_rounds,
        force_first_tool=settings.session_spawn_tools_force,
        prior_direct_max_chars=settings.prior_direct_max_chars,
        prior_summary_max_chars=settings.prior_summary_max_chars,
        prior_direct_synthesis=settings.prior_direct_synthesis,
        orchestrator_max_output_tokens=settings.session_orchestrator_max_output_tokens,
        convene=settings.session_convene,
        convene_max_attempts=settings.session_convene_max_attempts,
        knowledge_searches_per_lens=settings.knowledge_searches_per_lens,
        knowledge_top_k=settings.knowledge_top_k,
        gate_question=settings.session_gate_question,
    )


def _deliverable_settings(settings: Settings) -> DeliverableSettings:
    return DeliverableSettings(
        synth_max_tokens=settings.deliverable_synth_max_tokens,
        prior_section_max_chars=settings.deliverable_prior_section_max_chars,
        prior_max_chars=settings.deliverable_prior_max_chars,
        prior_focus=settings.deliverable_prior_focus,
        gate_samples=settings.deliverable_gate_samples,
        gate_json_schema=settings.deliverable_gate_json_schema,
        wave_concurrency=settings.deliverable_wave_concurrency,
        prior=PriorSettings(
            direct=settings.prior_direct_synthesis,
            direct_max_chars=settings.prior_direct_max_chars,
            summary_max_chars=settings.prior_summary_max_chars,
        ),
    )


def _graph_engine(
    settings: Settings,
    *,
    uow: UnitOfWorkFactory[OrchestrationUnitOfWork],
    lease: PostgresRunLeaseManager,
    cache: _CacheAdapters,
    deliverable: DeliverablePorts,
    llm: LlmGateway,
    clock: SystemClock,
    ids: UuidV7Generator,
    recorder: ScheduledCallRecorder,
    knowledge: KnowledgePortsBridge | None = None,
) -> LangGraphRunExecutor:
    """The ``graph`` engine: the phase service behind the LangGraph executor (design §2),
    with the template deliverable of wave 2 (W5)."""
    steps_settings = StepsSettings(
        max_step_attempts=settings.max_step_attempts, event_stream_ttl=EVENT_STREAM_TTL
    )
    deliverable_service = DeliverableService(
        steps=PhaseSteps(
            uow_factory=uow, events=cache.events, clock=clock, ids=ids, settings=steps_settings
        ),
        catalog=cache.session_catalog,
        deliverables=deliverable.catalog,
        sources=deliverable.sources,
        renderer=deliverable.renderer,
        llm=llm,
        rate_limiter=cache.rate_limiter,
        prompts=build_deliverable_prompts(
            PromptCaps(
                section_max_chars=settings.deliverable_prior_section_max_chars,
                max_chars=settings.deliverable_prior_max_chars,
            )
        ),
        clock=clock,
        settings=_deliverable_settings(settings),
    )
    service = SessionPhaseService(
        knowledge=knowledge,
        uow_factory=uow,
        catalog=cache.session_catalog,
        material=cache.session_material,
        llm=llm,
        rate_limiter=cache.rate_limiter,
        prompts=build_session_prompt_builder(_session_prompt_config(settings)),
        events=cache.events,
        clock=clock,
        ids=ids,
        settings=_phase_service_settings(settings),
        deliverable=deliverable_service,
        call_recorder=recorder,
    )
    failer = PhaseSteps(
        uow_factory=uow, events=cache.events, clock=clock, ids=ids, settings=steps_settings
    )
    return LangGraphRunExecutor(
        api=service,
        lease=lease,
        uow_factory=uow,
        failer=failer,
        settings=GraphExecutorSettings(
            lease_ttl=timedelta(seconds=settings.lease_ttl_seconds),
            lens_concurrency=settings.session_lens_concurrency,
        ),
    )


def _worker(
    settings: Settings,
    *,
    lease: PostgresRunLeaseManager,
    engine: RunExecutor,
    notifier: WorkNotifier,
    owner: str | None,
) -> BackgroundWorker | None:
    if settings.app_mode not in {AppMode.WORKER, AppMode.ALL}:
        return None
    return BackgroundWorker(
        RunScheduler(
            lease=lease,
            engine=engine,
            notifier=notifier,
            owner=owner or new_worker_owner(),
            max_concurrent=settings.worker_max_concurrent_runs,
            poll_interval=settings.worker_poll_interval_seconds,
            lease_ttl=timedelta(seconds=settings.lease_ttl_seconds),
            recovery_interval=settings.recovery_interval_seconds,
            shutdown_grace=settings.shutdown_grace_seconds,
        )
    )


def _orchestration_use_cases(
    settings: Settings,
    *,
    uow: UnitOfWorkFactory[OrchestrationUnitOfWork],
    cache: _CacheAdapters,
    bridge: DossierPortsBridge,
    clock: SystemClock,
    ids: UuidV7Generator,
    sessions: async_sessionmaker[AsyncSession],
    llm: LlmGateway,
    deliverables: DeliverableCatalog,
    knowledge: KnowledgePortsBridge | None = None,
) -> OrchestrationUseCases:
    start_run = StartRunUseCase(
        uow_factory=uow,
        workflows=cache.workflows,
        audience=SqlAlchemySquadAudienceGate(sessions),
        dossiers=bridge,
        notifier=cache.notifier,
        idempotency=cache.idempotency,
        clock=clock,
        ids=ids,
        default_limits=_default_limits(settings),
        max_input_bytes=settings.max_run_input_bytes,
        engine_default=settings.run_engine_default,
    )
    return OrchestrationUseCases(
        start_run=start_run,
        get_run=GetRunUseCase(uow_factory=uow, workflows=cache.workflows),
        list_runs=ListRunsUseCase(uow_factory=uow),
        list_run_steps=ListRunStepsUseCase(uow_factory=uow),
        get_artifact=GetArtifactUseCase(uow_factory=uow),
        cancel_run=CancelRunUseCase(
            uow_factory=uow,
            events=cache.events,
            notifier=cache.notifier,
            clock=clock,
            event_stream_ttl=EVENT_STREAM_TTL,
        ),
        pause_run=PauseRunUseCase(uow_factory=uow, events=cache.events, clock=clock),
        unpause_run=UnpauseRunUseCase(
            uow_factory=uow, events=cache.events, notifier=cache.notifier, clock=clock
        ),
        list_human_requests=ListHumanRequestsUseCase(uow_factory=uow),
        answer_human_request=AnswerHumanRequestUseCase(
            uow_factory=uow, notifier=cache.notifier, clock=clock
        ),
        events=cache.event_reader,
        list_session_summaries=ListSessionSummariesUseCase(
            reader=SqlAlchemySessionSummaryReader(sessions), uow_factory=uow
        ),
        get_triage_script=GetTriageScriptUseCase(),
        suggest_squads=SuggestSquadsUseCase(
            candidates=SqlAlchemyTriageCandidateReader(sessions),
            llm=llm,
            limiter=cache.rate_limiter,
            knowledge=knowledge,
            context_max_chars=settings.attachment_context_max_chars,
        ),
        start_session=StartSessionUseCase(
            uow_factory=uow,
            start_run=start_run,
            ids=ids,
            knowledge=knowledge,
            context_max_chars=settings.attachment_context_max_chars,
        ),
        issue_stream_ticket=IssueStreamTicketUseCase(uow_factory=uow, tickets=cache.stream_tickets),
        session_stream=SessionStreamUseCase(
            uow_factory=uow,
            workflows=cache.workflows,
            events=cache.event_reader,
            tickets=cache.stream_tickets,
            deliverables=deliverables,
        ),
        get_session_detail=GetSessionDetailUseCase(
            uow_factory=uow, workflows=cache.workflows, deliverables=deliverables
        ),
        ask_session_chat=AskSessionChatUseCase(
            uow_factory=uow,
            workflows=cache.workflows,
            llm=llm,
            limiter=cache.rate_limiter,
            prompts=deliverable_prompt_repository(),
            classifier=ChatIntentClassifier(llm=llm, limiter=cache.rate_limiter),
            clock=clock,
            ids=ids,
            knowledge=knowledge,
        ),
        get_session_chat=GetSessionChatUseCase(uow_factory=uow),
        list_phase_versions=ListPhaseVersionsUseCase(uow_factory=uow),
        choose_context=ChooseContextUseCase(
            uow_factory=uow,
            workflows=cache.workflows,
            events=cache.events,
            notifier=cache.notifier,
            clock=clock,
        ),
        get_knowledge_slice=GetKnowledgeSliceUseCase(material=cache.session_material),
        rename_session=RenameSessionUseCase(uow_factory=uow, clock=clock),
        delete_session=DeleteSessionUseCase(uow_factory=uow, notifier=cache.notifier),
        rerun_session=RerunSessionUseCase(uow_factory=uow, notifier=cache.notifier, clock=clock),
        approve_session_gate=ApproveSessionGateUseCase(
            uow_factory=uow, notifier=cache.notifier, clock=clock
        ),
        export_llm_usage_report=ExportLlmUsageReportUseCase(
            reader=SqlLlmUsageReportReader(sessions), clock=clock
        ),
    )


def _dossier_use_cases(
    settings: Settings,
    parts: _DossierParts,
    *,
    clock: SystemClock,
    ids: UuidV7Generator,
    tickets: StreamTicketStore,
) -> DossierUseCases:
    attachment_tickets = AttachmentTicketsBridge(tickets)
    return DossierUseCases(
        add_document=AddDocument(
            uow_factory=parts.uow,
            ids=ids,
            clock=clock,
            scheduler=parts.ingestion,
            settings=parts.settings,
        ),
        get_dossier=GetDossier(parts.uow),
        search_dossiers=SearchDossiers(
            uow_factory=parts.uow, search=parts.search, settings=parts.settings
        ),
        stream_attachment=StreamAttachment(
            uow_factory=parts.uow,
            ids=ids,
            clock=clock,
            scheduler=parts.ingestion,
            storage=parts.storage,
            settings=parts.settings,
        ),
        list_knowledge_documents=ListKnowledgeDocuments(parts.uow),
        get_knowledge_document=GetKnowledgeDocument(
            uow_factory=parts.uow, storage=parts.storage, settings=parts.settings
        ),
        delete_knowledge_document=DeleteKnowledgeDocument(
            uow_factory=parts.uow, storage=parts.storage
        ),
        search_knowledge=SearchKnowledge(
            uow_factory=parts.uow,
            search=parts.search,
            session_knowledge=SessionDeliverableKnowledge(
                uow_factory=parts.uow,
                search=parts.search,
                scheduler=parts.ingestion,
                settings=parts.settings,
            ),
            settings=parts.settings,
        ),
        issue_attachment_ticket=IssueAttachmentTicket(
            uow_factory=parts.uow, tickets=attachment_tickets
        ),
        attachment_events=AttachmentEventsUseCase(
            uow_factory=parts.uow,
            tickets=attachment_tickets,
            poll_seconds=settings.attachment_events_poll_seconds,
            max_seconds=settings.attachment_events_max_seconds,
        ),
    )


def _admin_use_cases(
    sessions: async_sessionmaker[AsyncSession],
    *,
    parts: _DossierParts,
    defaults: CatalogDefaults,
    invalidator: CatalogCacheInvalidator | None,
    llm: LlmGateway,
    limiter: LlmRateLimiter,
    clock: SystemClock,
    ids: UuidV7Generator,
    client_layer: SqlAlchemyClientLayerRepository,
) -> AdminUseCases:
    uow = SqlAlchemyLibraryUnitOfWorkFactory(sessions)
    listener = CatalogCacheListener(invalidator)
    slices = DossierSliceBridge(
        add=AddCuratedDocuments(
            uow_factory=parts.uow,
            ids=ids,
            clock=clock,
            scheduler=parts.ingestion,
            settings=parts.settings,
        ),
        forget=ForgetCuratedDocuments(parts.uow),
        status=GetIngestionStatus(parts.uow),
    )
    # The admin reads the engine's own repositories, never its cache: it must see what it
    # has just written.
    view = ExecutableWorkflowBridge(
        workflows=SqlAlchemyWorkflowRepository(sessions, defaults=defaults),
        catalog=SqlAlchemyCatalogRepository(sessions, defaults=defaults),
    )
    participants = SqlAlchemyParticipantReader(sessions, uow.features)
    catalog_cards = SqlAlchemyCatalogCardReader(sessions, uow.features)
    audience = SqlAlchemySquadAudienceRepository(sessions)
    return AdminUseCases(
        list_entities=ListEntitiesUseCase(uow_factory=uow),
        get_entity=GetEntityUseCase(uow_factory=uow, slice_sync=slices),
        save_entity=SaveEntityUseCase(
            uow_factory=uow,
            schema_checker=JsonSchemaChecker(),
            listener=listener,
            slice_sync=slices,
        ),
        archive_entity=ArchiveEntityUseCase(uow_factory=uow, listener=listener),
        restore_entity=RestoreEntityUseCase(uow_factory=uow, listener=listener, slice_sync=slices),
        list_archived=ListArchivedEntitiesUseCase(uow_factory=uow),
        list_readouts=ListReadoutsUseCase(uow_factory=uow),
        dossier_slices=SliceUseCase(uow_factory=uow, listener=listener, slice_sync=slices),
        purge_entity=PurgeEntityUseCase(uow_factory=uow, listener=listener),
        get_usage=GetUsageUseCase(uow_factory=uow),
        get_workflow=GetWorkflowUseCase(uow_factory=uow),
        get_workflow_version=GetWorkflowVersionUseCase(uow_factory=uow, view=view),
        publish_workflow_version=PublishWorkflowVersionUseCase(uow_factory=uow, listener=listener),
        activate_workflow_version=ActivateWorkflowVersionUseCase(
            uow_factory=uow, listener=listener
        ),
        unpublish_workflow=UnpublishWorkflowUseCase(uow_factory=uow, listener=listener),
        list_participants=ListParticipantsUseCase(reader=participants),
        list_participant_groups=ListParticipantGroupsUseCase(reader=participants),
        list_catalog_experts=ListCatalogExpertsUseCase(reader=catalog_cards),
        list_catalog_squads=ListCatalogSquadsUseCase(reader=catalog_cards),
        suggest_cast=SuggestCastUseCase(
            uow_factory=uow, advisor=CastAdvisorBridge(llm=llm, limiter=limiter)
        ),
        get_audience_map=GetAudienceMapUseCase(repository=audience),
        replace_squad_audience=ReplaceSquadAudienceUseCase(repository=audience, listener=listener),
        set_squad_personalizar=SetSquadPersonalizarUseCase(repository=audience, listener=listener),
        client_layer=ClientLayerService(
            repository=client_layer, fetcher=HttpxPageFetcher(), clock=clock, ids=ids
        ),
    )


async def build_container(
    settings: Settings,
    *,
    fetcher: SecretFetcher | None = None,
    owner: str | None = None,
) -> Container:
    """Compose the process. Resolves ``*_SECRET_ARN`` pointers first (FONTE §13).

    ``owner`` overrides the worker identity in ``lease_owner`` (tests run several workers in
    one process); by default it is hostname + PID + a random suffix.
    """
    if fetcher is None and _needs_fetcher(settings):
        fetcher = Boto3SecretFetcher(endpoint_url=settings.aws_endpoint_url)
    if fetcher is not None:
        settings = await resolve_secrets(settings, fetcher)
    resources = _Resources(fetcher=fetcher)

    database_url = _required(settings.database_url, "DATABASE_URL")
    engine = create_engine(
        DatabaseConfig(
            url=database_url.get_secret_value(),
            pool_size=settings.db_pool_size,
            max_overflow=settings.db_max_overflow,
            pool_recycle_seconds=settings.db_pool_recycle_seconds,
            ssl_root_cert=settings.db_ssl_root_cert,
        )
    )
    sessions = create_session_factory(engine)
    clock = SystemClock()
    ids = UuidV7Generator()
    redis, breaker = _redis(settings)
    defaults = CatalogDefaults(
        max_delegations_per_step=settings.default_max_delegations_per_step,
        max_tool_calls=settings.default_max_tool_calls,
    )
    cache = _cache_adapters(
        settings,
        redis,
        breaker,
        workflows=SqlAlchemyWorkflowRepository(sessions, defaults=defaults),
        catalog=SqlAlchemyCatalogRepository(sessions, defaults=defaults),
        session_catalog=SqlAlchemySessionCatalog(sessions),
        session_material=SqlAlchemySessionMaterial(sessions),
    )
    # Client layer: a personalizing squad reads the run customer's guidelines and documents.
    # Outside the plan cache, so a layer edit counts on the next load.
    client_layer = SqlAlchemyClientLayerRepository(sessions)
    cache = replace(
        cache,
        session_catalog=PersonalizedSessionCatalog(
            cache.session_catalog, ClientLayerBridge(client_layer)
        ),
    )
    recorder = _call_recorder(resources, sessions, ids)
    # The system log (CloudWatch) of every call, outermost and always on (spec SL-05).
    llm = SystemLoggingLlmGateway(await _llm(settings, resources, recorder=recorder))
    search = _logged_search(await _search_providers(settings, resources), settings, recorder)
    dossier_parts = _dossier_parts(
        settings, sessions, search, ids, _attachment_summarizer(settings, llm, cache.rate_limiter)
    )

    uow = orchestration_uow_factory(sessions)
    lease = PostgresRunLeaseManager(sessions)
    run_engine = _run_engine(
        settings,
        uow=uow,
        lease=lease,
        cache=cache,
        llm=llm,
        bridge=dossier_parts.bridge,
        clock=clock,
        ids=ids,
        recorder=recorder,
    )
    deliverable = _deliverable_ports(sessions, cache)
    graph_engine = _graph_engine(
        settings,
        uow=uow,
        lease=lease,
        cache=cache,
        deliverable=deliverable,
        llm=llm,
        clock=clock,
        ids=ids,
        recorder=recorder,
        knowledge=dossier_parts.knowledge,
    )
    run_executor = EngineDispatcher(uow_factory=uow, loop=run_engine, graph=graph_engine)
    ingestion = dossier_parts.ingestion
    container = Container(
        settings=settings,
        engine=engine,
        session_factory=sessions,
        redis=redis,
        redis_breaker=breaker,
        orchestration=_orchestration_use_cases(
            settings,
            uow=uow,
            cache=cache,
            bridge=dossier_parts.bridge,
            clock=clock,
            ids=ids,
            sessions=sessions,
            llm=llm,
            deliverables=deliverable.catalog,
            knowledge=dossier_parts.knowledge,
        ),
        dossiers=_dossier_use_cases(
            settings,
            dossier_parts,
            clock=clock,
            ids=ids,
            tickets=cache.attachment_tickets,
        ),
        admin=_admin_use_cases(
            sessions,
            parts=dossier_parts,
            defaults=defaults,
            invalidator=cache.invalidator,
            llm=llm,
            limiter=cache.rate_limiter,
            clock=clock,
            ids=ids,
            client_layer=client_layer,
        ),
        run_engine=run_engine,
        graph_engine=graph_engine,
        run_executor=run_executor,
        worker=_worker(
            settings, lease=lease, engine=run_executor, notifier=cache.notifier, owner=owner
        ),
        ingestion=ingestion,
        resume_ingestions=(
            ResumePendingIngestions(dossier_parts.uow, ingestion)
            if settings.app_mode in {AppMode.API, AppMode.ALL}
            else None
        ),
        session_catalog=cache.session_catalog,
        session_material=cache.session_material,
        deliverable=deliverable,
        secrets=tuple(resources.secrets),
        closers=tuple(resources.closers),
    )
    try:
        arn = settings.web_search_database_secret_arn
        queue_url = settings.web_search_entry_queue_url
        if arn and queue_url:
            if fetcher is None:
                raise RuntimeError("Web Search requires a secret fetcher")
            payload = json.loads(await fetcher.fetch(arn))
            pool = await asyncpg.create_pool(
                dsn=payload["dsn"],
                min_size=settings.db_pool_size,
                max_size=settings.db_pool_size + settings.db_max_overflow,
            )
            container.closers += (pool.close,)
            client = cast(
                SqsClient,
                boto3.client(
                    "sqs", region_name=region_from_arn(arn), endpoint_url=settings.aws_endpoint_url
                ),
            )
            dispatcher = SqsDispatcher(client, queue_url)
            container.closers += (dispatcher.aclose,)
            container.web_search = WebSearchService(PostgresRepository(pool), dispatcher)
    except BaseException:
        await container.aclose()
        raise
    return container


def _rotating_key(
    name: str,
    settings: Settings,
    *,
    fetcher: SecretFetcher | None,
    read_key: Callable[[Settings, SecretFetcher], Awaitable[SecretStr | None]],
    static: SecretStr | None,
    arn: str | None,
) -> RotatingSecret:
    """A key read from its ARN (and re-read periodically) or the static value from env."""

    async def fetch() -> SecretStr | None:
        if not arn:
            return static
        if fetcher is None:
            raise RuntimeError(f"no secret fetcher configured to read the {name} key")
        return await read_key(settings, fetcher)

    return RotatingSecret(
        name, fetch, refresh_seconds=settings.secret_refresh_seconds, rotates=bool(arn)
    )
