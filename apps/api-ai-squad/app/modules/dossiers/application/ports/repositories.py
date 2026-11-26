"""Persistence ports of the dossiers module.

Every chunk query takes ``dossier_ids`` and refuses an empty filter: no search without a
dossier filter is expressible through these ports (FONTE §12). Chunk queries also take the
configured ``embedding_model`` and ignore chunks embedded by another model.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from app.modules.dossiers.domain.chunk import Chunk, Embedding
from app.modules.dossiers.domain.document import (
    AttachmentState,
    AttachmentSummaryView,
    Document,
    DocumentKind,
    DocumentStatus,
)
from app.modules.dossiers.domain.dossier import Dossier
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.application.unit_of_work import UnitOfWork


@dataclass(frozen=True, slots=True)
class ScoredChunk:
    chunk: Chunk
    score: float


class DossierRepository(Protocol):
    async def create(
        self, *, name: str, description: str | None, tenant_id: str, created_by: str
    ) -> Dossier:
        """Create identity + published version 1 in ``ai_crew`` (slug from the name,
        numeric suffix on collision) and the ingestion row; return the new dossier."""
        ...

    async def get(self, dossier_id: int, *, tenant_id: str) -> Dossier | None:
        """The dossier if it exists, is not archived and is visible to the tenant (D-4)."""
        ...

    async def get_many(self, dossier_ids: Sequence[int], *, tenant_id: str) -> list[Dossier]:
        """Visible dossiers among ``dossier_ids``; unknown or invisible ids are left out."""
        ...

    async def visible_ids(self, *, tenant_id: str, shared_slugs: Sequence[str]) -> list[int]:
        """Ids of the dossiers a session of the tenant searches: every non-archived dossier
        of the tenant plus the shared ones among ``shared_slugs`` (those its squad uses)."""
        ...

    async def get_for_ingestion(self, dossier_id: int) -> Dossier | None:
        """Internal read for the background ingestion (no tenant filter)."""
        ...

    async def save_ingestion(self, dossier: Dossier) -> None:
        """Persist ``ingestion_status`` and ``total_bytes``."""
        ...


class DocumentRepository(Protocol):
    async def add(self, document: Document) -> None:
        """Insert; a duplicate ``(dossier_id, checksum)`` raises ``ConflictError``."""
        ...

    async def get(self, document_id: UUID) -> Document | None: ...

    async def get_by_checksum(self, dossier_id: int, checksum: str) -> Document | None: ...

    async def save(self, document: Document) -> None:
        """Persist status, error, the attachment pipeline fields and the extracted text."""
        ...

    async def list_for_dossier(self, dossier_id: int) -> list[Document]: ...

    async def statuses_for_dossier(self, dossier_id: int) -> list[DocumentStatus]: ...

    async def list_pending_ids(self) -> list[UUID]:
        """Documents left ``PENDING`` (e.g. by a restart), oldest first."""
        ...

    async def get_for_tenant(self, document_id: UUID, *, tenant_id: str) -> Document | None:
        """An attachment or deliverable of the tenant; ``None`` for anything else (another
        tenant's, a dossier document, unknown)."""
        ...

    async def get_attachment_state(
        self, document_id: UUID, *, tenant_id: str
    ) -> AttachmentState | None:
        """Light read of an attachment of the tenant; ``None`` for anything else."""
        ...

    async def list_for_tenant(
        self, *, tenant_id: str, kind: DocumentKind | None = None
    ) -> list[Document]:
        """The tenant's attachments and deliverables, newest first (bounded)."""
        ...

    async def delete(self, document_id: UUID) -> None:
        """Delete the document; its chunks go with it (``ON DELETE CASCADE``)."""
        ...

    async def get_deliverable(self, run_id: UUID) -> Document | None: ...

    async def get_deliverable_for_tenant(self, run_id: UUID, *, tenant_id: str) -> Document | None:
        """The run's deliverable only if it belongs to ``tenant_id``; ``None`` otherwise
        (another tenant's with the same run, or none yet) (CHR-05)."""
        ...

    async def attachment_ids_of(self, document_ids: Sequence[UUID], *, tenant_id: str) -> set[UUID]:
        """Which of ``document_ids`` are attachments of the tenant."""
        ...

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> dict[UUID, AttachmentSummaryView]:
        """Title, status and summary of each of ``document_ids`` that is an attachment of the
        tenant (no content); the others are simply absent."""
        ...

    async def titles(self, document_ids: Sequence[UUID]) -> dict[UUID, tuple[str, DocumentKind]]:
        """Title and kind of each known document (the source label of a passage)."""
        ...


class ChunkRepository(Protocol):
    async def replace_for_document(self, document_id: UUID, chunks: Sequence[Chunk]) -> None:
        """Delete the document's chunks and insert ``chunks`` (idempotent re-ingestion)."""
        ...

    async def search_vector(
        self,
        embedding: Embedding,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        """Nearest chunks by cosine similarity (higher score is better)."""
        ...

    async def search_text(
        self,
        query: str,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        """Full-text matches (``portuguese`` configuration), best first."""
        ...

    async def search_vector_in(
        self,
        embedding: Embedding,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        """Nearest chunks of the client corpus of ``scope``."""
        ...

    async def search_text_in(
        self,
        query: str,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        """Full-text matches of the client corpus, best first."""
        ...

    async def list_for_dossiers(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> list[Chunk]:
        """Every chunk, in document order (dossier, document creation, ordinal)."""
        ...

    async def token_totals(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> dict[int, int]:
        """Sum of ``token_count`` per dossier; dossiers without chunks are left out."""
        ...


class DossierUnitOfWork(UnitOfWork, Protocol):
    @property
    def dossiers(self) -> DossierRepository: ...

    @property
    def documents(self) -> DocumentRepository: ...

    @property
    def chunks(self) -> ChunkRepository: ...
