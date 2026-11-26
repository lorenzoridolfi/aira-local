"""``/squad/v1/rag/*``: the client's knowledge base (spec ``api-ai-squad-v4-rag-do-cliente``).

- ``POST /attachments?filename=`` (RAG-01, ANX-01): the body is the raw file, streamed to the
  object storage in parts; its text goes to the RAG later (ingested in the background). The
  route is out of the request body limit (:data:`BODY_LIMIT_EXEMPT`): its limit is
  ``ATTACHMENT_MAX_BYTES``, imposed by the use case (413 before reading when the declared
  ``Content-Length`` already exceeds it).
- ``GET /documents`` and ``GET``/``DELETE /documents/{id}`` (RAG-08): the client's
  attachments and deliverables.
- ``POST /attachments/{id}/events/ticket`` and ``GET /attachments/{id}/events?ticket=``
  (ANX-02, 25-30, design §3.7): the attachment's processing, live (SSE). The ticket is minted
  with the JWT (404 for a document that is not an attachment of the tenant) and freezes
  ``{tenant, document}``; the stream has no JWT (the ``EventSource`` sends no header), the
  single-use ticket is the barrier (401 when invalid or of another document).
- ``POST /search`` (RAG-09, ANX-51): one space per call, ``space`` required: the given
  attachments of the tenant (404 for one that is not), or the deliverable of one of its
  sessions (404 without one; an empty list while it is not ``READY``).

The tenant is the caller's (``x-customer-id`` for an ``mjv-admin``, D-2); everything answers
only for that tenant (RAG-07). Writing needs ``runs:write`` and reading ``runs:read``, as the
rest of the session routes. Mounted at the root with the compat layer, out of the OpenAPI
document; ``/squad/v1/knowledge/{dossie}/{arquivo}`` (the deliverable source chips) is
another route and stays as it is.
"""

import json
from collections.abc import AsyncIterator
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request, status
from fastapi.responses import Response
from pydantic import BaseModel
from sse_starlette.event import ServerSentEvent
from sse_starlette.sse import EventSourceResponse

from app.modules.dossiers.application.ports.providers import AttachmentGrant
from app.modules.dossiers.application.use_cases.attachment_events import AttachmentEventsUseCase
from app.modules.dossiers.application.use_cases.attachments import AttachmentStreamMeta
from app.modules.dossiers.domain.document import DocumentKind
from app.modules.dossiers.interfaces.http.dependencies import Dossiers
from app.modules.dossiers.interfaces.http.rag_schemas import (
    AttachmentsSearchIn,
    KnowledgeDocumentDetailOut,
    KnowledgeDocumentOut,
    KnowledgePassageOut,
    KnowledgeSearchIn,
)
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal

PREFIX = "/squad/v1/rag"
ATTACHMENTS_PATH = f"{PREFIX}/attachments"
PING_SECONDS = 15
BODY_LIMIT_EXEMPT = frozenset({("POST", ATTACHMENTS_PATH)})
"""Routes the ``BodySizeLimitMiddleware`` lets through (design §3.1)."""

router = APIRouter(prefix=PREFIX, tags=["compat-rag"])


@router.post(
    "/attachments",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=KnowledgeDocumentOut,
    summary="Anexo do usuário: guarda o original e indexa o texto no RAG do cliente",
)
async def upload_attachment(
    request: Request,
    filename: Annotated[
        str, Query(min_length=1, description="Nome do arquivo (PDF, DOCX, MD, TXT)")
    ],
    principal: WritePrincipal,
    dossiers: Dossiers,
) -> KnowledgeDocumentOut:
    declared = request.headers.get("content-length")
    meta = AttachmentStreamMeta(
        filename=filename,
        media_type=request.headers.get("content-type"),
        content_length=int(declared) if declared is not None and declared.isdigit() else None,
    )
    document = await dossiers.stream_attachment.execute(meta, request.stream(), principal)
    return KnowledgeDocumentOut.from_document(document)


class AttachmentTicketOut(BaseModel):
    ticket: str
    expires_in: int


@router.post(
    "/attachments/{document_id}/events/ticket",
    summary="Anexo: ticket de uso único para acompanhar o processamento",
)
async def issue_attachment_events_ticket(
    document_id: UUID, principal: ReadPrincipal, dossiers: Dossiers
) -> AttachmentTicketOut:
    issued = await dossiers.issue_attachment_ticket.execute(document_id, principal)
    return AttachmentTicketOut(ticket=issued.ticket, expires_in=issued.expires_in)


@router.get(
    "/attachments/{document_id}/events",
    summary="Anexo: processamento ao vivo (SSE), aberto por ticket",
)
async def attachment_events(
    document_id: UUID, dossiers: Dossiers, ticket: str = ""
) -> EventSourceResponse:
    """The ticket is checked (and consumed) BEFORE the stream opens."""
    events = dossiers.attachment_events
    grant = await events.redeem(document_id, ticket)
    return EventSourceResponse(_messages(events, grant), ping=PING_SECONDS)


async def _messages(
    events: AttachmentEventsUseCase, grant: AttachmentGrant
) -> AsyncIterator[ServerSentEvent]:
    async for frame in events.frames(grant):
        yield ServerSentEvent(data=json.dumps(frame.data, ensure_ascii=False), event=frame.event)


@router.get(
    "/documents",
    response_model=list[KnowledgeDocumentOut],
    summary="Anexos e entregáveis do cliente, do mais novo ao mais antigo",
)
async def list_documents(
    principal: ReadPrincipal,
    dossiers: Dossiers,
    kind: Annotated[DocumentKind | None, Query()] = None,
) -> list[KnowledgeDocumentOut]:
    documents = await dossiers.list_knowledge_documents.execute(principal, kind=kind)
    return [KnowledgeDocumentOut.from_document(d) for d in documents]


@router.get(
    "/documents/{document_id}",
    response_model=KnowledgeDocumentDetailOut,
    summary="Um documento do cliente; para anexo, com link temporário do original",
)
async def get_document(
    document_id: UUID, principal: ReadPrincipal, dossiers: Dossiers
) -> KnowledgeDocumentDetailOut:
    view = await dossiers.get_knowledge_document.execute(document_id, principal)
    return KnowledgeDocumentDetailOut.from_view(view)


@router.delete(
    "/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Apaga o documento, os trechos indexados e o original",
)
async def delete_document(
    document_id: UUID, principal: WritePrincipal, dossiers: Dossiers
) -> Response:
    await dossiers.delete_knowledge_document.execute(document_id, principal)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/search",
    response_model=list[KnowledgePassageOut],
    summary="Busca num espaço do RAG do cliente: anexos dados ou o entregável de uma sessão",
)
async def search(
    body: KnowledgeSearchIn, principal: ReadPrincipal, dossiers: Dossiers
) -> list[KnowledgePassageOut]:
    use_case = dossiers.search_knowledge
    if isinstance(body, AttachmentsSearchIn):
        passages = await use_case.attachments(
            body.query, principal, attachment_ids=body.attachment_ids, top_k=body.top_k
        )
    else:
        passages = await use_case.deliverable(
            body.query, principal, run_id=body.session_id, top_k=body.top_k
        )
    return [KnowledgePassageOut.from_passage(p) for p in passages]
