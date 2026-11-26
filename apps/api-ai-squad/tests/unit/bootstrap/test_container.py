"""Composition root (T28): the container builds in every APP_MODE, with and without Redis,
and starts/stops without leaving tasks behind. No database or Redis is reachable here: the
engine and the Redis client connect lazily, so building never touches the network.
"""

import asyncio
from typing import Any

import pytest
from pydantic import SecretStr

from app.bootstrap.admin_bridge import CatalogCacheListener
from app.bootstrap.container import (
    Container,
    RedisHealth,
    build_container,
    new_worker_owner,
)
from app.bootstrap.search_call_log import CallLoggingEmbeddingGateway, CallLoggingReranker
from app.bootstrap.settings import AppMode, Settings
from app.modules.dossiers.application.use_cases.attachments import StreamAttachment
from app.modules.orchestration.application.engine.dispatcher import EngineDispatcher
from app.modules.orchestration.domain.run import RunEngineKind
from app.modules.orchestration.infrastructure.cache.catalog_cache import RedisCatalogCache
from app.modules.orchestration.infrastructure.cache.degraded import (
    DisabledIdempotencyStore,
    PollingWorkNotifier,
)
from app.modules.orchestration.infrastructure.cache.deliverable_cache import (
    RedisDeliverableCatalogCache,
    RedisSourceCatalogCache,
)
from app.modules.orchestration.infrastructure.cache.work_notifier import RedisWorkNotifier
from app.modules.orchestration.infrastructure.llm.azure_openai import AzureOpenAiLlmGateway
from app.modules.orchestration.infrastructure.llm.call_logging import (
    CallLoggingLlmGateway,
    ScheduledCallRecorder,
)
from app.modules.orchestration.infrastructure.llm.litellm import LiteLlmGateway
from app.modules.orchestration.infrastructure.llm.system_logging import SystemLoggingLlmGateway
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.modules.orchestration.infrastructure.persistence.llm_call_log import SqlLlmCallLog
from app.modules.orchestration.infrastructure.render.jinja_renderer import JinjaTemplateRenderer

UNREACHABLE_DB = "postgresql+asyncpg://user:pw@127.0.0.1:1/app"
UNREACHABLE_REDIS = "redis://127.0.0.1:1/0"
AZURE_ARN = "arn:aws:secretsmanager:us-east-1:123456789012:secret:dev/azure-AbCdEf"


def settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "env": "local",
        "auth_enabled": False,
        "database_url": UNREACHABLE_DB,
        "llm_provider": "fake",
        "search_provider": "fake",
        "embedding_dimensions": 8,
        "worker_poll_interval_seconds": 0.05,
        "recovery_interval_seconds": 0.05,
        "shutdown_grace_seconds": 0.5,
        "redis_timeout_seconds": 0.2,
    }
    base.update(overrides)
    return Settings.model_validate(base)


class FakeFetcher:
    def __init__(self, values: dict[str, str]) -> None:
        self.values = values
        self.calls: list[str] = []

    async def fetch(self, arn: str) -> str:
        self.calls.append(arn)
        return self.values[arn]


@pytest.mark.parametrize(
    ("mode", "has_worker", "resumes"),
    [(AppMode.API, False, True), (AppMode.WORKER, True, False), (AppMode.ALL, True, True)],
)
async def test_builds_in_every_mode(mode: AppMode, has_worker: bool, resumes: bool) -> None:
    container = await build_container(settings(app_mode=mode.value))
    try:
        assert (container.worker is not None) is has_worker
        # Every process ingests what it creates (the worker, the deliverables, RAG-04); only
        # the API resumes what a restart left PENDING.
        assert container.ingestion is not None
        assert (container.resume_ingestions is not None) is resumes
        assert container.redis is None
        assert await container.check_redis() is RedisHealth.DISABLED
        start_run = container.orchestration.start_run
        assert isinstance(start_run._notifier, PollingWorkNotifier)
        assert isinstance(start_run._idempotency, DisabledIdempotencyStore)
    finally:
        await container.aclose()


async def test_the_scheduler_dispatches_to_the_loop_and_graph_engines() -> None:
    """T11/LG-01: the worker runs the ``EngineDispatcher``; the graph engine gets the
    session settings (design §8)."""
    container = await build_container(
        settings(
            app_mode="worker",
            session_lens_concurrency=2,
            session_spawn_tools="off",
            spawn_word_cap=250,
            session_tool_rounds=3,
            session_convene_max_attempts=2,
        )
    )
    try:
        dispatcher = container.run_executor
        assert isinstance(dispatcher, EngineDispatcher)
        assert container.worker is not None
        assert container.worker._scheduler._engine is dispatcher
        executors = dispatcher._executors
        assert executors[RunEngineKind.LOOP] is container.run_engine
        assert executors[RunEngineKind.GRAPH] is container.graph_engine
        graph = container.graph_engine
        assert graph._settings.lens_concurrency == 2
        service: Any = graph._api
        assert service._settings.spawn_tools is False
        assert service._settings.tool_rounds == 3
        assert service._prompts.config.spawn_word_cap == 250
        # Phase convocation on by default (Q3), with the configured attempts.
        assert service._settings.convene is True
        assert service._settings.convene_max_attempts == 2
        assert service._convene_prompts is not None
        # The gate question on by default, with its prompt builder.
        assert service._settings.gate_question is True
        assert service._gate_prompts is not None
    finally:
        await container.aclose()


async def test_with_redis_the_redis_adapters_are_wired_and_an_outage_reads_degraded() -> None:
    container = await build_container(
        settings(redis_url=UNREACHABLE_REDIS, redis_tls=False, redis_cluster_mode=False)
    )
    try:
        assert isinstance(container.orchestration.start_run._notifier, RedisWorkNotifier)
        assert isinstance(container.orchestration.start_run._workflows, RedisCatalogCache)
        listener = container.admin.save_entity._listener
        assert isinstance(listener, CatalogCacheListener)
        assert isinstance(listener._invalidator, RedisCatalogCache)
        assert await container.check_redis() is RedisHealth.DEGRADED
    finally:
        await container.aclose()


async def test_database_check_reports_an_unreachable_database() -> None:
    container = await build_container(settings(app_mode="api"))
    try:
        assert await container.check_database() is False
    finally:
        await container.aclose()


async def test_start_and_close_leave_no_task_behind() -> None:
    before = asyncio.all_tasks()
    container = await build_container(settings(app_mode="all"))
    await container.start()
    await asyncio.sleep(0.2)  # worker loop, recovery and claim attempts against a dead DB
    assert container.worker is not None and container.worker.is_running

    await asyncio.wait_for(container.aclose(), 5)

    leftover = {t for t in asyncio.all_tasks() - before if not t.done()}
    assert leftover == set()


async def test_azure_key_comes_from_its_secret_and_is_refreshed() -> None:
    fetcher = FakeFetcher({AZURE_ARN: '{"api_key": "k1"}'})
    container = await build_container(
        settings(
            env="dev",
            auth_enabled=True,
            jwt_issuer="aira-auth",
            jwt_audience="aira",
            jwt_public_key="pem",
            llm_provider="azure_openai",
            azure_openai_endpoint="https://example.openai.azure.com",
            azure_openai_api_version="2026-01-01",
            azure_openai_orchestrator_deployment="orch",
            azure_openai_participant_deployment="part",
            azure_openai_secret_arn=AZURE_ARN,
            api_app_internal_url="http://api-app:3001",
            llm_model="gpt-5.4",
            app_mode="api",
        ),
        fetcher=fetcher,
    )
    try:
        (secret,) = container.secrets
        assert secret.rotates
        assert await secret.aget() == "k1"
        fetcher.values[AZURE_ARN] = '{"api_key": "k2"}'
        await secret.load()
        assert secret.current() == "k2"
        logged = _engine_llm(container)
        assert isinstance(logged, CallLoggingLlmGateway)
        reporting = logged._inner
        # Every Azure call reports its usage to the api-app's ledger (LU-01).
        assert isinstance(reporting, UsageReportingLlmGateway)
        llm = reporting._inner
        assert isinstance(llm, AzureOpenAiLlmGateway)
        assert llm._config.named_model_deployment == "gpt-5.4"
    finally:
        await container.aclose()


async def test_static_cohere_key_and_http_client_are_closed() -> None:
    container = await build_container(
        settings(
            search_provider="cohere",
            cohere_api_key=SecretStr("ck"),
            cohere_embed_model="embed-v4.0",
            cohere_rerank_model="rerank-v3.5",
            app_mode="api",
        )
    )
    (secret,) = container.secrets
    assert not secret.rotates
    assert secret.current() == "ck"
    # The call log's drain (CLS-01) + the Cohere HTTP client.
    assert len(container.closers) == 2
    await container.aclose()


def test_worker_owner_is_unique_per_instance() -> None:
    first, second = new_worker_owner(), new_worker_owner()
    assert first != second
    assert first.count(":") == 2


@pytest.mark.parametrize(("redis_url", "cached"), [(None, False), (UNREACHABLE_REDIS, True)])
async def test_deliverable_ports_are_wired(redis_url: str | None, cached: bool) -> None:
    """DLV-02: SQL catalog and sources behind the catalog cache (when Redis is configured)
    and the Jinja renderer."""
    container = await build_container(settings(app_mode="api", redis_url=redis_url))
    try:
        ports = container.deliverable
        assert isinstance(ports.catalog, RedisDeliverableCatalogCache) is cached
        assert isinstance(ports.sources, RedisSourceCatalogCache) is cached
        assert isinstance(ports.renderer, JinjaTemplateRenderer)
    finally:
        await container.aclose()


def _engine_llm(container: Container) -> Any:
    """The gateway under the system log, which wraps every provider (SL-05)."""
    llm = container.run_engine._orchestrator._llm
    assert isinstance(llm, SystemLoggingLlmGateway)
    return llm._inner


def _azure_settings(**overrides: object) -> Settings:
    return settings(
        llm_provider="azure_openai",
        azure_openai_endpoint="https://example.openai.azure.com",
        azure_openai_api_version="2026-01-01",
        azure_openai_orchestrator_deployment="orch",
        azure_openai_participant_deployment="part",
        azure_openai_api_key=SecretStr("k"),
        api_app_internal_url="http://api-app:3001",
        app_mode="api",
        **overrides,
    )


def _litellm_settings(**overrides: object) -> Settings:
    return settings(
        llm_provider="litellm",
        litellm_base_url="https://gateway.example/v1",
        litellm_api_key=SecretStr("lk"),
        litellm_orchestrator_model="aira-gpt-5.4",
        litellm_participant_model="aira-gpt-5.4",
        api_app_internal_url="http://api-app:3001",
        app_mode="api",
        **overrides,
    )


async def test_azure_call_log_wraps_the_usage_reporting_gateway() -> None:
    """CLS-01: every Azure call is logged around the ledger decorator, with no flag."""
    container = await build_container(_azure_settings())
    try:
        llm = _engine_llm(container)
        assert isinstance(llm, CallLoggingLlmGateway)
        assert isinstance(llm._recorder._log, SqlLlmCallLog)
        assert llm._recorder.drain in container.closers
        llm = llm._inner
        assert isinstance(llm, UsageReportingLlmGateway)
        assert isinstance(llm._inner, AzureOpenAiLlmGateway)
    finally:
        await container.aclose()


async def test_litellm_call_log_wraps_the_usage_reporting_gateway() -> None:
    """LU-11 + CLS-01: LiteLLM is call-logged and reports to the ledger like Azure, as
    ``provider="litellm"``."""
    container = await build_container(_litellm_settings())
    try:
        llm = _engine_llm(container)
        assert isinstance(llm, CallLoggingLlmGateway)
        llm = llm._inner
        assert isinstance(llm, UsageReportingLlmGateway)
        assert llm._provider == "litellm"
        assert isinstance(llm._inner, LiteLlmGateway)
    finally:
        await container.aclose()


@pytest.mark.parametrize(("url", "reported"), [(None, False), ("http://api-app:3001", True)])
async def test_fake_reports_only_when_the_ledger_url_is_set(
    url: str | None, reported: bool
) -> None:
    """LU-11: ``fake`` is the only provider that may run without the ledger."""
    container = await build_container(settings(app_mode="api", api_app_internal_url=url))
    try:
        logged = _engine_llm(container)
        assert isinstance(logged, CallLoggingLlmGateway)
        llm = logged._inner
        assert isinstance(llm, UsageReportingLlmGateway) is reported
        if isinstance(llm, UsageReportingLlmGateway):
            assert llm._provider == "fake"
    finally:
        await container.aclose()


async def test_one_recorder_logs_the_llm_the_tools_and_the_search() -> None:
    """CLT-05/06: the LLM gateway, the tool runs of both engines and the embedding/rerank
    providers write through the SAME recorder, drained at shutdown."""
    container = await build_container(settings(app_mode="api"))
    try:
        llm = _engine_llm(container)
        assert isinstance(llm, CallLoggingLlmGateway)
        recorder = llm._recorder
        assert isinstance(recorder, ScheduledCallRecorder)
        assert container.closers.count(recorder.drain) == 1
        assert container.run_engine._participant._call_recorder is recorder
        phases: Any = container.graph_engine._api
        assert phases._call_recorder is recorder
        search = container.dossiers.search_knowledge._search
        assert isinstance(search._embeddings, CallLoggingEmbeddingGateway)
        assert isinstance(search._reranker, CallLoggingReranker)
        assert search._embeddings._recorder is recorder
        assert search._reranker._recorder is recorder
    finally:
        await container.aclose()


async def test_the_call_log_ignores_a_leftover_flag_off() -> None:
    """CLS-01: a ``LLM_CALL_LOG_ENABLED=false`` still in the environment changes nothing."""
    container = await build_container(settings(app_mode="api", llm_call_log_enabled=False))
    try:
        assert isinstance(_engine_llm(container), CallLoggingLlmGateway)
    finally:
        await container.aclose()


async def test_the_attachment_upload_streams_with_the_settings_limits() -> None:
    """Design §3.1/§3.2: the route's use case is the stream one, with both limits wired."""
    container = await build_container(
        settings(app_mode="api", attachment_max_bytes=7_000_000, attachment_part_bytes=6_000_000)
    )
    try:
        upload = container.dossiers.stream_attachment
        assert isinstance(upload, StreamAttachment)
        assert upload._settings.attachment_max_bytes == 7_000_000
        assert upload._settings.attachment_part_bytes == 6_000_000
    finally:
        await container.aclose()
