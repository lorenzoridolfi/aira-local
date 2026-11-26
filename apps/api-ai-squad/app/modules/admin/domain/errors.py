"""Business errors of the admin module (HTTP mapping is the shared one: 409 / 422 / 404)."""

from collections.abc import Sequence

from app.shared.domain.errors import ConflictError, ValidationError

from .entities import EntityKind
from .results import Reference


class SlugTakenError(ConflictError):
    """Creating a slug that an active identity of the same library already uses."""

    code = "slug_taken"

    def __init__(self, kind: EntityKind, slug: str) -> None:
        super().__init__(f"{kind.value} '{slug}' already exists")
        self.kind = kind
        self.slug = slug


class SlugArchivedError(ConflictError):
    """Creating a slug reserved by an archived identity: restore it instead."""

    code = "slug_archived"

    def __init__(self, kind: EntityKind, slug: str) -> None:
        super().__init__(
            f"{kind.value} '{slug}' is archived; restore it instead of creating another"
        )
        self.kind = kind
        self.slug = slug


class InvalidBodyError(ValidationError):
    """The body breaks a library rule; ``problems`` lists every violation found."""

    code = "invalid_body"

    def __init__(self, problems: Sequence[str]) -> None:
        super().__init__("; ".join(problems))
        self.problems = tuple(problems)

    def extensions(self) -> dict[str, object]:
        return {"problems": list(self.problems)}


class InvalidReferenceError(InvalidBodyError):
    """Slug references to missing or archived items, all of them in one error."""

    code = "invalid_reference"

    def __init__(self, missing: Sequence[str]) -> None:
        ValidationError.__init__(
            self, "missing or archived reference in this library: " + ", ".join(missing)
        )
        self.problems = tuple(missing)
        self.missing = tuple(missing)


class InUseError(ConflictError):
    """Archiving an item that the current version of an active identity still references."""

    code = "in_use"

    def __init__(self, kind: EntityKind, slug: str, references: Sequence[Reference]) -> None:
        super().__init__(
            f"{kind.value} '{slug}' is in use and cannot be archived; "
            "remove it from the items that reference it first"
        )
        self.kind = kind
        self.slug = slug
        self.references = tuple(references)

    def extensions(self) -> dict[str, object]:
        return {
            "referenced_by": [
                {"entity": ref.entity.value, "slug": ref.slug, "name": ref.name}
                for ref in self.references
            ]
        }


class NotArchivedError(ConflictError):
    """Purging an item that is still active: only an archived item may be purged."""

    code = "not_archived"

    def __init__(self, kind: EntityKind, slug: str) -> None:
        super().__init__(f"{kind.value} '{slug}' is active; archive it before purging")
        self.kind = kind
        self.slug = slug


class PurgeBlockedError(ConflictError):
    """Purging an archived item that something still pins with a ``RESTRICT`` edge: an agent
    cast in any version of any squad (archived ones included), or a squad that has runs."""

    code = "purge_blocked"

    def __init__(
        self,
        kind: EntityKind,
        slug: str,
        reason: str,
        references: Sequence[Reference] = (),
    ) -> None:
        super().__init__(f"{kind.value} '{slug}' cannot be purged: {reason}")
        self.kind = kind
        self.slug = slug
        self.references = tuple(references)

    def extensions(self) -> dict[str, object]:
        return {
            "referenced_by": [
                {"entity": ref.entity.value, "slug": ref.slug, "name": ref.name}
                for ref in self.references
            ]
        }
