"""``/squad/v1/session``: the web front's squad session — create, cancel and follow it live.

- ``POST`` (SRUN-01..07, spec ``api-ai-squad-v4-session-run``): create.
- ``GET /{id}``: the consolidated session the canvas opens (the legacy ``/squad/sessions/{id}``).
- ``POST /{id}/cancel``, ``POST /{id}/stream/ticket`` and ``GET /{id}/stream`` (SSC-01..10,
  spec ``api-ai-squad-v4-session-stream-cancel``): the legacy ``/squad/v2/sessions/{id}/…``.
- wave 2 of the ``graph`` engine (RT-01..RT-05, spec ``api-ai-squad-v4-motor-langgraph-
  entregavel``), the canvas actions with the legacy bodies: ``POST``/``GET /{id}/chat``,
  ``PATCH``/``DELETE /{id}``, ``POST /{id}/rerun`` and ``GET /squad/v1/knowledge/{dossie}/
  {arquivo}`` (the source chips). All with JWT: only ``/stream`` is public at the gateway.
- the phase gate (HITL-08, HITL-09, spec ``api-ai-squad-v4-hitl-pausa-da-fase``): the detail's
  ``paused_gate`` and ``POST /{id}/approve`` (the legacy v1 ``/squad/sessions/{id}/approve``).
- ``POST``/``DELETE /{id}/pause`` (PAU-02..PAU-13, spec ``api-ai-squad-v4-pausar-sessao``): pause
  the running session and resume it from where it stopped. Not ``/resume`` (the front's gate
  answer) nor ``/rerun`` (an ``error`` session), AD-5.
- new context with the session in course (CTX-01..15, same spec, Parte 2): ``POST /{id}/chat``
  answers ``{answer, destino, momento, efeito}`` (AD-15), ``GET /{id}/chat`` lists ``{role, text,
  destino, efeito}`` with the card's state (AD-14), and ``POST /{id}/context/{context_id}/choice``
  takes the option of the card (AD-16).
- ``GET /{id}/phases/{phase_id}/versions`` (VER-03, spec ``api-ai-squad-v4-versao-da-fase-
  refeita``): the versions of a phase's document, the current one and those a redo superseded.
- ``GET /{id}/llm-report`` (EX-01..EX-05, spec ``api-ai-squad-v4-exportar-relatorio-llm``): the
  session's LLM usage report as a ``.md`` download, ``mjv-admin`` only, with no model in it.

Create: the contract of the legacy ``POST /squad/v2/sessions`` (``apps/api-ai-squad/src/v2/routes/
sessions.py``): ``{challenge, squad, client_key?}`` in — an unknown field (``models``,
``hitl``) is a 422, never silently dropped —, ``{session_id, status, queue_position}`` out
(``queued`` with the runs of the tenant ahead, FILA-10/11), plus ``reused: true`` when an
ALIVE session with the same ``client_key`` is returned. The execution
is the v4 orchestration: the session is a run queued for the workers, ``session_id`` is its id.

Mounted at the root like the rest of the compat layer, kept out of the OpenAPI document.
"""

import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field
from sse_starlette.event import ServerSentEvent
from sse_starlette.sse import EventSourceResponse

from app.modules.orchestration.application.ports.inbound.runs import StartSessionCommand
from app.modules.orchestration.application.ports.inbound.session_actions import (
    ApproveGateCommand,
    ContextChoiceCommand,
)
from app.modules.orchestration.application.ports.inbound.session_stream import SessionStream
from app.modules.orchestration.domain.chat import ChatMessage, ChatReply
from app.modules.orchestration.domain.run_context import ContextChoice
from app.modules.orchestration.domain.session_stream import (
    SessionDetail,
    StreamGrant,
    deliverable_data,
    phase_data,
)
from app.modules.orchestration.domain.session_summary import legacy_status
from app.modules.orchestration.interfaces.http.dependencies import Orchestration
from app.shared.domain.errors import NotFoundError, UnauthorizedError
from app.shared.domain.ids import EntityId
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal

PATH = "/squad/v1/session"
DETAIL_PATH = PATH + "/{session_id}"
CANCEL_PATH = PATH + "/{session_id}/cancel"
TICKET_PATH = PATH + "/{session_id}/stream/ticket"
STREAM_PATH = PATH + "/{session_id}/stream"
CHAT_PATH = PATH + "/{session_id}/chat"
RERUN_PATH = PATH + "/{session_id}/rerun"
APPROVE_PATH = PATH + "/{session_id}/approve"
PAUSE_PATH = PATH + "/{session_id}/pause"
LLM_REPORT_PATH = PATH + "/{session_id}/llm-report"
CONTEXT_CHOICE_PATH = PATH + "/{session_id}/context/{context_id}/choice"
PHASE_VERSIONS_PATH = PATH + "/{session_id}/phases/{phase_id}/versions"
MARKDOWN = "text/markdown; charset=utf-8"
#: Same ceiling as the answer of ``/api/v1/runs/{id}/human-requests/{rid}/answer``.
MAX_GATE_TEXT = 20000
KNOWLEDGE_PATH = "/squad/v1/knowledge/{dossie}/{arquivo}"

#: Status answered by the cancel: the run is already ``CANCELLED``, but a task in flight still
#: finishes before the engine stops. Same word as the legacy, which the front does not read.
CANCELLING = "cancelling"
#: Status answered by the pause while the worker has not stopped yet (AD-2); ``paused`` once it
#: did (the stream's ``pause`` frame says when).
PAUSING = "pausing"
PING_SECONDS = 15
SESSION_NOT_FOUND = "sessão não encontrada"
CONTEXT_NOT_FOUND = "contexto não encontrado"

router = APIRouter(tags=["compat-library"])


class SessionRunIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge: str
    #: No default: a request without ``squad`` would run a squad nobody chose.
    squad: str
    #: Opt-in reuse: an ALIVE session of the tenant with the same key is returned.
    client_key: str | None = None
    #: Attachments sent before to ``/squad/v1/rag/attachments`` (RAG-02): the session's
    #: lenses search them first. Each must be an attachment of the caller's tenant.
    attachment_ids: list[UUID] = Field(default_factory=list, max_length=20)


@router.post(PATH, summary="Sessão: cria e enfileira a execução do squad para o desafio")
async def start_session_run(
    body: SessionRunIn, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    result = await orchestration.start_session.execute(
        StartSessionCommand(
            squad=body.squad,
            challenge=body.challenge,
            client_key=body.client_key,
            attachment_ids=tuple(body.attachment_ids),
        ),
        principal,
    )
    content: dict[str, object] = {
        "session_id": str(result.run_id),
        "status": result.status.value,
        # FILA-11: runs of the tenant ahead of a ``queued`` session, 0 otherwise.
        "queue_position": result.queue_position,
    }
    if result.reused:
        content["reused"] = True
    return JSONResponse(content=content)


@router.post(
    CANCEL_PATH, summary="Sessão: interrompe a execução (o motor para antes do próximo passo)"
)
async def cancel_session_run(
    session_id: str, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    run = await orchestration.cancel_run.execute(_run_id(session_id), principal)
    return JSONResponse(content={"session_id": str(run.id), "status": CANCELLING})


@router.post(PAUSE_PATH, summary="Sessão: pausa a execução (o motor para no próximo ponto seguro)")
async def pause_session_run(
    session_id: str, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    run = await orchestration.pause_run.execute(_run_id(session_id), principal)
    status = PAUSING if run.is_pausing(datetime.now(UTC)) else legacy_status(run.status).value
    return JSONResponse(content={"session_id": str(run.id), "status": status})


@router.delete(PAUSE_PATH, summary="Sessão: retoma a sessão pausada de onde parou")
async def unpause_session_run(
    session_id: str, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    result = await orchestration.unpause_run.execute(_run_id(session_id), principal)
    return JSONResponse(
        content={
            "session_id": str(result.run.id),
            # FILA-10: ``queued`` with the runs of the tenant ahead, else ``running``.
            "status": legacy_status(result.run.status, result.queue_position).value,
            "queue_position": result.queue_position,
        }
    )


@router.get(DETAIL_PATH, summary="Sessão: estado consolidado (fases concluídas e entregável)")
async def get_session_detail(
    session_id: str, principal: ReadPrincipal, orchestration: Orchestration
) -> JSONResponse:
    """The legacy ``GET /squad/sessions/{id}`` body (``SquadSessionDetail`` of the front),
    from the same view the stream sends. ⚠ Registered AFTER ``GET /squad/v1/session/triage``
    (``compat_routers`` order), so ``triage`` never reaches here as an id."""
    detail = await orchestration.get_session_detail.execute(_run_id(session_id), principal)
    return JSONResponse(content=_detail_body(detail))


def _detail_body(detail: SessionDetail) -> dict[str, object]:
    body: dict[str, object] = {
        "session_id": detail.session_id,
        "squad": detail.squad,
        "squad_slug": detail.squad_slug,
        "recipe": "",
        "challenge": detail.challenge,
        # SDC-01: the attachments' context the engine uses (read only), ``null`` without one.
        "challenge_context": detail.challenge_context,
        "status": detail.status.value,
        # FILA-11: runs of the tenant ahead of a ``queued`` session, 0 otherwise.
        "queue_position": detail.queue_position,
        "error": detail.error,
        "paused_gate": detail.paused_gate.to_json() if detail.paused_gate is not None else None,
        # PAU-15 (AD-7): a ``paused`` session whose worker has not stopped yet.
        "pausing": detail.pausing,
        # The same body as the ``phase`` frames (LG-50: with the v2 degradation fields on
        # ``graph`` runs).
        "artifacts": [phase_data(phase) for phase in detail.phases],
        "readout": detail.readout,
        # ST-01: the rendered template deliverable of a done ``graph`` run (legacy v2
        # ``SessionResult.deliverable``), else ``null`` (no template, render failed, ``loop``).
        "deliverable": (
            deliverable_data(detail.deliverable) if detail.deliverable is not None else None
        ),
    }
    if detail.readout_format is not None:
        body["readout_format"] = detail.readout_format
    if detail.deliverable_layout is not None:
        body["deliverable_layout"] = dict(detail.deliverable_layout)
    return body


class ChatIn(BaseModel):
    question: str


class RenameIn(BaseModel):
    challenge: str


@router.post(CHAT_PATH, summary="Sessão: pergunta sobre o resultado (chat de acompanhamento)")
async def ask_session_chat(
    session_id: str, body: ChatIn, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    reply = await orchestration.ask_session_chat.execute(
        _run_id(session_id), body.question, principal
    )
    return JSONResponse(content=_reply_body(reply))


def _reply_body(reply: ChatReply) -> dict[str, object]:
    """AD-15 (the body of nota 43, which the front reads): ``destino`` ``pergunta`` or
    ``contexto_novo``; ``momento`` ``rodando``/``pausada`` or ``null``; ``efeito`` the card
    (``escolha_contexto``), an accepted context (``contexto``) or ``null``."""
    return {
        "answer": reply.answer,
        "destino": reply.intent.value,
        "momento": reply.moment,
        "efeito": reply.effect,
    }


def _message_body(message: ChatMessage) -> dict[str, object]:
    """A stored message (AD-14): ``destino``/``efeito`` are ``null`` on the user's messages
    and on the answers stored before them."""
    return {
        "role": message.role.value,
        "text": message.text,
        "destino": message.intent.value if message.intent is not None else None,
        "efeito": message.effect,
    }


@router.get(CHAT_PATH, summary="Sessão: histórico do chat")
async def get_session_chat(
    session_id: str, principal: ReadPrincipal, orchestration: Orchestration
) -> JSONResponse:
    messages = await orchestration.get_session_chat.execute(_run_id(session_id), principal)
    return JSONResponse(content=[_message_body(message) for message in messages])


_CHOICE_OPTIONS: dict[str, ContextChoice] = {
    "adiante": ContextChoice.AHEAD,
    "refazer": ContextChoice.REDO,
}


class ContextChoiceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    opcao: Literal["adiante", "refazer"]
    #: 1-based; required with ``refazer`` (the use case answers 422 without it).
    desde_fase: int | None = None


@router.post(
    CONTEXT_CHOICE_PATH,
    summary="Sessão: aplica a escolha do card de contexto novo (só dali em diante ou refazer)",
)
async def choose_session_context(
    session_id: str,
    context_id: str,
    body: ContextChoiceIn,
    principal: WritePrincipal,
    orchestration: Orchestration,
) -> JSONResponse:
    """AD-16: ``{opcao, desde_fase?}`` in; ``{session_id, status, opcao, desde_fase, fase,
    mensagem}`` out, ``desde_fase``/``fase`` (1-based number and key) ``null`` when only the
    deliverable reads the context. 404 (tenant, context of another run), 409 (session not in
    course, gate, card already chosen or expired), 422 (``desde_fase``)."""
    result = await orchestration.choose_context.execute(
        _run_id(session_id),
        ContextChoiceCommand(
            context_id=_context_id(context_id),
            choice=_CHOICE_OPTIONS[body.opcao],
            from_phase=body.desde_fase,
        ),
        principal,
    )
    return JSONResponse(
        content={
            "session_id": str(result.run.id),
            "status": legacy_status(result.run.status).value,
            "opcao": body.opcao,
            "desde_fase": result.from_phase,
            "fase": result.phase_key,
            "mensagem": result.message,
        }
    )


@router.patch(DETAIL_PATH, summary="Sessão: renomeia o desafio exibido")
async def rename_session(
    session_id: str, body: RenameIn, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    run_id = _run_id(session_id)
    challenge = await orchestration.rename_session.execute(run_id, body.challenge, principal)
    return JSONResponse(content={"session_id": str(run_id), "challenge": challenge})


@router.delete(DETAIL_PATH, summary="Sessão: exclui a sessão com fases, entregável e chat")
async def delete_session(
    session_id: str, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    run_id = _run_id(session_id)
    await orchestration.delete_session.execute(run_id, principal)
    return JSONResponse(content={"deleted": str(run_id)})


@router.post(RERUN_PATH, summary="Sessão: retoma uma sessão com erro (a cancelada é final)")
async def rerun_session(
    session_id: str, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    result = await orchestration.rerun_session.execute(_run_id(session_id), principal)
    return JSONResponse(
        content={
            "session_id": str(result.run_id),
            "status": result.status.value,
            "resumed_from_phases": result.resumed_from_phases,
            "queue_position": result.queue_position,
        }
    )


class ApproveIn(BaseModel):
    """The legacy v1 ``ApproveGate``: the adjustment typed at the gate and/or the confirmed
    winner (decision gate); both optional — an empty body just approves."""

    model_config = ConfigDict(extra="forbid")

    adjustment: str | None = Field(default=None, max_length=MAX_GATE_TEXT)
    winner: str | None = Field(default=None, max_length=MAX_GATE_TEXT)


@router.post(APPROVE_PATH, summary="Sessão: aprova a pausa da fase e retoma da fase seguinte")
async def approve_session_gate(
    session_id: str, body: ApproveIn, principal: WritePrincipal, orchestration: Orchestration
) -> JSONResponse:
    status = await orchestration.approve_session_gate.execute(
        ApproveGateCommand(
            run_id=_run_id(session_id), adjustment=body.adjustment, winner=body.winner
        ),
        principal,
    )
    return JSONResponse(content={"session_id": session_id, "status": status.value})


@router.get(PHASE_VERSIONS_PATH, summary="Sessão: versões do documento de uma fase refeita")
async def list_phase_versions(
    session_id: str, phase_id: str, principal: ReadPrincipal, orchestration: Orchestration
) -> JSONResponse:
    """VER-03: newest first; ``atual`` marks the version the engine uses. ``[]`` for a phase
    with no document; 404 for a session of another tenant."""
    versions = await orchestration.list_phase_versions.execute(
        _run_id(session_id), phase_id, principal
    )
    return JSONResponse(
        content={
            "phase_id": phase_id,
            "versions": [
                {
                    "version": v.version,
                    "text": v.text,
                    "atual": v.superseded_at is None,
                    "created_at": v.created_at.isoformat(),
                    "superseded_at": v.superseded_at.isoformat() if v.superseded_at else None,
                }
                for v in versions
            ],
        }
    )


@router.get(LLM_REPORT_PATH, summary="Sessão: relatório de uso da LLM (Markdown, só mjv-admin)")
async def export_session_llm_report(
    session_id: str, principal: ReadPrincipal, orchestration: Orchestration
) -> Response:
    """The report as a download (EX-01). The role check (403) and the tenant scope (404)
    are the use case's; the filename is ASCII, so it goes in the header as is."""
    filename, markdown = await orchestration.export_llm_usage_report.execute(
        _run_id(session_id), principal
    )
    return Response(
        content=markdown,
        media_type=MARKDOWN,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(KNOWLEDGE_PATH, summary="Fonte: a slice de dossiê citada no entregável")
async def get_knowledge_slice(
    dossie: str, arquivo: str, principal: ReadPrincipal, orchestration: Orchestration
) -> JSONResponse:
    found = await orchestration.get_knowledge_slice.execute(dossie, arquivo, principal)
    return JSONResponse(
        content={
            "ref": found.ref,
            "dossie": found.dossie,
            "arquivo": found.arquivo,
            "titulo": found.titulo,
            "markdown": found.markdown,
        }
    )


class StreamTicketOut(BaseModel):
    ticket: str
    expires_in: int


@router.post(TICKET_PATH, summary="Sessão: ticket de uso único para abrir o stream")
async def issue_session_stream_ticket(
    session_id: str, principal: ReadPrincipal, orchestration: Orchestration
) -> StreamTicketOut:
    issued = await orchestration.issue_stream_ticket.execute(_run_id(session_id), principal)
    return StreamTicketOut(ticket=issued.ticket, expires_in=issued.expires_in)


@router.get(STREAM_PATH, summary="Sessão: acompanhamento ao vivo (SSE), aberto por ticket")
async def stream_session_run(
    session_id: str, orchestration: Orchestration, ticket: str = ""
) -> EventSourceResponse:
    """No JWT: the ``EventSource`` sends no header, so the gateway lets this path through and
    the ticket in the query is the barrier — checked (and consumed) BEFORE the stream opens."""
    try:
        run_id = _run_id(session_id)
    except NotFoundError:
        raise UnauthorizedError("ticket inválido ou expirado") from None
    stream = orchestration.session_stream
    grant = await stream.redeem(run_id, ticket)
    return EventSourceResponse(_messages(stream, grant), ping=PING_SECONDS)


async def _messages(stream: SessionStream, grant: StreamGrant) -> AsyncIterator[ServerSentEvent]:
    async for frame in stream.frames(grant):
        yield ServerSentEvent(data=json.dumps(frame.data, ensure_ascii=False), event=frame.event)


def _context_id(context_id: str) -> EntityId:
    """The context id of the path; a malformed one is not found."""
    try:
        return UUID(context_id)
    except ValueError:
        raise NotFoundError(CONTEXT_NOT_FOUND) from None


def _run_id(session_id: str) -> EntityId:
    """The run id of the path; a malformed one (e.g. a legacy 12-hex id) is not found."""
    try:
        return UUID(session_id)
    except ValueError:
        raise NotFoundError(SESSION_NOT_FOUND) from None
