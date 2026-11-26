"""Ports to the embedding and rerank providers, to the background ingestion runner and, for
the attachments of the client corpus, to the text extractor, the object storage and the
single-use tickets of their events stream."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import timedelta
from enum import StrEnum
from pathlib import Path
from typing import Protocol
from uuid import UUID

from app.modules.dossiers.domain.chunk import Embedding
from app.modules.dossiers.domain.knowledge import AttachmentType


class EmbeddingInputType(StrEnum):
    """Ingestion and query must use different input types: mixing them degrades search."""

    SEARCH_DOCUMENT = "search_document"
    SEARCH_QUERY = "search_query"


class EmbeddingError(Exception):
    """The embedding provider failed (adapters wrap every provider error in it)."""


class RerankerError(Exception):
    """The rerank provider failed (adapters wrap every provider error in it)."""


@dataclass(frozen=True, slots=True)
class RerankResult:
    index: int
    """Position of the document in the list given to ``rerank``."""
    score: float


class EmbeddingGateway(Protocol):
    @property
    def model(self) -> str:
        """Configured embedding model; recorded on every chunk."""
        ...

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        """One vector per text, same order. Batching to the provider limit is the caller's."""
        ...


class Reranker(Protocol):
    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        """The best ``top_n`` documents, best first."""
        ...


class IngestionScheduler(Protocol):
    async def schedule(self, document_id: UUID) -> None:
        """Run the ingestion of ``document_id`` in the background (never inline)."""
        ...


class ExtractionError(Exception):
    """The file is not a readable document of its type (corrupt, encrypted, not really a
    PDF/DOCX). Adapters wrap every parser error in it; the message never carries content."""


class StorageError(Exception):
    """The object storage failed (adapters wrap every provider error in it)."""


class SummaryError(Exception):
    """The attachment summary failed (the LLM call failed or answered nothing). Adapters wrap
    every provider error in it; the message never names a model or a provider (ANX-16)."""


class DocumentSummarizer(Protocol):
    async def summarize(self, *, title: str, text: str, tenant_id: str) -> str:
        """The factual summary of ``text``, billed to ``tenant_id`` (ANX-18, ANX-41)."""
        ...


class TextExtractor(Protocol):
    async def extract_file(self, path: Path, attachment_type: AttachmentType) -> str:
        """The text of the file on disk, read without loading it whole (ANX-36)."""
        ...


class MultipartWriter(Protocol):
    """One upload in parts. Every part but the last must have at least 5 MiB (S3 rule)."""

    async def write_part(self, data: bytes) -> None:
        """Send the next part, in order."""
        ...

    async def complete(self) -> None:
        """Finish the object with the parts sent (one empty part when none was)."""
        ...

    async def abort(self) -> None:
        """Cancel the upload. Idempotent, and a no-op after ``complete``."""
        ...


class ObjectStorage(Protocol):
    """Where the originals of the attachments live (decision D-3: S3, ``tenants/<t>/…``)."""

    async def put(self, key: str, data: bytes, *, content_type: str) -> None: ...

    async def put_text(self, key: str, text: str) -> None:
        """``text`` as UTF-8 Markdown (the extracted text and the summary)."""
        ...

    async def open_multipart(self, key: str, *, content_type: str) -> MultipartWriter: ...

    async def download_to(self, key: str, path: Path) -> None:
        """Stream the object to ``path`` (never whole in memory)."""
        ...

    async def delete(self, key: str) -> None:
        """Idempotent: a missing object is not an error."""
        ...

    async def presigned_url(self, key: str, *, filename: str, expires_in: int) -> str:
        """A temporary download link that saves the file as ``filename``."""
        ...


@dataclass(frozen=True, slots=True)
class AttachmentGrant:
    """What a ticket of the attachment events stream allows: one attachment of one tenant."""

    document_id: UUID
    tenant_id: str


class AttachmentTicketsUnavailableError(Exception):
    """The ticket store cannot be reached (Redis down or not configured). The API answers 503."""


class AttachmentTicketStore(Protocol):
    """Single-use tickets that open the attachment events SSE (the ``EventSource`` sends no
    ``Authorization``): the ticket is opaque, the grant lives in the store."""

    async def issue(self, grant: AttachmentGrant, *, ttl: timedelta) -> str:
        """Store ``grant`` under a new random ticket valid for ``ttl``; return the ticket.

        Raises :class:`AttachmentTicketsUnavailableError` when degraded."""
        ...

    async def redeem(self, ticket: str) -> AttachmentGrant | None:
        """The grant of ``ticket``, deleting it atomically (one stream per ticket); ``None``
        when unknown, expired or already redeemed. Raises
        :class:`AttachmentTicketsUnavailableError` when degraded."""
        ...
