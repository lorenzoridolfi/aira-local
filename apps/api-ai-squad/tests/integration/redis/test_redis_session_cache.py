"""Read-through cache of the session catalog and material (design §5)."""

from app.modules.orchestration.domain.session_plan import PhaseSpec, SessionPlan
from app.modules.orchestration.infrastructure.cache.catalog_cache import RedisCatalogCache
from app.modules.orchestration.infrastructure.cache.session_cache import (
    RedisSessionCatalogCache,
    RedisSessionMaterialCache,
)
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder
from tests.fakes.catalog import InMemoryCatalogRepository, InMemoryWorkflowRepository
from tests.fakes.session_catalog import InMemorySessionCatalog, InMemorySessionMaterial

from .conftest import RecordingClient, make_breaker

TENANT = "tenant-a"
PLAN = SessionPlan(
    squad_name="Comitê",
    orchestrator_title="Presidente",
    language="pt-BR",
    phases=(PhaseSpec(key="enquadrar", name="Enquadrar", ordinal=0, primitive="frame-challenge"),),
)


def _caches(
    client: RedisCommands | RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> tuple[
    RedisCatalogCache,
    InMemorySessionCatalog,
    InMemorySessionMaterial,
    RedisSessionCatalogCache,
    RedisSessionMaterialCache,
]:
    catalog_cache = RedisCatalogCache(
        workflows=InMemoryWorkflowRepository(),
        catalog=InMemoryCatalogRepository(),
        client=client,
        keys=keys,
        breaker=breaker,
    )
    plans, material = InMemorySessionCatalog(), InMemorySessionMaterial()
    plans.add(42, PLAN)
    material.add_slice("setor", "a.md", "# A")
    material.add_method("swot", "# SWOT")
    return (
        catalog_cache,
        plans,
        material,
        RedisSessionCatalogCache(inner=plans, read_through=catalog_cache.read_through),
        RedisSessionMaterialCache(inner=material, read_through=catalog_cache.read_through),
    )


async def test_second_read_is_served_from_redis(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    _, plans, material, cached_plans, cached_material = _caches(client, keys, breaker)

    for _ in range(2):
        assert await cached_plans.load_plan(42, tenant_id=TENANT) == PLAN
        assert await cached_material.open_slice("setor/a.md", tenant_id=TENANT) == "# A"
        assert await cached_material.open_method("swot", tenant_id=TENANT) == "# SWOT"

    assert plans.loads == [42]
    assert material.opened == ["setor/a.md", "swot"]


async def test_misses_are_not_cached(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    _, plans, material, cached_plans, cached_material = _caches(client, keys, breaker)

    for _ in range(2):
        assert await cached_plans.load_plan(7, tenant_id=TENANT) is None
        assert await cached_material.open_method("nada", tenant_id=TENANT) is None

    assert plans.loads == [7, 7]
    assert material.opened == ["nada", "nada"]


async def test_catalog_invalidation_drops_session_entries(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    catalog_cache, plans, material, cached_plans, cached_material = _caches(client, keys, breaker)
    await cached_plans.load_plan(42, tenant_id=TENANT)
    await cached_material.open_method("swot", tenant_id=TENANT)

    # What ``CatalogCacheListener`` calls when the admin publishes a squad or an agent.
    await catalog_cache.invalidate_workflow("opportunity-committee")
    material.add_method("swot", "# SWOT v2")
    await catalog_cache.invalidate_participant("swot")

    assert await cached_plans.load_plan(42, tenant_id=TENANT) == PLAN
    assert await cached_material.open_method("swot", tenant_id=TENANT) == "# SWOT v2"
    assert plans.loads == [42, 42]


async def test_degraded_redis_reads_straight_from_the_source(
    dead_client: RedisCommands, keys: KeyBuilder
) -> None:
    _, plans, _material, cached_plans, cached_material = _caches(
        dead_client, keys, make_breaker(threshold=1)
    )

    assert await cached_plans.load_plan(42, tenant_id=TENANT) == PLAN
    assert await cached_material.open_slice("setor/a.md", tenant_id=TENANT) == "# A"
    assert plans.loads == [42]
