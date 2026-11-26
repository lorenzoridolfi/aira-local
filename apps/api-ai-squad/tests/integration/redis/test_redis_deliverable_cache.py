"""Read-through cache of the deliverable catalog and the source collection (DLV-02)."""

from app.modules.orchestration.domain.readout_bundle import AcervoSlice, GateConfig
from app.modules.orchestration.infrastructure.cache.catalog_cache import RedisCatalogCache
from app.modules.orchestration.infrastructure.cache.deliverable_cache import (
    RedisDeliverableCatalogCache,
    RedisSourceCatalogCache,
)
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder
from tests.fakes.catalog import InMemoryCatalogRepository, InMemoryWorkflowRepository
from tests.fakes.deliverable_catalog import InMemoryDeliverableCatalog, InMemorySourceCatalog

from .conftest import RecordingClient, make_breaker

TENANT = "tenant-a"
READOUT = "library/visual-artifacts/readout-x.html"


def _caches(
    client: RedisCommands | RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> tuple[
    RedisCatalogCache,
    InMemoryDeliverableCatalog,
    InMemorySourceCatalog,
    RedisDeliverableCatalogCache,
    RedisSourceCatalogCache,
]:
    catalog_cache = RedisCatalogCache(
        workflows=InMemoryWorkflowRepository(),
        catalog=InMemoryCatalogRepository(),
        client=client,
        keys=keys,
        breaker=breaker,
    )
    bundles, sources = InMemoryDeliverableCatalog(), InMemorySourceCatalog()
    bundles.add_artifact(READOUT, "R", category="readout", context_schema='{"titulo": "T"}')
    bundles.add_artifact("library/visual-artifacts/_readout.html", "M", category="partial")
    bundles.add_method("rubrica", "| Clareza | alta |")
    bundles.add_squad(
        42,
        readout_path=READOUT,
        recipe="opportunity-committee",
        gate=GateConfig(enabled=True, judge_model="gpt-5"),
        rubric_method="rubrica",
    )
    sources.add_slice("setor", "a.md", "# A")
    return (
        catalog_cache,
        bundles,
        sources,
        RedisDeliverableCatalogCache(inner=bundles, read_through=catalog_cache.read_through),
        RedisSourceCatalogCache(inner=sources, read_through=catalog_cache.read_through),
    )


async def test_second_read_is_served_from_redis(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    _, bundles, sources, cached_bundles, cached_sources = _caches(client, keys, breaker)
    expected = await bundles.load(42, tenant_id=TENANT)
    bundles.loads.clear()

    for _ in range(2):
        assert await cached_bundles.load(42, tenant_id=TENANT) == expected
        assert await cached_sources.acervo(tenant_id=TENANT) == (
            AcervoSlice("setor", "a.md", "# A"),
        )

    assert bundles.loads == [42]
    assert sources.reads == [TENANT]


async def test_misses_are_not_cached_but_empty_collections_are(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    _, bundles, sources, cached_bundles, cached_sources = _caches(client, keys, breaker)
    sources.slices.clear()

    for _ in range(2):
        assert await cached_bundles.load(7, tenant_id=TENANT) is None
        assert await cached_sources.acervo(tenant_id=TENANT) == ()

    assert bundles.loads == [7, 7]
    assert sources.reads == [TENANT]


async def test_catalog_invalidation_drops_deliverable_entries(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    catalog_cache, bundles, sources, cached_bundles, cached_sources = _caches(client, keys, breaker)
    await cached_bundles.load(42, tenant_id=TENANT)
    await cached_sources.acervo(tenant_id=TENANT)

    # What ``CatalogCacheListener`` calls when the admin publishes a squad or a dossier.
    bundles.add_squad(42, readout_path=READOUT, recipe="outra")
    sources.add_slice("setor", "b.md", "# B")
    await catalog_cache.invalidate_workflow("opportunity-committee")

    bundle = await cached_bundles.load(42, tenant_id=TENANT)
    assert bundle is not None
    assert bundle.recipe == "outra"
    assert len(await cached_sources.acervo(tenant_id=TENANT)) == 2


async def test_degraded_redis_reads_straight_from_the_source(
    dead_client: RedisCommands, keys: KeyBuilder
) -> None:
    _, bundles, _sources, cached_bundles, cached_sources = _caches(
        dead_client, keys, make_breaker(threshold=1)
    )

    assert await cached_bundles.load(42, tenant_id=TENANT) is not None
    assert len(await cached_sources.acervo(tenant_id=TENANT)) == 1
    assert bundles.loads == [42]
