"""Authentication (T29): token verification adapters, scopes from roles, tenant rules."""

import json
from typing import Any

import httpx
import jwt
import pytest

from app.shared.application.auth import AuthPolicy, LocalAuthenticator, TokenAuthenticator
from app.shared.application.principal import Principal
from app.shared.domain.errors import ServiceUnavailableError, UnauthorizedError
from app.shared.infrastructure.auth.verifiers import (
    JwksTokenVerifier,
    JwtExpectations,
    PemTokenVerifier,
)
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer

EXPECTED = JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",))
POLICY = AuthPolicy(
    role_scopes={"mjv-admin": frozenset({"runs:read", "runs:write", "catalog:admin"})},
    default_role_scopes=frozenset({"runs:read", "runs:write"}),
)


@pytest.fixture(scope="module")
def issuer() -> TokenIssuer:
    return TokenIssuer()


def authenticator(issuer: TokenIssuer) -> TokenAuthenticator:
    return TokenAuthenticator(PemTokenVerifier(issuer.public_pem, EXPECTED), POLICY)


# ── PEM verifier ─────────────────────────────────────────────────────────────


async def test_pem_verifier_accepts_a_valid_token(issuer: TokenIssuer) -> None:
    claims = await PemTokenVerifier(issuer.public_pem, EXPECTED).verify(issuer.token())
    assert claims["sub"] == "user-1"


async def test_pem_verifier_accepts_escaped_newlines(issuer: TokenIssuer) -> None:
    escaped = issuer.public_pem.replace("\n", "\\n")
    assert await PemTokenVerifier(escaped, EXPECTED).verify(issuer.token())


@pytest.mark.parametrize(
    "change",
    [
        {"expires_in": -120},
        {"aud": "another-audience"},
        {"iss": "https://evil.example"},
    ],
)
async def test_pem_verifier_rejects_bad_claims(issuer: TokenIssuer, change: dict[str, Any]) -> None:
    with pytest.raises(UnauthorizedError):
        await PemTokenVerifier(issuer.public_pem, EXPECTED).verify(issuer.token(**change))


async def test_pem_verifier_rejects_another_key(issuer: TokenIssuer) -> None:
    with pytest.raises(UnauthorizedError):
        await PemTokenVerifier(issuer.public_pem, EXPECTED).verify(TokenIssuer().token())


async def test_pem_verifier_rejects_unsigned_and_hs256_tokens(issuer: TokenIssuer) -> None:
    claims = jwt.decode(issuer.token(), options={"verify_signature": False})
    unsigned = jwt.encode(claims, "", algorithm="none")
    hs = jwt.encode(claims, "x" * 32, algorithm="HS256")
    verifier = PemTokenVerifier(issuer.public_pem, EXPECTED)
    for token in (unsigned, hs):
        with pytest.raises(UnauthorizedError):
            await verifier.verify(token)


def test_pem_verifier_refuses_an_invalid_key() -> None:
    with pytest.raises(ValueError, match="JWT_PUBLIC_KEY"):
        PemTokenVerifier("not a key", EXPECTED)


async def test_rejection_message_never_contains_the_token(issuer: TokenIssuer) -> None:
    token = TokenIssuer().token()
    with pytest.raises(UnauthorizedError) as caught:
        await PemTokenVerifier(issuer.public_pem, EXPECTED).verify(token)
    assert token not in caught.value.message


# ── JWKS verifier ────────────────────────────────────────────────────────────


class JwksServer:
    def __init__(self, *issuers: TokenIssuer) -> None:
        self.keys = [i.jwk() for i in issuers]
        self.calls = 0
        self.down = False

    def handler(self, _: httpx.Request) -> httpx.Response:
        self.calls += 1
        if self.down:
            raise httpx.ConnectError("unreachable")
        return httpx.Response(200, content=json.dumps({"keys": self.keys}))


def jwks_verifier(server: JwksServer, clock: list[float]) -> JwksTokenVerifier:
    client = httpx.AsyncClient(transport=httpx.MockTransport(server.handler))
    return JwksTokenVerifier(
        "https://auth.test.local/jwks",
        EXPECTED,
        http_client=client,
        cache_ttl_seconds=600,
        min_refresh_seconds=30,
        monotonic=lambda: clock[0],
    )


async def test_jwks_verifier_caches_keys(issuer: TokenIssuer) -> None:
    server, clock = JwksServer(issuer), [0.0]
    verifier = jwks_verifier(server, clock)
    await verifier.verify(issuer.token())
    await verifier.verify(issuer.token())
    assert server.calls == 1


async def test_jwks_verifier_refreshes_for_a_rotated_key(issuer: TokenIssuer) -> None:
    rotated = TokenIssuer(kid="test-key-2")
    server, clock = JwksServer(issuer), [0.0]
    verifier = jwks_verifier(server, clock)
    await verifier.verify(issuer.token())
    server.keys.append(rotated.jwk())
    clock[0] = 31.0
    assert await verifier.verify(rotated.token())
    assert server.calls == 2


async def test_jwks_verifier_does_not_hammer_the_issuer_for_unknown_kids(
    issuer: TokenIssuer,
) -> None:
    server, clock = JwksServer(issuer), [0.0]
    verifier = jwks_verifier(server, clock)
    await verifier.verify(issuer.token())
    for _ in range(3):
        with pytest.raises(UnauthorizedError, match="unknown signing key"):
            await verifier.verify(TokenIssuer(kid="ghost").token())
    assert server.calls == 1


async def test_jwks_unreachable_is_unavailable_not_unauthorized(issuer: TokenIssuer) -> None:
    server, clock = JwksServer(issuer), [0.0]
    server.down = True
    with pytest.raises(ServiceUnavailableError):
        await jwks_verifier(server, clock).verify(issuer.token())


async def test_jwks_malformed_document_is_unavailable(issuer: TokenIssuer) -> None:
    client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, content=b"[]"))
    )
    verifier = JwksTokenVerifier("https://x/jwks", EXPECTED, http_client=client)
    with pytest.raises(ServiceUnavailableError):
        await verifier.verify(issuer.token())


async def test_jwks_token_without_kid_is_unauthorized(issuer: TokenIssuer) -> None:
    claims = jwt.decode(issuer.token(), options={"verify_signature": False})
    token = jwt.encode(claims, issuer.key, algorithm="RS256")
    server, clock = JwksServer(issuer), [0.0]
    with pytest.raises(UnauthorizedError, match="kid"):
        await jwks_verifier(server, clock).verify(token)


# ── Authenticator: scopes and tenant ─────────────────────────────────────────


async def test_missing_or_malformed_header_is_unauthorized(issuer: TokenIssuer) -> None:
    auth = authenticator(issuer)
    for header in (None, "", "Basic abc", "Bearer "):
        with pytest.raises(UnauthorizedError):
            await auth.authenticate(header, None)


async def test_client_role_gets_default_scopes_and_its_own_tenant(issuer: TokenIssuer) -> None:
    principal = await authenticator(issuer).authenticate(
        f"Bearer {issuer.token(roles=('cliente',))}", "tenant-z"
    )
    assert principal == Principal(
        sub="user-1",
        tenant_id="tenant-a",
        scopes=frozenset({"runs:read", "runs:write"}),
        roles=frozenset({"cliente"}),
    )


async def test_mjv_admin_gets_every_scope_and_may_pick_the_customer(issuer: TokenIssuer) -> None:
    token = issuer.token(roles=("mjv-admin",), tenant_id="tenant-mjv")
    auth = authenticator(issuer)
    picked = await auth.authenticate(f"Bearer {token}", "tenant-z")
    own = await auth.authenticate(f"Bearer {token}", "  ")
    assert picked.tenant_id == "tenant-z"
    assert own.tenant_id == "tenant-mjv"
    assert "catalog:admin" in picked.scopes
    # Squad audience D-10: only the admin WITHOUT a picked customer is unscoped.
    assert not picked.unscoped
    assert own.unscoped


async def test_mjv_member_cannot_switch_tenant(issuer: TokenIssuer) -> None:
    token = issuer.token(roles=("mjv-member",), tenant_id="tenant-mjv")
    principal = await authenticator(issuer).authenticate(f"Bearer {token}", "tenant-z")
    assert principal.tenant_id == "tenant-mjv"
    alone = await authenticator(issuer).authenticate(f"Bearer {token}", None)
    assert not alone.unscoped  # not a cross-tenant role: always scoped (D-10)


async def test_explicit_scope_claim_wins_over_roles(issuer: TokenIssuer) -> None:
    token = issuer.token(roles=("mjv-admin",), scope="runs:read")
    principal = await authenticator(issuer).authenticate(f"Bearer {token}", None)
    assert principal.scopes == frozenset({"runs:read"})


async def test_token_without_roles_has_no_scopes(issuer: TokenIssuer) -> None:
    principal = await authenticator(issuer).authenticate(f"Bearer {issuer.token(roles=())}", None)
    assert principal.scopes == frozenset()


async def test_token_without_tenant_is_unauthorized(issuer: TokenIssuer) -> None:
    with pytest.raises(UnauthorizedError, match="tenant"):
        await authenticator(issuer).authenticate(f"Bearer {issuer.token(tenant_id=None)}", None)


async def test_name_claim_becomes_the_principal_name(issuer: TokenIssuer) -> None:
    auth = authenticator(issuer)
    named = await auth.authenticate(f"Bearer {issuer.token(name='  Ana Souza ')}", None)
    assert named.name == "Ana Souza"


async def test_missing_blank_or_non_string_name_is_none(issuer: TokenIssuer) -> None:
    auth = authenticator(issuer)
    for token in (issuer.token(), issuer.token(name="   "), issuer.token(name=42)):
        principal = await auth.authenticate(f"Bearer {token}", None)
        assert principal.name is None


async def test_local_authenticator_without_cross_tenant_role_ignores_headers() -> None:
    principal = Principal(sub="dev", tenant_id="t", scopes=frozenset({"runs:read"}))
    assert await LocalAuthenticator(principal).authenticate(None, "x") is principal


def _local_admin() -> Principal:
    return Principal(
        sub="dev",
        tenant_id="local-tenant",
        scopes=frozenset({"runs:read"}),
        roles=frozenset({"mjv-admin"}),
        unscoped=True,
    )


async def test_local_authenticator_without_customer_is_the_configured_principal() -> None:
    principal = _local_admin()
    auth = LocalAuthenticator(principal)
    for customer in (None, "", "   "):
        assert await auth.authenticate("Bearer whatever", customer) is principal


async def test_local_authenticator_scopes_the_admin_to_the_customer() -> None:
    principal = await LocalAuthenticator(_local_admin()).authenticate(None, " tenant-a ")
    assert principal.tenant_id == "tenant-a"
    assert principal.unscoped is False
    assert principal.sub == "dev"
    assert principal.roles == frozenset({"mjv-admin"})
