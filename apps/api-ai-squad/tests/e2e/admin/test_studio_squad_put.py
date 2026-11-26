"""``PUT /squad/studio/squads/{slug}`` end to end (spec ``api-ai-squad-v4-studio-squad-put``).

The Studio's squad save on the real app (``create_app`` + ``build_container``) over the
migrated ``ai_crew``: the draft-mode decision (AD-15) with real versions, the merge with the
current sheet (AD-16), references (422), the ``x-customer-id`` library and the gates.
"""

import copy
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api
from tests.integration.admin.sql_seed import Sql

V3 = "/squad/v1"
PANEL_PATH = "/squad/studio/squads"
WORKFLOWS = "/api/v1/admin/workflows"
# A published squad comes from the admin create: the Studio's ``POST /squad/v1/squads`` is
# born a draft since AD-21.
ADMIN_SQUADS = "/api/v1/admin/squads"
READOUT = "readouts/comite-ssp.html"
SLUG = "comite-ssp"

METHOD = {"slug": "swot-ssp", "name": "SWOT", "kind": "technique", "body": "Liste forças."}
AGENT = {
    "slug": "analista-ssp",
    "name": "Analista",
    "archetype": "expert",
    "persona": "Você é cético.",
    "uses_methods": True,
    "methods": [{"method_slug": "swot-ssp", "ordinal": 0}],
}
DOSSIER = {
    "slug": "mercado-ssp",
    "name": "Mercado",
    "slices": [{"filename": "credito.md", "slice": "Crédito", "ordinal": 0, "body": "Juros."}],
}
PANEL: dict[str, Any] = {
    "name": "Comitê",
    "recipe_slug": "comite-receita",
    "roles": [{"role_id": "analista", "archetype": "expert", "ordinal": 0}],
    "phases": [
        {
            "phase_id": "analise",
            "name": "Análise",
            "participants": ["analista"],
            "hitl": True,
            "ordinal": 0,
        }
    ],
    "members": [],
}
CAST = [{"role": "analista", "agent": "analista-ssp", "dossier": "mercado-ssp", "ordinal": 0}]


def panel(**changes: Any) -> dict[str, Any]:
    return {**copy.deepcopy(PANEL), **changes}


def v3_squad(**changes: Any) -> dict[str, Any]:
    """The same squad as the v3 CRUD creates it (v1 published)."""
    return {
        "slug": SLUG,
        "name": "Comitê",
        "recipe_origin": "comite-receita",
        "roles": [{"role_id": "analista", "archetype": "expert", "ordinal": 0}],
        "phases": [
            {
                "phase_id": "analise",
                "name": "Análise",
                "participants": ["analista"],
                "ordinal": 0,
                "task": "Mapear riscos",
                "budget": 3,
                "completion_criteria": "Riscos mapeados",
            }
        ],
        "members": [{"agent_slug": "analista-ssp", "role_id": "analista", "ordinal": 0}],
        **changes,
    }


def admin(api: Api, customer: str | None = None) -> dict[str, str]:
    headers = api.headers(roles=("mjv-admin",))
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


async def put(
    api: Api, body: dict[str, Any], slug: str = SLUG, customer: str | None = None
) -> dict[str, Any]:
    response = await api.client.put(f"{PANEL_PATH}/{slug}", json=body, headers=admin(api, customer))
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def create(api: Api, path: str, body: dict[str, Any]) -> None:
    response = await api.client.post(path, json=body, headers=admin(api))
    assert response.status_code == 201, response.text


async def read(api: Api, path: str, customer: str | None = None) -> dict[str, Any]:
    response = await api.client.get(path, headers=admin(api, customer))
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def versions(sql: Sql, slug: str = SLUG) -> list[tuple[int, str]]:
    """A squad's slug is global (``v4_0004``, D-8): no library to filter by."""
    rows = await sql.rows(
        "SELECT v.version, v.status FROM ai_crew.squad_version v"
        " JOIN ai_crew.squad i ON i.id = v.squad_id WHERE i.slug = :s ORDER BY v.version",
        s=slug,
    )
    return [(int(r[0]), str(r[1])) for r in rows]


@pytest.fixture
def sql(db: AsyncEngine) -> Sql:
    return Sql(db)


@pytest.fixture
async def library(api: Api) -> Api:
    await create(api, f"{V3}/methods", METHOD)
    await create(api, f"{V3}/agents", AGENT)
    await create(api, f"{V3}/dossiers", DOSSIER)
    return api


async def test_create_unchanged_and_rewrite_the_draft(library: Api, sql: Sql) -> None:
    """SSP-03: the Studio's "propor do motor" — first with ``members: []``, then the cast."""
    first = await put(library, PANEL)
    assert first == {"slug": SLUG, "version": 1, "status": "draft", "acao": "criar_identidade"}
    again = await put(library, PANEL)
    assert again == {"slug": SLUG, "version": 1, "status": "draft", "acao": "inalterado"}
    cast = await put(library, panel(members=CAST))
    assert cast == {"slug": SLUG, "version": 1, "status": "draft", "acao": "atualizar_rascunho"}
    assert await versions(sql) == [(1, "draft")]
    origin = await sql.scalar(
        "SELECT v.origin FROM ai_crew.squad_version v JOIN ai_crew.squad i ON i.id = v.squad_id"
        " WHERE i.slug = :s",
        s=SLUG,
    )
    assert origin == "panel"

    # With no published version, the sheet is the draft (SSP-02 translation, read back).
    sheet = await read(library, f"{V3}/squad/{SLUG}")
    assert (sheet["version"], sheet["status"]) == (1, "draft")
    assert sheet["recipe_origin"] == "comite-receita"
    assert sheet["orchestrator_title"] == "Facilitador"
    assert sheet["phases"][0]["hitl"] == "manual"
    assert sheet["members"] == [
        {
            "agent_slug": "analista-ssp",
            "role_id": "analista",
            "ordinal": 0,
            "dossier_slug": "mercado-ssp",
        }
    ]


async def test_published_squad_gets_a_draft_and_keeps_its_sheet(library: Api, sql: Sql) -> None:
    """SSP-03 over a squad created by ``POST /api/v1/admin/squads`` (v1 published): the save
    inserts v2 as a draft and never publishes. ``GET /squad/v1/squad/{slug}`` keeps showing
    the published v1 (the current version is the one the pointer designates) until v2 is
    published through the workflow route."""
    await create(library, ADMIN_SQUADS, v3_squad())
    saved = await put(library, panel(members=CAST, description="Rascunho do Estúdio"))
    assert saved == {"slug": SLUG, "version": 2, "status": "draft", "acao": "criar_rascunho"}
    assert await versions(sql) == [(1, "published"), (2, "draft")]

    sheet = await read(library, f"{V3}/squad/{SLUG}")
    assert (sheet["version"], sheet["status"], sheet["description"]) == (1, "published", None)
    listed = (await library.client.get(f"{V3}/squads", headers=admin(library))).json()
    # D-8: no library — the ``db`` fixture's "committee" is listed too
    mine = [(s["slug"], s["version"], s["status"]) for s in listed if s["slug"] == SLUG]
    assert mine == [(SLUG, 1, "published")]

    # The draft is the one compared from now on.
    again = await put(library, panel(members=CAST, description="Rascunho do Estúdio"))
    assert again == {"slug": SLUG, "version": 2, "status": "draft", "acao": "inalterado"}
    edited = await put(library, panel(members=CAST, description="Outra"))
    assert (edited["version"], edited["acao"]) == (2, "atualizar_rascunho")

    workflow = await read(library, f"{WORKFLOWS}/{SLUG}")
    assert workflow["active"]["version"] == 1
    assert sorted((v["version"], v["status"]) for v in workflow["versions"]) == [
        (1, "published"),
        (2, "draft"),
    ]
    published = await library.client.post(
        f"{WORKFLOWS}/{SLUG}/versions/2/publish", headers=admin(library)
    )
    assert published.status_code == 200, published.text
    sheet = await read(library, f"{V3}/squad/{SLUG}")
    assert (sheet["version"], sheet["status"], sheet["description"]) == (2, "published", "Outra")


async def test_merge_keeps_readout_and_phase_extras(library: Api, sql: Sql) -> None:
    """SSP-04: what the panel does not carry survives from the current version."""
    await sql.visual_artifact(READOUT, "readout")
    await create(library, ADMIN_SQUADS, v3_squad(readout_template=READOUT))
    saved = await put(library, panel(members=CAST))
    assert saved["acao"] == "criar_rascunho"
    published = await library.client.post(
        f"{WORKFLOWS}/{SLUG}/versions/2/publish", headers=admin(library)
    )
    assert published.status_code == 200, published.text
    sheet = await read(library, f"{V3}/squad/{SLUG}")
    assert sheet["version"] == 2
    assert sheet["readout_template"] == READOUT
    (phase,) = sheet["phases"]
    assert (phase["task"], phase["budget"], phase["completion_criteria"]) == (
        "Mapear riscos",
        3,
        "Riscos mapeados",
    )
    assert phase["hitl"] == "manual"  # the panel's field replaces
    assert sheet["members"][0]["dossier_slug"] == "mercado-ssp"


async def test_unknown_agent_or_dossier_is_422_and_nothing_written(library: Api, sql: Sql) -> None:
    body = panel(
        members=[{"role": "analista", "agent": "fantasma", "dossier": "sem-dossie", "ordinal": 0}]
    )
    response = await library.client.put(f"{PANEL_PATH}/{SLUG}", json=body, headers=admin(library))
    assert response.status_code == 422
    problem = response.json()
    assert problem["type"].endswith("invalid_reference")
    assert "fantasma" in problem["detail"] and "sem-dossie" in problem["detail"]
    assert await versions(sql) == []


async def test_invalid_bodies_are_422(library: Api, sql: Sql) -> None:
    for body in (panel(name="  "), panel(tenant_id="acme"), panel(content_hash="x")):
        response = await library.client.put(
            f"{PANEL_PATH}/{SLUG}", json=body, headers=admin(library)
        )
        assert response.status_code == 422, body
    assert await versions(sql) == []


async def test_customer_header_associates_the_new_squad(library: Api, sql: Sql) -> None:
    """AUD-12 / D-8 / D-9: a squad has no library — created with ``x-customer-id`` it is the
    one squad of the slug, associated with that customer, with shared references; any scope
    reads it."""
    saved = await put(library, panel(members=CAST), customer="acme")
    assert saved["acao"] == "criar_identidade"
    assert await versions(sql) == [(1, "draft")]
    assert await sql.rows(
        "SELECT t.tenant_id FROM ai_crew.squad_tenant t JOIN ai_crew.squad s"
        " ON s.id = t.squad_id WHERE s.slug = :s",
        s=SLUG,
    ) == [("acme",)]
    own = await read(library, f"/api/v1/admin/squads/{SLUG}", customer="acme")
    assert own["members"][0]["agent_slug"] == "analista-ssp"
    shared = await read(library, f"/api/v1/admin/squads/{SLUG}")
    assert shared["members"][0]["agent_slug"] == "analista-ssp"


async def test_requires_mjv_admin(library: Api, sql: Sql) -> None:
    anonymous = await library.client.put(f"{PANEL_PATH}/{SLUG}", json=PANEL)
    assert anonymous.status_code == 401
    member = library.headers(roles=("mjv-member",))
    refused = await library.client.put(f"{PANEL_PATH}/{SLUG}", json=PANEL, headers=member)
    assert refused.status_code == 403
    assert await versions(sql) == []


async def draft_cut(sql: Sql, version: int, slug: str = SLUG) -> list[tuple[str, int | None]]:
    """``(phase_id, inject_methods)`` stored for ``version`` (no row = no cut)."""
    rows = await sql.rows(
        "SELECT ps.phase_id, ps.inject_methods FROM ai_crew.orch_phase_settings ps"
        " JOIN ai_crew.squad_version v ON v.id = ps.squad_version_id"
        " JOIN ai_crew.squad i ON i.id = v.squad_id"
        " WHERE i.slug = :s AND v.version = :v ORDER BY ps.phase_id",
        s=slug,
        v=version,
    )
    return [(str(r[0]), r[1]) for r in rows]


def panel_with_cut(**cut: Any) -> dict[str, Any]:
    body = panel(members=CAST)
    body["phases"][0].update(cut)
    return body


async def test_the_panel_keeps_the_cut_when_omitted_and_clears_it_on_null(
    library: Api, sql: Sql
) -> None:
    """MET-10: ``inject_methods`` omitted keeps the current value; an explicit ``null`` goes
    back to "every method"; a number replaces it."""
    phases = [{**v3_squad()["phases"][0], "inject_methods": 2}]
    await create(library, ADMIN_SQUADS, v3_squad(phases=phases))

    kept = await put(library, panel(members=CAST))
    assert (kept["version"], kept["acao"]) == (2, "criar_rascunho")
    assert await draft_cut(sql, 2) == [("analise", 2)]

    cleared = await put(library, panel_with_cut(inject_methods=None))
    assert cleared["acao"] == "atualizar_rascunho"
    assert await draft_cut(sql, 2) == [("analise", None)]  # completion_criteria keeps the row

    one = await put(library, panel_with_cut(inject_methods=1))
    assert one["acao"] == "atualizar_rascunho"
    published = await library.client.post(
        f"{WORKFLOWS}/{SLUG}/versions/2/publish", headers=admin(library)
    )
    assert published.status_code == 200, published.text
    sheet = await read(library, f"{ADMIN_SQUADS}/{SLUG}")
    (phase,) = sheet["phases"]
    assert (phase["inject_methods"], phase["completion_criteria"]) == (1, "Riscos mapeados")

    negative = panel_with_cut(inject_methods=-1)
    refused = await library.client.put(
        f"{PANEL_PATH}/{SLUG}", json=negative, headers=admin(library)
    )
    assert refused.status_code == 422


async def test_a_new_panel_phase_with_only_the_cut_is_stored(library: Api, sql: Sql) -> None:
    """A phase born in the panel has no completion criteria: the cut alone writes its row."""
    saved = await put(library, panel_with_cut(inject_methods=0))
    assert saved["acao"] == "criar_identidade"
    assert await draft_cut(sql, 1) == [("analise", 0)]
    assert (
        await sql.scalar(
            "SELECT ps.completion_criteria FROM ai_crew.orch_phase_settings ps"
            " JOIN ai_crew.squad_version v ON v.id = ps.squad_version_id"
            " JOIN ai_crew.squad i ON i.id = v.squad_id WHERE i.slug = :s",
            s=SLUG,
        )
        is None
    )
