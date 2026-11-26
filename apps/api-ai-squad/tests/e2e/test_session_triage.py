"""``/squad/v1/session/triage`` end to end.

- ``GET`` (spec ``api-ai-squad-v4-triage-script``, TRI-01): the exact legacy body of
  ``/squad/catalog/triage-script``;
- ``POST /squad/v1/session/suggestions`` (spec ``api-ai-squad-v4-triage-suggest``,
  TSG-01..08): the legacy contract of ``/squad/triage/suggest`` over the migrated ``ai_crew``
  with ``LLM_PROVIDER=fake`` (the deterministic fake picks the first ``limit`` squads of the
  listed catalog).

The real app in both: auth (401/403), the old paths not served and the routes out of the
OpenAPI document.
"""

import pytest

from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.catalog.conftest import Seeder, engine, seeder  # noqa: F401

PATH = "/squad/v1/session/triage"
SUGGEST_PATH = "/squad/v1/session/suggestions"
TENANT = "t-1"
FAKE_RATIONALE = "Escolha simulada (LLM_PROVIDER=fake)."

LEGACY_BODY = {
    "analysis": [
        'Interpretando o desafio: "{prompt}"',
        "Identificando disciplinas e contexto envolvidos…",
        "Mapeando o desafio para o catálogo de especialidades…",
    ],
    "match": [
        "Avaliando os squads do catálogo…",
        "Cruzando especialidades com o desafio…",
        "Squad selecionado: {squad}.",
    ],
    "finalize": [
        "Registrando o briefing da tarefa…",
        "Distribuindo o briefing para os experts ativos…",
        "Organizando a fila de entregáveis…",
        "Abrindo o canvas de acompanhamento…",
    ],
    "checkpoint": 'Pelo que entendi, o desafio é: "{prompt}". '
    "Posso seguir com essa leitura para selecionar o squad?",
}


@pytest.fixture
async def api(start_api: ApiFactory, migrated_database: str, issuer: TokenIssuer) -> Api:
    return await start_api(api_settings(migrated_database, issuer, redis=None, app_mode="api"))


async def test_is_the_legacy_body(api: Api) -> None:
    response = await api.client.get(PATH, headers=api.headers(roles=("cliente",), tenant_id="t-1"))
    assert response.status_code == 200, response.text
    assert response.json() == LEGACY_BODY


async def test_without_token_is_401(api: Api) -> None:
    assert (await api.client.get(PATH)).status_code == 401


async def test_without_runs_read_is_403(api: Api) -> None:
    headers = api.headers(roles=("cliente",), tenant_id="t-1", scope="runs:write")
    assert (await api.client.get(PATH, headers=headers)).status_code == 403


@pytest.mark.parametrize(
    "path", ["/squad/catalog/triage-script", "/squad/v1/catalog/triage-script"]
)
async def test_old_paths_are_not_served(api: Api, path: str) -> None:
    headers = api.headers(roles=("cliente",), tenant_id="t-1")
    assert (await api.client.get(path, headers=headers)).status_code == 404


async def test_route_is_out_of_the_openapi_document(api: Api) -> None:
    assert PATH not in api.app.openapi()["paths"]


# ── POST /squad/v1/session/suggestions ──────────────────────────────────────


def client(api: Api, **token: object) -> dict[str, str]:
    return api.headers(roles=("cliente",), tenant_id=TENANT, **token)


async def _published(db: Seeder, slug: str, name: str, *, tenant: str | None = None) -> None:
    squad_id = await db.squad(slug, tenant=tenant)
    version_id = await db.squad_version(squad_id, name=name, description=f"Missão de {name}")
    await db.point("squad", squad_id, version_id)


async def test_suggest_is_the_legacy_contract_over_the_published_squads(
    api: Api,
    seeder: Seeder,  # noqa: F811
) -> None:
    await _published(seeder, "churn", "Churn", tenant=TENANT)
    await _published(seeder, "filas", "Filas", tenant=TENANT)
    await _published(seeder, "vendas", "Vendas", tenant="outro-tenant")

    response = await api.client.post(
        SUGGEST_PATH, json={"challenge": "Clientes cancelando", "limit": 1}, headers=client(api)
    )

    assert response.status_code == 200, response.text
    assert response.json() == {
        "suggestions": [
            {
                "squadId": "churn",
                "engineSlug": "churn",
                "name": "Churn",
                "rationale": FAKE_RATIONALE,
            }
        ]
    }


async def test_suggest_defaults_to_three_and_only_sees_the_tenants_own_squads(
    api: Api,
    seeder: Seeder,  # noqa: F811
) -> None:
    # TST-01: the shared library ("0-compartilhado" sorts first) is never suggested
    await _published(seeder, "0-compartilhado", "Compartilhado")
    for slug in ("a", "b", "c", "d"):
        await _published(seeder, slug, slug.upper(), tenant=TENANT)
    await _published(seeder, "e", "E", tenant="outro-tenant")

    response = await api.client.post(
        SUGGEST_PATH, json={"challenge": "desafio"}, headers=client(api)
    )

    assert response.status_code == 200, response.text
    assert [s["squadId"] for s in response.json()["suggestions"]] == ["a", "b", "c"]


async def test_suggest_auth(api: Api) -> None:
    body = {"challenge": "desafio"}
    assert (await api.client.post(SUGGEST_PATH, json=body)).status_code == 401
    reader = client(api, scope="runs:read")
    assert (await api.client.post(SUGGEST_PATH, json=body, headers=reader)).status_code == 403


@pytest.mark.parametrize(
    "body",
    [{"challenge": "   "}, {"challenge": "x", "limit": 0}, {"challenge": "x", "limit": 6}, {}],
)
async def test_suggest_invalid_body_is_422(api: Api, body: dict[str, object]) -> None:
    response = await api.client.post(SUGGEST_PATH, json=body, headers=client(api))
    assert response.status_code == 422, response.text


async def test_suggest_without_a_squad_of_the_tenant_is_an_empty_200(
    api: Api,
    seeder: Seeder,  # noqa: F811
) -> None:
    # TST-02: shared and other tenants' squads exist, none of the tenant → nothing to suggest
    await _published(seeder, "compartilhado", "Compartilhado")
    await _published(seeder, "vendas", "Vendas", tenant="outro-tenant")

    response = await api.client.post(
        SUGGEST_PATH, json={"challenge": "desafio"}, headers=client(api)
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"suggestions": []}


async def test_suggest_for_mjv_admin_is_the_selected_customers_squads(
    api: Api,
    seeder: Seeder,  # noqa: F811
) -> None:
    # TST-03: x-customer-id picks the tenant, not the admin's own one
    await _published(seeder, "do-admin", "Do admin", tenant="tenant-mjv")
    await _published(seeder, "do-cliente", "Do cliente", tenant=TENANT)
    headers = api.headers(roles=("mjv-admin",), tenant_id="tenant-mjv") | {"x-customer-id": TENANT}

    response = await api.client.post(SUGGEST_PATH, json={"challenge": "desafio"}, headers=headers)

    assert response.status_code == 200, response.text
    assert [s["squadId"] for s in response.json()["suggestions"]] == ["do-cliente"]


@pytest.mark.parametrize(
    "path",
    ["/squad/triage/suggest", "/squad/v1/triage/suggest", "/squad/v1/session/triage/suggest"],
)
async def test_suggest_old_paths_are_not_served(api: Api, path: str) -> None:
    response = await api.client.post(path, json={"challenge": "x"}, headers=client(api))
    assert response.status_code == 404


async def test_suggest_route_is_out_of_the_openapi_document(api: Api) -> None:
    assert SUGGEST_PATH not in api.app.openapi()["paths"]
