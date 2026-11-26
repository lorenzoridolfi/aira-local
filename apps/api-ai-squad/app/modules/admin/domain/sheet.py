"""Read models: the full sheet of one item and the summary row of a list.

The sheet is the write body plus version metadata, so ``GET → edit → PUT`` is the whole
editing flow (v3). The current version is the published one the identity points to; with no
pointer, the highest version (which may be a draft).
"""

from dataclasses import dataclass
from datetime import datetime

from .entities import EntityBody, EntityKind, VersionStatus


@dataclass(frozen=True, slots=True)
class Sheet[B: EntityBody]:
    body: B
    identity_id: int
    version_id: int
    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None


@dataclass(frozen=True, slots=True)
class Summary:
    """One list row. Kind-specific fields are ``None`` for the other kinds.

    agent: ``archetype``, ``avatar_url``, ``group_label``, ``traits`` · method: ``method_kind``
    · dossier: ``slices_count`` · squad: ``origin``, ``members_count``. Never the persona.
    ``archived_at``/``archived_by`` are set only in the list of archived items.
    """

    kind: EntityKind
    identity_id: int
    slug: str
    name: str
    description: str | None
    version: int
    status: VersionStatus
    updated_at: datetime
    archetype: str | None = None
    avatar_url: str | None = None
    group_label: str | None = None
    traits: tuple[str, ...] = ()
    method_kind: str | None = None
    slices_count: int | None = None
    origin: str | None = None
    members_count: int | None = None
    archived_at: datetime | None = None
    archived_by: str | None = None
