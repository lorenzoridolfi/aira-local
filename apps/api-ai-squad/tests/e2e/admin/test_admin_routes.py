"""A12 end to end: the admin routes on the real app (``create_app`` + ``build_container``)
over the migrated ``ai_crew``, Redis, the fake LLM and fake search.

Covers the CRUD of the four entities, the gate order, the customer library, the 409 "in
use", the workflow lifecycle and the dossier slices reaching the RAG. Full v3 parity and the
flow up to ``COMPLETED`` are A14.
"""

import asyncio
from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api
from tests.integration.admin.sql_seed import Sql

ADMIN = "/api/v1/admin"
RAG = "/api/v1/dossiers"
SCHEMA = {
    "type": "object",
    "properties": {"forcas": {"type": "array", "items": {"type": "string"}}},
    "required": ["forcas"],
    "additionalProperties": False,
}
METHOD = {
    "slug": "swot-adm",
    "name": "SWOT",
    "kind": "technique",
    "body": "Liste forças.",
    "output_schema": SCHEMA,
}
AGENT = {
    "slug": "analista-adm",
    "name": "Analista",
    "archetype": "expert",
    "persona": "Você é cético.",
    "group": "Risco",
    "uses_methods": True,
    "methods": [{"method_slug": "swot-adm", "ordinal": 0}],
}
DOSSIER = {
    "slug": "mercado-adm",
    "name": "Mercado",
    "slices": [
        {
            "filename": "credito.md",
            "slice": "Crédito",
            "ordinal": 0,
            "body": "# Crédito rural\n\nTaxa de juros do custeio agrícola.",
        }
    ],
}


def squad(slug: str = "comite-adm") -> dict[str, Any]:
    return {
        "slug": slug,
        "name": "Comitê",
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "phases": [
            {
                "phase_id": "analise",
                "name": "Análise",
                "ordinal": 0,
                "participants": ["analista"],
                "task": "Analisar a proposta",
                "budget": 1,
                "completion_criteria": "Riscos mapeados",
            }
        ],
        "members": [
            {
                "agent_slug": "analista-adm",
                "role_id": "analista",
                "ordinal": 0,
                "dossier_slug": "mercado-adm",
            }
        ],
    }


def admin(api: Api, customer: str | None = None) -> dict[str, str]:
    headers = api.headers(roles=("mjv-admin",))
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


async def post(api: Api, path: str, body: dict[str, Any], **kw: Any) -> dict[str, Any]:
    response = await api.client.post(f"{ADMIN}/{path}", json=body, headers=admin(api, **kw))
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def get(api: Api, path: str, **kw: Any) -> dict[str, Any]:
    response = await api.client.get(f"{ADMIN}/{path}", headers=admin(api, **kw))
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def seed_library(api: Api) -> None:
    await post(api, "methods", METHOD)
    await post(api, "agents", AGENT)
    await post(api, "dossiers", DOSSIER)
    await post(api, "squads", squad())


def editable(sheet: dict[str, Any], *extra: str) -> dict[str, Any]:
    meta = {"version", "status", "updated_at", "published_at", *extra}
    return {k: v for k, v in sheet.items() if k not in meta}


async def test_crud_of_the_four_entities(api: Api) -> None:
    await seed_library(api)
    agent = await get(api, "agents/analista-adm")
    # ``group``/``avatar_url``/``traits`` only persist where ``expert_version`` has those
    # columns (MAP-5); the dump of the replica does not, so they come back empty here.
    assert "group" in agent and "model" not in agent
    assert agent["methods"][0]["method_slug"] == "swot-adm"
    method = await get(api, "methods/swot-adm")
    assert method["output_schema"] == SCHEMA
    team = await get(api, "squads/comite-adm")
    assert team["phases"][0]["completion_criteria"] == "Riscos mapeados"
    assert team["members"][0]["dossier_slug"] == "mercado-adm"

    unchanged = await api.client.put(
        f"{ADMIN}/agents/analista-adm", json=editable(agent), headers=admin(api)
    )
    assert unchanged.json()["action"] == "unchanged"
    changed = await api.client.put(
        f"{ADMIN}/agents/analista-adm",
        json={**editable(agent), "persona": "Você é muito cético."},
        headers=admin(api),
    )
    assert changed.json() == {
        "slug": "analista-adm",
        "version": 2,
        "status": "published",
        "action": "new_version",
    }

    listed = await get(api, "squads")
    # D-8: a squad has no library — the ``db`` fixture's "committee" (tenant-a's audience) is
    # listed too
    assert [(i["slug"], i["members_count"]) for i in listed["items"]] == [
        ("comite-adm", 1),
        ("committee", 2),
    ]
    agents = await get(api, "agents?limit=1")
    assert len(agents["items"]) == 1 and "persona" not in agents["items"][0]


async def test_in_use_archive_is_409_and_archive_restore_work(api: Api) -> None:
    await seed_library(api)
    refused = await api.client.delete(f"{ADMIN}/agents/analista-adm", headers=admin(api))
    assert refused.status_code == 409
    assert refused.json()["referenced_by"] == [
        {"entity": "squad", "slug": "comite-adm", "name": "Comitê"}
    ]
    assert (
        await api.client.delete(f"{ADMIN}/squads/comite-adm", headers=admin(api))
    ).status_code == 204
    assert (
        await api.client.get(f"{ADMIN}/squads/comite-adm", headers=admin(api))
    ).status_code == 404
    restored = await api.client.post(f"{ADMIN}/squads/comite-adm/restore", headers=admin(api))
    assert restored.status_code == 200 and restored.json()["slug"] == "comite-adm"


async def test_gate_order_on_the_real_app(api: Api) -> None:
    invalid = {"slug": "x", "model": "gpt"}
    assert (await api.client.post(f"{ADMIN}/agents", json=invalid)).status_code == 401
    member = await api.client.post(
        f"{ADMIN}/agents", json=invalid, headers=api.headers(roles=("mjv-member",))
    )
    assert member.status_code == 403
    assert (
        await api.client.post(f"{ADMIN}/agents", json=invalid, headers=admin(api))
    ).status_code == 422
    reader = await api.client.get(f"{ADMIN}/agents", headers=api.headers())
    assert reader.status_code == 403


async def test_customer_library_is_separate_from_the_shared_one(api: Api) -> None:
    await post(api, "methods", METHOD, customer="acme")
    assert (await get(api, "methods"))["items"] == []
    assert [i["slug"] for i in (await get(api, "methods", customer="acme"))["items"]] == [
        "swot-adm"
    ]
    # The customer may reference a shared item: the shared method is visible from acme.
    await post(api, "methods", {**METHOD, "slug": "rubrica-adm"})
    await post(
        api,
        "agents",
        {**AGENT, "methods": [{"method_slug": "rubrica-adm", "ordinal": 0}]},
        customer="acme",
    )


async def test_missing_references_are_one_422(api: Api) -> None:
    response = await api.client.post(f"{ADMIN}/squads", json=squad(), headers=admin(api))
    assert response.status_code == 422
    problem = response.json()
    assert problem["code"] == "invalid_reference"
    assert len(problem["problems"]) == 2  # the agent and the member's dossier


async def test_workflow_lifecycle_and_executable_view(api: Api, db: AsyncEngine) -> None:
    await seed_library(api)
    details = await get(api, "workflows/comite-adm")
    assert details["active"]["version"] == 1
    version = await get(api, "workflows/comite-adm/versions/1")
    step = version["executable"]["steps"][0]
    assert (step["key"], step["goal"], step["max_delegations"]) == (
        "analise",
        "Analisar a proposta",
        1,
    )
    assert step["completion_criteria"] == "Riscos mapeados"
    assert step["methods"] == [
        {
            "participant_key": "analista-adm",
            "method_key": "swot-adm",
            "method_name": "SWOT",
            "output_schema": SCHEMA,
        }
    ]

    # A draft left by the ingestor: the PUT rewrites it in place, publish promotes it.
    sql = Sql(db)
    identity = await sql.identity("squad", "rascunho-adm")
    await sql.version("squad", identity, published=False, name="Rascunho", origin="squads")
    saved = await api.client.put(
        f"{ADMIN}/squads/rascunho-adm", json=squad("rascunho-adm"), headers=admin(api)
    )
    assert saved.json() == {
        "slug": "rascunho-adm",
        "version": 1,
        "status": "draft",
        "action": "draft_saved",
    }
    assert (await get(api, "workflows/rascunho-adm"))["active"] is None
    published = await api.client.post(
        f"{ADMIN}/workflows/rascunho-adm/versions/1/publish", headers=admin(api)
    )
    assert published.status_code == 200
    assert (published.json()["status"], published.json()["is_active"]) == ("published", True)
    again = await api.client.post(
        f"{ADMIN}/workflows/rascunho-adm/versions/1/publish", headers=admin(api)
    )
    assert again.status_code == 409

    # Unpublish: no active version, v1 stays published (INV-10) and v2 is its draft copy.
    unpublished = await api.client.post(
        f"{ADMIN}/workflows/rascunho-adm/unpublish", headers=admin(api)
    )
    assert unpublished.status_code == 200, unpublished.text
    out = unpublished.json()
    assert (out["version"], out["status"], out["is_active"]) == (2, "draft", False)
    details = await get(api, "workflows/rascunho-adm")
    assert details["active"] is None
    assert [(v["version"], v["status"]) for v in details["versions"]] == [
        (1, "published"),
        (2, "draft"),
    ]
    republished = await api.client.post(
        f"{ADMIN}/workflows/rascunho-adm/versions/2/publish", headers=admin(api)
    )
    assert republished.status_code == 200


async def test_dossier_slices_are_ingested_and_searchable(api: Api) -> None:
    await post(api, "dossiers", DOSSIER)
    sheet = await wait_ingested(api, "mercado-adm")
    assert sheet["ingestion_status"] == "READY"
    hits = await api.client.post(
        f"{RAG}/{sheet['id']}/search", json={"query": "custeio agrícola"}, headers=api.headers()
    )
    assert hits.status_code == 200, hits.text
    assert {hit["dossier_id"] for hit in hits.json()} == {sheet["id"]}
    # A changed slice is ingested again as a new document of the same dossier.
    body = editable(sheet, "id", "ingestion_status")
    body["slices"][0]["body"] = "# Crédito rural\n\nPrazos de até 12 meses."
    updated = await api.client.put(f"{ADMIN}/dossiers/mercado-adm", json=body, headers=admin(api))
    assert updated.status_code == 200
    await wait_ingested(api, "mercado-adm")
    documents = (await api.client.get(f"{RAG}/{sheet['id']}", headers=api.headers())).json()
    assert [d["title"] for d in documents["documents"]] == ["credito.md", "credito.md"]


async def wait_ingested(api: Api, slug: str) -> dict[str, Any]:
    async with asyncio.timeout(30):
        while True:
            sheet = await get(api, f"dossiers/{slug}")
            if sheet["ingestion_status"] == "READY":
                return sheet
            await asyncio.sleep(0.1)


async def phase_cuts(db: AsyncEngine, slug: str) -> list[tuple[int, str, str | None, int | None]]:
    """``(version, phase_id, completion_criteria, inject_methods)`` of the stored settings."""
    rows = await Sql(db).rows(
        "SELECT v.version, ps.phase_id, ps.completion_criteria, ps.inject_methods"
        " FROM ai_crew.orch_phase_settings ps"
        " JOIN ai_crew.squad_version v ON v.id = ps.squad_version_id"
        " JOIN ai_crew.squad i ON i.id = v.squad_id WHERE i.slug = :s"
        " ORDER BY v.version, ps.phase_id",
        s=slug,
    )
    return [(int(r[0]), str(r[1]), r[2], r[3]) for r in rows]


async def test_inject_methods_round_trips_through_the_squad_sheet(
    api: Api, db: AsyncEngine
) -> None:
    """MET-08/09: the authored cut is stored per phase, also on a phase with no completion
    criteria, read back on the sheet and cleared by ``null``."""
    await post(api, "methods", METHOD)
    await post(api, "agents", AGENT)
    await post(api, "dossiers", DOSSIER)
    body = squad()
    body["phases"][0]["inject_methods"] = 1
    body["phases"].append(
        {
            "phase_id": "revisao",
            "name": "Revisão",
            "ordinal": 1,
            "participants": ["analista"],
            "inject_methods": 0,
        }
    )
    await post(api, "squads", body)

    sheet = await get(api, "squads/comite-adm")
    assert [(p["phase_id"], p["inject_methods"]) for p in sheet["phases"]] == [
        ("analise", 1),
        ("revisao", 0),
    ]
    assert sheet["phases"][1]["completion_criteria"] is None
    assert await phase_cuts(db, "comite-adm") == [
        (1, "analise", "Riscos mapeados", 1),
        (1, "revisao", None, 0),
    ]

    unchanged = await api.client.put(
        f"{ADMIN}/squads/comite-adm", json=editable(sheet), headers=admin(api)
    )
    assert unchanged.json()["action"] == "unchanged"
    cleared = editable(sheet)
    cleared["phases"][0]["inject_methods"] = None
    changed = await api.client.put(f"{ADMIN}/squads/comite-adm", json=cleared, headers=admin(api))
    assert changed.json()["action"] == "new_version", changed.text
    sheet = await get(api, "squads/comite-adm")
    assert [p["inject_methods"] for p in sheet["phases"]] == [None, 0]

    negative = editable(sheet)
    negative["phases"][1]["inject_methods"] = -1
    refused = await api.client.put(f"{ADMIN}/squads/comite-adm", json=negative, headers=admin(api))
    assert refused.status_code == 422
