"""Distributed LLM semaphore and ``Idempotency-Key`` store."""

import asyncio
from datetime import timedelta
from uuid import uuid4

from app.modules.orchestration.infrastructure.cache.idempotency import RedisIdempotencyStore
from app.modules.orchestration.infrastructure.cache.llm_rate_limiter import RedisLlmRateLimiter
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.keys import KeyBuilder

from .conftest import RecordingClient


async def test_semaphore_never_exceeds_the_global_limit_across_instances(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    # Three "instances" (each with a local limit of 3) share a global limit of 3.
    limiters = [
        RedisLlmRateLimiter(client, keys, breaker, max_concurrency=3, permit_ttl_seconds=30)
        for _ in range(3)
    ]
    active = 0
    peak = 0

    async def call(limiter: RedisLlmRateLimiter) -> None:
        nonlocal active, peak
        async with limiter.slot():
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(0.05)
            active -= 1

    await asyncio.gather(*(call(limiters[i % 3]) for i in range(24)))

    assert peak == 3
    assert active == 0


async def test_permits_are_released_after_use(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    limiter = RedisLlmRateLimiter(client, keys, breaker, max_concurrency=1, permit_ttl_seconds=30)
    for _ in range(5):
        async with asyncio.timeout(1.0), limiter.slot():
            pass


async def test_permit_of_a_dead_instance_expires(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    dead = RedisLlmRateLimiter(client, keys, breaker, max_concurrency=1, permit_ttl_seconds=0.5)
    alive = RedisLlmRateLimiter(client, keys, breaker, max_concurrency=1, permit_ttl_seconds=0.5)
    holder = dead.slot()
    await holder.__aenter__()  # never released: the instance "died" holding it

    async with asyncio.timeout(3.0), alive.slot():
        pass


async def test_idempotency_key_is_set_once_and_read_back(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    store = RedisIdempotencyStore(client, keys, breaker)
    first, second = uuid4(), uuid4()

    assert await store.get("tenant-a:key-1") is None
    assert await store.put_if_absent("tenant-a:key-1", first, ttl=timedelta(hours=24)) is True
    assert await store.put_if_absent("tenant-a:key-1", second, ttl=timedelta(hours=24)) is False
    assert await store.get("tenant-a:key-1") == first


async def test_idempotency_key_expires(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    store = RedisIdempotencyStore(client, keys, breaker)
    await store.put_if_absent("k", uuid4(), ttl=timedelta(seconds=1))
    await asyncio.sleep(1.5)
    assert await store.get("k") is None
