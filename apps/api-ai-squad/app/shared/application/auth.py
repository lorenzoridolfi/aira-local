"""Authentication of HTTP callers: token verification port and principal resolution.

The token issuer (api-auth) signs RS256 access tokens with ``sub``, ``tenant_id`` and
``realm_access.roles``; it publishes no ``scope`` claim and, today, no JWKS (TD-1, TD-2).
Scopes are therefore derived from roles through a configurable table, unless the token
carries an explicit ``scope`` claim.

Tenant (TD-3): the ``tenant_id`` claim, except for roles allowed to act on behalf of a
customer (``mjv-admin``), who may pick the tenant with the ``x-customer-id`` header. No
other role can change its tenant. A cross-tenant role WITHOUT ``x-customer-id`` is
``Principal.unscoped`` ("MJV sem cliente", squad audience D-10): it sees every squad.
"""

from collections.abc import Mapping, Set
from dataclasses import dataclass, field, replace
from typing import Any, Protocol

from app.shared.application.principal import Principal
from app.shared.application.roles import MJV_ADMIN_ROLE
from app.shared.domain.errors import UnauthorizedError

type Claims = Mapping[str, Any]

BEARER_PREFIX = "bearer "


class TokenVerifier(Protocol):
    async def verify(self, token: str) -> Claims:
        """Return the verified claims of ``token``.

        Raises :class:`~app.shared.domain.errors.UnauthorizedError` when the token is not
        acceptable (signature, expiry, issuer, audience, algorithm) and
        :class:`~app.shared.domain.errors.ServiceUnavailableError` when it cannot be checked
        right now (signing keys unreachable). The two must never be conflated.
        """
        ...


class RequestAuthenticator(Protocol):
    async def authenticate(
        self, authorization: str | None, customer_id: str | None
    ) -> Principal: ...


@dataclass(frozen=True, slots=True)
class AuthPolicy:
    role_scopes: Mapping[str, Set[str]]
    default_role_scopes: frozenset[str]
    cross_tenant_roles: frozenset[str] = field(default_factory=lambda: frozenset({MJV_ADMIN_ROLE}))

    def scopes_for(self, claims: Claims, roles: frozenset[str]) -> frozenset[str]:
        explicit = claims.get("scope")
        if isinstance(explicit, str) and explicit.strip():
            return frozenset(explicit.split())
        scopes: set[str] = set()
        for role in roles:
            scopes |= set(self.role_scopes.get(role, self.default_role_scopes))
        return frozenset(scopes)


def _roles(claims: Claims) -> frozenset[str]:
    realm = claims.get("realm_access")
    if not isinstance(realm, Mapping):
        return frozenset()
    roles = realm.get("roles")
    if not isinstance(roles, list):
        return frozenset()
    return frozenset(role for role in roles if isinstance(role, str) and role)


def _name(claims: Claims) -> str | None:
    """The ``name`` claim, stripped, when it is a non-empty string (D-5)."""
    name = claims.get("name")
    if not isinstance(name, str):
        return None
    return name.strip() or None


def _bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith(BEARER_PREFIX):
        raise UnauthorizedError("missing bearer token")
    token = authorization[len(BEARER_PREFIX) :].strip()
    if not token:
        raise UnauthorizedError("missing bearer token")
    return token


class TokenAuthenticator:
    """Turns ``Authorization: Bearer <jwt>`` (+ optional ``x-customer-id``) into a principal."""

    def __init__(self, verifier: TokenVerifier, policy: AuthPolicy) -> None:
        self._verifier = verifier
        self._policy = policy

    async def authenticate(self, authorization: str | None, customer_id: str | None) -> Principal:
        claims = await self._verifier.verify(_bearer_token(authorization))
        sub = claims.get("sub")
        if not isinstance(sub, str) or not sub:
            raise UnauthorizedError("token without subject")
        roles = _roles(claims)
        cross_tenant = bool(roles & self._policy.cross_tenant_roles)
        return Principal(
            sub=sub,
            tenant_id=self._tenant(claims, roles, customer_id),
            scopes=self._policy.scopes_for(claims, roles),
            roles=roles,
            # Squad audience (D-10): a cross-tenant role without x-customer-id sees everything.
            unscoped=cross_tenant and not (customer_id or "").strip(),
            name=_name(claims),
        )

    def _tenant(self, claims: Claims, roles: frozenset[str], customer_id: str | None) -> str:
        customer = (customer_id or "").strip()
        if customer and roles & self._policy.cross_tenant_roles:
            return customer
        tenant = claims.get("tenant_id")
        if not isinstance(tenant, str) or not tenant:
            raise UnauthorizedError("token without tenant")
        return tenant


class LocalAuthenticator:
    """``AUTH_ENABLED=false`` (accepted only with ``ENV=local``): every request is the same
    configured principal, with every scope. ``Authorization`` is ignored; ``x-customer-id``
    is honored as a cross-tenant role would (TD-3): it becomes the tenant and the principal
    is no longer unscoped. Without it — or for a principal without a cross-tenant role —
    the configured principal comes back as is."""

    def __init__(self, principal: Principal) -> None:
        self._principal = principal

    async def authenticate(self, authorization: str | None, customer_id: str | None) -> Principal:
        customer = (customer_id or "").strip()
        if not customer or MJV_ADMIN_ROLE not in self._principal.roles:
            return self._principal
        return replace(self._principal, tenant_id=customer, unscoped=False)
