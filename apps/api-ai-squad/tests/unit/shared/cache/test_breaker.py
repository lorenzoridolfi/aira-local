import asyncio

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from app.shared.infrastructure.cache.breaker import CircuitBreaker


class FakeMonotonic:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


def make_breaker(
    clock: FakeMonotonic, *, threshold: int = 2, timeout: float = 0.2
) -> CircuitBreaker:
    return CircuitBreaker(
        name="test",
        failure_threshold=threshold,
        cooldown_seconds=10.0,
        operation_timeout_seconds=timeout,
        monotonic=clock,
    )


async def ok() -> str:
    return "redis"


async def fallback() -> str:
    return "fallback"


async def failing() -> str:
    raise RedisConnectionError("down")


async def test_success_returns_operation_result() -> None:
    breaker = make_breaker(FakeMonotonic())
    assert await breaker.call(ok, fallback) == "redis"
    assert not breaker.is_open


async def test_failure_returns_fallback_and_opens_after_threshold() -> None:
    clock = FakeMonotonic()
    breaker = make_breaker(clock, threshold=2)

    assert await breaker.call(failing, fallback) == "fallback"
    assert not breaker.is_open
    assert await breaker.call(failing, fallback) == "fallback"
    assert breaker.is_open


async def test_open_breaker_short_circuits_without_calling_operation() -> None:
    clock = FakeMonotonic()
    breaker = make_breaker(clock, threshold=1)
    await breaker.call(failing, fallback)
    calls = 0

    async def counted() -> str:
        nonlocal calls
        calls += 1
        return "redis"

    assert await breaker.call(counted, fallback) == "fallback"
    assert calls == 0


async def test_half_open_after_cooldown_closes_on_success() -> None:
    clock = FakeMonotonic()
    breaker = make_breaker(clock, threshold=1)
    await breaker.call(failing, fallback)
    clock.now += 10.0

    assert not breaker.is_open
    assert await breaker.call(ok, fallback) == "redis"
    assert not breaker.is_open


async def test_half_open_failure_reopens_immediately() -> None:
    clock = FakeMonotonic()
    breaker = make_breaker(clock, threshold=3)
    for _ in range(3):
        await breaker.call(failing, fallback)
    clock.now += 10.0

    assert await breaker.call(failing, fallback) == "fallback"
    assert breaker.is_open


async def test_success_resets_failure_count() -> None:
    breaker = make_breaker(FakeMonotonic(), threshold=2)
    await breaker.call(failing, fallback)
    await breaker.call(ok, fallback)
    await breaker.call(failing, fallback)
    assert not breaker.is_open


async def test_hung_operation_times_out_into_fallback() -> None:
    breaker = make_breaker(FakeMonotonic(), threshold=1, timeout=0.05)

    async def hang() -> str:
        await asyncio.sleep(5)
        return "never"

    loop = asyncio.get_running_loop()
    started = loop.time()
    assert await breaker.call(hang, fallback) == "fallback"
    assert loop.time() - started < 1.0
    assert breaker.is_open


async def test_unrelated_errors_propagate() -> None:
    breaker = make_breaker(FakeMonotonic())

    async def bug() -> str:
        raise KeyError("programming error")

    with pytest.raises(KeyError):
        await breaker.call(bug, fallback)
    assert not breaker.is_open


def test_threshold_must_be_positive() -> None:
    with pytest.raises(ValueError, match="failure_threshold"):
        CircuitBreaker(
            name="x", failure_threshold=0, cooldown_seconds=1, operation_timeout_seconds=1
        )
