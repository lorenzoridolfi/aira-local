"""HTTP schemas of the dossier routes."""

from datetime import datetime
from typing import Any, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.dossiers.application.hybrid_search import SearchHit
from app.modules.dossiers.application.use_cases.add_document import AddDocumentResult
from app.modules.dossiers.application.use_cases.get_dossier import DocumentInfo, DossierDetails
from app.modules.dossiers.domain.document import DocumentStatus
from app.modules.dossiers.domain.dossier import Dossier, IngestionStatus

_DOSSIER_EXAMPLE: dict[str, Any] = {
    "id": 12,
    "key": "credito-rural-2026",
    "name": "Crédito rural 2026",
    "description": "Normas e relatórios de mercado do crédito rural.",
    "shared": False,
    "ingestion_status": "READY",
    "total_bytes": 48_213,
}
_DOCUMENT_ID_EXAMPLE = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a80"


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AddDocumentRequest(_In):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "examples": [
                {
                    "title": "Manual de crédito rural",
                    "content_type": "text/markdown",
                    "content": "# Capítulo 1\n\nTaxas e prazos...",
                }
            ]
        },
    )

    title: str = Field(min_length=1, max_length=300)
    content_type: str = Field(
        default="text/markdown", description="`text/plain` ou `text/markdown`"
    )
    content: str = Field(min_length=1)


class SearchRequest(_In):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={"examples": [{"query": "taxa de juros do custeio", "top_k": 5}]},
    )

    query: str = Field(min_length=1, max_length=2_000)
    top_k: int | None = Field(default=None, ge=1, le=50)


class DossierOut(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [_DOSSIER_EXAMPLE]})

    id: int = Field(examples=[12])
    key: str = Field(examples=["credito-rural-2026"])
    name: str
    description: str | None
    shared: bool = Field(description="Acervo compartilhado da MJV (somente leitura)")
    ingestion_status: IngestionStatus
    total_bytes: int

    @classmethod
    def from_domain(cls, dossier: Dossier) -> Self:
        return cls(
            id=dossier.id,
            key=dossier.key,
            name=dossier.name,
            description=dossier.description,
            shared=dossier.tenant_id is None,
            ingestion_status=dossier.ingestion_status,
            total_bytes=dossier.total_bytes,
        )


class DocumentOut(BaseModel):
    id: UUID
    title: str
    content_type: str
    size_bytes: int
    status: DocumentStatus
    error: str | None = None
    created_at: datetime

    @classmethod
    def from_info(cls, info: DocumentInfo) -> Self:
        return cls(
            id=info.id,
            title=info.title,
            content_type=info.content_type.value,
            size_bytes=info.size_bytes,
            status=info.status,
            error=info.error,
            created_at=info.created_at,
        )


class DossierDetailsOut(DossierOut):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    **_DOSSIER_EXAMPLE,
                    "documents": [
                        {
                            "id": _DOCUMENT_ID_EXAMPLE,
                            "title": "Manual de crédito rural",
                            "content_type": "text/markdown",
                            "size_bytes": 48_213,
                            "status": "READY",
                            "error": None,
                            "created_at": "2026-10-05T14:00:00Z",
                        }
                    ],
                }
            ]
        }
    )

    documents: list[DocumentOut]

    @classmethod
    def from_details(cls, details: DossierDetails) -> Self:
        return cls(
            **DossierOut.from_domain(details.dossier).model_dump(),
            documents=[DocumentOut.from_info(info) for info in details.documents],
        )


class AddDocumentResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "document_id": _DOCUMENT_ID_EXAMPLE,
                    "dossier_id": 12,
                    "status": "PENDING",
                    "created": True,
                }
            ]
        }
    )

    document_id: UUID
    dossier_id: int
    status: DocumentStatus
    created: bool = Field(description="`false` quando o mesmo conteúdo já estava no dossiê")

    @classmethod
    def from_result(cls, result: AddDocumentResult) -> Self:
        document = result.document
        return cls(
            document_id=document.id,
            dossier_id=document.dossier_id,
            status=document.status,
            created=result.created,
        )


class SearchHitOut(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "chunk_id": "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a70",
                    "dossier_id": 12,
                    "document_id": _DOCUMENT_ID_EXAMPLE,
                    "section_path": ["Capítulo 1", "Taxas"],
                    "content": "As taxas do crédito rural seguem o Plano Safra...",
                    "score": 0.87,
                }
            ]
        }
    )

    chunk_id: UUID
    dossier_id: int
    document_id: UUID
    section_path: list[str] = Field(examples=[["Capítulo 1", "Taxas"]])
    content: str
    score: float

    @classmethod
    def from_hit(cls, hit: SearchHit) -> Self:
        chunk = hit.chunk
        return cls(
            chunk_id=chunk.id,
            dossier_id=chunk.dossier_id,
            document_id=chunk.document_id,
            section_path=list(chunk.section_path),
            content=chunk.content,
            score=hit.score,
        )
