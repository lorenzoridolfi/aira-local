"""Adapters used when no Redis is configured at all (``REDIS_URL`` and ``REDIS_SECRET_ARN``
unset, typically local runs without the cache).

They implement the same degraded behaviour the Redis adapters fall back to when the cache is
down (FONTE §9): workers poll Postgres, events are not published (SSE answers 503) and
idempotency relies only on ``orch_run.client_request_id``.
"""

import asyncio
from datetime import datetime, timedelta
from uuid import UUID

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEvent,
    RunEventType,
)
from app.modules.orchestration.domain.json_types import JsonObject


class PollingWorkNotifier:
    """Notifications go nowhere; waiting just sleeps the polling interval."""

    async def notify(self, run_id: UUID) -> None:
        return None

    async def wait_for_work(self, timeout_seconds: float) -> bool:
        await asyncio.sleep(timeout_seconds)
        return False


class DisabledRunEventPublisher:
    async def publish(
        self, run_id: UUID, type: RunEventType, data: JsonObject, *, timestamp: datetime
    ) -> RunEvent | None:
        return None

    async def expire(self, run_id: UUID, *, after: timedelta) -> None:
        return None


class DisabledRunEventReader:
    async def read(
        self,
        run_id: UUID,
        *,
        after_id: str | None,
        block_seconds: float,
        limit: int = 100,
    ) -> list[RunEvent]:
        raise EventStreamUnavailableError("event stream disabled: no Redis configured")


class DisabledIdempotencyStore:
    """No fast path: ``StartRun`` falls back to the unique ``client_request_id``."""

    async def get(self, key: str) -> UUID | None:
        return None

    async def put_if_absent(self, key: str, run_id: UUID, *, ttl: timedelta) -> bool:
        return False
