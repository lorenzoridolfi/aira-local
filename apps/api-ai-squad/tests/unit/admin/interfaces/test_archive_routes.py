"""The Studio's archive routes (PFS-04): ``GET …/archived`` and ``DELETE …/{slug}/purge``,
on the namespace the front uses (``/squad/v1``) and on the admin API (``/api/v1/admin``)."""

import pytest

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.scope import LibraryScope
from tests.unit.admin.application.use_cases.conftest import agent, method, squad

from .admin_http import BASE, Env

ARCHIVED_FIELDS = {
    "slug",
    "name",
    "description",
    "version",
    "status",
    "updated_at",
    "archived_at",
    "archived_by",
}


@pytest.mark.parametrize("path", ["squads", "agents", "methods", "dossiers"])
async def test_v1_archived_is_a_bare_list_of_the_archived_items(env: Env, path: str) -> None:
    env.store.seed(agent())
    env.store.seed(squad("ativo"))
    env.store.seed(squad("parado"), archived=True)
    env.store.seed(agent("velho"), archived=True)
    env.store.seed(method("swot"), archived=True)

    response = await env.http.get(f"/squad/v1/{path}/archived", headers=env.admin())

    assert response.status_code == 200
    body = response.json()
    assert isinstance(body, list)
    expected = {"squads": ["parado"], "agents": ["velho"], "methods": ["swot"], "dossiers": []}
    assert [item["slug"] for item in body] == expected[path]
    for item in body:
        assert set(item) == ARCHIVED_FIELDS
        assert item["archived_by"] == "seed"


async def test_v1_archive_restore_and_purge_of_a_squad(env: Env) -> None:
    env.store.seed(agent())
    identity = env.store.seed(squad())
    headers = env.admin()

    assert (
        await env.http.delete("/squad/v1/squads/comite/purge", headers=headers)
    ).status_code == 409
    assert (await env.http.delete("/squad/v1/squads/comite", headers=headers)).status_code == 204
    [item] = (await env.http.get("/squad/v1/squads/archived", headers=headers)).json()
    assert item["slug"] == "comite"

    response = await env.http.delete("/squad/v1/squads/comite/purge", headers=headers)

    assert response.status_code == 204
    assert not env.store.exists(identity)
    assert (await env.http.get("/squad/v1/squads/archived", headers=headers)).json() == []
    missing = await env.http.delete("/squad/v1/squads/comite/purge", headers=headers)
    assert missing.status_code == 404


async def test_v1_purge_of_a_pinned_agent_answers_referenciado_por(env: Env) -> None:
    env.store.seed(agent())
    env.store.seed(squad("velho"), archived=True)
    env.store.state.identities[
        env.store.identity(EntityKind.AGENT, "analista")
    ].archived_at = env.store.now()

    response = await env.http.delete("/squad/v1/agents/analista/purge", headers=env.admin())

    assert response.status_code == 409
    assert response.json()["referenciado_por"] == [
        {"entidade": "squad", "slug": "velho", "name": "Velho"}
    ]


async def test_v1_purge_exists_only_for_squads_and_agents(env: Env) -> None:
    env.store.seed(method(), archived=True)
    response = await env.http.delete("/squad/v1/methods/swot/purge", headers=env.admin())
    assert response.status_code in (404, 405)
    assert env.store.identity(EntityKind.METHOD, "swot") > 0


async def test_v1_archive_routes_require_mjv_admin(env: Env) -> None:
    env.store.seed(squad("parado", members=()), archived=True)
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.get("/squad/v1/squads/archived")).status_code == 401
    assert (await env.http.get("/squad/v1/squads/archived", headers=member)).status_code == 403
    purge = await env.http.delete("/squad/v1/squads/parado/purge", headers=member)
    assert purge.status_code == 403


async def test_admin_archived_and_purge(env: Env) -> None:
    env.store.seed(agent("velho"), archived=True)
    env.store.seed(agent("ativo"))
    headers = env.admin()

    listed = await env.http.get(f"{BASE}/agents/archived", headers=headers)
    assert listed.status_code == 200
    assert [i["slug"] for i in listed.json()["items"]] == ["velho"]

    active = await env.http.delete(f"{BASE}/agents/ativo/purge", headers=headers)
    assert active.status_code == 409
    assert active.json()["code"] == "not_archived"
    assert (await env.http.delete(f"{BASE}/agents/velho/purge", headers=headers)).status_code == 204
    assert (await env.http.get(f"{BASE}/agents/archived", headers=headers)).json() == {"items": []}
    assert (await env.http.delete(f"{BASE}/methods/x/purge", headers=headers)).status_code in (
        404,
        405,
    )


async def test_admin_archived_with_customer_header_is_the_customer_library(env: Env) -> None:
    env.store.seed(method("dele"), scope=LibraryScope.of_customer("acme"), archived=True)
    env.store.seed(method("nosso"), archived=True)
    own = await env.http.get(f"{BASE}/methods/archived", headers=env.admin("acme"))
    assert [i["slug"] for i in own.json()["items"]] == ["dele"]
