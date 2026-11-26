"""Redis client factory (FONTE §9).

ElastiCache runs in **cluster mode**: production uses ``redis.asyncio.cluster.RedisCluster``,
which follows ``MOVED``/``ASK`` redirections and refreshes the slot map on failover. Local
development and tests talk to a single node with ``redis.asyncio.Redis``. Both are exposed
through :class:`RedisCommands`, the narrow, precisely typed subset of commands the adapters
use: redis-py types its async methods as ``T | Awaitable[T]``, which ``mypy --strict`` cannot
await.

Timeouts are short (``REDIS_TIMEOUT_SECONDS``, default 1 s) for connect *and* read. Blocking
reads (``XREAD BLOCK``) therefore always block for less than that timeout and loop; see
:func:`block_slice_ms`.
"""

from collections.abc import Mapping, Sequence
from typing import Any, Protocol, cast
from urllib.parse import urlsplit, urlunsplit

from redis.asyncio import Redis
from redis.asyncio.cluster import RedisCluster
from redis.backoff import ExponentialWithJitterBackoff
from redis.retry import Retry

type FieldValue = str | int | float | bytes
type StreamEntry = tuple[str, dict[str, str]]


class RedisCommands(Protocol):
    """The commands this service sends to Redis. Every one of them touches a single key."""

    async def ping(self) -> Any: ...

    async def get(self, name: str) -> str | None: ...

    async def set(
        self, name: str, value: FieldValue, *, ex: int | None = None, nx: bool = False
    ) -> bool | None: ...

    async def incr(self, name: str) -> int: ...

    async def expire(self, name: str, time: int) -> bool: ...

    async def xadd(
        self,
        name: str,
        fields: Mapping[str, FieldValue],
        *,
        maxlen: int | None = None,
        approximate: bool = True,
    ) -> str: ...

    async def xread(
        self, streams: Mapping[str, str], *, count: int | None = None, block: int | None = None
    ) -> Any: ...

    async def xrevrange(
        self, name: str, max: str = "+", min: str = "-", count: int | None = None
    ) -> Sequence[StreamEntry]: ...

    async def zrem(self, name: str, *values: str) -> int: ...

    async def eval(self, script: str, numkeys: int, *keys_and_args: str | int | float) -> Any: ...

    async def aclose(self) -> None: ...


def create_redis_client(
    url: str, *, cluster_mode: bool, tls: bool, timeout_seconds: float
) -> RedisCommands:
    """Build the client. ``tls=True`` forces the ``rediss://`` scheme (TLS is mandatory on
    ElastiCache); credentials travel inside the URL resolved from Secrets Manager.
    """
    target = _with_tls_scheme(url) if tls else url
    retry = Retry(ExponentialWithJitterBackoff(base=0.05, cap=0.5), retries=2)
    options: dict[str, Any] = {
        "decode_responses": True,
        "socket_timeout": timeout_seconds,
        "socket_connect_timeout": timeout_seconds,
        "retry": retry,
        "health_check_interval": 30,
    }
    if cluster_mode:
        return cast(RedisCommands, RedisCluster.from_url(target, **options))
    return cast(RedisCommands, Redis.from_url(target, **options))


def block_slice_ms(timeout_seconds: float) -> int:
    """How long a single ``XREAD BLOCK`` may block: half the socket timeout, so the server
    always answers before the client gives up on the socket.
    """
    return max(int(timeout_seconds * 1000 / 2), 10)


def _with_tls_scheme(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme == "redis":
        return urlunsplit(parts._replace(scheme="rediss"))
    return url
