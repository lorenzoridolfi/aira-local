"""Access to the dossier use cases stored by the composition root in ``app.state.dossiers``."""

from typing import Annotated, Protocol, cast

from fastapi import Depends, Request

from app.modules.dossiers.application.use_cases.add_document import AddDocument
from app.modules.dossiers.application.use_cases.attachment_events import (
    AttachmentEventsUseCase,
    IssueAttachmentTicket,
)
from app.modules.dossiers.application.use_cases.attachments import StreamAttachment
from app.modules.dossiers.application.use_cases.get_dossier import GetDossier
from app.modules.dossiers.application.use_cases.knowledge import (
    DeleteKnowledgeDocument,
    GetKnowledgeDocument,
    ListKnowledgeDocuments,
    SearchKnowledge,
)
from app.modules.dossiers.application.use_cases.search_dossiers import SearchDossiers


class DossiersApi(Protocol):
    @property
    def add_document(self) -> AddDocument: ...
    @property
    def get_dossier(self) -> GetDossier: ...
    @property
    def search_dossiers(self) -> SearchDossiers: ...
    @property
    def stream_attachment(self) -> StreamAttachment: ...
    @property
    def list_knowledge_documents(self) -> ListKnowledgeDocuments: ...
    @property
    def get_knowledge_document(self) -> GetKnowledgeDocument: ...
    @property
    def delete_knowledge_document(self) -> DeleteKnowledgeDocument: ...
    @property
    def search_knowledge(self) -> SearchKnowledge: ...
    @property
    def issue_attachment_ticket(self) -> IssueAttachmentTicket: ...
    @property
    def attachment_events(self) -> AttachmentEventsUseCase: ...


def _dossiers(request: Request) -> DossiersApi:
    return cast(DossiersApi, request.app.state.dossiers)


Dossiers = Annotated[DossiersApi, Depends(_dossiers)]
