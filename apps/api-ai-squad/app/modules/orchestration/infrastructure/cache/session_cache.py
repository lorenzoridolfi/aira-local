"""Read-through Redis cache of the session catalog and material (design §5).

Same generation as :class:`RedisCatalogCache` (``CatalogReadThrough``): publishing a squad,
agent, method or dossier through the admin bumps it (``CatalogCacheListener``) and drops these
entries too. Entries are per tenant (visibility, D-4). Misses (``None``) are not cached.
Degraded, every read goes straight to Postgres.

A read for a run (``run_id``, the pin of D-1) is keyed by the run too: the pinned plan and
bodies are that run's, and must never be served to another run or to a run-less read.
"""

from app.modules.orchestration.application.ports.outbound.session_catalog import (
    SessionCatalog,
    SessionMaterial,
)
from app.modules.orchestration.domain.session_plan import SessionPlan
from app.shared.domain.ids import EntityId

from .catalog_cache import CatalogReadThrough
from .session_codec import SESSION_CODEC_VERSION, decode_plan, encode_plan


def _run(run_id: EntityId | None) -> str:
    return "" if run_id is None else str(run_id)


def _text(value: object) -> str:
    if not isinstance(value, str):
        raise TypeError("cached material must be a string")
    return value


class RedisSessionCatalogCache:
    """``SessionCatalog`` decorator."""

    def __init__(self, *, inner: SessionCatalog, read_through: CatalogReadThrough) -> None:
        self._inner = inner
        self._read_through = read_through

    async def load_plan(
        self, workflow_id: int, *, tenant_id: str, run_id: EntityId | None = None
    ) -> SessionPlan | None:
        return await self._read_through.cached(
            (SESSION_CODEC_VERSION, "session-plan", tenant_id, str(workflow_id), _run(run_id)),
            lambda: self._inner.load_plan(workflow_id, tenant_id=tenant_id, run_id=run_id),
            encode=lambda plan: encode_plan(plan) if plan is not None else None,
            decode=decode_plan,
        )


class RedisSessionMaterialCache:
    """``SessionMaterial`` decorator."""

    def __init__(self, *, inner: SessionMaterial, read_through: CatalogReadThrough) -> None:
        self._inner = inner
        self._read_through = read_through

    async def open_slice(
        self, ref: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        return await self._read_through.cached(
            (SESSION_CODEC_VERSION, "session-slice", tenant_id, ref, _run(run_id)),
            lambda: self._inner.open_slice(ref, tenant_id=tenant_id, run_id=run_id),
            encode=lambda body: body,
            decode=_text,
        )

    async def open_method(
        self, slug: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        return await self._read_through.cached(
            (SESSION_CODEC_VERSION, "session-method", tenant_id, slug, _run(run_id)),
            lambda: self._inner.open_method(slug, tenant_id=tenant_id, run_id=run_id),
            encode=lambda body: body,
            decode=_text,
        )
