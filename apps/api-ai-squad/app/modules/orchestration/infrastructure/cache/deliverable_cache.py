"""Read-through Redis cache of the deliverable catalog and the source collection (DLV-02).

Same generation as :class:`RedisCatalogCache` (``CatalogReadThrough``), like the session
catalog: publishing a squad, agent, method or dossier through the admin bumps it and drops
these entries too. Entries are per tenant (visibility, D-4). Misses (``None``) are not cached;
an empty source collection is. Degraded, every read goes straight to Postgres.

Visual artifacts have no admin write path, so a template changed directly in ``ai_crew`` is
seen after the next generation bump or the catalog TTL.
"""

from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
    SourceCatalog,
)
from app.modules.orchestration.domain.readout_bundle import AcervoSlice, ReadoutBundle

from .catalog_cache import CatalogReadThrough
from .deliverable_codec import (
    DELIVERABLE_CODEC_VERSION,
    decode_acervo,
    decode_bundle,
    encode_acervo,
    encode_bundle,
)


class RedisDeliverableCatalogCache:
    """``DeliverableCatalog`` decorator."""

    def __init__(self, *, inner: DeliverableCatalog, read_through: CatalogReadThrough) -> None:
        self._inner = inner
        self._read_through = read_through

    async def load(self, workflow_id: int, *, tenant_id: str) -> ReadoutBundle | None:
        return await self._read_through.cached(
            (DELIVERABLE_CODEC_VERSION, "readout-bundle", tenant_id, str(workflow_id)),
            lambda: self._inner.load(workflow_id, tenant_id=tenant_id),
            encode=lambda bundle: encode_bundle(bundle) if bundle is not None else None,
            decode=decode_bundle,
        )


class RedisSourceCatalogCache:
    """``SourceCatalog`` decorator."""

    def __init__(self, *, inner: SourceCatalog, read_through: CatalogReadThrough) -> None:
        self._inner = inner
        self._read_through = read_through

    async def acervo(self, *, tenant_id: str) -> tuple[AcervoSlice, ...]:
        return await self._read_through.cached(
            (DELIVERABLE_CODEC_VERSION, "source-acervo", tenant_id),
            lambda: self._inner.acervo(tenant_id=tenant_id),
            encode=encode_acervo,
            decode=decode_acervo,
        )
