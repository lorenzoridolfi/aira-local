"""Composition of the request authenticator (T29)."""

from app.bootstrap.auth import build_authenticator
from app.shared.application.auth import LocalAuthenticator, TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwksTokenVerifier, PemTokenVerifier
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer
from tests.unit.bootstrap.test_container import settings


async def test_auth_disabled_uses_the_configured_local_principal() -> None:
    authenticator, close = build_authenticator(
        settings(local_auth_sub="dev", local_auth_tenant_id="t-local", local_auth_name="Dev")
    )
    assert isinstance(authenticator, LocalAuthenticator)
    principal = await authenticator.authenticate(None, None)
    assert (principal.sub, principal.tenant_id) == ("dev", "t-local")
    assert principal.scopes == frozenset({"runs:read", "runs:write", "catalog:admin"})
    assert principal.roles == frozenset({"mjv-admin"})
    assert principal.name == "Dev"
    assert principal.unscoped  # headers are ignored: the admin without a customer (D-10)
    await close()


async def test_public_key_wins_over_jwks() -> None:
    authenticator, close = build_authenticator(
        settings(
            env="dev",
            auth_enabled=True,
            jwt_issuer=ISSUER,
            jwt_audience=AUDIENCE,
            jwt_public_key=TokenIssuer().public_pem,
            jwks_url="https://auth.test.local/jwks",
        )
    )
    assert isinstance(authenticator, TokenAuthenticator)
    assert isinstance(authenticator._verifier, PemTokenVerifier)
    await close()


async def test_jwks_verifier_is_closed_with_the_app() -> None:
    authenticator, close = build_authenticator(
        settings(
            env="dev",
            auth_enabled=True,
            jwt_issuer=ISSUER,
            jwt_audience=AUDIENCE,
            jwks_url="https://auth.test.local/jwks",
        )
    )
    assert isinstance(authenticator, TokenAuthenticator)
    verifier = authenticator._verifier
    assert isinstance(verifier, JwksTokenVerifier)
    await close()
    assert verifier._client.is_closed
