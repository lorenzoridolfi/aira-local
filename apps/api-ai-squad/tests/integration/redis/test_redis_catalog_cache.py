"""Catalog read-through cache and its JSON codec."""

import dataclasses
from datetime import UTC, datetime

import pytest

from app.modules.orchestration.application.ports.outbound.catalog import (
    CatalogRepository,
    WorkflowRepository,
    WorkflowVersionInfo,
)
from app.modules.orchestration.domain.catalog import Method, Participant
from app.modules.orchestration.domain.workflow import (
    HumanReview,
    MethodRef,
    Workflow,
    WorkflowStep,
)
from app.modules.orchestration.infrastructure.cache import catalog_codec as codec
from app.modules.orchestration.infrastructure.cache.catalog_cache import RedisCatalogCache
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder
from tests.fakes.catalog import InMemoryCatalogRepository, InMemoryWorkflowRepository

from .conftest import RecordingClient, make_breaker

TENANT = "tenant-a"


def method(key: str) -> Method:
    return Method(
        id=10,
        key=key,
        name=key.title(),
        description="Analisa o mercado",
        instructions="Faça a análise.",
        output_schema={
            "type": "object",
            "properties": {"text": {"type": "string"}},
            "required": ["text"],
            "additionalProperties": False,
        },
        uses_dossier=True,
    )


PARTICIPANT = Participant(
    id=7,
    key="analyst",
    version=2,
    name="Analista",
    description="Especialista em mercado",
    system_prompt="Você é analista.",
    max_tool_calls=3,
    methods=(method("market-scan"), method("swot")),
)

WORKFLOW = Workflow(
    id=42,
    key="opportunity-committee",
    version=3,
    name="Comitê de oportunidade",
    is_active=True,
    steps=(
        WorkflowStep(
            ordinal=1,
            key="framing",
            goal="Enquadrar",
            allowed_methods=frozenset(),
            completion_criteria="",
            max_delegations=5,
        ),
        WorkflowStep(
            ordinal=2,
            key="analysis",
            goal="Analisar",
            allowed_methods=frozenset(
                {MethodRef("analyst", "market-scan"), MethodRef("analyst", "swot")}
            ),
            completion_criteria="Relatório pronto",
            max_delegations=3,
            name="Análise",
            role_guidance={"orchestrator": "Comece pelo mercado", "analyst": "Use o dossiê"},
            human_review=HumanReview.MANUAL,
        ),
    ),
)

VERSION_INFO = WorkflowVersionInfo(
    workflow_id=42,
    key="opportunity-committee",
    version=3,
    name="Comitê de oportunidade",
    status="published",
    is_active=True,
    created_at=datetime(2026, 9, 1, tzinfo=UTC),
    published_at=datetime(2026, 9, 2, tzinfo=UTC),
)


class CountingWorkflows(InMemoryWorkflowRepository):
    def __init__(self) -> None:
        super().__init__()
        self.loads = 0

    async def get_active(self, key: str, *, tenant_id: str) -> Workflow | None:
        self.loads += 1
        return await super().get_active(key, tenant_id=tenant_id)


class CountingCatalog(InMemoryCatalogRepository):
    def __init__(self) -> None:
        super().__init__()
        self.loads = 0

    async def get_participant(self, key: str, *, tenant_id: str) -> Participant | None:
        self.loads += 1
        return await super().get_participant(key, tenant_id=tenant_id)


def build_cache(
    client: RedisCommands | RecordingClient,
    keys: KeyBuilder,
    breaker: CircuitBreaker,
    workflows: WorkflowRepository,
    catalog: CatalogRepository,
) -> RedisCatalogCache:
    return RedisCatalogCache(
        workflows=workflows,
        catalog=catalog,
        client=client,
        keys=keys,
        breaker=breaker,
    )


# ── codec ─────────────────────────────────────────────────────────────────


def test_codec_round_trips_every_type() -> None:
    assert codec.decode_workflow(codec.encode_workflow(WORKFLOW)) == WORKFLOW
    assert codec.decode_participant(codec.encode_participant(PARTICIPANT)) == PARTICIPANT
    assert codec.decode_version_info(codec.encode_version_info(VERSION_INFO)) == VERSION_INFO


@pytest.mark.parametrize(
    ("cls", "encoded_fields"),
    [
        (Workflow, set(codec.encode_workflow(WORKFLOW))),
        (WorkflowStep, set(codec.encode_workflow(WORKFLOW)["steps"][0])),
        (Participant, set(codec.encode_participant(PARTICIPANT))),
        (Method, set(codec.encode_participant(PARTICIPANT)["methods"][0])),
        (WorkflowVersionInfo, set(codec.encode_version_info(VERSION_INFO))),
    ],
)
def test_codec_covers_every_domain_field(cls: type, encoded_fields: set[str]) -> None:
    """A field added to the domain must be added to the codec (and CODEC_VERSION bumped)."""
    assert {f.name for f in dataclasses.fields(cls)} == encoded_fields


# ── cache ─────────────────────────────────────────────────────────────────


async def test_second_read_is_served_from_redis(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    workflows.add(WORKFLOW)
    catalog.add(PARTICIPANT)
    cache = build_cache(client, keys, breaker, workflows, catalog)

    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == WORKFLOW
    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == WORKFLOW
    assert await cache.get_participant("analyst", tenant_id=TENANT) == PARTICIPANT
    assert await cache.get_participant("analyst", tenant_id=TENANT) == PARTICIPANT

    assert workflows.loads == 1
    assert catalog.loads == 1


async def test_entries_are_per_tenant(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    catalog.add(PARTICIPANT)
    own = dataclasses.replace(PARTICIPANT, id=99, name="Analista do cliente")
    catalog.add(own, tenant_id="tenant-b")
    cache = build_cache(client, keys, breaker, workflows, catalog)

    assert await cache.get_participant("analyst", tenant_id=TENANT) == PARTICIPANT
    assert await cache.get_participant("analyst", tenant_id="tenant-b") == own


async def test_misses_are_not_cached(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    cache = build_cache(client, keys, breaker, workflows, catalog)

    assert await cache.get_active("missing", tenant_id=TENANT) is None
    workflows.add(WORKFLOW)
    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == WORKFLOW


async def test_invalidation_makes_the_next_read_hit_postgres(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    workflows.add(WORKFLOW)
    cache = build_cache(client, keys, breaker, workflows, catalog)
    await cache.get_active(WORKFLOW.key, tenant_id=TENANT)

    newer = dataclasses.replace(WORKFLOW, id=43, version=4)
    workflows.entries.clear()
    workflows.add(newer)
    await cache.invalidate_workflow(WORKFLOW.key)

    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == newer
    assert workflows.loads == 2


async def test_lists_and_versions_are_cached(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    workflows.add(WORKFLOW, created_at=datetime(2026, 9, 1, tzinfo=UTC))
    catalog.add(PARTICIPANT)
    cache = build_cache(client, keys, breaker, workflows, catalog)

    first = await cache.list_versions(WORKFLOW.key, tenant_id=TENANT)
    assert await cache.list_versions(WORKFLOW.key, tenant_id=TENANT) == first
    assert await cache.list_participants(tenant_id=TENANT) == [PARTICIPANT]
    assert await cache.list_participants(tenant_id=TENANT) == [PARTICIPANT]
    assert await cache.get_by_id(WORKFLOW.id, tenant_id=TENANT) == WORKFLOW


async def test_without_redis_reads_go_to_postgres(
    dead_client: RedisCommands, keys: KeyBuilder
) -> None:
    workflows, catalog = CountingWorkflows(), CountingCatalog()
    workflows.add(WORKFLOW)
    cache = build_cache(dead_client, keys, make_breaker(), workflows, catalog)

    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == WORKFLOW
    assert await cache.get_active(WORKFLOW.key, tenant_id=TENANT) == WORKFLOW
    assert workflows.loads == 2
    await cache.invalidate_workflow(WORKFLOW.key)  # never raises
