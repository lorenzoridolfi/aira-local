"""The authenticated caller, as the use cases see it."""

from dataclasses import dataclass, field

from app.shared.domain.errors import ForbiddenError


@dataclass(frozen=True, slots=True)
class Principal:
    sub: str
    tenant_id: str
    scopes: frozenset[str] = field(default_factory=frozenset)
    roles: frozenset[str] = field(default_factory=frozenset)
    # "MJV sem cliente" (squad audience D-10): a cross-tenant role (``mjv-admin``) that did
    # NOT pick a customer with ``x-customer-id``. It sees and runs every squad, including the
    # internal ones; ``tenant_id`` is then the token's own tenant.
    unscoped: bool = False
    # Display name (token ``name`` claim; ``LOCAL_AUTH_NAME`` with AUTH_ENABLED=false), for
    # the LLM usage report (D-5). Not an identity: never authorize on it.
    name: str | None = None

    def has_scope(self, scope: str) -> bool:
        return scope in self.scopes

    def require_scope(self, scope: str) -> None:
        if scope not in self.scopes:
            raise ForbiddenError(f"missing scope {scope}")
