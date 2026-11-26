"""``ApiAppUsagePublisher``: the cost ledger over ``POST {api-app}/internal/llm-usage`` (LU-07).

Port of the legacy ``UsageSink`` (``apps/api-ai-squad-old/src/llm/usage.py``) from a thread to
``asyncio``, with the same parameters — the quali service publishes to the same endpoint, and
diverging would make the behaviour under a degraded api-app depend on who is calling. Three
defences, so that measuring cost never costs the generation:

1. a queue and ONE dispatcher task: ``publish`` is ``put_nowait`` and never blocks; inline,
   the worst case (3 attempts + backoff) would add seconds to every LLM call;
2. retries with backoff only on transient failures (timeout, connection, 5xx); a 4xx is a
   broken contract, resending the same body gets the same answer;
3. a circuit breaker: 5 failures in a row open it for 30 s, and the events of that window are
   dropped without network I/O.

What it does NOT do: recover a lost event. There is no DLQ nor disk buffer; every loss is
logged.
"""

import asyncio
import contextlib
import logging
import time
from collections.abc import Awaitable, Callable

import httpx

from app.modules.orchestration.application.ports.outbound.usage import UsageEvent

logger = logging.getLogger(__name__)

PATH = "/internal/llm-usage"
MAX_ATTEMPTS = 3
BACKOFF_SECONDS = (0.25, 0.75)
"""The wait BEFORE the 2nd and the 3rd attempt."""
FAILURES_TO_OPEN = 5
OPEN_SECONDS = 30.0
QUEUE_MAXSIZE = 1000
"""~300 B per event; a big session makes 100-300 of them. The queue only fills when the
api-app is slow AND several sessions run at once — exactly when dropping is right."""
QUEUE_FULL_LOG_INTERVAL_SECONDS = 30.0
REQUEST_TIMEOUT_SECONDS = 2.0
CLOSE_TIMEOUT_SECONDS = 3.0
_OK = frozenset({200, 201})


class ApiAppUsagePublisher:
    def __init__(
        self,
        base_url: str,
        *,
        timeout: float = REQUEST_TIMEOUT_SECONDS,
        maxsize: int = QUEUE_MAXSIZE,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        monotonic: Callable[[], float] = time.monotonic,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.url = f"{base_url.rstrip('/')}{PATH}"
        self._sleep = sleep
        self._monotonic = monotonic
        self._queue: asyncio.Queue[UsageEvent] = asyncio.Queue(maxsize=maxsize)
        # One shared client: a client per event would pay the TCP/TLS handshake every time.
        self._client = httpx.AsyncClient(timeout=timeout, transport=transport)
        self._task: asyncio.Task[None] | None = None
        self._closed = False
        self._consecutive_failures = 0
        self._open_until = 0.0
        self._dropped_queue_full = 0
        # ``-inf`` so the FIRST drop always logs, whatever the origin of the injected clock.
        self._last_queue_full_log = float("-inf")

    # ── hot path: runs on every LLM call ────────────────────────────────────

    def publish(self, event: UsageEvent) -> None:
        """Enqueue without blocking and without raising; a full queue drops the NEW event
        (the oldest is already on its way)."""
        try:
            if self._closed:
                logger.warning("usage_publish_after_close", extra={"event_key": event.event_key})
                return
            self._ensure_dispatcher()
            self._queue.put_nowait(event)
        except asyncio.QueueFull:
            self._log_queue_full()
        except Exception:
            logger.warning("usage_enqueue_failed", exc_info=True)

    def _ensure_dispatcher(self) -> None:
        # Created on the first event, inside the running loop (the container is built
        # before the loop that serves requests and runs the worker).
        if self._task is None or self._task.done():
            self._task = asyncio.get_running_loop().create_task(
                self._dispatch_loop(), name="llm-usage-publisher"
            )

    def _log_queue_full(self) -> None:
        self._dropped_queue_full += 1
        now = self._monotonic()
        if now - self._last_queue_full_log < QUEUE_FULL_LOG_INTERVAL_SECONDS:
            return
        self._last_queue_full_log = now
        logger.error(
            "usage_queue_full",
            extra={"dropped_total": self._dropped_queue_full, "maxsize": self._queue.maxsize},
        )

    # ── dispatcher: one task, off the engine's path ─────────────────────────

    async def _dispatch_loop(self) -> None:
        while True:
            event = await self._queue.get()
            try:
                await self._dispatch(event)
            except Exception:
                logger.warning("usage_dispatch_failed", exc_info=True)
            finally:
                self._queue.task_done()

    async def _dispatch(self, event: UsageEvent) -> None:
        if not event.tenant_id:
            logger.error(
                "usage_tenant_missing",
                extra={"event_key": event.event_key, "operation": event.operation},
            )
            return
        if self._monotonic() < self._open_until:
            logger.warning(
                "usage_publish_skipped",
                extra={"reason": "circuit_open", "event_key": event.event_key},
            )
            return
        await self._post_with_retries(event)

    async def _post_with_retries(self, event: UsageEvent) -> None:
        """One pass counts as ONE breaker failure, not one per attempt."""
        payload = event.to_payload()
        log = {
            "event_key": event.event_key,
            "correlation_id": event.correlation_id,
            "operation": event.operation,
        }
        for attempt in range(MAX_ATTEMPTS):
            try:
                response = await self._client.post(self.url, json=payload)
            except httpx.HTTPError as error:
                if await self._wait_or_give_up(attempt):
                    continue
                logger.error(
                    "usage_publish_failed",
                    extra={**log, "attempts": MAX_ATTEMPTS, "error_type": type(error).__name__},
                )
                self._failure(event.event_key)
                return
            if response.status_code in _OK:
                self._consecutive_failures = 0
                self._open_until = 0.0
                return
            if response.status_code < 500:
                logger.error(
                    "usage_publish_rejected", extra={**log, "status": response.status_code}
                )
                self._failure(event.event_key)
                return
            if await self._wait_or_give_up(attempt):
                continue
            logger.error(
                "usage_publish_failed",
                extra={**log, "attempts": MAX_ATTEMPTS, "status": response.status_code},
            )
            self._failure(event.event_key)
            return

    async def _wait_or_give_up(self, attempt: int) -> bool:
        if attempt >= MAX_ATTEMPTS - 1:
            return False
        await self._sleep(BACKOFF_SECONDS[attempt])
        return True

    def _failure(self, event_key: str) -> None:
        self._consecutive_failures += 1
        if self._consecutive_failures >= FAILURES_TO_OPEN:
            self._open_until = self._monotonic() + OPEN_SECONDS
            logger.error(
                "usage_circuit_open",
                extra={
                    "failures": self._consecutive_failures,
                    "window_seconds": OPEN_SECONDS,
                    "event_key": event_key,
                },
            )

    # ── shutdown ────────────────────────────────────────────────────────────

    async def aclose(self, grace_seconds: float = CLOSE_TIMEOUT_SECONDS) -> None:
        """Drain what fits in ``grace_seconds``, then stop. Idempotent. The ceiling is what keeps
        this compatible with the Fargate SIGTERM; the tail that does not fit is logged."""
        if self._closed:
            return
        self._closed = True
        try:
            if self._task is not None and not self._task.done():
                try:
                    await asyncio.wait_for(self._queue.join(), grace_seconds)
                except TimeoutError:
                    logger.error("usage_close_timeout", extra={"pending": self._queue.qsize()})
                self._task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await self._task
        finally:
            await self._client.aclose()
