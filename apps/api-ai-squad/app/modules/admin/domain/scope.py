"""Which library an admin operation acts on (decision A-6).

``tenant_id=None`` is the shared MJV library (``tenant_id IS NULL`` in ``ai_crew``); a
customer id is that customer's own library. Reads, writes, archive and restore act on the
exact library of the scope; slug references of a customer scope also see the shared one.
"""

from dataclasses import dataclass

from app.shared.domain.errors import ValidationError


@dataclass(frozen=True, slots=True)
class LibraryScope:
    tenant_id: str | None = None

    def __post_init__(self) -> None:
        if self.tenant_id is not None and not self.tenant_id.strip():
            raise ValidationError("customer id must not be blank")

    @classmethod
    def shared(cls) -> "LibraryScope":
        return cls(None)

    @classmethod
    def of_customer(cls, tenant_id: str) -> "LibraryScope":
        return cls(tenant_id)

    @property
    def is_shared(self) -> bool:
        return self.tenant_id is None

    def sees(self, owner_tenant_id: str | None) -> bool:
        """Whether a slug reference made in this scope may point to an item of that owner."""
        return owner_tenant_id is None or owner_tenant_id == self.tenant_id
