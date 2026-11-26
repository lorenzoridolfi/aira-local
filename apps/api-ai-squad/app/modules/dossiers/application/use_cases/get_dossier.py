from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.document import ContentType, DocumentStatus
from app.modules.dossiers.domain.dossier import Dossier
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError


@dataclass(frozen=True, slots=True)
class DocumentInfo:
    """A document without its content."""

    id: UUID
    title: str
    content_type: ContentType
    size_bytes: int
    status: DocumentStatus
    error: str | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class DossierDetails:
    dossier: Dossier
    documents: list[DocumentInfo]


class GetDossier:
    def __init__(self, uow_factory: UnitOfWorkFactory[DossierUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(self, dossier_id: int, principal: Principal) -> DossierDetails:
        async with self._uow_factory() as uow:
            dossier = await uow.dossiers.get(dossier_id, tenant_id=principal.tenant_id)
            if dossier is None:
                raise NotFoundError("dossier not found")
            documents = await uow.documents.list_for_dossier(dossier_id)
        return DossierDetails(
            dossier=dossier,
            documents=[
                DocumentInfo(
                    id=d.id,
                    title=d.title,
                    content_type=d.content_type,
                    size_bytes=d.size_bytes,
                    status=d.status,
                    error=d.error,
                    created_at=d.created_at,
                )
                for d in documents
            ],
        )
