"""Adapters wired when no Redis is configured: polling, no events, Postgres idempotency."""

import time
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    IdempotencyStore,
    RunEventPublisher,
    RunEventReader,
    RunEventType,
    WorkNotifier,
)
from app.modules.orchestration.infrastructure.cache.degraded import (
    DisabledIdempotencyStore,
    DisabledRunEventPublisher,
    DisabledRunEventReader,
    PollingWorkNotifier,
)


async def test_polling_notifier_sleeps_the_whole_interval() -> None:
    notifier: WorkNotifier = PollingWorkNotifier()
    await notifier.notify(uuid4())
    started = time.monotonic()
    assert await notifier.wait_for_work(0.05) is False
    assert time.monotonic() - started >= 0.045


async def test_events_are_not_published_and_reading_them_is_unavailable() -> None:
    publisher: RunEventPublisher = DisabledRunEventPublisher()
    reader: RunEventReader = DisabledRunEventReader()
    run_id = uuid4()
    assert (
        await publisher.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=datetime.now(UTC))
        is None
    )
    await publisher.expire(run_id, after=timedelta(hours=1))
    with pytest.raises(EventStreamUnavailableError):
        await reader.read(run_id, after_id=None, block_seconds=0)


async def test_idempotency_has_no_fast_path() -> None:
    store: IdempotencyStore = DisabledIdempotencyStore()
    run_id = uuid4()
    assert await store.put_if_absent("k", run_id, ttl=timedelta(hours=1)) is False
    assert await store.get("k") is None
