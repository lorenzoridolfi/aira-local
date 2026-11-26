from dataclasses import dataclass

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.ports.providers import IngestionScheduler
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentStatus,
    compute_checksum,
)
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import ForbiddenError, NotFoundError, ValidationError


@dataclass(frozen=True, slots=True)
class AddDocumentCommand:
    dossier_id: int
    title: str
    content: str
    content_type: str


@dataclass(frozen=True, slots=True)
class AddDocumentResult:
    document: Document
    created: bool
    """``False`` when the same content was already in the dossier (deduplicated by checksum)."""


class AddDocument:
    """Stores a text/Markdown document as ``PENDING`` and schedules its ingestion.

    The dossier size limit counts every document of the dossier; going past it raises
    ``PayloadTooLargeError`` (HTTP 413). Only the owner tenant writes into a dossier: shared
    dossiers (``tenant_id`` ``None``) are read-only through the API.
    """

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

    async def execute(self, command: AddDocumentCommand, principal: Principal) -> AddDocumentResult:
        content_type = ContentType.parse(command.content_type)
        title = command.title.strip()
        if not title:
            raise ValidationError("title must not be empty")
        if not command.content.strip():
            raise ValidationError("document must not be empty")
        size_bytes = len(command.content.encode("utf-8"))
        checksum = compute_checksum(command.content)

        async with self._uow_factory() as uow:
            dossier = await uow.dossiers.get(command.dossier_id, tenant_id=principal.tenant_id)
            if dossier is None:
                raise NotFoundError("dossier not found")
            if not dossier.is_owned_by(principal.tenant_id):
                raise ForbiddenError("shared dossiers are read-only")
            existing = await uow.documents.get_by_checksum(dossier.id, checksum)
            if existing is not None:
                return AddDocumentResult(document=existing, created=False)

            dossier.reserve_bytes(size_bytes, max_bytes=self._settings.max_bytes)
            dossier.start_ingestion()
            document = Document(
                id=self._ids.new_id(),
                dossier_id=dossier.id,
                title=title,
                content_type=content_type,
                checksum=checksum,
                size_bytes=size_bytes,
                content=command.content,
                status=DocumentStatus.PENDING,
                error=None,
                created_at=self._clock.now(),
                tenant_id=dossier.tenant_id,
            )
            await uow.documents.add(document)
            await uow.dossiers.save_ingestion(dossier)
            await uow.commit()

        await self._scheduler.schedule(document.id)
        return AddDocumentResult(document=document, created=True)
