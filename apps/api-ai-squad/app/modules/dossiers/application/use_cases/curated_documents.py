"""Documents curated in the admin library (decision A-3 of the admin feature).

The dossier the admin edits (``ai_crew.dossier`` with its Markdown slices) is the same
dossier the RAG searches: every slice that gets a new version is ingested as a document of
it. Unlike :class:`~.add_document.AddDocument`, these use cases carry no caller: the admin
already authorized the write (``mjv-admin``, on the shared library or a customer's), and
shared dossiers (``tenant_id`` ``None``) must receive their slices too, which the public
route forbids. Only the composition root calls them — never an HTTP route of this module.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.ports.providers import IngestionScheduler
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import NotFoundError

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class CuratedDocument:
    """One slice of the library dossier: ``title`` is its filename, ``content`` its body."""

    title: str
    content: str


class AddCuratedDocuments:
    """Stores the curated documents as ``PENDING`` (deduplicated by checksum) and schedules
    their ingestion. Empty ones are skipped. Going past ``DOSSIER_MAX_BYTES`` raises
    ``PayloadTooLargeError`` and nothing of the batch is stored."""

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

    async def execute(self, dossier_id: int, documents: Sequence[CuratedDocument]) -> list[UUID]:
        candidates = [d for d in documents if d.title.strip() and d.content.strip()]
        if not candidates:
            return []
        created: list[UUID] = []
        async with self._uow_factory() as uow:
            dossier = await uow.dossiers.get_for_ingestion(dossier_id)
            if dossier is None:
                raise NotFoundError("dossier not found")
            seen: set[str] = set()
            for item in candidates:
                checksum = compute_checksum(item.content)
                if checksum in seen or await uow.documents.get_by_checksum(dossier.id, checksum):
                    continue
                seen.add(checksum)
                size_bytes = len(item.content.encode("utf-8"))
                dossier.reserve_bytes(size_bytes, max_bytes=self._settings.max_bytes)
                document = Document(
                    id=self._ids.new_id(),
                    dossier_id=dossier.id,
                    title=item.title.strip(),
                    content_type=ContentType.MARKDOWN,
                    checksum=checksum,
                    size_bytes=size_bytes,
                    content=item.content,
                    status=DocumentStatus.PENDING,
                    error=None,
                    created_at=self._clock.now(),
                    tenant_id=dossier.tenant_id,
                )
                await uow.documents.add(document)
                created.append(document.id)
            if created:
                dossier.start_ingestion()
                await uow.dossiers.save_ingestion(dossier)
                await uow.commit()
        for document_id in created:
            await self._scheduler.schedule(document_id)
        if created:
            logger.info(
                "curated_documents_scheduled",
                extra={"dossier_id": dossier_id, "documents": len(created)},
            )
        return created


class GetIngestionStatus:
    """RAG status of any dossier (``None`` when it does not exist)."""

    def __init__(self, uow_factory: UnitOfWorkFactory[DossierUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, dossier_id: int) -> IngestionStatus | None:
        async with self._uow_factory() as uow:
            dossier = await uow.dossiers.get_for_ingestion(dossier_id)
        return dossier.ingestion_status if dossier is not None else None


class ForgetCuratedDocuments:
    """Deletes (with their chunks) the documents of slices that left the dossier, removed or
    moved away: every document whose ``title`` is one of those filenames, older versions of
    the slice included, since each version was ingested as a document of its own."""

    def __init__(self, uow_factory: UnitOfWorkFactory[DossierUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, dossier_id: int, titles: Sequence[str]) -> int:
        wanted = {title.strip() for title in titles if title.strip()}
        if not wanted:
            return 0
        async with self._uow_factory() as uow:
            gone = [
                d for d in await uow.documents.list_for_dossier(dossier_id) if d.title in wanted
            ]
            for document in gone:
                await uow.documents.delete(document.id)
            if gone:
                await uow.commit()
        if gone:
            logger.info(
                "curated_documents_forgotten",
                extra={"dossier_id": dossier_id, "documents": len(gone)},
            )
        return len(gone)
