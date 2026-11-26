"""``GET /squad/v1/session``: the session history of the web front's library (LIB-03).

The body is the legacy ``GET /squad/sessions`` one (``apps/api-ai-squad/src/routes/
sessions.py``), which the front's ``SquadSessionSummary`` reads: a BARE list, snake_case,
newest first, unpaged — ``{id, squad, squad_slug, recipe, challenge, status, created,
queue_position}`` per run of the caller's tenant (``queue_position``: runs of the tenant ahead
of a ``queued`` one, 0 otherwise; FILA-11). Only the path changes (``/squad/v1``, mounted at
the root like the rest of the compat layer, kept out of the OpenAPI document).

The tenant is ``principal.tenant_id``: a cross-tenant role (``mjv-admin``) reads the
``x-customer-id`` customer, every other caller its token's tenant. The run's tenant, raw input,
limits and usage never leave.
"""

from datetime import datetime

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.modules.orchestration.domain.session_summary import SessionSummary
from app.modules.orchestration.interfaces.http.dependencies import Orchestration
from app.shared.interfaces.http.auth import ReadPrincipal

PATH = "/squad/v1/session"

router = APIRouter(tags=["compat-library"])


class SessionSummaryOut(BaseModel):
    id: str
    squad: str
    squad_slug: str
    recipe: str
    challenge: str
    #: ``running | awaiting | done | error | interrupted | queued`` (``SessionStatus``).
    status: str
    created: datetime
    queue_position: int

    @classmethod
    def from_domain(cls, summary: SessionSummary) -> "SessionSummaryOut":
        return cls(
            id=str(summary.id),
            squad=summary.squad,
            squad_slug=summary.squad_slug,
            recipe=summary.recipe,
            challenge=summary.challenge,
            status=summary.status.value,
            created=summary.created,
            queue_position=summary.queue_position,
        )


@router.get(PATH, summary="Biblioteca: histórico de sessões (runs) do tenant")
async def list_sessions(principal: ReadPrincipal, orchestration: Orchestration) -> JSONResponse:
    summaries = await orchestration.list_session_summaries.execute(principal)
    body = [SessionSummaryOut.from_domain(s).model_dump(mode="json") for s in summaries]
    return JSONResponse(content=body)
