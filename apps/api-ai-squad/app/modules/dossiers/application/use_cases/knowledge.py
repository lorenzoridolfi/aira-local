"""The client corpus (spec ``api-ai-squad-v4-rag-do-cliente``): attachments the user sends,
deliverables of the finished sessions, and the search over them plus the client's dossiers.

Isolation (RAG-07): the tenant always comes from the authenticated principal (routes) or from
the run (engine, through :class:`~app.modules.dossiers.application.facade.KnowledgeFacade`),
never from a body or the model. A document of another tenant answers 404, never 403, so a
guessed id does not even confirm it exists. An ``mjv-admin`` acts for the client chosen with
``x-customer-id`` (D-2); without one (``unscoped``) there is no client to read, so 400.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from uuid import UUID

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch, SearchHit
from app.modules.dossiers.application.ports.providers import (
    IngestionScheduler,
    ObjectStorage,
    StorageError,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.knowledge import (
    MAX_SESSION_ATTACHMENTS,
    AttachmentKeys,
    KnowledgeScope,
)
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import (
    BadRequestError,
    ConflictError,
    NotFoundError,
    ValidationError,
)

logger = logging.getLogger(__name__)

MAX_TOP_K = 50
MAX_TITLE_CHARS = 200
DOCUMENT_NOT_FOUND = "document not found"


def require_customer(principal: Principal) -> str:
    """The tenant whose corpus the caller reads or writes (RAG-10)."""
    if principal.unscoped:
        raise BadRequestError("choose the client with x-customer-id to use its knowledge base")
    return principal.tenant_id


@dataclass(frozen=True, slots=True)
class KnowledgePassage:
    """A retrieved passage with its source label (what the lens cites)."""

    chunk_id: str
    document_id: str
    title: str
    kind: str
    section_path: tuple[str, ...]
    content: str
    score: float


@dataclass(frozen=True, slots=True)
class KnowledgeDocumentView:
    document: Document
    download_url: str | None


async def passages_of(
    uow_factory: UnitOfWorkFactory[DossierUnitOfWork], hits: Sequence[SearchHit]
) -> list[KnowledgePassage]:
    """The hits with the title and kind of their documents, in the same order."""
    if not hits:
        return []
    async with uow_factory() as uow:
        titles = await uow.documents.titles([h.chunk.document_id for h in hits])
    out: list[KnowledgePassage] = []
    for hit in hits:
        title, kind = titles.get(hit.chunk.document_id, ("documento", DocumentKind.DOSSIER))
        out.append(
            KnowledgePassage(
                chunk_id=str(hit.chunk.id),
                document_id=str(hit.chunk.document_id),
                title=title,
                kind=kind.value,
                section_path=hit.chunk.section_path,
                content=hit.chunk.content,
                score=hit.score,
            )
        )
    return out


async def _forget_object(storage: ObjectStorage, key: str) -> None:
    try:
        await storage.delete(key)
    except StorageError:
        logger.warning("attachment_orphan_object", extra={"storage_key": key})


class ListKnowledgeDocuments:
    def __init__(self, uow_factory: UnitOfWorkFactory[DossierUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, principal: Principal, *, kind: DocumentKind | None) -> list[Document]:
        tenant_id = require_customer(principal)
        if kind is DocumentKind.DOSSIER:
            raise ValidationError("dossier documents are listed by the library, not here")
        async with self._uow_factory() as uow:
            return await uow.documents.list_for_tenant(tenant_id=tenant_id, kind=kind)


class GetKnowledgeDocument:
    """RAG-08: the metadata and, for an attachment, a temporary link to the original."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        storage: ObjectStorage | None,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._storage = storage
        self._settings = settings

    async def execute(self, document_id: UUID, principal: Principal) -> KnowledgeDocumentView:
        tenant_id = require_customer(principal)
        async with self._uow_factory() as uow:
            document = await uow.documents.get_for_tenant(document_id, tenant_id=tenant_id)
        if document is None:
            raise NotFoundError(DOCUMENT_NOT_FOUND)
        url: str | None = None
        if document.storage_key and self._storage is not None:
            try:
                url = await self._storage.presigned_url(
                    document.storage_key,
                    filename=document.source_name or document.title,
                    expires_in=self._settings.attachment_url_ttl_seconds,
                )
            except StorageError:
                url = None  # the metadata still answers; the link is best effort
        return KnowledgeDocumentView(document=document, download_url=url)


class DeleteKnowledgeDocument:
    """RAG-08: the document and its chunks go in one transaction; its three objects (original,
    ``extracted.md``, ``summary.md``, ANX-32) after it, each best effort: an orphan object is
    logged, never a half-deleted document, and one failure does not stop the others."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        storage: ObjectStorage | None,
    ) -> None:
        self._uow_factory = uow_factory
        self._storage = storage

    async def execute(self, document_id: UUID, principal: Principal) -> None:
        tenant_id = require_customer(principal)
        async with self._uow_factory() as uow:
            document = await uow.documents.get_for_tenant(document_id, tenant_id=tenant_id)
            if document is None:
                raise NotFoundError(DOCUMENT_NOT_FOUND)
            await uow.documents.delete(document.id)
            await uow.commit()
        if document.storage_key and self._storage is not None:
            keys = AttachmentKeys.from_original(document.storage_key)
            for key in (keys.original, keys.extracted, keys.summary):
                await _forget_object(self._storage, key)
        logger.info("knowledge_document_deleted", extra={"document_id": str(document.id)})


class SearchKnowledge:
    """RAG-09 / ANX-51: the search of ``POST /rag/search``, always inside ONE space, never
    fused: the given attachments of the tenant, or the deliverable of one of its sessions."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        search: HybridSearch,
        session_knowledge: "SessionDeliverableKnowledge",
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._search = search
        self._session = session_knowledge
        self._settings = settings

    def _top_k(self, top_k: int | None) -> int:
        k = self._settings.knowledge_top_k if top_k is None else top_k
        if not 1 <= k <= MAX_TOP_K:
            raise ValidationError(f"top_k must be between 1 and {MAX_TOP_K}")
        return k

    async def attachments(
        self,
        query: str,
        principal: Principal,
        *,
        attachment_ids: Sequence[UUID],
        top_k: int | None,
    ) -> list[KnowledgePassage]:
        """Only ``attachment_ids``; any id that is not an attachment of the tenant is 404."""
        tenant_id = require_customer(principal)
        k = self._top_k(top_k)
        ids = await ResolveAttachments(self._uow_factory).execute(
            attachment_ids, tenant_id=tenant_id
        )
        if not ids:
            raise ValidationError("give at least one attachment")
        scope = KnowledgeScope.of(tenant_id, only_documents=ids)
        hits = await self._search.search_scope(query, scope=scope, top_k=k)
        return await passages_of(self._uow_factory, hits)

    async def deliverable(
        self, query: str, principal: Principal, *, run_id: UUID, top_k: int | None
    ) -> list[KnowledgePassage]:
        """Only the deliverable of the session ``run_id`` (the path of its chat, CHR-05).
        Without one for the tenant, 404; while it is not ``READY`` (``PENDING``, ``FAILED``)
        there is nothing to read yet, so an empty list."""
        tenant_id = require_customer(principal)
        found = await self._session.passages(
            query, tenant_id=tenant_id, run_id=run_id, top_k=self._top_k(top_k)
        )
        if found.state is SessionIndexState.MISSING:
            raise NotFoundError("deliverable not found")
        return list(found.passages)


class IndexDeliverable:
    """RAG-04: the outcome of a finished session as a ``deliverable`` document of its tenant.
    Idempotent by run: a second call (a resumed worker, a rerun of the finish) is a no-op."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        ids: IdGenerator,
        clock: Clock,
        scheduler: IngestionScheduler,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._ids = ids
        self._clock = clock
        self._scheduler = scheduler
        self._settings = settings

    async def execute(self, *, tenant_id: str, run_id: UUID, title: str, content: str) -> bool:
        text = _clip_utf8(content.strip(), self._settings.max_bytes)
        if not text:
            return False
        document = Document(
            id=self._ids.new_id(),
            dossier_id=None,
            title=(title.strip() or "Entregável")[:MAX_TITLE_CHARS],
            content_type=ContentType.MARKDOWN,
            checksum=compute_checksum(text),
            size_bytes=len(text.encode("utf-8")),
            content=text,
            status=DocumentStatus.PENDING,
            error=None,
            created_at=self._clock.now(),
            tenant_id=tenant_id,
            kind=DocumentKind.DELIVERABLE,
            run_id=run_id,
        )
        async with self._uow_factory() as uow:
            if await uow.documents.get_deliverable(run_id) is not None:
                return False
            try:
                await uow.documents.add(document)
            except ConflictError:  # a concurrent finish indexed it first
                return False
            await uow.commit()
        await self._scheduler.schedule(document.id)
        logger.info("deliverable_indexed", extra={"run_id": str(run_id)})
        return True


class SessionIndexState(StrEnum):
    """Where the deliverable of one session stands in the corpus (CHR-01)."""

    MISSING = "MISSING"
    PENDING = "PENDING"
    READY = "READY"
    FAILED = "FAILED"


@dataclass(frozen=True, slots=True)
class SessionPassages:
    """The state of the session's deliverable and, when ``READY``, its best passages."""

    state: SessionIndexState
    passages: tuple[KnowledgePassage, ...] = ()


_STATE_OF: dict[DocumentStatus, SessionIndexState] = {
    DocumentStatus.PENDING: SessionIndexState.PENDING,
    DocumentStatus.READY: SessionIndexState.READY,
    DocumentStatus.FAILED: SessionIndexState.FAILED,
}


class SessionDeliverableKnowledge:
    """The chat of a finished session over its own deliverable (CHR-01, CHR-05).

    The document is looked up by run AND tenant, and the search scope is that tenant with
    ``only_documents=(document,)``, so neither another tenant's deliverable nor another
    session of the same tenant is ever read. ``top_k`` is ``KNOWLEDGE_TOP_K`` (CHR-09), unless
    the caller gives one (``POST /rag/search``, ANX-51).
    """

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        search: HybridSearch,
        scheduler: IngestionScheduler,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._search = search
        self._scheduler = scheduler
        self._settings = settings

    async def passages(
        self, query: str, *, tenant_id: str, run_id: UUID, top_k: int | None = None
    ) -> SessionPassages:
        async with self._uow_factory() as uow:
            document = await uow.documents.get_deliverable_for_tenant(run_id, tenant_id=tenant_id)
        if document is None:
            return SessionPassages(state=SessionIndexState.MISSING)
        state = _STATE_OF[document.status]
        if state is not SessionIndexState.READY:
            return SessionPassages(state=state)
        scope = KnowledgeScope.of(tenant_id, only_documents=(document.id,))
        k = self._settings.knowledge_top_k if top_k is None else top_k
        hits = await self._search.search_scope(query, scope=scope, top_k=k)
        return SessionPassages(
            state=state, passages=tuple(await passages_of(self._uow_factory, hits))
        )

    async def reindex(self, *, tenant_id: str, run_id: UUID) -> bool:
        """CHR-07 / TD-4: a ``FAILED`` deliverable goes back to ``PENDING`` and is scheduled
        again; in any other state (or without one) nothing happens."""
        async with self._uow_factory() as uow:
            document = await uow.documents.get_deliverable_for_tenant(run_id, tenant_id=tenant_id)
            if document is None or document.status is not DocumentStatus.FAILED:
                return False
            document.mark_pending()
            await uow.documents.save(document)
            await uow.commit()
        await self._scheduler.schedule(document.id)
        logger.info("deliverable_reindexed", extra={"run_id": str(run_id)})
        return True


class ResolveAttachments:
    """RAG-02: every id must be an attachment of the tenant, or nothing is accepted."""

    def __init__(self, uow_factory: UnitOfWorkFactory[DossierUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, document_ids: Sequence[UUID], *, tenant_id: str) -> tuple[UUID, ...]:
        ids = tuple(dict.fromkeys(document_ids))
        if len(ids) > MAX_SESSION_ATTACHMENTS:
            raise ValidationError(f"a session takes at most {MAX_SESSION_ATTACHMENTS} attachments")
        if not ids:
            return ()
        async with self._uow_factory() as uow:
            found = await uow.documents.attachment_ids_of(ids, tenant_id=tenant_id)
        if len(found) != len(ids):
            raise NotFoundError("attachment not found")
        return ids


def _clip_utf8(text: str, max_bytes: int) -> str:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    return encoded[:max_bytes].decode("utf-8", errors="ignore").rstrip()
