"""In-memory persistence for the dossiers module, with real commit/rollback semantics.

The chunk queries enforce the same contract as the SQL adapter: a non-empty dossier filter
and the configured embedding model.
"""

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from types import TracebackType
from typing import Self
from uuid import UUID

from app.modules.dossiers.application.ports.repositories import ScoredChunk
from app.modules.dossiers.domain.chunk import Chunk, Embedding
from app.modules.dossiers.domain.document import (
    AttachmentState,
    AttachmentSummaryView,
    Document,
    DocumentKind,
    DocumentStatus,
)
from app.modules.dossiers.domain.dossier import (
    Dossier,
    IngestionStatus,
    require_dossier_ids,
    slugify,
)
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.domain.errors import ConflictError

_WORD = re.compile(r"\w+")


def words(text: str) -> set[str]:
    return {w.lower() for w in _WORD.findall(text)}


@dataclass
class DossierState:
    dossiers: dict[int, Dossier] = field(default_factory=dict)
    archived: set[int] = field(default_factory=set)
    documents: dict[UUID, Document] = field(default_factory=dict)
    chunks: dict[UUID, Chunk] = field(default_factory=dict)
    next_id: int = 1

    def copy(self) -> "DossierState":
        return DossierState(
            dossiers={k: replace(v) for k, v in self.dossiers.items()},
            archived=set(self.archived),
            documents={k: replace(v) for k, v in self.documents.items()},
            chunks=dict(self.chunks),
            next_id=self.next_id,
        )


class InMemoryDossierStore:
    """Committed state shared by every unit of work created from it."""

    def __init__(self) -> None:
        self.state = DossierState()
        self.commits = 0

    def uow(self) -> "InMemoryDossierUnitOfWork":
        return InMemoryDossierUnitOfWork(self)

    def seed_dossier(
        self,
        name: str,
        *,
        tenant_id: str | None,
        status: IngestionStatus = IngestionStatus.READY,
        total_bytes: int = 0,
    ) -> Dossier:
        """Insert a committed dossier directly (shared ones cannot be created by the API)."""
        dossier = Dossier(
            id=self.state.next_id,
            key=slugify(name),
            name=name,
            description=None,
            tenant_id=tenant_id,
            created_by=None,
            ingestion_status=status,
            total_bytes=total_bytes,
        )
        self.state.dossiers[dossier.id] = dossier
        self.state.next_id += 1
        return replace(dossier)

    def seed_chunks(self, *chunks: Chunk) -> None:
        for chunk in chunks:
            self.state.chunks[chunk.id] = chunk


class _Dossiers:
    def __init__(self, state: DossierState) -> None:
        self._s = state

    def _visible(self, dossier_id: int, tenant_id: str) -> Dossier | None:
        dossier = self._s.dossiers.get(dossier_id)
        if dossier is None or dossier_id in self._s.archived:
            return None
        return replace(dossier) if dossier.is_visible_to(tenant_id) else None

    async def create(
        self, *, name: str, description: str | None, tenant_id: str, created_by: str
    ) -> Dossier:
        base = slugify(name)
        taken = {d.key for d in self._s.dossiers.values() if d.tenant_id in (None, tenant_id)}
        key, n = base, 2
        while key in taken:
            key, n = f"{base}-{n}", n + 1
        dossier = Dossier(
            id=self._s.next_id,
            key=key,
            name=name,
            description=description,
            tenant_id=tenant_id,
            created_by=created_by,
            ingestion_status=IngestionStatus.READY,
            total_bytes=0,
        )
        self._s.next_id += 1
        self._s.dossiers[dossier.id] = dossier
        return replace(dossier)

    async def get(self, dossier_id: int, *, tenant_id: str) -> Dossier | None:
        return self._visible(dossier_id, tenant_id)

    async def get_many(self, dossier_ids: Sequence[int], *, tenant_id: str) -> list[Dossier]:
        found = (self._visible(i, tenant_id) for i in dict.fromkeys(dossier_ids))
        return [d for d in found if d is not None]

    async def visible_ids(self, *, tenant_id: str, shared_slugs: Sequence[str]) -> list[int]:
        slugs = set(shared_slugs)
        return sorted(
            d.id
            for d in self._s.dossiers.values()
            if d.id not in self._s.archived
            and (d.tenant_id == tenant_id or (d.tenant_id is None and d.key in slugs))
        )

    async def get_for_ingestion(self, dossier_id: int) -> Dossier | None:
        dossier = self._s.dossiers.get(dossier_id)
        return replace(dossier) if dossier is not None else None

    async def save_ingestion(self, dossier: Dossier) -> None:
        stored = self._s.dossiers[dossier.id]
        stored.ingestion_status = dossier.ingestion_status
        stored.total_bytes = dossier.total_bytes


class _Documents:
    def __init__(self, state: DossierState) -> None:
        self._s = state

    async def add(self, document: Document) -> None:
        for existing in self._s.documents.values():
            if document.dossier_id is not None and (existing.dossier_id, existing.checksum) == (
                document.dossier_id,
                document.checksum,
            ):
                raise ConflictError("document already in dossier")
            if (
                document.kind is DocumentKind.DELIVERABLE
                and existing.kind is DocumentKind.DELIVERABLE
                and existing.run_id == document.run_id
            ):
                raise ConflictError("deliverable already indexed")
        self._s.documents[document.id] = replace(document)

    async def get(self, document_id: UUID) -> Document | None:
        doc = self._s.documents.get(document_id)
        return replace(doc) if doc is not None else None

    async def get_by_checksum(self, dossier_id: int, checksum: str) -> Document | None:
        for doc in self._s.documents.values():
            if doc.dossier_id == dossier_id and doc.checksum == checksum:
                return replace(doc)
        return None

    async def save(self, document: Document) -> None:
        self._s.documents[document.id] = replace(document)

    async def list_for_dossier(self, dossier_id: int) -> list[Document]:
        docs = [d for d in self._s.documents.values() if d.dossier_id == dossier_id]
        return [replace(d) for d in sorted(docs, key=lambda d: (d.created_at, d.id))]

    async def statuses_for_dossier(self, dossier_id: int) -> list[DocumentStatus]:
        return [d.status for d in self._s.documents.values() if d.dossier_id == dossier_id]

    async def list_pending_ids(self) -> list[UUID]:
        pending = [d for d in self._s.documents.values() if d.status is DocumentStatus.PENDING]
        return [d.id for d in sorted(pending, key=lambda d: (d.created_at, d.id))]

    def _corpus(self, doc: Document, tenant_id: str) -> bool:
        return doc.tenant_id == tenant_id and doc.kind is not DocumentKind.DOSSIER

    async def get_for_tenant(self, document_id: UUID, *, tenant_id: str) -> Document | None:
        doc = self._s.documents.get(document_id)
        return replace(doc) if doc is not None and self._corpus(doc, tenant_id) else None

    async def get_attachment_state(
        self, document_id: UUID, *, tenant_id: str
    ) -> AttachmentState | None:
        doc = self._s.documents.get(document_id)
        if doc is None or doc.kind is not DocumentKind.ATTACHMENT or doc.tenant_id != tenant_id:
            return None
        return AttachmentState(doc.status, doc.stage, doc.summary_status, doc.failure_code)

    async def list_for_tenant(
        self, *, tenant_id: str, kind: DocumentKind | None = None
    ) -> list[Document]:
        docs = [
            d
            for d in self._s.documents.values()
            if self._corpus(d, tenant_id) and (kind is None or d.kind is kind)
        ]
        docs.sort(key=lambda d: (d.created_at, d.id), reverse=True)
        return [replace(d) for d in docs]

    async def delete(self, document_id: UUID) -> None:
        self._s.documents.pop(document_id, None)
        for chunk_id in [k for k, c in self._s.chunks.items() if c.document_id == document_id]:
            del self._s.chunks[chunk_id]

    async def get_deliverable(self, run_id: UUID) -> Document | None:
        for doc in self._s.documents.values():
            if doc.kind is DocumentKind.DELIVERABLE and doc.run_id == run_id:
                return replace(doc)
        return None

    async def get_deliverable_for_tenant(self, run_id: UUID, *, tenant_id: str) -> Document | None:
        for doc in self._s.documents.values():
            if (
                doc.kind is DocumentKind.DELIVERABLE
                and doc.run_id == run_id
                and doc.tenant_id == tenant_id
            ):
                return replace(doc)
        return None

    async def attachment_ids_of(self, document_ids: Sequence[UUID], *, tenant_id: str) -> set[UUID]:
        out: set[UUID] = set()
        for document_id in document_ids:
            doc = self._s.documents.get(document_id)
            if (
                doc is not None
                and doc.kind is DocumentKind.ATTACHMENT
                and doc.tenant_id == tenant_id
            ):
                out.add(document_id)
        return out

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> dict[UUID, AttachmentSummaryView]:
        out: dict[UUID, AttachmentSummaryView] = {}
        for document_id in document_ids:
            doc = self._s.documents.get(document_id)
            if (
                doc is not None
                and doc.kind is DocumentKind.ATTACHMENT
                and doc.tenant_id == tenant_id
            ):
                out[document_id] = AttachmentSummaryView(doc.id, doc.title, doc.status, doc.summary)
        return out

    async def titles(self, document_ids: Sequence[UUID]) -> dict[UUID, tuple[str, DocumentKind]]:
        return {
            i: (self._s.documents[i].title, self._s.documents[i].kind)
            for i in document_ids
            if i in self._s.documents
        }


def _cosine(a: Embedding, b: Embedding) -> float:
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return sum(x * y for x, y in zip(a, b, strict=True)) / norm if norm else 0.0


class _Chunks:
    def __init__(self, state: DossierState) -> None:
        self._s = state
        self.searches: list[tuple[str, tuple[int, ...]]] = []

    def _in_scope(self, scope: KnowledgeScope, embedding_model: str) -> list[Chunk]:
        ids = set(scope.dossier_ids)
        only = set(scope.only_documents)
        return [
            c
            for c in self._s.chunks.values()
            if c.embedding_model == embedding_model
            and (
                (scope.tenant_corpus and c.dossier_id is None and c.tenant_id == scope.tenant_id)
                or (c.dossier_id is not None and c.dossier_id in ids)
            )
            and (not only or c.document_id in only)
        ]

    async def search_vector_in(
        self,
        embedding: Embedding,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        scored = [
            ScoredChunk(c, _cosine(embedding, c.embedding))
            for c in self._in_scope(scope, embedding_model)
        ]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored[:limit]

    async def search_text_in(
        self,
        query: str,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        terms = words(query)
        scored = [
            ScoredChunk(c, float(len(terms & words(c.content))))
            for c in self._in_scope(scope, embedding_model)
        ]
        scored = [s for s in scored if s.score > 0]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored[:limit]

    def _eligible(self, dossier_ids: Sequence[int], embedding_model: str) -> list[Chunk]:
        ids = set(require_dossier_ids(dossier_ids))
        return [
            c
            for c in self._s.chunks.values()
            if c.dossier_id in ids and c.embedding_model == embedding_model
        ]

    async def replace_for_document(self, document_id: UUID, chunks: Sequence[Chunk]) -> None:
        for chunk_id in [k for k, c in self._s.chunks.items() if c.document_id == document_id]:
            del self._s.chunks[chunk_id]
        for chunk in chunks:
            self._s.chunks[chunk.id] = chunk

    async def search_vector(
        self,
        embedding: Embedding,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        self.searches.append(("vector", tuple(dossier_ids)))
        scored = [
            ScoredChunk(c, _cosine(embedding, c.embedding))
            for c in self._eligible(dossier_ids, embedding_model)
        ]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored[:limit]

    async def search_text(
        self,
        query: str,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        self.searches.append(("text", tuple(dossier_ids)))
        terms = words(query)
        scored = [
            ScoredChunk(c, float(len(terms & words(c.content))))
            for c in self._eligible(dossier_ids, embedding_model)
        ]
        scored = [s for s in scored if s.score > 0]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored[:limit]

    async def list_for_dossiers(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> list[Chunk]:
        order = {d: i for i, d in enumerate(require_dossier_ids(dossier_ids))}

        def key(c: Chunk) -> tuple[int, float, UUID, int]:
            doc = self._s.documents.get(c.document_id)
            created = doc.created_at.timestamp() if doc else 0.0
            return (order[c.dossier_id or 0], created, c.document_id, c.ordinal)

        return sorted(self._eligible(dossier_ids, embedding_model), key=key)

    async def token_totals(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> dict[int, int]:
        totals: dict[int, int] = {}
        for c in self._eligible(dossier_ids, embedding_model):
            dossier_id = c.dossier_id or 0  # eligible chunks always have their dossier
            totals[dossier_id] = totals.get(dossier_id, 0) + c.token_count
        return totals


class InMemoryDossierUnitOfWork:
    def __init__(self, store: InMemoryDossierStore) -> None:
        self._store = store
        self._working = store.state.copy()
        self._dossiers = _Dossiers(self._working)
        self._documents = _Documents(self._working)
        self._chunks = _Chunks(self._working)

    @property
    def dossiers(self) -> _Dossiers:
        return self._dossiers

    @property
    def documents(self) -> _Documents:
        return self._documents

    @property
    def chunks(self) -> _Chunks:
        return self._chunks

    async def __aenter__(self) -> Self:
        self._working = self._store.state.copy()
        self._dossiers = _Dossiers(self._working)
        self._documents = _Documents(self._working)
        self._chunks = _Chunks(self._working)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    async def commit(self) -> None:
        self._store.state = self._working.copy()
        self._store.commits += 1

    async def rollback(self) -> None:
        self._working = self._store.state.copy()
