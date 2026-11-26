"""The attachment upload in stream (spec ``home-anexos-resumo-no-desafio``, design §3.2).

The bytes go from the request to the object storage in multipart parts, so one upload holds at
most one part in memory (ANX-21); the text is extracted later, by the ingestion (A-4). The
tenant always comes from the principal (RAG-07); ``unscoped`` is 400, as in the other routes.
"""

import hashlib
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.ports.providers import (
    IngestionScheduler,
    MultipartWriter,
    ObjectStorage,
    StorageError,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.application.use_cases.knowledge import (
    MAX_TITLE_CHARS,
    _forget_object,
    require_customer,
)
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    Document,
    DocumentKind,
    DocumentStatus,
)
from app.modules.dossiers.domain.knowledge import AttachmentType, attachment_keys
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import (
    PayloadTooLargeError,
    ServiceUnavailableError,
    UnsupportedMediaTypeError,
    UpstreamError,
    ValidationError,
)

logger = logging.getLogger(__name__)

SNIFF_BYTES = 4096
"""How much of the head :func:`sniff` reads (a text file has no NUL byte in it)."""

_SIGNATURES: dict[AttachmentType, bytes] = {
    AttachmentType.PDF: b"%PDF-",
    AttachmentType.DOCX: b"PK\x03\x04",
}


def sniff(attachment_type: AttachmentType, head: bytes) -> None:
    """The first bytes must match the detected type (ANX-22): a renamed file is 415."""
    signature = _SIGNATURES.get(attachment_type)
    if signature is not None:
        matches = head.startswith(signature)
    else:
        matches = b"\x00" not in head[:SNIFF_BYTES]
    if not matches:
        raise UnsupportedMediaTypeError(
            f"the content of the file is not a {attachment_type.name} file"
        )


@dataclass(frozen=True, slots=True)
class AttachmentStreamMeta:
    filename: str
    media_type: str | None
    content_length: int | None
    """The declared ``Content-Length``, when the client sent one."""


class StreamAttachment:
    """Design §3.2: validate → sniff the head → stream it to the storage in parts (size and
    sha256 counted on the way) → insert the document as ``PENDING``/``stored`` → schedule its
    ingestion. Any failure while streaming (the limit, the client gone, the storage) aborts the
    multipart; a failed insert removes the stored object again (best effort)."""

    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[DossierUnitOfWork],
        ids: IdGenerator,
        clock: Clock,
        scheduler: IngestionScheduler,
        storage: ObjectStorage | None,
        settings: DossierSettings,
    ) -> None:
        self._uow_factory = uow_factory
        self._ids = ids
        self._clock = clock
        self._scheduler = scheduler
        self._storage = storage
        self._settings = settings

    async def execute(
        self, meta: AttachmentStreamMeta, chunks: AsyncIterator[bytes], principal: Principal
    ) -> Document:
        tenant_id = require_customer(principal)
        if self._storage is None:
            raise ServiceUnavailableError("attachments are disabled: no storage is configured")
        attachment_type = AttachmentType.detect(meta.filename, meta.media_type)
        if meta.content_length is not None and meta.content_length > self._max_bytes:
            raise self._too_large()
        head = await _read_head(chunks)
        if not head:
            raise ValidationError("the file is empty")
        sniff(attachment_type, head)

        document_id = self._ids.new_id()
        key = attachment_keys(tenant_id, document_id, meta.filename).original
        try:
            writer = await self._storage.open_multipart(key, content_type=attachment_type.value)
        except StorageError as error:
            raise UpstreamError("the attachment could not be stored") from error
        try:
            size_bytes, checksum = await self._stream(writer, head, chunks)
            await writer.complete()
        except StorageError as error:
            await _abort(writer, key)
            raise UpstreamError("the attachment could not be stored") from error
        except BaseException:  # the limit, the client gone (ClientDisconnect), a cancellation
            await _abort(writer, key)
            raise

        title = (meta.filename.strip() or attachment_type.name.lower())[:MAX_TITLE_CHARS]
        document = Document(
            id=document_id,
            dossier_id=None,
            title=title,
            content_type=attachment_type.text_content_type,
            checksum=checksum,
            size_bytes=size_bytes,
            content="",
            status=DocumentStatus.PENDING,
            error=None,
            created_at=self._clock.now(),
            tenant_id=tenant_id,
            kind=DocumentKind.ATTACHMENT,
            storage_key=key,
            source_type=attachment_type.value,
            source_name=title,
            stage=AttachmentStage.STORED,
        )
        try:
            async with self._uow_factory() as uow:
                await uow.documents.add(document)
                await uow.commit()
        except BaseException:
            await _forget_object(self._storage, key)
            raise
        await self._scheduler.schedule(document.id)
        logger.info(
            "attachment_stored",
            extra={"document_id": str(document.id), "size_bytes": size_bytes},
        )
        return document

    @property
    def _max_bytes(self) -> int:
        return self._settings.attachment_max_bytes

    def _too_large(self) -> PayloadTooLargeError:
        return PayloadTooLargeError(f"the file exceeds the limit of {self._max_bytes} bytes")

    async def _stream(
        self, writer: MultipartWriter, head: bytes, chunks: AsyncIterator[bytes]
    ) -> tuple[int, str]:
        """Writes ``head`` and the rest of ``chunks`` in parts of exactly
        ``attachment_part_bytes`` (the last one smaller); the buffer never exceeds one part."""
        part_bytes = self._settings.attachment_part_bytes
        buffer = bytearray()
        digest = hashlib.sha256()
        total = 0

        async def feed(block: bytes) -> None:
            nonlocal total
            total += len(block)
            if total > self._max_bytes:
                raise self._too_large()
            digest.update(block)
            view = memoryview(block)
            while view:
                take = part_bytes - len(buffer)
                buffer.extend(view[:take])
                view = view[take:]
                if len(buffer) == part_bytes:
                    await writer.write_part(bytes(buffer))
                    buffer.clear()

        await feed(head)
        async for block in chunks:
            await feed(block)
        if buffer:
            await writer.write_part(bytes(buffer))
        return total, digest.hexdigest()


async def _read_head(chunks: AsyncIterator[bytes]) -> bytes:
    """At least :data:`SNIFF_BYTES` of the stream (less only when it ends first)."""
    head = bytearray()
    while len(head) < SNIFF_BYTES:
        try:
            block = await anext(chunks)
        except StopAsyncIteration:
            break
        head.extend(block)
    return bytes(head)


async def _abort(writer: MultipartWriter, key: str) -> None:
    """Best effort: a failed abort is logged, never raised over the error that caused it (the
    bucket's ``AbortIncompleteMultipartUpload`` rule cleans what is left)."""
    try:
        await writer.abort()
    except StorageError:
        logger.warning("attachment_multipart_abort_failed", extra={"storage_key": key})
