"""The client corpus (spec ``api-ai-squad-v4-rag-do-cliente``): what one search may read and
what an attachment may be.

A search always runs inside ONE tenant's corpus. :class:`KnowledgeScope` is the only way to
express it, and it refuses an empty tenant, so no query without a tenant filter is expressible.
The lens no longer reads it as a single base (D-1 of that spec): its attachments and its
dossiers are two separate searches (spec ``home-anexos-resumo-no-desafio``, D-10/D-11).
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from pathlib import PurePosixPath
from typing import Self
from uuid import UUID

from app.modules.dossiers.domain.document import ContentType
from app.shared.domain.errors import UnsupportedMediaTypeError, ValidationError

MAX_SESSION_ATTACHMENTS = 20
"""How many attachments one session may reference (RAG-02)."""


@dataclass(frozen=True, slots=True)
class KnowledgeScope:
    """The rows one search may read.

    - chunks without a dossier (attachments, deliverables) of ``tenant_id``, unless
      ``tenant_corpus`` is off (the dossier space of the lens reads no attachment and no
      deliverable, D-10/D-11);
    - chunks of ``dossier_ids``, already checked as visible to the tenant (its own dossiers
      and the shared ones the session's squad uses);
    - ``only_documents``, when not empty, restricts every ranking to those documents (the
      chat of one session reads only its own deliverable, CHR-05; the lens, only the session's
      attachments, ANX-44): it narrows the scope above, never widens it (TD-1).
    """

    tenant_id: str
    dossier_ids: tuple[int, ...] = ()
    only_documents: tuple[UUID, ...] = ()
    tenant_corpus: bool = True

    def __post_init__(self) -> None:
        if not self.tenant_id.strip():
            raise ValidationError("a knowledge search needs a tenant")

    @classmethod
    def of(
        cls,
        tenant_id: str,
        *,
        dossier_ids: Sequence[int] = (),
        only_documents: Sequence[UUID] = (),
        tenant_corpus: bool = True,
    ) -> Self:
        return cls(
            tenant_id=tenant_id,
            dossier_ids=tuple(dict.fromkeys(dossier_ids)),
            only_documents=tuple(dict.fromkeys(only_documents)),
            tenant_corpus=tenant_corpus,
        )


class AttachmentType(StrEnum):
    """The files a user may attach, by their original media type (RAG-01)."""

    PDF = "application/pdf"
    DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    MARKDOWN = "text/markdown"
    PLAIN = "text/plain"

    @property
    def text_content_type(self) -> ContentType:
        """The type of the extracted text stored in the document."""
        return ContentType.MARKDOWN if self is AttachmentType.MARKDOWN else ContentType.PLAIN

    @classmethod
    def detect(cls, filename: str, media_type: str | None) -> Self:
        """By the extension first (browsers send ``application/octet-stream`` or nothing
        for ``.md``), then by the declared media type."""
        suffix = PurePosixPath(filename.lower()).suffix
        by_suffix = _BY_SUFFIX.get(suffix)
        if by_suffix is not None:
            return cls(by_suffix)
        declared = (media_type or "").split(";", 1)[0].strip().lower()
        for member in cls:
            if member.value == declared:
                return member
        raise UnsupportedMediaTypeError(
            "only PDF, DOCX, Markdown and plain text files are accepted"
        )


_BY_SUFFIX: dict[str, str] = {
    ".pdf": AttachmentType.PDF.value,
    ".docx": AttachmentType.DOCX.value,
    ".md": AttachmentType.MARKDOWN.value,
    ".markdown": AttachmentType.MARKDOWN.value,
    ".txt": AttachmentType.PLAIN.value,
}

_UNSAFE = re.compile(r"[^A-Za-z0-9._-]+")


def safe_filename(filename: str) -> str:
    """The base name of ``filename`` in ASCII, safe as the last segment of an object key."""
    base = PurePosixPath(filename.replace("\\", "/")).name
    ascii_name = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode()
    cleaned = _UNSAFE.sub("-", ascii_name).strip("-.")
    return cleaned[:120] or "arquivo"


def attachment_storage_key(tenant_id: str, document_id: UUID, filename: str) -> str:
    """``tenants/<tenant>/squad/attachments/<document>/<file>``: the tenant is the first
    segment, the same layout as the api-app documents (``tenants/<tenant>/documents/…``)."""
    if not tenant_id.strip() or "/" in tenant_id:
        raise ValidationError("invalid tenant for an object key")
    return f"tenants/{tenant_id}/squad/attachments/{document_id}/{safe_filename(filename)}"


@dataclass(frozen=True, slots=True)
class AttachmentKeys:
    """The three objects of one attachment, under the same ``…/<document>/`` prefix (ANX-31)."""

    original: str
    extracted: str
    summary: str

    @classmethod
    def from_original(cls, original: str) -> Self:
        """The three keys from the original's (the ``storage_key`` of the document)."""
        prefix = original.rsplit("/", 1)[0]
        return cls(
            original=original, extracted=f"{prefix}/extracted.md", summary=f"{prefix}/summary.md"
        )


def attachment_keys(tenant_id: str, document_id: UUID, filename: str) -> AttachmentKeys:
    """The original file, its extracted text and its summary (``extracted.md``, ``summary.md``)."""
    return AttachmentKeys.from_original(attachment_storage_key(tenant_id, document_id, filename))
