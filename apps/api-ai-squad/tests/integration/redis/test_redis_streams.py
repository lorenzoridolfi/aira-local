"""Work notifications and run events on Redis Streams."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.modules.orchestration.application.ports.outbound.messaging import RunEventType
from app.modules.orchestration.infrastructure.cache.run_events import (
    RedisRunEventPublisher,
    RedisRunEventReader,
)
from app.modules.orchestration.infrastructure.cache.work_notifier import RedisWorkNotifier
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.keys import KeyBuilder

from .conftest import RecordingClient

NOW = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)


async def test_notification_wakes_a_waiting_worker(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    worker = RedisWorkNotifier(client, keys, breaker)
    api = RedisWorkNotifier(client, keys, breaker)

    waiting = asyncio.create_task(worker.wait_for_work(3.0))
    await asyncio.sleep(0.2)
    await api.notify(uuid4())

    assert await asyncio.wait_for(waiting, 2.0) is True


async def test_wait_times_out_without_notifications(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    worker = RedisWorkNotifier(client, keys, breaker)
    loop = asyncio.get_running_loop()
    started = loop.time()

    assert await worker.wait_for_work(1.2) is False
    assert 1.1 <= loop.time() - started < 2.0


async def test_notification_sent_while_busy_is_delivered_on_next_wait(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    worker = RedisWorkNotifier(client, keys, breaker)
    api = RedisWorkNotifier(client, keys, breaker)
    assert await worker.wait_for_work(0.1) is False  # first wait pins the read position

    await api.notify(uuid4())  # worker is "busy" now
    assert await worker.wait_for_work(0.5) is True
    assert await worker.wait_for_work(0.1) is False  # consumed


async def test_events_are_read_in_order_and_resume_after_last_event_id(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    publisher = RedisRunEventPublisher(client, keys, breaker)
    reader = RedisRunEventReader(client, keys, breaker)
    run_id = uuid4()

    published = [
        await publisher.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=NOW),
        await publisher.publish(
            run_id, RunEventType.DECISION_MADE, {"action": "DELEGATE"}, timestamp=NOW
        ),
        await publisher.publish(
            run_id, RunEventType.STEP_COMPLETED, {"sequence": 2, "ok": True}, timestamp=NOW
        ),
    ]
    assert all(event is not None for event in published)

    events = await reader.read(run_id, after_id=None, block_seconds=0)
    assert [e.type for e in events] == [
        RunEventType.RUN_STARTED,
        RunEventType.DECISION_MADE,
        RunEventType.STEP_COMPLETED,
    ]
    assert [e.id for e in events] == [e.id for e in published if e is not None]
    assert events[1].data == {"action": "DELEGATE"}
    assert events[0].timestamp == NOW
    assert events[0].run_id == run_id

    resumed = await reader.read(run_id, after_id=events[0].id, block_seconds=0)
    assert [e.id for e in resumed] == [events[1].id, events[2].id]


async def test_reader_blocks_until_a_new_event_arrives(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    publisher = RedisRunEventPublisher(client, keys, breaker)
    reader = RedisRunEventReader(client, keys, breaker)
    run_id = uuid4()
    first = await publisher.publish(run_id, RunEventType.RUN_STARTED, {}, timestamp=NOW)
    assert first is not None

    pending = asyncio.create_task(reader.read(run_id, after_id=first.id, block_seconds=3))
    await asyncio.sleep(0.3)
    await publisher.publish(run_id, RunEventType.RUN_COMPLETED, {}, timestamp=NOW)

    events = await asyncio.wait_for(pending, 2.0)
    assert [e.type for e in events] == [RunEventType.RUN_COMPLETED]


async def test_reader_returns_empty_after_block_timeout(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    reader = RedisRunEventReader(client, keys, breaker)
    assert await reader.read(uuid4(), after_id=None, block_seconds=0.3) == []


async def test_stream_expires_after_the_given_ttl(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    publisher = RedisRunEventPublisher(client, keys, breaker)
    reader = RedisRunEventReader(client, keys, breaker)
    run_id = uuid4()
    await publisher.publish(run_id, RunEventType.RUN_COMPLETED, {}, timestamp=NOW)

    await publisher.expire(run_id, after=timedelta(seconds=1))
    await asyncio.sleep(1.5)

    assert await reader.read(run_id, after_id=None, block_seconds=0) == []


async def test_stream_is_capped(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    publisher = RedisRunEventPublisher(client, keys, breaker, maxlen=10)
    reader = RedisRunEventReader(client, keys, breaker)
    run_id = uuid4()
    for i in range(300):
        await publisher.publish(run_id, RunEventType.STEP_STARTED, {"i": i}, timestamp=NOW)

    events = await reader.read(run_id, after_id=None, block_seconds=0, limit=1000)
    # ``MAXLEN ~`` trims by whole macro nodes, so the stream keeps "about" the cap.
    assert len(events) < 300
    assert events[-1].data == {"i": 299}
