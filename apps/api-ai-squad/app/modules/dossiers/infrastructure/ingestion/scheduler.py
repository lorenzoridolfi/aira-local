"""Background ingestion inside the service process (no external queue, TD-8).

``schedule`` returns immediately; the ingestion runs in an ``asyncio`` task whose reference
is kept until it ends (unreferenced tasks may be garbage collected mid-flight). A semaphore
bounds how many documents are embedded at once, and a document already in flight is not
scheduled twice. Documents interrupted by a restart stay ``PENDING`` and are picked up again
by ``ResumePendingIngestions`` at startup.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from uuid import UUID

logger = logging.getLogger(__name__)

type IngestFn = Callable[[UUID], Awaitable[None]]


class InProcessIngestionScheduler:
    def __init__(self, ingest: IngestFn, *, max_concurrency: int = 2) -> None:
        if max_concurrency < 1:
            raise ValueError("max_concurrency must be at least 1")
        self._ingest = ingest
        self._slots = asyncio.Semaphore(max_concurrency)
        self._tasks: dict[UUID, asyncio.Task[None]] = {}
        self._closed = False

    @property
    def in_flight(self) -> int:
        return len(self._tasks)

    async def schedule(self, document_id: UUID) -> None:
        if self._closed:
            logger.warning("ingestion_not_scheduled_shutting_down")
            return
        if document_id in self._tasks:
            return
        task = asyncio.create_task(self._run(document_id), name=f"ingest:{document_id}")
        self._tasks[document_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(document_id, None))

    async def _run(self, document_id: UUID) -> None:
        async with self._slots:
            try:
                await self._ingest(document_id)
            except Exception as error:  # IngestDocument already handles its failures
                logger.error("ingestion_task_crashed", extra={"error_type": type(error).__name__})

    async def wait_idle(self) -> None:
        """Wait until every scheduled ingestion has finished (tests and shutdown)."""
        while self._tasks:
            await asyncio.gather(*list(self._tasks.values()), return_exceptions=True)

    async def aclose(self, *, grace_seconds: float) -> None:
        """Stop accepting work, wait up to ``grace_seconds``, then cancel the rest.

        Cancelled documents stay ``PENDING`` and are resumed by the next process.
        """
        self._closed = True
        pending = list(self._tasks.values())
        if not pending:
            return
        _, still_running = await asyncio.wait(pending, timeout=grace_seconds)
        for task in still_running:
            task.cancel()
        await asyncio.gather(*still_running, return_exceptions=True)
