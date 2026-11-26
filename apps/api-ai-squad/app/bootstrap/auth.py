"""Composition of HTTP authentication (TD-1, TD-2, TD-3)."""

from collections.abc import Awaitable, Callable

from app.bootstrap.settings import ALL_SCOPES, Settings
from app.shared.application.auth import (
    AuthPolicy,
    LocalAuthenticator,
    RequestAuthenticator,
    TokenAuthenticator,
    TokenVerifier,
)
from app.shared.application.principal import Principal
from app.shared.application.roles import MJV_ADMIN_ROLE
from app.shared.infrastructure.auth.verifiers import (
    JwksTokenVerifier,
    JwtExpectations,
    PemTokenVerifier,
)

LOCAL_ADMIN_ROLE = MJV_ADMIN_ROLE

type Closer = Callable[[], Awaitable[None]]


async def _noop() -> None:
    return None


def build_authenticator(settings: Settings) -> tuple[RequestAuthenticator, Closer]:
    """The request authenticator and the coroutine that releases its resources.

    ``JWT_PUBLIC_KEY`` wins over ``JWKS_URL`` when both are set: it needs no network.
    """
    if not settings.auth_enabled:
        principal = Principal(
            sub=settings.local_auth_sub,
            tenant_id=settings.local_auth_tenant_id,
            scopes=frozenset(ALL_SCOPES),
            # The local principal administers too: without the role the admin module would be
            # unusable with AUTH_ENABLED=false (ENV=local only).
            roles=frozenset({LOCAL_ADMIN_ROLE}),
            # ... and, until a request sends x-customer-id, it is the admin WITHOUT a customer:
            # it sees and runs every squad (squad audience D-10). With the header, the
            # LocalAuthenticator scopes it to that customer, as for a real mjv-admin.
            unscoped=True,
            name=settings.local_auth_name,
        )
        return LocalAuthenticator(principal), _noop
    # Settings already refuses AUTH_ENABLED=true without these; re-checked for the type checker.
    if not settings.jwt_issuer or not settings.jwt_audience:
        raise ValueError("JWT_ISSUER and JWT_AUDIENCE are required")
    expected = JwtExpectations(
        issuer=settings.jwt_issuer,
        audience=settings.jwt_audience,
        algorithms=tuple(settings.jwt_algorithms),
    )
    verifier: TokenVerifier
    closer: Closer = _noop
    if settings.jwt_public_key:
        verifier = PemTokenVerifier(settings.jwt_public_key, expected)
    elif settings.jwks_url:
        jwks = JwksTokenVerifier(
            settings.jwks_url,
            expected,
            timeout_seconds=settings.jwks_timeout_seconds,
            cache_ttl_seconds=settings.jwks_cache_seconds,
        )
        verifier, closer = jwks, jwks.aclose
    else:
        raise ValueError("JWKS_URL or JWT_PUBLIC_KEY is required")
    policy = AuthPolicy(
        role_scopes={role: frozenset(scopes) for role, scopes in settings.role_scopes.items()},
        default_role_scopes=frozenset(settings.default_role_scopes),
    )
    return TokenAuthenticator(verifier, policy), closer
