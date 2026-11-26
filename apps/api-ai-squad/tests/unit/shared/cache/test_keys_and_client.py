from typing import cast
from uuid import UUID

import pytest
from redis.asyncio import Redis
from redis.asyncio.cluster import RedisCluster
from redis.crc import key_slot

from app.shared.infrastructure.cache.client import (
    _with_tls_scheme,
    block_slice_ms,
    create_redis_client,
)
from app.shared.infrastructure.cache.keys import KeyBuilder

RUN = UUID("01890a5d-ac96-774b-bcce-b302099a8057")
OTHER_RUN = UUID("01890a5d-ac96-774b-bcce-b302099a8058")


def slot(key: str) -> int:
    return key_slot(key.encode())


def test_every_key_carries_the_prefix() -> None:
    keys = KeyBuilder("api-ai-squad-v4:dev:")
    for key in (
        keys.work_stream(),
        keys.run_events(RUN),
        keys.idempotency("tenant:abc"),
        keys.llm_semaphore(),
        keys.catalog_generation(),
        keys.catalog_entry(3, "v1", "participant", "t1", "analyst"),
    ):
        assert key.startswith("api-ai-squad-v4:dev:")


def test_names_follow_the_spec() -> None:
    keys = KeyBuilder("app:local:")
    assert keys.work_stream() == "app:local:{orchestration}:work"
    assert keys.run_events(RUN) == f"app:local:run:{{{RUN}}}:events"
    assert keys.idempotency("k1") == "app:local:idem:{k1}"


def test_run_keys_hash_by_the_run_id() -> None:
    keys = KeyBuilder("app:prod:")
    run_key = keys.run_events(RUN)
    assert slot(run_key) == key_slot(str(RUN).encode())
    # Same run under another prefix (another env) still lands on the run's slot.
    assert slot(KeyBuilder("app:dev:").run_events(RUN)) == slot(run_key)
    assert slot(keys.run_events(OTHER_RUN)) == key_slot(str(OTHER_RUN).encode())


def test_fixed_keys_have_stable_hash_tags() -> None:
    keys = KeyBuilder("app:prod:")
    assert slot(keys.work_stream()) == key_slot(b"orchestration")
    assert slot(keys.llm_semaphore()) == key_slot(b"llm")
    assert slot(keys.catalog_generation()) == key_slot(b"catalog")


def test_prefix_with_braces_is_rejected() -> None:
    with pytest.raises(ValueError, match="hash tag"):
        KeyBuilder("app:{dev}:")


def test_tls_forces_rediss_scheme() -> None:
    assert _with_tls_scheme("redis://:secret@host:6379/0") == "rediss://:secret@host:6379/0"
    assert _with_tls_scheme("rediss://host:6379") == "rediss://host:6379"


def test_block_slice_stays_below_the_socket_timeout() -> None:
    assert block_slice_ms(1.0) == 500
    assert block_slice_ms(0.001) == 10


async def test_factory_builds_single_node_or_cluster_client() -> None:
    single = create_redis_client(
        "redis://localhost:6390/0", cluster_mode=False, tls=False, timeout_seconds=1.0
    )
    assert isinstance(cast(object, single), Redis)
    await single.aclose()

    cluster = create_redis_client(
        "redis://localhost:6390", cluster_mode=True, tls=True, timeout_seconds=1.0
    )
    assert isinstance(cast(object, cluster), RedisCluster)
    await cluster.aclose()
