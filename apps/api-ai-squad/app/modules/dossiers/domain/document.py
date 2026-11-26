"""A text or Markdown document of the RAG corpus (``orch_document``).

Three kinds share the table (spec ``api-ai-squad-v4-rag-do-cliente``): a slice of a library
dossier (``dossier``), a file the user attached (``attachment``) and the outcome of a finished
session (``deliverable``). Only a dossier document has ``dossier_id``; the other two belong to
a tenant and have no other owner, so their ``tenant_id`` is mandatory (RAG-07).
"""

import hashlib
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Self
from uuid import UUID

from app.shared.domain.errors import InvalidTransitionError, ValidationError


class DocumentStatus(StrEnum):
    PENDING = "PENDING"
    READY = "READY"
    FAILED = "FAILED"


class DocumentKind(StrEnum):
    DOSSIER = "dossier"
    ATTACHMENT = "attachment"
    DELIVERABLE = "deliverable"


class AttachmentStage(StrEnum):
    """Step of an attachment's ingestion while it is ``PENDING`` (``NULL`` once terminal)."""

    STORED = "stored"
    EXTRACTING = "extracting"
    INDEXING = "indexing"
    SUMMARIZING = "summarizing"


class SummaryStatus(StrEnum):
    """``None`` on the document = no summary (old attachments, dossiers, deliverables)."""

    PENDING = "PENDING"
    READY = "READY"
    FAILED = "FAILED"


class FailureCode(StrEnum):
    """Closed set of reasons a failed attachment shows; ``error`` keeps the class name."""

    NO_TEXT = "no_text"
    TOO_LARGE = "too_large"
    UNREADABLE = "unreadable"
    STORAGE = "storage"
    NO_DISK = "no_disk"
    INTERNAL = "internal"


class ContentType(StrEnum):
    PLAIN = "text/plain"
    MARKDOWN = "text/markdown"

    @classmethod
    def parse(cls, value: str) -> Self:
        """Accepts media type parameters (``text/plain; charset=utf-8``)."""
        media_type = value.split(";", 1)[0].strip().lower()
        for member in cls:
            if member.value == media_type:
                return member
        raise ValidationError("only text/plain and text/markdown documents are accepted")


@dataclass(slots=True)
class Document:
    id: UUID
    dossier_id: int | None
    title: str
    content_type: ContentType
    checksum: str
    size_bytes: int
    content: str
    status: DocumentStatus
    error: str | None
    created_at: datetime
    tenant_id: str | None = None
    """Owner tenant: the dossier's for a dossier document (``None`` = shared collection),
    mandatory for an attachment or a deliverable."""
    kind: DocumentKind = DocumentKind.DOSSIER
    run_id: UUID | None = None
    """The session a deliverable came from (one deliverable document per run)."""
    storage_key: str | None = None
    """Object key of the original file of an attachment (the text lives in ``content``)."""
    source_type: str | None = None
    """Media type of the original file of an attachment (``application/pdf``…)."""
    source_name: str | None = None
    """File name of an attachment as the user sent it."""
    stage: AttachmentStage | None = None
    summary: str | None = None
    """Summary of an attachment; never returned by a public route (D-3)."""
    summary_status: SummaryStatus | None = None
    failure_code: FailureCode | None = None

    def __post_init__(self) -> None:
        check_owner(self.kind, dossier_id=self.dossier_id, tenant_id=self.tenant_id)

    def advance(self, stage: AttachmentStage) -> None:
        if self.status is not DocumentStatus.PENDING:
            raise InvalidTransitionError(f"a {self.status.value} document has no stage")
        self.stage = stage

    def extracted(self, text: str, checksum: str, size: int) -> None:
        """The text extracted from the original replaces the empty ``content``."""
        self.content = text
        self.checksum = checksum
        self.size_bytes = size

    def mark_summary(self, text: str | None) -> None:
        """``None`` = the summary failed; the document goes on without it."""
        self.summary = text
        self.summary_status = SummaryStatus.READY if text is not None else SummaryStatus.FAILED

    def mark_ready(self) -> None:
        self.status = DocumentStatus.READY
        self.error = None
        self.stage = None

    def mark_pending(self) -> None:
        """Queue the document for ingestion again (the chat's retry of a failed
        deliverable, CHR-07); the previous failure reason is cleared."""
        self.status = DocumentStatus.PENDING
        self.error = None
        self.failure_code = None

    def mark_failed(self, reason: str, code: FailureCode | None = None) -> None:
        """``reason`` is a short code; never the document content."""
        self.status = DocumentStatus.FAILED
        self.error = reason
        self.failure_code = code
        self.stage = None


@dataclass(frozen=True, slots=True)
class AttachmentState:
    """What the attachment events stream polls (no content, no summary text)."""

    status: DocumentStatus
    stage: AttachmentStage | None
    summary_status: SummaryStatus | None
    failure_code: FailureCode | None


@dataclass(frozen=True, slots=True)
class AttachmentSummaryView:
    """One session attachment as the challenge context reads it (no content): ``summary``
    is ``None`` while there is none (not generated yet, or its generation failed)."""

    id: UUID
    title: str
    status: DocumentStatus
    summary: str | None


def compute_checksum(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def check_owner(kind: DocumentKind, *, dossier_id: int | None, tenant_id: str | None) -> None:
    """The ownership rules the database enforces too (``ck_orch_document_*``)."""
    if kind is DocumentKind.DOSSIER:
        if dossier_id is None:
            raise ValidationError("a dossier document needs its dossier")
        return
    if dossier_id is not None:
        raise ValidationError(f"a {kind.value} document belongs to no dossier")
    if not tenant_id:
        raise ValidationError(f"a {kind.value} document needs its tenant")
