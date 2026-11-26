"""Read-through cache of the catalog in Redis (FONTE §9): JSON strings with a 10-minute TTL.

``RedisCatalogCache`` decorates a ``WorkflowRepository`` and a ``CatalogRepository`` and
implements both ports. Entries are per tenant (decision D-4: what is visible depends on the
tenant). Misses (``None``) are not cached.

Invalidation: every cache key embeds a *generation* counter; publishing a new version bumps it
(:meth:`invalidate_workflow` / :meth:`invalidate_participant`), which makes every older entry
unreachable at once — workflows embed the participants' methods, so a per-key invalidation
would miss dependent entries. Writes made outside this service (v3, the corpus ingestor) are
only seen when the TTL expires.

Degraded, every read goes straight to Postgres.

:class:`CatalogReadThrough` is the read-through itself, shared with the session catalog cache
(``session_cache.py``) so both sit behind the same generation and are dropped together.
"""

import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from app.modules.orchestration.application.ports.outbound.catalog import (
    CatalogRepository,
    WorkflowRepository,
    WorkflowVersionInfo,
)
from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands
from app.shared.infrastructure.cache.keys import KeyBuilder

from .catalog_codec import (
    CODEC_VERSION,
    decode_participant,
    decode_version_info,
    decode_workflow,
    encode_participant,
    encode_version_info,
    encode_workflow,
)

logger = logging.getLogger(__name__)

CATALOG_TTL_SECONDS = 600


class CatalogReadThrough:
    """Generation-keyed read-through over Redis, best effort behind the breaker."""

    def __init__(
        self,
        *,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        ttl_seconds: int = CATALOG_TTL_SECONDS,
    ) -> None:
        self._client = client
        self._keys = keys
        self._breaker = breaker
        self._ttl = ttl_seconds

    async def bump_generation(self, *, reason: str, key: str) -> None:
        async def bump() -> None:
            await self._client.incr(self._keys.catalog_generation())

        await self._breaker.call(bump, _noop)
        logger.info("catalog_cache_invalidated", extra={"reason": reason, "catalog_key": key})

    async def cached[T](
        self,
        parts: tuple[str, ...],
        load: Callable[[], Awaitable[T]],
        *,
        encode: Callable[[T], Any],
        decode: Callable[[Any], T],
    ) -> T:
        """``parts`` must start with the codec version of the encoded value."""
        cache_key = await self._breaker.call(lambda: self._entry_key(parts), _no_key)
        if cache_key is None:
            return await load()

        async def read() -> str | None:
            return await self._client.get(cache_key)

        raw = await self._breaker.call(read, _no_value)
        if raw is not None:
            try:
                return decode(json.loads(raw))
            except (ValueError, KeyError, TypeError) as exc:
                logger.warning(
                    "catalog_cache_entry_invalid", extra={"error_type": type(exc).__name__}
                )

        value = await load()
        encoded = encode(value)
        if encoded is not None:
            payload = json.dumps(encoded, ensure_ascii=False, separators=(",", ":"))

            async def write() -> None:
                await self._client.set(cache_key, payload, ex=self._ttl)

            await self._breaker.call(write, _noop)
        return value

    async def _entry_key(self, parts: tuple[str, ...]) -> str:
        generation = await self._client.get(self._keys.catalog_generation())
        return self._keys.catalog_entry(int(generation or 0), *parts)


class RedisCatalogCache:
    def __init__(
        self,
        *,
        workflows: WorkflowRepository,
        catalog: CatalogRepository,
        client: RedisCommands,
        keys: KeyBuilder,
        breaker: CircuitBreaker,
        ttl_seconds: int = CATALOG_TTL_SECONDS,
    ) -> None:
        self._workflows = workflows
        self._catalog = catalog
        self._read_through = CatalogReadThrough(
            client=client, keys=keys, breaker=breaker, ttl_seconds=ttl_seconds
        )

    @property
    def read_through(self) -> CatalogReadThrough:
        """The shared read-through (same generation), for the other catalog caches."""
        return self._read_through

    # ── WorkflowRepository ──────────────────────────────────────────────────

    async def get_active(self, key: str, *, tenant_id: str) -> Workflow | None:
        return await self._cached(
            ("workflow-active", tenant_id, key),
            lambda: self._workflows.get_active(key, tenant_id=tenant_id),
            encode=lambda wf: encode_workflow(wf) if wf is not None else None,
            decode=decode_workflow,
        )

    async def get_by_id(self, workflow_id: int, *, tenant_id: str) -> Workflow | None:
        return await self._cached(
            ("workflow-id", tenant_id, str(workflow_id)),
            lambda: self._workflows.get_by_id(workflow_id, tenant_id=tenant_id),
            encode=lambda wf: encode_workflow(wf) if wf is not None else None,
            decode=decode_workflow,
        )

    async def list_versions(self, key: str, *, tenant_id: str) -> list[WorkflowVersionInfo]:
        return await self._cached(
            ("workflow-versions", tenant_id, key),
            lambda: self._workflows.list_versions(key, tenant_id=tenant_id),
            encode=lambda infos: [encode_version_info(info) for info in infos],
            decode=lambda data: [decode_version_info(item) for item in data],
        )

    # ── CatalogRepository ───────────────────────────────────────────────────

    async def get_participant(self, key: str, *, tenant_id: str) -> Participant | None:
        return await self._cached(
            ("participant", tenant_id, key),
            lambda: self._catalog.get_participant(key, tenant_id=tenant_id),
            encode=lambda p: encode_participant(p) if p is not None else None,
            decode=decode_participant,
        )

    async def list_participants(self, *, tenant_id: str) -> list[Participant]:
        return await self._cached(
            ("participants", tenant_id),
            lambda: self._catalog.list_participants(tenant_id=tenant_id),
            encode=lambda items: [encode_participant(p) for p in items],
            decode=lambda data: [decode_participant(item) for item in data],
        )

    # ── invalidation ────────────────────────────────────────────────────────

    async def invalidate_workflow(self, key: str) -> None:
        """A version of workflow ``key`` was created or activated."""
        await self._bump_generation(reason="workflow", key=key)

    async def invalidate_participant(self, key: str) -> None:
        """A version of participant ``key`` was published."""
        await self._bump_generation(reason="participant", key=key)

    async def _bump_generation(self, *, reason: str, key: str) -> None:
        await self._read_through.bump_generation(reason=reason, key=key)

    async def _cached[T](
        self,
        parts: tuple[str, ...],
        load: Callable[[], Awaitable[T]],
        *,
        encode: Callable[[T], Any],
        decode: Callable[[Any], T],
    ) -> T:
        return await self._read_through.cached(
            (CODEC_VERSION, *parts), load, encode=encode, decode=decode
        )


async def _noop() -> None:
    return None


async def _no_key() -> str | None:
    return None


async def _no_value() -> str | None:
    return None
