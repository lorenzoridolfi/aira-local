"""``require_mjv_admin`` on a bare FastAPI app: 401 → 403 → body, and the library scope."""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel

from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.interfaces.http.dependencies import MjvAdmin, library_scope
from app.shared.application.auth import AuthPolicy, TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwtExpectations, PemTokenVerifier
from app.shared.interfaces.http.problems import PROBLEM_JSON, install_problem_handlers
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer

# ``catalog:admin`` for everybody: the role, not the scope, is what opens the admin (AD-1).
POLICY = AuthPolicy(
    role_scopes={},
    default_role_scopes=frozenset({"runs:read", "runs:write", "catalog:admin"}),
)


class Body(BaseModel):
    name: str


@pytest.fixture(scope="module")
def issuer() -> TokenIssuer:
    return TokenIssuer()


@pytest.fixture
async def client(issuer: TokenIssuer) -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()
    install_problem_handlers(app)
    app.state.authenticator = TokenAuthenticator(
        PemTokenVerifier(
            issuer.public_pem,
            JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",)),
        ),
        POLICY,
    )

    @app.get("/admin/whoami")
    async def whoami(caller: MjvAdmin) -> dict[str, str | None]:
        return {"sub": caller.principal.sub, "library": caller.scope.tenant_id}

    @app.post("/admin/things")
    async def create(caller: MjvAdmin, body: Body) -> dict[str, str]:
        return {"name": body.name}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield http


async def test_without_token_is_401_problem(client: httpx.AsyncClient) -> None:
    response = await client.get("/admin/whoami")
    assert response.status_code == 401
    assert response.headers["content-type"].startswith(PROBLEM_JSON)


async def test_without_the_role_is_403_even_with_the_admin_scope(
    client: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    response = await client.get("/admin/whoami", headers=issuer.bearer(roles=("mjv-member",)))
    assert response.status_code == 403
    assert "mjv-admin" in response.json()["detail"]


async def test_mjv_admin_without_customer_acts_on_the_shared_library(
    client: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    response = await client.get("/admin/whoami", headers=issuer.bearer(roles=("mjv-admin",)))
    assert response.status_code == 200
    assert response.json() == {"sub": "user-1", "library": None}


async def test_customer_header_selects_that_customer_library(
    client: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    headers = {**issuer.bearer(roles=("mjv-admin",)), "x-customer-id": " acme "}
    response = await client.get("/admin/whoami", headers=headers)
    assert response.json()["library"] == "acme"


async def test_gates_run_before_the_body(client: httpx.AsyncClient, issuer: TokenIssuer) -> None:
    bad_body = {"unexpected": True}
    anonymous = await client.post("/admin/things", json=bad_body)
    member = await client.post(
        "/admin/things", json=bad_body, headers=issuer.bearer(roles=("cliente",))
    )
    admin = await client.post(
        "/admin/things", json=bad_body, headers=issuer.bearer(roles=("mjv-admin",))
    )
    assert [anonymous.status_code, member.status_code, admin.status_code] == [401, 403, 422]


def test_library_scope_from_header() -> None:
    assert library_scope(None) == LibraryScope.shared()
    assert library_scope("  ") == LibraryScope.shared()
    assert library_scope("acme") == LibraryScope.of_customer("acme")
