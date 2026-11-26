"""Circuit breaker for Redis calls (FONTE §9: Redis is never the source of truth).

After ``failure_threshold`` consecutive failures the breaker *opens*: for ``cooldown_seconds``
every call goes straight to its fallback without touching Redis. After the cooldown one call
is let through (half open); success closes the breaker, failure opens it again.

Every guarded call also runs under ``asyncio.timeout``, so a hung connection costs at most
``operation_timeout_seconds`` before the fallback runs.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable

from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

DEFAULT_FAILURE_TYPES: tuple[type[BaseException], ...] = (RedisError, OSError, TimeoutError)


class CircuitBreaker:
    def __init__(
        self,
        *,
        name: str,
        failure_threshold: int,
        cooldown_seconds: float,
        operation_timeout_seconds: float,
        failure_types: tuple[type[BaseException], ...] = DEFAULT_FAILURE_TYPES,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        if failure_threshold < 1:
            raise ValueError("failure_threshold must be >= 1")
        self._name = name
        self._threshold = failure_threshold
        self._cooldown = cooldown_seconds
        self._timeout = operation_timeout_seconds
        self._failure_types = failure_types
        self._monotonic = monotonic
        self._failures = 0
        self._opened_at: float | None = None

    @property
    def is_open(self) -> bool:
        """``True`` while calls are short-circuited (the cooldown has not elapsed)."""
        if self._opened_at is None:
            return False
        return self._monotonic() - self._opened_at < self._cooldown

    @property
    def operation_timeout_seconds(self) -> float:
        return self._timeout

    async def call[T](
        self,
        operation: Callable[[], Awaitable[T]],
        fallback: Callable[[], Awaitable[T]],
        *,
        timeout_seconds: float | None = None,
    ) -> T:
        """Run ``operation``; on a Redis failure (or while open) run ``fallback`` instead."""
        if self.is_open:
            return await fallback()
        try:
            async with asyncio.timeout(timeout_seconds or self._timeout):
                result = await operation()
        except self._failure_types as exc:
            self._record_failure(exc)
            return await fallback()
        self._record_success()
        return result

    def _record_failure(self, exc: BaseException) -> None:
        self._failures += 1
        if self._failures >= self._threshold:
            was_open = self._opened_at is not None
            self._opened_at = self._monotonic()
            if not was_open:
                logger.warning(
                    "redis_breaker_opened",
                    extra={"breaker": self._name, "error_type": type(exc).__name__},
                )
        else:
            logger.warning(
                "redis_call_failed",
                extra={"breaker": self._name, "error_type": type(exc).__name__},
            )

    def _record_success(self) -> None:
        if self._opened_at is not None:
            logger.info("redis_breaker_closed", extra={"breaker": self._name})
        self._failures = 0
        self._opened_at = None
