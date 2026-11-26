"""Redis fixtures: a throwaway ``redis:7`` container per test session (never the local
``aira-redis``) and helpers to build the adapters against it.
"""

import os
from collections.abc import AsyncIterator, Iterator
from typing import Any
from uuid import uuid4

import docker  # type: ignore[import-untyped]
import pytest
from testcontainers.community.redis import RedisContainer
from testcontainers.core.config import testcontainers_config

from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.client import RedisCommands, create_redis_client
from app.shared.infrastructure.cache.keys import KeyBuilder

TIMEOUT_SECONDS = 1.0


def redis_url(container: RedisContainer) -> str:
    host = container.get_container_host_ip()
    port = container.get_exposed_port(6379)
    return f"redis://{host}:{port}/0"


def disable_ryuk_when_its_image_is_missing() -> None:
    """Ryuk (the reaper container) is only a safety net: every fixture here stops its own
    containers. When its image is not available locally and Docker Hub is unreachable (VPN),
    starting it hangs forever, so it is skipped unless explicitly configured.
    """
    if "TESTCONTAINERS_RYUK_DISABLED" in os.environ:
        return
    client = docker.from_env()
    try:
        client.images.get(testcontainers_config.ryuk_image)
    except docker.errors.ImageNotFound:
        os.environ["TESTCONTAINERS_RYUK_DISABLED"] = "true"
    finally:
        client.close()


@pytest.fixture(scope="session")
def redis_container() -> Iterator[RedisContainer]:
    disable_ryuk_when_its_image_is_missing()
    with RedisContainer("redis:7-alpine") as container:
        yield container


class RecordingClient:
    """Wraps the real client and checks that no command touches more than one key."""

    def __init__(self, inner: RedisCommands) -> None:
        self._inner = inner
        self.keys_per_call: list[tuple[str, tuple[str, ...]]] = []

    def __getattr__(self, name: str) -> Any:
        target = getattr(self._inner, name)
        if name in {"ping", "aclose"}:
            return target

        async def recorded(*args: Any, **kwargs: Any) -> Any:
            if name == "xread":
                keys = tuple(args[0])
            elif name == "eval":
                numkeys = args[1]
                keys = tuple(args[2 : 2 + numkeys])
            else:
                keys = (args[0],)
            self.keys_per_call.append((name, keys))
            return await target(*args, **kwargs)

        return recorded


@pytest.fixture
async def client(redis_container: RedisContainer) -> AsyncIterator[RecordingClient]:
    real = create_redis_client(
        redis_url(redis_container), cluster_mode=False, tls=False, timeout_seconds=TIMEOUT_SECONDS
    )
    recording = RecordingClient(real)
    yield recording
    for name, keys in recording.keys_per_call:
        assert len(keys) == 1, f"{name} touched {keys}"
    await real.aclose()


@pytest.fixture
def keys() -> KeyBuilder:
    # A fresh prefix per test isolates tests sharing the session container.
    return KeyBuilder(f"test-{uuid4().hex[:8]}:local:")


def make_breaker(*, threshold: int = 1, cooldown: float = 30.0) -> CircuitBreaker:
    return CircuitBreaker(
        name="redis",
        failure_threshold=threshold,
        cooldown_seconds=cooldown,
        operation_timeout_seconds=TIMEOUT_SECONDS,
    )


@pytest.fixture
def breaker() -> CircuitBreaker:
    return make_breaker()


@pytest.fixture
async def dead_client() -> AsyncIterator[RedisCommands]:
    """A client pointed at a port nobody listens on: every command fails fast."""
    client = create_redis_client(
        "redis://127.0.0.1:1/0", cluster_mode=False, tls=False, timeout_seconds=TIMEOUT_SECONDS
    )
    yield client
    await client.aclose()
