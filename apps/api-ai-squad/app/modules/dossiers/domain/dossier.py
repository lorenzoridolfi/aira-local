"""Dossier aggregate: identity in ``ai_crew.dossier`` plus the ingestion state kept by this
service (``orch_dossier_ingestion``, decision C-6).

Visibility follows decision D-4: a dossier with ``tenant_id`` ``None`` belongs to the shared
MJV collection and every tenant reads it; otherwise only its tenant does. Only the owner
tenant writes documents into it.
"""

import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from enum import StrEnum

from app.modules.dossiers.domain.document import DocumentStatus
from app.shared.domain.errors import PayloadTooLargeError, ValidationError


class IngestionStatus(StrEnum):
    INGESTING = "INGESTING"
    READY = "READY"
    FAILED = "FAILED"


@dataclass(slots=True)
class Dossier:
    id: int
    key: str
    name: str
    description: str | None
    tenant_id: str | None
    created_by: str | None
    ingestion_status: IngestionStatus
    total_bytes: int

    def is_visible_to(self, tenant_id: str) -> bool:
        return self.tenant_id is None or self.tenant_id == tenant_id

    def is_owned_by(self, tenant_id: str) -> bool:
        return self.tenant_id is not None and self.tenant_id == tenant_id

    def reserve_bytes(self, size_bytes: int, *, max_bytes: int) -> None:
        """Account for a new document, refusing to go past the dossier size limit."""
        if size_bytes <= 0:
            raise ValidationError("document must not be empty")
        if self.total_bytes + size_bytes > max_bytes:
            raise PayloadTooLargeError(f"dossier would exceed the limit of {max_bytes} bytes")
        self.total_bytes += size_bytes

    def start_ingestion(self) -> None:
        self.ingestion_status = IngestionStatus.INGESTING

    def refresh_status(self, document_statuses: Iterable[DocumentStatus]) -> None:
        self.ingestion_status = aggregate_status(document_statuses)


def aggregate_status(document_statuses: Iterable[DocumentStatus]) -> IngestionStatus:
    """``INGESTING`` while any document is pending, ``FAILED`` if any failed, else ``READY``."""
    statuses = set(document_statuses)
    if DocumentStatus.PENDING in statuses:
        return IngestionStatus.INGESTING
    if DocumentStatus.FAILED in statuses:
        return IngestionStatus.FAILED
    return IngestionStatus.READY


def require_dossier_ids(dossier_ids: Sequence[int]) -> tuple[int, ...]:
    """Every search is filtered by dossier: an empty filter is a programming error."""
    if not dossier_ids:
        raise ValidationError("at least one dossier id is required")
    return tuple(dict.fromkeys(dossier_ids))


_NON_SLUG = re.compile(r"[^a-z0-9]+")


def slugify(name: str) -> str:
    """ASCII, lowercase, hyphen separated. Collisions are resolved by the repository."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    slug = _NON_SLUG.sub("-", ascii_name.lower()).strip("-")
    return slug or "dossie"
