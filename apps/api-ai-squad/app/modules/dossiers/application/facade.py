"""What the dossiers module offers to the orchestration module (FONTE §4: "o módulo dossiers
fornece a implementação dessa porta por meio de uma fachada da sua camada de aplicação").

The modules are independent (import-linter), so this facade cannot return the
orchestration port types. ``DossierPassage`` and ``DossierOverview`` mirror
``RetrievedChunk`` and ``DossierSummary`` field by field, and the composition root adapts
one into the other. A unit test keeps both shapes in lockstep.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.providers import EmbeddingGateway
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.application.use_cases.knowledge import (
    DOCUMENT_NOT_FOUND,
    IndexDeliverable,
    KnowledgePassage,
    ResolveAttachments,
    SessionDeliverableKnowledge,
    SessionPassages,
    passages_of,
)
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.document import AttachmentSummaryView
from app.modules.dossiers.domain.dossier import IngestionStatus, require_dossier_ids
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError


@dataclass(frozen=True, slots=True)
class DossierPassage:
    chunk_id: str
    dossier_id: int
    document_id: str
    section_path: tuple[str, ...]
    content: str
    score: float


@dataclass(frozen=True, slots=True)
class DossierOverview:
    id: int
    name: str
    ready: bool
    total_bytes: int
    total_tokens: int


@dataclass(frozen=True, slots=True)
class SpacedPassages:
    """The lens search in its two spaces, never fused (ANX-48): the session's attachments and
    the squad's dossiers. Neither holds a deliverable (D-10/D-11)."""

    attachments: list[KnowledgePassage]
    dossiers: list[KnowledgePassage]


def _passage(chunk: Chunk, score: float) -> DossierPassage:
    # Read by a dossier filter, so the chunk always has its dossier.
    if chunk.dossier_id is None:
        raise RuntimeError("a dossier search returned a chunk without a dossier")
    return DossierPassage(
        chunk_id=str(chunk.id),
        dossier_id=chunk.dossier_id,
        document_id=str(chunk.document_id),
        section_path=chunk.section_path,
        content=chunk.content,
        score=score,
    )


class DossierRetrieverFacade:
    """Retrieval restricted to the dossiers the tenant can see (D-4); ids it cannot see are
    silently dropped, so a run never reads another tenant's dossier."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        search: HybridSearch,
        embeddings: EmbeddingGateway,
    ) -> None:
        self._uow_factory = uow_factory
        self._search = search
        self._embeddings = embeddings

    async def _visible_ids(self, dossier_ids: Sequence[int], tenant_id: str) -> list[int]:
        ids = require_dossier_ids(dossier_ids)
        async with self._uow_factory() as uow:
            visible = {d.id for d in await uow.dossiers.get_many(ids, tenant_id=tenant_id)}
        return [i for i in ids if i in visible]

    async def retrieve(
        self, query: str, *, dossier_ids: Sequence[int], tenant_id: str, top_k: int
    ) -> list[DossierPassage]:
        ids = await self._visible_ids(dossier_ids, tenant_id)
        if not ids:
            return []
        hits = await self._search.search(query, dossier_ids=ids, top_k=top_k)
        return [_passage(hit.chunk, hit.score) for hit in hits]

    async def load_all(self, *, dossier_ids: Sequence[int], tenant_id: str) -> list[DossierPassage]:
        ids = await self._visible_ids(dossier_ids, tenant_id)
        if not ids:
            return []
        async with self._uow_factory() as uow:
            chunks = await uow.chunks.list_for_dossiers(ids, embedding_model=self._embeddings.model)
        return [_passage(chunk, 1.0) for chunk in chunks]

    async def get_summaries(
        self, dossier_ids: Sequence[int], *, tenant_id: str
    ) -> list[DossierOverview]:
        if not dossier_ids:
            return []
        async with self._uow_factory() as uow:
            dossiers = await uow.dossiers.get_many(dossier_ids, tenant_id=tenant_id)
            totals = (
                await uow.chunks.token_totals(
                    [d.id for d in dossiers], embedding_model=self._embeddings.model
                )
                if dossiers
                else {}
            )
        return [
            DossierOverview(
                id=d.id,
                name=d.name,
                ready=d.ingestion_status is IngestionStatus.READY,
                total_bytes=d.total_bytes,
                total_tokens=totals.get(d.id, 0),
            )
            for d in dossiers
        ]


class KnowledgeFacade:
    """What the client corpus offers to the orchestration (spec ``api-ai-squad-v4-rag-do-
    cliente``): the lens search, the deliverable indexing, the attachment check and the chat
    of one session over its own deliverable (spec ``api-ai-squad-v4-chat-do-entregavel-rag``).

    The tenant is the RUN's (the caller passes ``run.tenant_id``); the shared dossiers a search
    may read are only those among ``shared_dossier_slugs`` (the squad's), resolved here with
    the visibility rule, so the engine never widens a scope by itself.
    """

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        search: HybridSearch,
        index_deliverable: IndexDeliverable,
        resolve_attachments: ResolveAttachments,
        session_knowledge: SessionDeliverableKnowledge,
    ) -> None:
        self._uow_factory = uow_factory
        self._search = search
        self._index = index_deliverable
        self._resolve = resolve_attachments
        self._session = session_knowledge

    async def search_spaced(
        self,
        query: str,
        *,
        tenant_id: str,
        session_attachment_ids: Sequence[UUID],
        shared_dossier_slugs: Sequence[str],
        top_k: int,
    ) -> SpacedPassages:
        """The lens search (D-11): the session's own attachments and the squad's dossiers, two
        independent searches, each with its RRF and its rerank (ANX-44..48). A space with
        nothing to read is not queried (ANX-47)."""
        async with self._uow_factory() as uow:
            dossier_ids = await uow.dossiers.visible_ids(
                tenant_id=tenant_id, shared_slugs=shared_dossier_slugs
            )
            # Only the ones that really are the tenant's attachments (never a deliverable).
            owned = await uow.documents.attachment_ids_of(
                session_attachment_ids, tenant_id=tenant_id
            )
        attachment_ids = [i for i in dict.fromkeys(session_attachment_ids) if i in owned]
        attachments = (
            await self._search.search_scope(
                query,
                scope=KnowledgeScope.of(tenant_id, only_documents=attachment_ids),
                top_k=top_k,
            )
            if attachment_ids
            else []
        )
        dossiers = (
            await self._search.search_scope(
                query,
                scope=KnowledgeScope.of(tenant_id, dossier_ids=dossier_ids, tenant_corpus=False),
                top_k=top_k,
            )
            if dossier_ids
            else []
        )
        return SpacedPassages(
            attachments=await passages_of(self._uow_factory, attachments),
            dossiers=await passages_of(self._uow_factory, dossiers),
        )

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> list[AttachmentSummaryView]:
        """The session's attachments in the order of ``document_ids``; any id that is not an
        attachment of the tenant is ``NotFoundError``."""
        ids = list(dict.fromkeys(document_ids))
        async with self._uow_factory() as uow:
            found = await uow.documents.attachment_summaries(ids, tenant_id=tenant_id)
        if any(i not in found for i in ids):
            raise NotFoundError(DOCUMENT_NOT_FOUND)
        return [found[i] for i in ids]

    async def index_deliverable(
        self, *, tenant_id: str, run_id: UUID, title: str, content: str
    ) -> bool:
        return await self._index.execute(
            tenant_id=tenant_id, run_id=run_id, title=title, content=content
        )

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        return await self._resolve.execute(document_ids, tenant_id=tenant_id)

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> SessionPassages:
        """CHR-01: the state of the run's deliverable and, when ready, its passages."""
        return await self._session.passages(query, tenant_id=tenant_id, run_id=run_id)

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        """CHR-07: retry the ingestion of a failed deliverable."""
        return await self._session.reindex(tenant_id=tenant_id, run_id=run_id)
