"""ORM models of the dossier gap tables (``docs/schema-mapping.md`` §4, C-6).

They share ``OwnBase`` (``app.shared``) with the orchestration gap tables, so a single
Alembic metadata covers both modules without either importing the other.

``embedding`` is declared without a fixed dimension: ``N`` is written literally in the
migration (``EMBEDDING_DIMENSIONS`` at generation time). ``migrations/env.py`` skips type
comparison for vector columns so autogenerate does not flag the missing dimension.
"""

import uuid
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.infrastructure.db.base import AI_CREW_SCHEMA, OwnBase

INGESTION_STATUSES = "'INGESTING', 'READY', 'FAILED'"
DOCUMENT_STATUSES = "'PENDING', 'READY', 'FAILED'"
CONTENT_TYPES = "'text/plain', 'text/markdown'"
DOCUMENT_KINDS = "'dossier', 'attachment', 'deliverable'"


def _ref(table: str) -> str:
    return f"{AI_CREW_SCHEMA}.{table}.id"


class DossierIngestionModel(OwnBase):
    __tablename__ = "orch_dossier_ingestion"
    __table_args__ = (
        CheckConstraint(f"status IN ({INGESTION_STATUSES})", name="status"),
        CheckConstraint("total_bytes >= 0", name="total_bytes"),
    )

    dossier_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier"), ondelete="RESTRICT"), primary_key=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False)
    total_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default=text("0"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class DocumentModel(OwnBase):
    __tablename__ = "orch_document"
    __table_args__ = (
        CheckConstraint(f"content_type IN ({CONTENT_TYPES})", name="content_type"),
        CheckConstraint(f"status IN ({DOCUMENT_STATUSES})", name="status"),
        # Client corpus (v4_0010): only a dossier document has a dossier; the others belong
        # to a tenant and have no other owner (RAG-07).
        CheckConstraint(f"kind IN ({DOCUMENT_KINDS})", name="kind"),
        CheckConstraint("(kind = 'dossier') = (dossier_id IS NOT NULL)", name="dossier_kind"),
        CheckConstraint("kind = 'dossier' OR tenant_id IS NOT NULL", name="owner"),
        CheckConstraint("kind <> 'deliverable' OR run_id IS NOT NULL", name="deliverable_run"),
        UniqueConstraint("dossier_id", "checksum"),
        Index("ix_orch_document_tenant_id_kind", "tenant_id", "kind", "created_at"),
        Index(
            "uq_orch_document_deliverable_run",
            "run_id",
            unique=True,
            postgresql_where=text("kind = 'deliverable'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("uuidv7()")
    )
    dossier_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier"), ondelete="RESTRICT")
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    content_type: Mapped[str] = mapped_column(Text, nullable=False)
    checksum: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    tenant_id: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'dossier'"))
    run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    storage_key: Mapped[str | None] = mapped_column(Text)
    source_type: Mapped[str | None] = mapped_column(Text)
    source_name: Mapped[str | None] = mapped_column(Text)
    # Attachment pipeline (v4_0017): stage while processing, summary and closed failure code.
    stage: Mapped[str | None] = mapped_column(String(16))
    summary: Mapped[str | None] = mapped_column(Text)
    summary_status: Mapped[str | None] = mapped_column(String(16))
    failure_code: Mapped[str | None] = mapped_column(String(32))


class ChunkModel(OwnBase):
    __tablename__ = "orch_chunk"
    __table_args__ = (
        UniqueConstraint("document_id", "ordinal"),
        CheckConstraint("dossier_id IS NOT NULL OR tenant_id IS NOT NULL", name="owner"),
        Index(None, "dossier_id"),
        Index("ix_orch_chunk_tenant_id", "tenant_id", postgresql_where=text("dossier_id IS NULL")),
        Index(None, "tsv", postgresql_using="gin"),
        Index(
            None,
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("uuidv7()")
    )
    dossier_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier"), ondelete="RESTRICT")
    )
    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{AI_CREW_SCHEMA}.orch_document.id", ondelete="CASCADE"),
        nullable=False,
    )
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    section_path: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default=text("'{}'")
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False)
    tsv: Mapped[Any] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('portuguese'::regconfig, content)", persisted=True),
        nullable=True,
    )
    embedding: Mapped[list[float]] = mapped_column(Vector(), nullable=False)
    embedding_model: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    tenant_id: Mapped[str | None] = mapped_column(Text)
