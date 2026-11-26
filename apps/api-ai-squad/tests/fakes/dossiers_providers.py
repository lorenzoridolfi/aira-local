"""Deterministic embedding and rerank providers, a recording ingestion scheduler and, for the
client corpus, a text extractor and an in-memory object storage."""

import asyncio
import hashlib
import math
from collections.abc import Sequence
from pathlib import Path
from uuid import UUID

from app.modules.dossiers.application.ports.providers import (
    EmbeddingError,
    EmbeddingInputType,
    ExtractionError,
    RerankerError,
    RerankResult,
    StorageError,
    SummaryError,
)
from app.modules.dossiers.domain.chunk import Embedding
from app.modules.dossiers.domain.knowledge import AttachmentType
from tests.fakes.dossiers_store import words


def hash_embedding(text: str, dimensions: int) -> Embedding:
    """A unit vector derived from the SHA-256 of the text: same text, same vector."""
    values: list[float] = []
    counter = 0
    while len(values) < dimensions:
        digest = hashlib.sha256(f"{counter}:{text}".encode()).digest()
        values.extend((byte - 127.5) / 127.5 for byte in digest)
        counter += 1
    vector = values[:dimensions]
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    return tuple(v / norm for v in vector)


class FakeEmbeddingGateway:
    def __init__(self, *, dimensions: int = 16, model: str = "fake-embed-v1") -> None:
        self.dimensions = dimensions
        self._model = model
        self.calls: list[tuple[tuple[str, ...], EmbeddingInputType]] = []
        self.fail = False

    @property
    def model(self) -> str:
        return self._model

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        self.calls.append((tuple(texts), input_type))
        if self.fail:
            raise EmbeddingError("fake embedding failure")
        return [hash_embedding(t, self.dimensions) for t in texts]


class FakeReranker:
    """Scores by the share of query words present in the document."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[str, ...], int]] = []
        self.fail = False

    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        self.calls.append((query, tuple(documents), top_n))
        if self.fail:
            raise RerankerError("fake rerank failure")
        terms = words(query) or {""}
        scored = [
            RerankResult(index=i, score=len(terms & words(doc)) / len(terms))
            for i, doc in enumerate(documents)
        ]
        scored.sort(key=lambda r: (-r.score, r.index))
        return scored[:top_n]


class RecordingIngestionScheduler:
    def __init__(self) -> None:
        self.scheduled: list[UUID] = []

    async def schedule(self, document_id: UUID) -> None:
        self.scheduled.append(document_id)


class FakeTextExtractor:
    """Decodes the bytes as UTF-8 for every type (the real parsers have their own tests);
    ``fail`` makes it refuse the file as a corrupt one."""

    def __init__(self) -> None:
        self.calls: list[AttachmentType] = []
        self.fail = False

    async def extract_file(self, path: Path, attachment_type: AttachmentType) -> str:
        self.calls.append(attachment_type)
        if self.fail:
            raise ExtractionError(f"could not read the {attachment_type.name} file")
        return (await asyncio.to_thread(path.read_bytes)).decode("utf-8")


class FakeDocumentSummarizer:
    """A deterministic summary of the first words; ``fail`` makes it raise ``SummaryError``."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, str]] = []
        self.fail = False

    async def summarize(self, *, title: str, text: str, tenant_id: str) -> str:
        self.calls.append((title, text, tenant_id))
        if self.fail:
            raise SummaryError("fake summary failure")
        return f"Resumo de {title}: {' '.join(text.split()[:8])}"


class InMemoryMultipartWriter:
    def __init__(self, storage: "InMemoryObjectStorage", key: str, content_type: str) -> None:
        self._storage = storage
        self._key = key
        self._content_type = content_type
        self.parts: list[bytes] = []
        self.completed = False
        self.aborted = False

    async def write_part(self, data: bytes) -> None:
        if self._storage.fail_put:
            raise StorageError("object storage multipart_part failed")
        self.parts.append(data)

    async def complete(self) -> None:
        self._storage.objects[self._key] = (b"".join(self.parts), self._content_type)
        self.completed = True

    async def abort(self) -> None:
        if not self.completed:
            self.aborted = True


class InMemoryObjectStorage:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.deleted: list[str] = []
        self.writers: list[InMemoryMultipartWriter] = []
        self.fail_put = False
        self.fail_put_text = False
        self.fail_download = False
        self.downloaded_to: list[Path] = []

    async def put(self, key: str, data: bytes, *, content_type: str) -> None:
        if self.fail_put:
            raise StorageError("object storage put failed")
        self.objects[key] = (data, content_type)

    async def put_text(self, key: str, text: str) -> None:
        if self.fail_put_text:
            raise StorageError("object storage put failed")
        self.objects[key] = (text.encode("utf-8"), "text/markdown; charset=utf-8")

    async def open_multipart(self, key: str, *, content_type: str) -> InMemoryMultipartWriter:
        writer = InMemoryMultipartWriter(self, key, content_type)
        self.writers.append(writer)
        return writer

    async def download_to(self, key: str, path: Path) -> None:
        self.downloaded_to.append(path)
        if self.fail_download or key not in self.objects:
            raise StorageError("object storage download failed")
        await asyncio.to_thread(path.write_bytes, self.objects[key][0])

    async def delete(self, key: str) -> None:
        self.deleted.append(key)
        self.objects.pop(key, None)

    async def presigned_url(self, key: str, *, filename: str, expires_in: int) -> str:
        return f"https://storage.test/{key}?ttl={expires_in}&name={filename}"
