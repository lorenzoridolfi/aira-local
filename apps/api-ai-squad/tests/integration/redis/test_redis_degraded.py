"""Redis unavailable: every adapter degrades (FONTE §9) within the 1 s operation budget."""

import asyncio
from collections.abc import AsyncIterator, Awaitable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from testcontainers.community.redis import RedisContainer

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEventType,
)
from app.modules.orchestration.infrastructure.cache.idempotency import RedisIdempotencyStore
from app.modules.orchestration.infrastructure.cache.llm_rate_limiter import RedisLlmRateLimiter
from app.modules.orchestration.infrastructure.cache.run_events import (
    RedisRunEventPublisher,
    RedisRunEventReader,
)
from app.modules.orchestration.infrastructure.cache.work_notifier import RedisWorkNotifier
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands, create_redis_client
from app.shared.infrastructure.cache.keys import KeyBuilder

from .conftest import (
    TIMEOUT_SECONDS,
    disable_ryuk_when_its_image_is_missing,
    make_breaker,
    redis_url,
)

NOW = datetime(2026, 10, 5, tzinfo=UTC)
BUDGET_SECONDS = 1.0


async def timed[T](awaitable: Awaitable[T]) -> tuple[T, float]:
    loop = asyncio.get_running_loop()
    started = loop.time()
    result = await awaitable
    return result, loop.time() - started


async def assert_every_adapter_degrades(
    client: RedisCommands, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    run_id = uuid4()
    publisher = RedisRunEventPublisher(client, keys, breaker)
    reader = RedisRunEventReader(client, keys, breaker)
    notifier = RedisWorkNotifier(client, keys, breaker)
    idempotency = RedisIdempotencyStore(client, keys, breaker)
    limiter = RedisLlmRateLimiter(client, keys, breaker, max_concurrency=2, permit_ttl_seconds=30)

    calls: list[tuple[str, Awaitable[Any], Any]] = [
        ("publish", publisher.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=NOW), None),
        ("expire", publisher.expire(run_id, after=timedelta(hours=24)), None),
        ("notify", notifier.notify(run_id), None),
        ("idem.get", idempotency.get("k"), None),
        ("idem.put", idempotency.put_if_absent("k", run_id, ttl=timedelta(hours=1)), False),
    ]
    for name, call, expected in calls:
        result, elapsed = await timed(call)
        assert result == expected, name
        assert elapsed <= BUDGET_SECONDS, f"{name} took {elapsed:.2f}s"

    with pytest.raises(EventStreamUnavailableError):
        await asyncio.wait_for(reader.read(run_id, after_id=None, block_seconds=5), 2.0)

    # The worker falls back to polling: it sleeps the interval and reports no work.
    woke, elapsed = await timed(notifier.wait_for_work(0.3))
    assert woke is False
    assert elapsed < 0.3 + BUDGET_SECONDS

    # The LLM limiter falls back to the local semaphore.
    async def use_slot() -> None:
        async with limiter.slot():
            pass

    _, elapsed = await timed(use_slot())
    assert elapsed <= BUDGET_SECONDS

    assert breaker.is_open


async def test_unreachable_redis_degrades_every_adapter(dead_client: RedisCommands) -> None:
    await assert_every_adapter_degrades(
        dead_client, KeyBuilder("dead:local:"), make_breaker(threshold=3)
    )


@pytest.fixture
async def stoppable_redis() -> AsyncIterator[tuple[RedisContainer, RedisCommands]]:
    disable_ryuk_when_its_image_is_missing()
    container = RedisContainer("redis:7-alpine")
    container.start()
    client = create_redis_client(
        redis_url(container), cluster_mode=False, tls=False, timeout_seconds=TIMEOUT_SECONDS
    )
    try:
        yield container, client
    finally:
        await client.aclose()
        container.stop()


async def test_redis_going_down_mid_flight_degrades_and_recovers_nothing_raises(
    stoppable_redis: tuple[RedisContainer, RedisCommands],
) -> None:
    container, client = stoppable_redis
    keys = KeyBuilder("stop:local:")
    breaker = make_breaker(threshold=2)
    publisher = RedisRunEventPublisher(client, keys, breaker)
    run_id = uuid4()

    assert await publisher.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=NOW) is not None

    container.get_wrapped_container().stop(timeout=1)

    await assert_every_adapter_degrades(client, keys, breaker)
