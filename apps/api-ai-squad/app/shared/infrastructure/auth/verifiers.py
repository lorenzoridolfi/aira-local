"""JWT verification adapters (TD-1): a static RS256 public key or a JWKS endpoint.

The api-auth issuer signs with a static key and publishes no JWKS today (the gateway uses
``AUTH_JWT_PUBLIC_KEY``), so :class:`PemTokenVerifier` is the one in use; the JWKS adapter
exists for the issuer the source spec expects.

A JWKS endpoint that cannot be reached is a :class:`ServiceUnavailableError` (503), never
an :class:`UnauthorizedError`: answering 401 would tell clients to drop a valid session
because *our* dependency is down.
"""

import asyncio
import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
import jwt
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.serialization import load_pem_public_key

from app.shared.application.auth import Claims
from app.shared.domain.errors import ServiceUnavailableError, UnauthorizedError

logger = logging.getLogger(__name__)

REQUIRED_CLAIMS = ("exp", "iat", "sub")
LEEWAY_SECONDS = 30


@dataclass(frozen=True, slots=True)
class JwtExpectations:
    issuer: str
    audience: str
    algorithms: tuple[str, ...]


def _decode(token: str, key: Any, expected: JwtExpectations) -> Claims:
    try:
        claims: dict[str, Any] = jwt.decode(
            token,
            key,
            algorithms=list(expected.algorithms),
            audience=expected.audience,
            issuer=expected.issuer,
            leeway=LEEWAY_SECONDS,
            options={"require": list(REQUIRED_CLAIMS)},
        )
    except jwt.ExpiredSignatureError:
        raise UnauthorizedError("token expired") from None
    except jwt.PyJWTError as exc:
        # The library message names the failed check (signature, audience...), never the token.
        raise UnauthorizedError(f"invalid token: {type(exc).__name__}") from None
    return claims


class PemTokenVerifier:
    def __init__(self, public_key_pem: str, expected: JwtExpectations) -> None:
        # Env vars and secrets often carry the PEM with literal "\n".
        pem = public_key_pem.replace("\\n", "\n").encode()
        try:
            self._key = load_pem_public_key(pem)
        except (ValueError, TypeError, UnsupportedAlgorithm) as exc:
            raise ValueError("JWT_PUBLIC_KEY is not a valid PEM public key") from exc
        self._expected = expected

    async def verify(self, token: str) -> Claims:
        return _decode(token, self._key, self._expected)


class JwksTokenVerifier:
    """Keys cached by ``kid`` for ``cache_ttl_seconds``; an unknown ``kid`` forces a refresh,
    at most once every ``min_refresh_seconds`` (key rotation without hammering the issuer)."""

    def __init__(
        self,
        jwks_url: str,
        expected: JwtExpectations,
        *,
        http_client: httpx.AsyncClient | None = None,
        timeout_seconds: float = 3.0,
        cache_ttl_seconds: float = 600.0,
        min_refresh_seconds: float = 30.0,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._url = jwks_url
        self._expected = expected
        self._owns_client = http_client is None
        self._client = http_client or httpx.AsyncClient(timeout=timeout_seconds)
        self._ttl = cache_ttl_seconds
        self._min_refresh = min_refresh_seconds
        self._monotonic = monotonic
        self._keys: dict[str, Any] = {}
        self._fetched_at: float | None = None
        self._lock = asyncio.Lock()

    async def verify(self, token: str) -> Claims:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError:
            raise UnauthorizedError("invalid token: malformed header") from None
        kid = header.get("kid")
        if not isinstance(kid, str) or not kid:
            raise UnauthorizedError("invalid token: missing kid")
        return _decode(token, await self._key(kid), self._expected)

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def _key(self, kid: str) -> Any:
        async with self._lock:
            now = self._monotonic()
            stale = self._fetched_at is None or now - self._fetched_at >= self._ttl
            unknown_and_refreshable = kid not in self._keys and (
                self._fetched_at is None or now - self._fetched_at >= self._min_refresh
            )
            if stale or unknown_and_refreshable:
                self._keys = await self._fetch()
                self._fetched_at = now
        key = self._keys.get(kid)
        if key is None:
            raise UnauthorizedError("invalid token: unknown signing key")
        return key

    async def _fetch(self) -> dict[str, Any]:
        try:
            response = await self._client.get(self._url)
            response.raise_for_status()
            document = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("jwks_unavailable", extra={"error": type(exc).__name__})
            raise ServiceUnavailableError("signing keys are unavailable") from None
        keys = document.get("keys") if isinstance(document, dict) else None
        if not isinstance(keys, list):
            logger.warning("jwks_malformed")
            raise ServiceUnavailableError("signing keys are unavailable")
        return _parse_keys(keys)


def _parse_keys(keys: Sequence[object]) -> dict[str, Any]:
    parsed: dict[str, Any] = {}
    for entry in keys:
        if not isinstance(entry, dict) or not isinstance(entry.get("kid"), str):
            continue
        try:
            parsed[entry["kid"]] = jwt.PyJWK(entry).key
        except jwt.PyJWTError:
            logger.warning("jwks_key_skipped", extra={"kid": entry["kid"]})
    return parsed
