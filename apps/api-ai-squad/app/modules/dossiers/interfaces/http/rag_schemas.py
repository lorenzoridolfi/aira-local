"""HTTP schemas of the client corpus routes (``/squad/v1/rag/*``)."""

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.dossiers.application.use_cases.knowledge import (
    KnowledgeDocumentView,
    KnowledgePassage,
)
from app.modules.dossiers.domain.document import Document
from app.modules.dossiers.domain.knowledge import MAX_SESSION_ATTACHMENTS


class KnowledgeDocumentOut(BaseModel):
    id: UUID
    title: str
    kind: str
    status: str
    stage: str | None = Field(description="Etapa do anexo enquanto PENDING; nula quando termina.")
    summary_status: str | None = Field(
        description="READY ou FAILED depois do resumo; nulo antes dele e em anexos antigos."
    )
    failure_code: str | None = Field(description="Por que o anexo falhou (o front traduz).")
    source_type: str | None
    size_bytes: int
    run_id: UUID | None
    created_at: datetime
    error: str | None

    @classmethod
    def from_document(cls, document: Document) -> Self:
        return cls(
            id=document.id,
            title=document.title,
            kind=document.kind.value,
            status=document.status.value,
            stage=document.stage.value if document.stage is not None else None,
            summary_status=(
                document.summary_status.value if document.summary_status is not None else None
            ),
            failure_code=document.failure_code.value if document.failure_code is not None else None,
            source_type=document.source_type,
            size_bytes=document.size_bytes,
            run_id=document.run_id,
            created_at=document.created_at,
            error=document.error,
        )


class KnowledgeDocumentDetailOut(KnowledgeDocumentOut):
    download_url: str | None = Field(description="Link temporário do arquivo original (só anexos).")

    @classmethod
    def from_view(cls, view: KnowledgeDocumentView) -> Self:
        base = KnowledgeDocumentOut.from_document(view.document)
        return cls(**base.model_dump(), download_url=view.download_url)


class AttachmentsSearchIn(BaseModel):
    """Only the given attachments of the tenant (ANX-51)."""

    model_config = ConfigDict(extra="forbid")

    space: Literal["attachments"]
    query: str = Field(min_length=1, max_length=2_000)
    attachment_ids: list[UUID] = Field(min_length=1, max_length=MAX_SESSION_ATTACHMENTS)
    top_k: int | None = Field(default=None, ge=1, le=50)


class DeliverableSearchIn(BaseModel):
    """Only the deliverable of one session of the tenant (ANX-51)."""

    model_config = ConfigDict(extra="forbid")

    space: Literal["deliverable"]
    query: str = Field(min_length=1, max_length=2_000)
    session_id: UUID
    top_k: int | None = Field(default=None, ge=1, le=50)


KnowledgeSearchIn = Annotated[
    AttachmentsSearchIn | DeliverableSearchIn, Field(discriminator="space")
]
"""The body of ``POST /rag/search``: one space, required (no ``space`` is 422); the two are
never searched together (D-10/D-11)."""


class KnowledgePassageOut(BaseModel):
    document_id: str
    title: str
    kind: str
    section_path: list[str]
    content: str
    score: float

    @classmethod
    def from_passage(cls, passage: KnowledgePassage) -> Self:
        return cls(
            document_id=passage.document_id,
            title=passage.title,
            kind=passage.kind,
            section_path=list(passage.section_path),
            content=passage.content,
            score=passage.score,
        )
