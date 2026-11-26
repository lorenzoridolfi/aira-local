"""T26: in-process background ingestion."""

import asyncio
import logging
from uuid import UUID, uuid4

import pytest

from app.modules.dossiers.application.ports.providers import IngestionScheduler
from app.modules.dossiers.infrastructure.ingestion.scheduler import InProcessIngestionScheduler


class Ingest:
    def __init__(self) -> None:
        self.started: list[UUID] = []
        self.release = asyncio.Event()
        self.running = 0
        self.peak = 0

    async def __call__(self, document_id: UUID) -> None:
        self.started.append(document_id)
        self.running += 1
        self.peak = max(self.peak, self.running)
        try:
            await self.release.wait()
        finally:
            self.running -= 1


def test_satisfies_the_port() -> None:
    port: IngestionScheduler = InProcessIngestionScheduler(Ingest())
    assert port


def test_rejects_zero_concurrency() -> None:
    with pytest.raises(ValueError):
        InProcessIngestionScheduler(Ingest(), max_concurrency=0)


async def test_schedule_returns_immediately_and_bounds_concurrency() -> None:
    ingest = Ingest()
    scheduler = InProcessIngestionScheduler(ingest, max_concurrency=2)
    ids = [uuid4() for _ in range(5)]

    for document_id in ids:
        await scheduler.schedule(document_id)
    await asyncio.sleep(0)

    assert scheduler.in_flight == 5
    assert len(ingest.started) == 2
    ingest.release.set()
    await scheduler.wait_idle()
    assert sorted(ingest.started) == sorted(ids)
    assert ingest.peak == 2
    assert scheduler.in_flight == 0


async def test_same_document_in_flight_is_not_scheduled_twice() -> None:
    ingest = Ingest()
    scheduler = InProcessIngestionScheduler(ingest)
    document_id = uuid4()

    await scheduler.schedule(document_id)
    await scheduler.schedule(document_id)
    ingest.release.set()
    await scheduler.wait_idle()

    assert ingest.started == [document_id]


async def test_crash_is_logged_without_breaking_the_scheduler(
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def boom(_: UUID) -> None:
        raise RuntimeError("secret content")

    scheduler = InProcessIngestionScheduler(boom)
    await scheduler.schedule(uuid4())
    await scheduler.wait_idle()

    assert "ingestion_task_crashed" in caplog.text
    assert "secret content" not in caplog.text


async def test_aclose_waits_then_cancels_and_refuses_new_work(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.WARNING)
    ingest = Ingest()
    scheduler = InProcessIngestionScheduler(ingest)
    await scheduler.schedule(uuid4())
    await asyncio.sleep(0)

    await scheduler.aclose(grace_seconds=0.01)
    await scheduler.schedule(uuid4())

    assert scheduler.in_flight == 0
    assert len(ingest.started) == 1
    assert "ingestion_not_scheduled_shutting_down" in caplog.text
