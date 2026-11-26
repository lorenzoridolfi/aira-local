"""Studio compatibility layer end to end (spec ``api-ai-squad-v4-studio-compat``, COMPAT-01..18).

The web Studio calls ``/squad/v1/*`` and ``/squad/studio/*`` of ``apps/api-ai-squad``; these
tests pin that contract on the real app (``create_app`` + ``build_container``) over the
migrated ``ai_crew``: bare lists, the v3 sheet, ``acao`` in Portuguese, the 409 body
(``referenciado_por``), the enriched method and dossier lists (AD-17, AD-18) and the slice
create (201) / update (200).
"""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import TENANT, Api
from tests.integration.admin.sql_seed import Sql

V3 = "/squad/v1"
METHODS = f"{V3}/methods"
DOSSIERS = f"{V3}/dossiers"

METHOD = {
    "slug": "swot-cpt",
    "name": "SWOT",
    "kind": "technique",
    "description": "Forças e fraquezas.",
    "sources": ["Humphrey, 1960"],
    "modes": ["rapido"],
    "body": "Liste forças — e fraquezas.",
}
AGENT = {
    "slug": "analista-cpt",
    "name": "Analista",
    "archetype": "expert",
    "persona": "Você é cético.",
    "uses_methods": True,
    "methods": [{"method_slug": "swot-cpt", "ordinal": 0}],
}
DOSSIER = {
    "slug": "mercado-cpt",
    "name": "Mercado",
    "slices": [{"filename": "credito.md", "slice": "Crédito", "ordinal": 0, "body": "Juros."}],
}


def squad(slug: str = "comite-cpt") -> dict[str, Any]:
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
                "completion_criteria": "Riscos mapeados",
            }
        ],
        "members": [
            {
                "agent_slug": "analista-cpt",
                "role_id": "analista",
                "ordinal": 0,
                "dossier_slug": "mercado-cpt",
            }
        ],
    }


def admin(api: Api, customer: str | None = None) -> dict[str, str]:
    headers = api.headers(roles=("mjv-admin",))
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


async def create(api: Api, path: str, body: dict[str, Any]) -> dict[str, Any]:
    response = await api.client.post(path, json=body, headers=admin(api))
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def read(api: Api, path: str, **kw: Any) -> Any:
    response = await api.client.get(path, headers=admin(api, **kw))
    assert response.status_code == 200, response.text
    return response.json()


async def seed(api: Api) -> None:
    await create(api, f"{V3}/methods", METHOD)
    await create(api, f"{V3}/agents", AGENT)
    await create(api, f"{V3}/dossiers", DOSSIER)
    await create(api, f"{V3}/squads", squad())


def editable(sheet: dict[str, Any]) -> dict[str, Any]:
    meta = {"version", "status", "updated_at", "published_at", "origin"}
    return {k: v for k, v in sheet.items() if k not in meta}


# ═══════════════════════════════ /squad/v1 ═══════════════════════════════


async def test_v3_create_returns_acao_criar_identidade(api: Api) -> None:
    """COMPAT-03."""
    saved = await create(api, f"{V3}/methods", METHOD)
    assert saved == {
        "slug": "swot-cpt",
        "version": 1,
        "status": "published",
        "acao": "criar_identidade",
    }


async def test_v3_lists_are_bare_and_shaped_like_the_v3_summaries(api: Api) -> None:
    """COMPAT-01: no page envelope; the agent summary has ``group`` and no persona."""
    await seed(api)
    squads = await read(api, f"{V3}/squads")
    assert isinstance(squads, list)
    assert [(s["slug"], s["origin"], s["members_count"]) for s in squads] == [
        ("comite-cpt", "panel", 1)
    ]
    agents = await read(api, f"{V3}/agents")
    assert [a["slug"] for a in agents] == ["analista-cpt"]
    assert {"archetype", "group", "avatar_url", "traits"} <= set(agents[0])
    assert "persona" not in agents[0]
    methods = await read(api, f"{V3}/methods")
    assert [(m["slug"], m["kind"]) for m in methods] == [("swot-cpt", "technique")]
    dossiers = await read(api, f"{V3}/dossiers")
    assert [(d["slug"], d["slices_count"]) for d in dossiers] == [("mercado-cpt", 1)]
    for item in (*squads, *agents, *methods, *dossiers):
        assert {"slug", "name", "version", "status", "updated_at"} <= set(item)


async def test_v3_sheet_is_the_body_plus_metadata_and_round_trips(api: Api) -> None:
    """COMPAT-02 and COMPAT-04: ``GET → PUT`` unchanged → ``inalterado``; changed →
    ``nova_versao``."""
    await seed(api)
    sheet = await read(api, f"{V3}/agents/analista-cpt")
    assert sheet["persona"] == "Você é cético." and "model" not in sheet
    assert {"version", "status", "updated_at", "published_at"} <= set(sheet)
    same = await api.client.put(
        f"{V3}/agents/analista-cpt", json=editable(sheet), headers=admin(api)
    )
    assert same.status_code == 200
    assert same.json() == {
        "slug": "analista-cpt",
        "version": 1,
        "status": "published",
        "acao": "inalterado",
    }
    changed = await api.client.put(
        f"{V3}/agents/analista-cpt",
        json={**editable(sheet), "persona": "Você é muito cético."},
        headers=admin(api),
    )
    assert changed.json()["acao"] == "nova_versao" and changed.json()["version"] == 2

    team = await read(api, f"{V3}/squad/comite-cpt")
    assert "origin" not in team  # the v3 sheet never carried it
    assert team["phases"][0]["completion_criteria"] == "Riscos mapeados"
    dossier = await read(api, f"{V3}/dossiers/mercado-cpt")
    assert "id" not in dossier and "ingestion_status" not in dossier
    again = await api.client.put(
        f"{V3}/dossiers/mercado-cpt", json=editable(dossier), headers=admin(api)
    )
    assert again.json()["acao"] == "inalterado"


async def test_v3_update_of_a_draft_is_salvar_rascunho(api: Api, db: AsyncEngine) -> None:
    """COMPAT-04: the ingestor's draft is rewritten in place."""
    await seed(api)
    sql = Sql(db)
    identity = await sql.identity("squad", "rascunho-cpt")
    await sql.version("squad", identity, published=False, name="Rascunho", origin="squads")
    saved = await api.client.put(
        f"{V3}/squads/rascunho-cpt", json=squad("rascunho-cpt"), headers=admin(api)
    )
    assert saved.json() == {
        "slug": "rascunho-cpt",
        "version": 1,
        "status": "draft",
        "acao": "salvar_rascunho",
    }


async def test_v3_archive_in_use_is_409_referenciado_por_then_archive_and_restore(
    api: Api,
) -> None:
    """COMPAT-05 and COMPAT-06."""
    await seed(api)
    refused = await api.client.delete(f"{V3}/methods/swot-cpt", headers=admin(api))
    assert refused.status_code == 409
    body = refused.json()
    assert isinstance(body["detail"], str)
    assert body["referenciado_por"] == [
        {"entidade": "expert", "slug": "analista-cpt", "name": "Analista"}
    ]
    agent_refused = await api.client.delete(f"{V3}/agents/analista-cpt", headers=admin(api))
    assert agent_refused.json()["referenciado_por"] == [
        {"entidade": "squad", "slug": "comite-cpt", "name": "Comitê"}
    ]

    archived = await api.client.delete(f"{V3}/squads/comite-cpt", headers=admin(api))
    assert archived.status_code == 204 and archived.content == b""
    assert (await api.client.get(f"{V3}/squad/comite-cpt", headers=admin(api))).status_code == 404
    # AD-19: the sheet moved to the singular; the plural path keeps only PUT/DELETE.
    assert (await api.client.get(f"{V3}/squads/comite-cpt", headers=admin(api))).status_code == 405
    restored = await api.client.post(f"{V3}/squads/comite-cpt/restore", headers=admin(api))
    assert restored.status_code == 200
    assert restored.json()["slug"] == "comite-cpt" and restored.json()["members"]
    again = await api.client.post(f"{V3}/squads/comite-cpt/restore", headers=admin(api))
    assert again.status_code == 404 and isinstance(again.json()["detail"], str)


async def test_v3_errors_keep_a_detail(api: Api) -> None:
    """Gate order 401 → 403 → 422; other errors are problem+json with ``detail``."""
    invalid = {"slug": "x", "model": "gpt"}
    assert (await api.client.post(f"{V3}/agents", json=invalid)).status_code == 401
    member = api.headers(roles=("mjv-member",))
    assert (await api.client.post(f"{V3}/agents", json=invalid, headers=member)).status_code == 403
    assert (
        await api.client.post(f"{V3}/agents", json=invalid, headers=admin(api))
    ).status_code == 422
    await create(api, f"{V3}/methods", METHOD)
    taken = await api.client.post(f"{V3}/methods", json=METHOD, headers=admin(api))
    assert taken.status_code == 409 and "already exists" in taken.json()["detail"]
    renamed = await api.client.put(f"{V3}/methods/outro", json=METHOD, headers=admin(api))
    assert renamed.status_code == 422 and renamed.json()["detail"]


async def test_v3_other_entities_always_use_the_shared_library(api: Api) -> None:
    """Only methods read the customer library (AD-17): agents keep the v3 behaviour."""
    await seed(api)
    listed = await read(api, f"{V3}/agents", customer=TENANT)
    assert [a["slug"] for a in listed] == ["analista-cpt"]  # not the customer's analyst/critic
    assert "shared" not in listed[0]
    own = await api.client.get(f"{V3}/agents/analyst", headers=admin(api, customer=TENANT))
    assert own.status_code == 404


# ═══════════════════════════════ /squad/v1/methods (AD-17) ═══════════════════════════════


async def test_v1_methods_list_is_bare_with_the_shelf_fields_and_sheet_has_body(
    api: Api,
) -> None:
    """COMPAT-07 and COMPAT-08, now on ``/squad/v1/methods``."""
    saved = await create(api, METHODS, METHOD)
    assert saved["acao"] == "criar_identidade"
    shelf = await read(api, METHODS)
    assert isinstance(shelf, list)
    [card] = shelf
    assert set(card) == {
        "slug",
        "name",
        "kind",
        "description",
        "sources",
        "modes",
        "visual_artifact_path",
        "version",
        "status",
        "updated_at",
        "published_at",
        "size",
        "shared",
    }
    assert card["size"] == len(METHOD["body"].encode())
    assert (card["sources"], card["modes"], card["shared"], card["kind"]) == (
        ["Humphrey, 1960"],
        ["rapido"],
        True,
        "technique",
    )
    sheet = await read(api, f"{METHODS}/swot-cpt")
    assert sheet["body"] == METHOD["body"] and "shared" not in sheet
    missing = await api.client.get(f"{METHODS}/nenhum", headers=admin(api))
    assert missing.status_code == 404


async def test_v1_methods_with_customer_header_add_the_customer_library(api: Api) -> None:
    """``x-customer-id`` adds that customer's methods as ``shared: false`` and the sheet
    looks there first; the create (COMPAT-09) still goes to the shared library."""
    created = await api.client.post(METHODS, json=METHOD, headers=admin(api, customer=TENANT))
    assert created.status_code == 201
    shelf = await read(api, METHODS, customer=TENANT)
    assert [(m["slug"], m["shared"]) for m in shelf] == [
        ("rubric", False),
        ("swot", False),
        ("swot-cpt", True),
    ]
    assert [m["slug"] for m in await read(api, METHODS)] == ["swot-cpt"]
    own = await read(api, f"{METHODS}/swot", customer=TENANT)
    assert own["slug"] == "swot" and "body" in own
    assert (await api.client.get(f"{METHODS}/swot", headers=admin(api))).status_code == 404
    usage = await read(api, f"{METHODS}/swot/usage", customer=TENANT)
    assert [(r["entidade"], r["slug"]) for r in usage["referenciado_por"]] == [
        ("expert", "analyst")
    ]
    no_scope = await api.client.get(f"{METHODS}/swot/usage", headers=admin(api))
    assert no_scope.status_code == 404


async def test_v1_method_usage_and_archive(api: Api) -> None:
    """COMPAT-10 and COMPAT-11."""
    await create(api, METHODS, METHOD)
    assert await read(api, f"{METHODS}/swot-cpt/usage") == {"referenciado_por": []}
    await create(api, f"{V3}/agents", AGENT)
    assert await read(api, f"{METHODS}/swot-cpt/usage") == {
        "referenciado_por": [{"entidade": "expert", "slug": "analista-cpt", "name": "Analista"}]
    }
    refused = await api.client.delete(f"{METHODS}/swot-cpt", headers=admin(api))
    assert refused.status_code == 409
    assert refused.json()["referenciado_por"][0]["slug"] == "analista-cpt"

    await create(api, METHODS, {**METHOD, "slug": "livre-cpt"})
    assert (await api.client.delete(f"{METHODS}/livre-cpt", headers=admin(api))).status_code == 204
    gone = await api.client.get(f"{METHODS}/livre-cpt/usage", headers=admin(api))
    assert gone.status_code == 404


async def test_studio_methods_routes_are_gone(api: Api) -> None:
    await create(api, METHODS, METHOD)
    for path in ("/squad/studio/methods", "/squad/studio/methods/swot-cpt"):
        assert (await api.client.get(path, headers=admin(api))).status_code == 404, path


# ═══════════════════════════════ /squad/v1/dossiers (AD-18) ═══════════════════════════════


async def test_v1_dossier_minimal_create_list_with_slices_and_read_slice(api: Api) -> None:
    """COMPAT-12, COMPAT-13 and COMPAT-14, now on ``/squad/v1/dossiers``."""
    created = await create(api, DOSSIERS, {"slug": "pasta-cpt", "name": "Pasta"})
    assert created == {
        "slug": "pasta-cpt",
        "version": 1,
        "status": "published",
        "acao": "criar_identidade",
    }
    slice_saved = await api.client.put(
        f"{DOSSIERS}/pasta-cpt/slices/juros.md",
        json={"slice": "Juros", "body": "Taxa básica — Selic.", "sources": ["BCB"]},
        headers=admin(api),
    )
    assert slice_saved.status_code == 201
    listed = await read(api, DOSSIERS)
    assert isinstance(listed, list)
    [folder] = listed
    assert set(folder) == {
        "slug",
        "name",
        "description",
        "version",
        "status",
        "updated_at",
        "slices_count",
        "sources",
        "origin",
        "slices",
    }
    assert {
        k: folder[k] for k in ("slug", "name", "description", "sources", "origin", "slices_count")
    } == {
        "slug": "pasta-cpt",
        "name": "Pasta",
        "description": None,
        "sources": [],
        "origin": "panel",
        "slices_count": 1,
    }
    assert isinstance(folder["updated_at"], str) and folder["version"] == 2
    assert folder["slices"] == [
        {
            "filename": "juros.md",
            "slice": "Juros",
            "ordinal": 0,
            "sources": ["BCB"],
            "size": len("Taxa básica — Selic.".encode()),
            "updated_at": None,
        }
    ]
    content = await read(api, f"{DOSSIERS}/pasta-cpt/slices/juros.md")
    assert content == {
        "dossier": "pasta-cpt",
        "filename": "juros.md",
        "slice": "Juros",
        "body": "Taxa básica — Selic.",
    }
    missing = await api.client.get(f"{DOSSIERS}/pasta-cpt/slices/nada.md", headers=admin(api))
    assert missing.status_code == 404
    nowhere = await api.client.get(f"{DOSSIERS}/nenhuma/slices/a.md", headers=admin(api))
    assert nowhere.status_code == 404
    taken = await api.client.post(
        DOSSIERS, json={"slug": "pasta-cpt", "name": "Outra"}, headers=admin(api)
    )
    assert taken.status_code == 409 and taken.json()["detail"]


async def test_v1_slice_put_creates_201_then_updates_200(api: Api) -> None:
    """COMPAT-18: a new slice gets the next ordinal; editing keeps it."""
    await create(api, DOSSIERS, DOSSIER)
    path = f"{DOSSIERS}/mercado-cpt/slices"
    new = await api.client.put(
        f"{path}/prazos.md", json={"slice": "Prazos", "body": "Até 12 meses."}, headers=admin(api)
    )
    assert new.status_code == 201
    assert new.json() == {
        "dossier": "mercado-cpt",
        "filename": "prazos.md",
        "version": 2,
        "status": "published",
        "acao": "criar_identidade",
    }
    edited = await api.client.put(
        f"{path}/prazos.md", json={"slice": "Prazos", "body": "Até 24 meses."}, headers=admin(api)
    )
    assert edited.status_code == 200 and edited.json()["acao"] == "nova_versao"
    same = await api.client.put(
        f"{path}/prazos.md", json={"slice": "Prazos", "body": "Até 24 meses."}, headers=admin(api)
    )
    assert same.status_code == 200 and same.json()["acao"] == "inalterado"
    sheet = await read(api, f"{DOSSIERS}/mercado-cpt")
    assert [(s["filename"], s["ordinal"], s["body"]) for s in sheet["slices"]] == [
        ("credito.md", 0, "Juros."),
        ("prazos.md", 1, "Até 24 meses."),
    ]
    blank = await api.client.put(
        f"{path}/vazio.md", json={"slice": "Vazio", "body": "  "}, headers=admin(api)
    )
    assert blank.status_code == 422
    ordinal = await api.client.put(
        f"{path}/x.md", json={"slice": "X", "body": "x", "ordinal": 3}, headers=admin(api)
    )
    assert ordinal.status_code == 422
    nowhere = await api.client.put(
        f"{DOSSIERS}/nenhuma/slices/a.md", json={"slice": "A", "body": "a"}, headers=admin(api)
    )
    assert nowhere.status_code == 404


async def test_v1_dossier_archive_in_use_is_409_referenciado_por_then_restore(
    api: Api,
) -> None:
    """COMPAT-16 and COMPAT-17 with the generic v1 bodies."""
    await seed(api)
    refused = await api.client.delete(f"{DOSSIERS}/mercado-cpt", headers=admin(api))
    assert refused.status_code == 409
    body = refused.json()
    assert isinstance(body["detail"], str) and "bloqueadores" not in body
    assert body["referenciado_por"] == [
        {"entidade": "squad", "slug": "comite-cpt", "name": "Comitê"}
    ]

    await create(api, DOSSIERS, {"slug": "livre-cpt", "name": "Livre"})
    archived = await api.client.delete(f"{DOSSIERS}/livre-cpt", headers=admin(api))
    assert archived.status_code == 204
    assert [d["slug"] for d in await read(api, DOSSIERS)] == ["mercado-cpt"]
    restored = await api.client.post(f"{DOSSIERS}/livre-cpt/restore", headers=admin(api))
    assert restored.status_code == 200 and restored.json()["slug"] == "livre-cpt"
    again = await api.client.post(f"{DOSSIERS}/livre-cpt/restore", headers=admin(api))
    assert again.status_code == 404


async def test_studio_dossiers_routes_are_gone(api: Api) -> None:
    await create(api, DOSSIERS, DOSSIER)
    for path in (
        "/squad/studio/dossiers",
        "/squad/studio/dossiers/mercado-cpt/slices/credito.md",
    ):
        assert (await api.client.get(path, headers=admin(api))).status_code == 404, path


async def test_compat_routes_are_not_in_the_openapi_document(api_only: Api) -> None:
    spec = (await api_only.client.get("/openapi.json")).json()
    assert not [path for path in spec["paths"] if path.startswith("/squad")]


async def test_squad_sheet_url_drops_the_squad_prefix(api: Api) -> None:
    """AD-20: ``GET /squad/v1/squad/{x}`` reads ``squad-{x}`` first, then ``{x}``."""
    for slug, name in (("squad-prefixo", "Com prefixo"), ("sem-prefixo", "Sem prefixo")):
        created = await api.client.post(
            f"{V3}/squads", json={"slug": slug, "name": name}, headers=admin(api)
        )
        assert created.status_code == 201, created.text

    assert (await read(api, f"{V3}/squad/prefixo"))["slug"] == "squad-prefixo"
    assert (await read(api, f"{V3}/squad/squad-prefixo"))["slug"] == "squad-prefixo"
    assert (await read(api, f"{V3}/squad/sem-prefixo"))["slug"] == "sem-prefixo"
    missing = await api.client.get(f"{V3}/squad/nao-existe", headers=admin(api))
    assert missing.status_code == 404

    # Collision accepted in AD-20: with both "squad-prefixo" and "prefixo", the prefixed wins.
    other = await api.client.post(
        f"{V3}/squads", json={"slug": "prefixo", "name": "Colide"}, headers=admin(api)
    )
    assert other.status_code == 201, other.text
    assert (await read(api, f"{V3}/squad/prefixo"))["slug"] == "squad-prefixo"


async def test_v3_squad_create_is_a_v1_draft_with_nothing_published(
    api: Api, db: AsyncEngine
) -> None:
    """AD-21: "Criar squad" in the Studio registers the squad as a draft."""
    saved = await create(api, f"{V3}/squads", {"slug": "squad-novo", "name": "Novo squad"})
    assert saved == {
        "slug": "squad-novo",
        "version": 1,
        "status": "draft",
        "acao": "criar_identidade",
    }
    assert await Sql(db).rows(
        "SELECT v.version, v.status, v.published_at IS NULL, i.published_version_id IS NULL"
        " FROM ai_crew.squad i JOIN ai_crew.squad_version v ON v.squad_id = i.id"
        " WHERE i.slug = 'squad-novo'"
    ) == [(1, "draft", True, True)]
    [item] = [s for s in await read(api, f"{V3}/squads") if s["slug"] == "squad-novo"]
    assert (item["version"], item["status"]) == (1, "draft")
    assert (await read(api, f"{V3}/squad/novo"))["status"] == "draft"
