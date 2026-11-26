"""``/squad/clients/{tenant}/layer``: the contract of the web's ``use-client-layer``."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI

from app.modules.admin.application.use_cases.client_layer import ClientLayerService
from app.modules.admin.interfaces.http.compat.router import router as compat_router
from app.shared.application.auth import TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwtExpectations, PemTokenVerifier
from app.shared.interfaces.http.problems import install_problem_handlers
from tests.fakes.client_layer import InMemoryClientLayerRepository, ScriptedPageFetcher
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer

from .admin_http import POLICY

BASE = "/squad/clients/acme/layer"


@dataclass(frozen=True, slots=True)
class _Admin:
    client_layer: ClientLayerService


@dataclass
class LayerEnv:
    http: httpx.AsyncClient
    issuer: TokenIssuer
    repo: InMemoryClientLayerRepository
    fetcher: ScriptedPageFetcher

    def admin(self) -> dict[str, str]:
        return self.issuer.bearer(roles=("mjv-admin",))


@pytest.fixture
async def env(issuer: TokenIssuer) -> AsyncIterator[LayerEnv]:
    repo = InMemoryClientLayerRepository()
    fetcher = ScriptedPageFetcher()
    app = FastAPI()
    install_problem_handlers(app)
    app.state.authenticator = TokenAuthenticator(
        PemTokenVerifier(
            issuer.public_pem,
            JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",)),
        ),
        POLICY,
    )
    app.state.admin = _Admin(
        ClientLayerService(
            repository=repo, fetcher=fetcher, clock=FakeClock(), ids=SequentialIdGenerator()
        )
    )
    app.include_router(compat_router)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield LayerEnv(http=http, issuer=issuer, repo=repo, fetcher=fetcher)


async def test_empty_layer(env: LayerEnv) -> None:
    response = await env.http.get(BASE, headers=env.admin())
    assert response.status_code == 200
    assert response.json() == {"diretrizes": None, "documentos": []}


async def test_requires_mjv_admin(env: LayerEnv) -> None:
    assert (await env.http.get(BASE)).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.get(BASE, headers=member)).status_code == 403
    put = await env.http.put(f"{BASE}/diretrizes", json={"corpoMd": "x"}, headers=member)
    assert put.status_code == 403


async def test_guidelines_round_trip_in_camel_case(env: LayerEnv) -> None:
    saved = await env.http.put(
        f"{BASE}/diretrizes", json={"corpoMd": "Tom formal."}, headers=env.admin()
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["kind"] == "diretrizes"
    assert body["corpoMd"] == "Tom formal."
    assert body["origem"] == "texto"
    assert body["fonte"] is None
    assert body["atualizadoEm"].startswith("2026-10-05T12:00:00")

    layer = (await env.http.get(BASE, headers=env.admin())).json()
    assert layer["diretrizes"]["id"] == body["id"]

    cleared = await env.http.put(f"{BASE}/diretrizes", json={"corpoMd": ""}, headers=env.admin())
    assert cleared.status_code == 204
    assert (await env.http.get(BASE, headers=env.admin())).json()["diretrizes"] is None


async def test_guidelines_too_long_is_422_with_portuguese_detail(env: LayerEnv) -> None:
    response = await env.http.put(
        f"{BASE}/diretrizes", json={"corpoMd": "a" * 20_001}, headers=env.admin()
    )
    assert response.status_code == 422
    assert "limite de 20.000 caracteres" in response.json()["detail"]


async def test_squad_query_picks_another_layer(env: LayerEnv) -> None:
    await env.http.put(
        f"{BASE}/diretrizes?squad=comite", json={"corpoMd": "do squad"}, headers=env.admin()
    )
    assert (await env.http.get(BASE, headers=env.admin())).json()["diretrizes"] is None
    squad = (await env.http.get(f"{BASE}?squad=comite", headers=env.admin())).json()
    assert squad["diretrizes"]["corpoMd"] == "do squad"


async def test_document_lifecycle(env: LayerEnv) -> None:
    created = await env.http.post(
        f"{BASE}/docs",
        json={"nome": "Ata", "descricao": "reunião", "corpoMd": "texto", "origem": "arquivo",
              "arquivo": "ata.pdf"},
        headers=env.admin(),
    )  # fmt: skip
    assert created.status_code == 201, created.text
    doc = created.json()
    assert doc["kind"] == "documento"
    assert doc["origem"] == "arquivo"
    assert doc["fonte"] == {"localizador": "ata.pdf", "tipo": "arquivo", "capturado_em": None}

    edited = await env.http.put(
        f"{BASE}/docs/{doc['id']}", json={"nome": "Ata final"}, headers=env.admin()
    )
    assert edited.status_code == 200
    assert (edited.json()["nome"], edited.json()["corpoMd"]) == ("Ata final", "texto")

    layer = (await env.http.get(BASE, headers=env.admin())).json()
    assert [d["nome"] for d in layer["documentos"]] == ["Ata final"]

    deleted = await env.http.delete(f"{BASE}/docs/{doc['id']}", headers=env.admin())
    assert deleted.status_code == 204
    assert (
        await env.http.delete(f"{BASE}/docs/{doc['id']}", headers=env.admin())
    ).status_code == 404


async def test_document_of_another_tenant_is_404(env: LayerEnv) -> None:
    created = await env.http.post(
        f"{BASE}/docs", json={"nome": "A", "corpoMd": "x", "origem": "texto"}, headers=env.admin()
    )
    doc_id = created.json()["id"]
    other = "/squad/clients/globex/layer"
    for response in (
        await env.http.put(f"{other}/docs/{doc_id}", json={"nome": "B"}, headers=env.admin()),
        await env.http.post(f"{other}/docs/{doc_id}/refresh", headers=env.admin()),
        await env.http.delete(f"{other}/docs/{doc_id}", headers=env.admin()),
        await env.http.delete(f"{BASE}/docs/{doc_id}?squad=comite", headers=env.admin()),
        await env.http.delete(f"{BASE}/docs/nao-e-uuid", headers=env.admin()),
        await env.http.delete(f"{BASE}/docs/{uuid4()}", headers=env.admin()),
    ):
        assert response.status_code == 404, response.text


async def test_capture_and_refresh_link(env: LayerEnv) -> None:
    env.fetcher.add("https://acme.com/sobre", "Somos a Acme.", title="Sobre")

    created = await env.http.post(
        f"{BASE}/docs/link", json={"url": "https://acme.com/sobre"}, headers=env.admin()
    )

    assert created.status_code == 201, created.text
    doc = created.json()
    assert doc["origem"] == "link"
    assert doc["nome"] == "Sobre"
    assert doc["fonte"]["localizador"] == "https://acme.com/sobre"
    assert doc["fonte"]["tipo"] == "url"
    assert doc["fonte"]["capturado_em"].startswith("2026-10-05T12:00:00")

    env.fetcher.add("https://acme.com/sobre", "Somos a nova Acme.")
    refreshed = await env.http.post(f"{BASE}/docs/{doc['id']}/refresh", headers=env.admin())
    assert refreshed.status_code == 200
    assert refreshed.json()["corpoMd"] == "Somos a nova Acme."


async def test_capture_failure_is_422_with_readable_detail(env: LayerEnv) -> None:
    refused = await env.http.post(
        f"{BASE}/docs/link", json={"url": "ftp://acme.com/x"}, headers=env.admin()
    )
    assert refused.status_code == 422
    assert "http ou https" in refused.json()["detail"]

    unreachable = await env.http.post(
        f"{BASE}/docs/link", json={"url": "https://fora.com/"}, headers=env.admin()
    )
    assert unreachable.status_code == 422
    assert unreachable.json()["detail"] == "Não foi possível acessar a página."


async def test_refresh_of_a_typed_document_is_422(env: LayerEnv) -> None:
    created = await env.http.post(
        f"{BASE}/docs", json={"nome": "A", "corpoMd": "x", "origem": "texto"}, headers=env.admin()
    )
    response = await env.http.post(
        f"{BASE}/docs/{created.json()['id']}/refresh", headers=env.admin()
    )
    assert response.status_code == 422
