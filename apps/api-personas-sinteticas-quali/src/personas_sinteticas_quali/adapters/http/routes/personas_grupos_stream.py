"""SSE de longa duração da lista de grupos. Montado sob /personas SEM guard.

A auth aqui é só o ticket de curta duração (query param `ticket`) — o EventSource
do browser não envia headers customizados, então não há get_current_user_id.
TicketInvalido → 401 via error_handlers.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from starlette.responses import StreamingResponse

from personas_sinteticas_quali.application.grupos_stream_service import GruposStreamService
from personas_sinteticas_quali.dependencies import get_grupos_stream_service

router = APIRouter()


@router.get("/grupos/stream")
async def stream_grupos(
    ticket: str,
    request: Request,
    stream: GruposStreamService = Depends(get_grupos_stream_service),
):
    sub, tenant_id = await stream.validar(ticket)  # TicketInvalido → 401 (handler)
    return StreamingResponse(
        stream.stream_eventos(sub, tenant_id, request),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
