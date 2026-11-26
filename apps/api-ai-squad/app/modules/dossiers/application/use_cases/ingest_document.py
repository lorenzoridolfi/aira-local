import asyncio
import errno
import logging
import os
import tempfile
from collections.abc import Callable
from pathlib import Path
from uuid import UUID

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.ports.providers import (
    DocumentSummarizer,
    EmbeddingGateway,
    EmbeddingInputType,
    ExtractionError,
    IngestionScheduler,
    ObjectStorage,
    StorageError,
    SummaryError,
    TextExtractor,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.chunk import Chunk, Embedding
from app.modules.dossiers.domain.chunking import split_markdown
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    Document,
    DocumentKind,
    DocumentStatus,
    FailureCode,
    compute_checksum,
)
from app.modules.dossiers.domain.knowledge import AttachmentKeys, AttachmentType
from app.shared.application.log_context import log_context
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import IdGenerator

logger = logging.getLogger(__name__)


class IngestDocument:
    """Background ingestion of one ``PENDING`` document: chunk → embed (in batches, outside
    any transaction) → replace the document's chunks → refresh the dossier status.

    Failures never propagate (this runs detached): the document and the dossier are marked
    ``FAILED`` and the error type is logged, never the content.

    The chunks carry the document's owner (``dossier_id`` and ``tenant_id``), so the client
    corpus filter runs on the chunk table alone. Only a dossier document refreshes a dossier
    status: attachments and deliverables have none.

    An attachment stored by the upload (``content`` still empty, or a ``stage`` left by a
    previous process) goes through the stages of design §3.5 instead: see
    :meth:`_ingest_attachment`.
    """

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        embeddings: EmbeddingGateway,
        ids: IdGenerator,
        settings: DossierSettings,
        storage: ObjectStorage | None,
        extractor: TextExtractor,
        summarizer: DocumentSummarizer,
    ) -> None:
        self._uow_factory = uow_factory
        self._embeddings = embeddings
        self._ids = ids
        self._settings = settings
        self._storage = storage
        self._extractor = extractor
        self._summarizer = summarizer

    async def execute(self, document_id: UUID) -> None:
        with log_context(document_id=str(document_id)):
            async with self._uow_factory() as uow:
                document = await uow.documents.get(document_id)
            if document is None or document.status is not DocumentStatus.PENDING:
                return
            if document.kind is DocumentKind.ATTACHMENT and (
                not document.content or document.stage is not None
            ):
                await self._ingest_attachment(document)
                return
            try:
                chunks = await self._build_chunks(document)
            except Exception as error:  # any failure ends as FAILED (runs detached)
                logger.warning("ingestion_failed", extra={"error_type": type(error).__name__})
                await self._finish(document_id, chunks=None, error=type(error).__name__)
                return
            await self._finish(document_id, chunks=chunks, error=None)
            logger.info("ingestion_completed", extra={"chunks": len(chunks)})

    async def _ingest_attachment(self, document: Document) -> None:
        """extracting → indexing → summarizing → ``READY``, one commit per stage (the
        attachment events stream polls them). The download, the embedding, the summary and the
        object writes run outside any transaction. Resumed at any stage, it starts over from
        the extraction: the objects are overwritten and the chunks replaced (idempotent)."""
        try:
            if await self._update(document.id, lambda d: d.advance(AttachmentStage.EXTRACTING)):
                await self._extract_index_and_summarize(document)
        except _AttachmentFailedError as failure:
            await self._fail(document.id, failure.reason, failure.code)
        except Exception as error:  # any failure ends as FAILED (runs detached)
            code = FailureCode.NO_DISK if _no_space_left(error) else FailureCode.INTERNAL
            await self._fail(document.id, type(error).__name__, code)

    async def _extract_index_and_summarize(self, document: Document) -> None:
        storage, original = self._storage, document.storage_key
        if storage is None or original is None:
            raise _AttachmentFailedError("StorageError", FailureCode.STORAGE)
        keys = AttachmentKeys.from_original(original)
        text = await self._extract(storage, original, document.source_type)
        await _put_text(storage, keys.extracted, text)
        size = len(text.encode("utf-8"))

        def extracted(d: Document) -> None:
            d.extracted(text, compute_checksum(text), size)
            d.advance(AttachmentStage.INDEXING)

        current = await self._update(document.id, extracted)
        if current is None:
            return
        chunks = await self._build_chunks(current)
        if not await self._update(document.id, lambda d: d.advance(AttachmentStage.SUMMARIZING)):
            return
        summary = await self._summarize(current, text)
        if summary is not None:
            await _put_text(storage, keys.summary, summary)

        async with self._uow_factory() as uow:
            stored = await uow.documents.get(document.id)
            if stored is None or stored.status is not DocumentStatus.PENDING:
                return
            await uow.chunks.replace_for_document(stored.id, chunks)
            stored.mark_summary(summary)
            stored.mark_ready()
            await uow.documents.save(stored)
            await uow.commit()
        logger.info(
            "ingestion_completed",
            extra={"chunks": len(chunks), "summary": summary is not None},
        )

    async def _extract(self, storage: ObjectStorage, key: str, source_type: str | None) -> str:
        """Download the original to a temporary file, removed whatever happens (ANX-42)."""
        attachment_type = AttachmentType(source_type or "")
        fd, name = await asyncio.to_thread(tempfile.mkstemp, prefix="attachment-")
        os.close(fd)
        path = Path(name)
        try:
            try:
                await storage.download_to(key, path)
            except StorageError as error:
                if _no_space_left(error):
                    raise
                raise _AttachmentFailedError(type(error).__name__, FailureCode.STORAGE) from error
            try:
                text = (await self._extractor.extract_file(path, attachment_type)).strip()
            except ExtractionError as error:
                raise _AttachmentFailedError(
                    type(error).__name__, FailureCode.UNREADABLE
                ) from error
        finally:
            await asyncio.to_thread(path.unlink, missing_ok=True)
        if not text:
            raise _AttachmentFailedError(FailureCode.NO_TEXT.value, FailureCode.NO_TEXT)
        if len(text.encode("utf-8")) > self._settings.max_bytes:
            raise _AttachmentFailedError(FailureCode.TOO_LARGE.value, FailureCode.TOO_LARGE)
        return text

    async def _summarize(self, document: Document, text: str) -> str | None:
        """``None`` when the summary fails: the attachment stays searchable without it (A-1)."""
        try:
            return await self._summarizer.summarize(
                title=document.title,
                text=text,
                tenant_id=document.tenant_id or "",  # an attachment always has its tenant
            )
        except SummaryError as error:
            logger.warning("attachment_summary_failed", extra={"error_type": type(error).__name__})
            return None

    async def _update(
        self, document_id: UUID, change: Callable[[Document], None]
    ) -> Document | None:
        """Apply ``change`` to the still ``PENDING`` document and commit; ``None`` when it is
        gone or no longer pending (deleted meanwhile): the ingestion then stops."""
        async with self._uow_factory() as uow:
            document = await uow.documents.get(document_id)
            if document is None or document.status is not DocumentStatus.PENDING:
                return None
            change(document)
            await uow.documents.save(document)
            await uow.commit()
            return document

    async def _fail(self, document_id: UUID, reason: str, code: FailureCode) -> None:
        logger.warning("ingestion_failed", extra={"error_type": reason, "failure_code": code.value})
        await self._update(document_id, lambda d: d.mark_failed(reason, code))

    async def _build_chunks(self, document: Document) -> list[Chunk]:
        drafts = split_markdown(
            document.content,
            target_tokens=self._settings.chunk_target_tokens,
            overlap_tokens=self._settings.chunk_overlap_tokens,
        )
        vectors: list[Embedding] = []
        size = self._settings.embed_batch_size
        for start in range(0, len(drafts), size):
            batch = [d.content for d in drafts[start : start + size]]
            vectors.extend(
                await self._embeddings.embed(batch, input_type=EmbeddingInputType.SEARCH_DOCUMENT)
            )
        model = self._embeddings.model
        return [
            Chunk(
                id=self._ids.new_id(),
                dossier_id=document.dossier_id,
                document_id=document.id,
                ordinal=draft.ordinal,
                section_path=draft.section_path,
                content=draft.content,
                token_count=draft.token_count,
                embedding=vector,
                embedding_model=model,
                tenant_id=document.tenant_id,
            )
            for draft, vector in zip(drafts, vectors, strict=True)
        ]

    async def _finish(
        self, document_id: UUID, *, chunks: list[Chunk] | None, error: str | None
    ) -> None:
        async with self._uow_factory() as uow:
            document = await uow.documents.get(document_id)
            if document is None or document.status is not DocumentStatus.PENDING:
                return
            if chunks is None:
                document.mark_failed(error or "IngestionError")
            else:
                await uow.chunks.replace_for_document(document.id, chunks)
                document.mark_ready()
            await uow.documents.save(document)
            dossier = (
                await uow.dossiers.get_for_ingestion(document.dossier_id)
                if document.dossier_id is not None
                else None
            )
            if dossier is not None:
                dossier.refresh_status(await uow.documents.statuses_for_dossier(dossier.id))
                await uow.dossiers.save_ingestion(dossier)
            await uow.commit()


class _AttachmentFailedError(Exception):
    """An expected end of an attachment's ingestion, with the reason it shows (§3.5)."""

    def __init__(self, reason: str, code: FailureCode) -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


async def _put_text(storage: ObjectStorage, key: str, text: str) -> None:
    try:
        await storage.put_text(key, text)
    except StorageError as error:
        raise _AttachmentFailedError(type(error).__name__, FailureCode.STORAGE) from error


def _no_space_left(error: BaseException) -> bool:
    """``ENOSPC`` itself or wrapped by an adapter (the S3 download raises ``StorageError``)."""
    current: BaseException | None = error
    while current is not None:
        if isinstance(current, OSError) and current.errno == errno.ENOSPC:
            return True
        current = current.__cause__
    return False


class ResumePendingIngestions:
    """On startup, reschedule documents left ``PENDING`` by a previous process (an attachment
    starts over from the extraction, whatever stage it was left in)."""

    def __init__(
        self,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        scheduler: IngestionScheduler,
    ) -> None:
        self._uow_factory = uow_factory
        self._scheduler = scheduler

    async def execute(self) -> int:
        async with self._uow_factory() as uow:
            pending = await uow.documents.list_pending_ids()
        for document_id in pending:
            await self._scheduler.schedule(document_id)
        return len(pending)
