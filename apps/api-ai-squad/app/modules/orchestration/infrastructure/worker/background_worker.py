"""``BackgroundWorker``: wires the ``RunScheduler`` to the process (FONTE §11).

The scheduler holds the whole worker logic (claim, heartbeat, recovery, graceful shutdown)
and only knows ports. This adapter owns what belongs to the process:

- the ``asyncio`` task running ``RunScheduler.run_forever`` and the event that stops it;
- the SIGTERM/SIGINT handlers when the worker runs standalone (``python -m app.worker``).
  In ``APP_MODE=all`` Uvicorn owns the signals and the FastAPI lifespan calls :meth:`stop`.

Stopping sets the event and waits for the scheduler's own shutdown, which already bounds the
wait by ``SHUTDOWN_GRACE_SECONDS`` and requeues whatever did not finish. The ECS stop timeout
must be larger than that grace.
"""

import asyncio
import logging
import signal
from collections.abc import Iterable

from app.modules.orchestration.application.engine.scheduler import RunScheduler

logger = logging.getLogger(__name__)

STOP_SIGNALS: tuple[signal.Signals, ...] = (signal.SIGTERM, signal.SIGINT)


class BackgroundWorker:
    def __init__(self, scheduler: RunScheduler) -> None:
        self._scheduler = scheduler
        self._stop = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    @property
    def owner(self) -> str:
        return self._scheduler.owner

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    def start(self) -> None:
        """Start the scheduler loop in the background. Idempotent while it runs."""
        if self.is_running:
            return
        self._stop = asyncio.Event()
        self._task = asyncio.create_task(self._run(), name="run-scheduler")
        logger.info("worker_started", extra={"owner": self.owner})

    async def stop(self) -> None:
        """Ask the scheduler to stop and wait for its graceful shutdown."""
        task = self._task
        if task is None:
            return
        self._stop.set()
        try:
            await task
        finally:
            self._task = None
            logger.info("worker_stopped", extra={"owner": self.owner})

    async def run_until_signal(self, signals: Iterable[signal.Signals] = STOP_SIGNALS) -> None:
        """Standalone mode: run until one of ``signals`` arrives, then stop gracefully."""
        loop = asyncio.get_running_loop()
        installed: list[signal.Signals] = []
        for sig in signals:
            loop.add_signal_handler(sig, self._on_signal, sig)
            installed.append(sig)
        try:
            self.start()
            task = self._task
            if task is not None:
                await asyncio.shield(task)
        finally:
            for sig in installed:
                loop.remove_signal_handler(sig)
            await self.stop()

    def _on_signal(self, sig: signal.Signals) -> None:
        logger.info("worker_signal_received", extra={"signal": sig.name})
        self._stop.set()

    async def _run(self) -> None:
        try:
            await self._scheduler.run_forever(self._stop)
        except asyncio.CancelledError:
            raise
        except Exception:
            # run_forever handles its own failures; reaching this means a bug. Keep the
            # process alive (the API may still serve) and make the failure visible.
            logger.exception("worker_crashed")
