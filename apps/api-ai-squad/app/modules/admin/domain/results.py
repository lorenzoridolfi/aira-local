"""Results of admin operations."""

from dataclasses import dataclass
from enum import StrEnum

from .entities import EntityKind, VersionStatus


class SaveAction(StrEnum):
    """What a create/update did. v3 equivalents: ``criar_identidade``, ``nova_versao``,
    ``salvar_rascunho``, ``inalterado`` (decision AD-2).

    ``DRAFT_CREATED`` only comes from a draft-mode save (:mod:`.drafts`, decision AD-15): a
    new version ``max + 1`` inserted as a draft beside the published one (the Studio's
    ``criar_rascunho``)."""

    CREATED = "created"
    NEW_VERSION = "new_version"
    DRAFT_SAVED = "draft_saved"
    DRAFT_CREATED = "draft_created"
    UNCHANGED = "unchanged"


@dataclass(frozen=True, slots=True)
class SaveResult:
    slug: str
    version: int
    status: VersionStatus
    action: SaveAction


@dataclass(frozen=True, slots=True, order=True)
class Reference:
    """An item that references another one (body of the 409 "in use")."""

    entity: EntityKind
    slug: str
    name: str
