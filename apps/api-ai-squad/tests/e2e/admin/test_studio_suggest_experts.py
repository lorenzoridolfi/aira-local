"""``POST /squad/studio/squads/{slug}/suggest-experts`` end to end (spec
``api-ai-squad-v4-studio-suggest-experts``, AD-22).

The Studio's flow on the real app (``create_app`` + ``build_container``, ``LLM_PROVIDER=fake``)
over the migrated ``ai_crew``: save the panel with ``members: []``, ask for the cast, save the
cast. The deterministic fake seats the n-th library agent in the n-th role and declares the
rest gaps; what matters here is the wiring — the request the model gets, the library check,
the Studio contract and the errors.
"""

from typing import Any

from tests.e2e.conftest import Api

V3 = "/squad/v1"
PANEL_PATH = "/squad/studio/squads"
SLUG = "comite-sse"

PANEL: dict[str, Any] = {
    "name": "Comitê",
    "recipe_slug": "comite-receita",
    "objective_decision": "Abrir loja em Recife?",
    "roles": [
        {"role_id": "analista", "archetype": "expert", "ordinal": 0},
        {"role_id": "juiz", "archetype": "evaluator", "hint": "Julga o risco", "ordinal": 1},
    ],
    "phases": [],
    "members": [],
}


def admin(api: Api, customer: str | None = None) -> dict[str, str]:
    headers = api.headers(roles=("mjv-admin",))
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


async def post(api: Api, path: str, body: dict[str, Any] | None = None, **kw: Any) -> Any:
    return await api.client.post(path, json=body, headers=admin(api, **kw))


async def test_save_suggest_and_save_the_cast(api: Api) -> None:
    created = await post(
        api, f"{V3}/agents", {"slug": "analista-sse", "name": "Analista", "archetype": "expert"}
    )
    assert created.status_code == 201, created.text
    saved = await api.client.put(f"{PANEL_PATH}/{SLUG}", json=PANEL, headers=admin(api))
    assert saved.status_code == 200, saved.text

    response = await post(api, f"{PANEL_PATH}/{SLUG}/suggest-experts")

    assert response.status_code == 200, response.text
    assert response.json() == {
        "suggestions": [
            {
                "ordinal": 0,
                "roleId": "analista",
                "slug": "analista-sse",
                "name": "Analista",
                "motivo": "Escolha simulada (LLM_PROVIDER=fake).",
            }
        ],
        "gaps": [
            {
                "ordinal": 1,
                "roleId": "juiz",
                "nome": "Assento 1",
                "descricao": "Lacuna simulada (LLM_PROVIDER=fake).",
                "motivo": "Escolha simulada (LLM_PROVIDER=fake).",
            }
        ],
    }
    # The suggestion can be saved as it came (same library rules as the resolver).
    members = [{"role": "analista", "agent": "analista-sse", "ordinal": 0}]
    cast = await api.client.put(
        f"{PANEL_PATH}/{SLUG}", json={**PANEL, "members": members}, headers=admin(api)
    )
    assert cast.json()["acao"] == "atualizar_rascunho"


async def test_errors(api: Api) -> None:
    path = f"{PANEL_PATH}/{SLUG}/suggest-experts"
    assert (await api.client.post(path)).status_code == 401
    member = api.headers(roles=("mjv-member",))
    assert (await api.client.post(path, headers=member)).status_code == 403
    assert (await post(api, path)).status_code == 404

    no_seats = await api.client.put(
        f"{PANEL_PATH}/{SLUG}", json={**PANEL, "roles": []}, headers=admin(api)
    )
    assert no_seats.status_code == 200, no_seats.text
    unprocessable = await post(api, path)
    assert unprocessable.status_code == 422
    assert "assento vago" in unprocessable.json()["detail"]

    await api.client.put(f"{PANEL_PATH}/{SLUG}", json=PANEL, headers=admin(api))
    empty = await post(api, path)  # no agent in the library yet
    assert empty.status_code == 502
    assert empty.json()["detail"] == "não há agentes disponíveis no acervo"


async def test_a_customer_squad_is_cast_from_the_shared_agents(api: Api) -> None:
    """Squad audience D-8/D-9: a squad created with a customer has no library of its own — it
    is cast from the shared agents, and any scope reaches it."""
    await post(api, f"{V3}/agents", {"slug": "comum-sse", "name": "Comum", "archetype": "expert"})
    saved = await api.client.put(
        f"{PANEL_PATH}/{SLUG}", json=PANEL, headers=admin(api, "cliente-x")
    )
    assert saved.status_code == 200, saved.text

    response = await post(api, f"{PANEL_PATH}/{SLUG}/suggest-experts", customer="cliente-x")

    assert response.status_code == 200, response.text
    assert [s["slug"] for s in response.json()["suggestions"]] == ["comum-sse"]
    # No library: without the header it is the same squad.
    assert (await post(api, f"{PANEL_PATH}/{SLUG}/suggest-experts")).status_code == 200
