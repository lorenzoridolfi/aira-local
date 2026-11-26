"""Server-Sent Events of a run's progress (FONTE §10, §13).

Events come from the run stream in Redis, in publication order. ``Last-Event-ID`` resumes
after the given event. The stream ends once the run is terminal and every event was sent;
while the run is active it waits for new events, with keep-alive pings. Without Redis the
endpoint answers 503 and clients fall back to polling ``GET /runs/{id}``.
"""

import json
import logging
from collections.abc import AsyncIterator
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header
from sse_starlette.event import ServerSentEvent
from sse_starlette.sse import EventSourceResponse

from app.modules.orchestration.application.ports.outbound.messaging import (
    EventStreamUnavailableError,
    RunEvent,
    RunEventType,
)
from app.modules.orchestration.domain.run import TERMINAL_STATUSES
from app.modules.orchestration.interfaces.http.dependencies import Orchestration, OrchestrationApi
from app.modules.orchestration.interfaces.http.schemas import RunEventOut
from app.shared.application.principal import Principal
from app.shared.domain.errors import ServiceUnavailableError
from app.shared.domain.ids import EntityId
from app.shared.interfaces.http.auth import ReadPrincipal
from app.shared.interfaces.http.problems import COMMON_PROBLEMS, problem_example

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/runs", tags=["events"], responses=COMMON_PROBLEMS)

BLOCK_SECONDS = 5.0
PING_SECONDS = 15
BATCH = 100
TERMINAL_EVENTS = frozenset(
    {RunEventType.RUN_COMPLETED, RunEventType.RUN_FAILED, RunEventType.RUN_CANCELLED}
)


def _message(event: RunEvent) -> ServerSentEvent:
    payload = RunEventOut(
        id=event.id,
        type=event.type.value,
        run_id=event.run_id,
        timestamp=event.timestamp,
        data=dict(event.data),
    )
    return ServerSentEvent(
        data=json.dumps(payload.model_dump(mode="json")), event=event.type.value, id=event.id
    )


async def _read(
    orchestration: OrchestrationApi, run_id: EntityId, after: str | None, block: float
) -> list[RunEvent]:
    try:
        return await orchestration.events.read(
            run_id, after_id=after, block_seconds=block, limit=BATCH
        )
    except EventStreamUnavailableError:
        raise ServiceUnavailableError("event stream unavailable; poll GET /runs/{id}") from None


async def _stream(
    orchestration: OrchestrationApi,
    principal: Principal,
    run_id: EntityId,
    first: list[RunEvent],
    after: str | None,
) -> AsyncIterator[ServerSentEvent]:
    batch = first
    while True:
        for event in batch:
            yield _message(event)
            after = event.id
            if event.type in TERMINAL_EVENTS:
                return
        if not batch:
            view = await orchestration.get_run.execute(run_id, principal)
            if view.run.status in TERMINAL_STATUSES:
                # A terminal run whose final event was not published (degraded publisher):
                # nothing else will come.
                return
        try:
            batch = await _read(orchestration, run_id, after, BLOCK_SECONDS)
        except ServiceUnavailableError:
            logger.warning("run_event_stream_lost", extra={"run_id": str(run_id)})
            return


@router.get(
    "/{run_id}/events",
    summary="Stream SSE de eventos de progresso do run",
    description=(
        "Cada mensagem tem `id`, `event` (tipo) e `data` (JSON com `id`, `type`, `run_id`, "
        "`timestamp`, `data`). Envie `Last-Event-ID` para retomar depois do último recebido."
    ),
    response_class=EventSourceResponse,
    responses={
        200: {
            "description": "Stream `text/event-stream`",
            "content": {
                "text/event-stream": {
                    "example": (
                        "id: 1759700000000-0\nevent: run.started\n"
                        'data: {"id": "1759700000000-0", "type": "run.started", ...}\n\n'
                    )
                }
            },
        },
        404: problem_example(404, "not_found", "run not found"),
        503: problem_example(503, "service_unavailable", "event stream unavailable"),
    },
)
async def run_events(
    run_id: UUID,
    principal: ReadPrincipal,
    orchestration: Orchestration,
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID", max_length=64)] = None,
) -> EventSourceResponse:
    await orchestration.get_run.execute(run_id, principal)  # 404 for other tenants
    # Read once before answering: an unavailable stream must be a 503, not an empty 200.
    first = await _read(orchestration, run_id, last_event_id, 0)
    return EventSourceResponse(
        _stream(orchestration, principal, run_id, first, last_event_id), ping=PING_SECONDS
    )
