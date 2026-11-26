"""A14: parity of ``/api/v1/admin/*`` with the v3 routes of ``apps/api-ai-squad``.

Each test mirrors a scenario of ``apps/api-ai-squad/tests/test_pg_routes_v3_{agents,methods,
dossiers,squads}.py`` or ``test_routes_v3_borda.py`` (named in the docstring), adapted to the
v4 contract: RFC 9457 problems, cursor pages (``{items, next_cursor}``), ``action`` in English
(``created``/``new_version``/``draft_saved``/``unchanged``), ``referenced_by`` with the API
entity names, the ``mjv-admin`` role on reads too (A-2) and the ``x-customer-id`` library
(A-6). The last test is the full flow method → agent → squad → publish → run ``COMPLETED``.
"""

import copy
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import TENANT, Api, wait_for_status
from tests.integration.admin.sql_seed import Sql

ADMIN = "/api/v1/admin"
READOUT = "readouts/comite.html"
METHOD_VISUAL = "methods/swot.html"
META = ("version", "status", "updated_at", "published_at")

METHOD: dict[str, Any] = {
    "slug": "swot",
    "name": "SWOT",
    "kind": "framework",
    "description": "forças e fraquezas",
    "sources": ["Humphrey"],
    "modes": ["divergir"],
    "body": "Liste forças.",
}
RUBRIC: dict[str, Any] = {"slug": "rubrica", "name": "Rubrica", "kind": "rubric"}
DOSSIER: dict[str, Any] = {
    "slug": "setor",
    "name": "Setor financeiro",
    "sources": ["BCB"],
    "index_body": "índice",
    "slices": [
        {"filename": "a.md", "slice": "Crédito", "body": "sobre crédito", "ordinal": 0},
        {"filename": "b.md", "slice": "Pix", "body": "sobre pix", "ordinal": 1},
    ],
}
AGENT: dict[str, Any] = {
    "slug": "analista",
    "name": "Analista",
    "archetype": "expert",
    "description": "lê números",
    "persona": "Você é um analista cético.",
    "tensions": ["velocidade x rigor"],
    "uses_methods": True,
    "uses_dossiers": True,
    "methods": [{"method_slug": "swot", "purpose": "mapear", "modes": ["x"], "ordinal": 0}],
    "dossiers": [{"dossier_slug": "setor", "slices": [{"filename": "a.md", "purpose": "base"}]}],
}
SQUAD: dict[str, Any] = {
    "slug": "comite",
    "name": "Comitê de crédito",
    "description": "decide limites",
    "orchestrator_title": "Facilitador",
    "posture": ["cético"],
    "backbone": "debate",
    "quality_gate_enabled": True,
    "objective_decision": "Aprovar a linha?",
    "roles": [{"role_id": "analista", "archetype": "expert", "hint": "números", "ordinal": 0}],
    "phases": [
        {
            "phase_id": "abertura",
            "name": "Abertura",
            "primitive": "frame-challenge",
            "participants": ["analista"],
            "tasks": {"analista": "abrir"},
            "slots": {"s": "v"},
            "ordinal": 0,
        }
    ],
    "members": [
        {"agent_slug": "analista", "role_id": "analista", "dossier_slug": "setor", "ordinal": 0}
    ],
    "quality_gate_rubric": "rubrica",
    "readout_template": READOUT,
    "synthesizer_fallback_agent_slug": "analista",
}
BODIES: dict[str, dict[str, Any]] = {
    "agents": AGENT,
    "methods": METHOD,
    "dossiers": DOSSIER,
    "squads": SQUAD,
}
ENTITIES = tuple(BODIES)


def body(base: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """Deep copy of a base body with changes — tests never mutate the bases."""
    return {**copy.deepcopy(base), **changes}


def admin(api: Api, customer: str | None = None) -> dict[str, str]:
    headers = api.headers(roles=("mjv-admin",))
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


def editable(sheet: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in sheet.items() if k not in (*META, "id", "ingestion_status")}


async def create(api: Api, entity: str, payload: dict[str, Any]) -> None:
    response = await api.client.post(f"{ADMIN}/{entity}", json=payload, headers=admin(api))
    assert response.status_code == 201, response.text


async def put(api: Api, entity: str, slug: str, payload: dict[str, Any]) -> Any:
    return await api.client.put(f"{ADMIN}/{entity}/{slug}", json=payload, headers=admin(api))


async def sheet(api: Api, entity: str, slug: str) -> dict[str, Any]:
    response = await api.client.get(f"{ADMIN}/{entity}/{slug}", headers=admin(api))
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def items(api: Api, entity: str, customer: str | None = None) -> list[dict[str, Any]]:
    response = await api.client.get(f"{ADMIN}/{entity}", headers=admin(api, customer))
    assert response.status_code == 200, response.text
    found: list[dict[str, Any]] = response.json()["items"]
    return found


async def versions(sql: Sql, table: str, slug: str) -> list[tuple[int, str]]:
    rows = await sql.rows(
        f"SELECT v.version, v.status FROM ai_crew.{table}_version v"  # noqa: S608
        f" JOIN ai_crew.{table} i ON i.id = v.{table}_id"
        # a squad has no library (v4_0004): its slug alone identifies it
        " WHERE i.slug = :s"
        + (" AND i.tenant_id IS NULL" if table != "squad" else "")
        + " ORDER BY v.version",
        s=slug,
    )
    return [(int(r[0]), str(r[1])) for r in rows]


@pytest.fixture
def sql(db: AsyncEngine) -> Sql:
    return Sql(db)


@pytest.fixture
async def library(api: Api, sql: Sql) -> Api:
    """The v3 ``acervo``: one edge of each kind (method, rubric, dossier, agent, squad)."""
    await sql.visual_artifact(READOUT, "readout")
    await sql.visual_artifact(METHOD_VISUAL, "method")
    await create(api, "methods", body(METHOD, visual_artifact_path=METHOD_VISUAL))
    await create(api, "methods", RUBRIC)
    await create(api, "dossiers", DOSSIER)
    await create(api, "agents", AGENT)
    await create(api, "squads", SQUAD)
    return api


async def ingestor_draft(sql: Sql) -> None:
    """A squad the v3 ingestor left as a draft (``squads-inprogress``) with a judge model."""
    identity = await sql.identity("squad", "em-andamento")
    await sql.version(
        "squad",
        identity,
        published=False,
        name="Em andamento",
        origin="squads-inprogress",
        quality_gate_judge_model="juiz-secreto",
    )


# ── agents (test_pg_routes_v3_agents.py) ─────────────────────────────────────────────


async def test_create_is_v1_published_in_the_shared_library(library: Api, sql: Sql) -> None:
    """``test_criar_v1_publicada``."""
    row = await sql.rows(
        "SELECT i.tenant_id, i.created_by, v.version, v.status, v.published_at IS NOT NULL,"
        " i.published_version_id = v.id, v.source_path FROM ai_crew.expert i"
        " JOIN ai_crew.expert_version v ON v.expert_id = i.id WHERE i.slug = 'analista'"
    )
    assert row == [(None, "user-1", 1, "published", True, True, None)]


async def test_sheet_returns_what_was_written_with_edges_by_slug(library: Api) -> None:
    """``test_ficha_devolve_o_que_foi_gravado_com_arestas_por_slug``."""
    found = await sheet(library, "agents", "analista")
    assert (found["version"], found["status"]) == (1, "published")
    assert found["methods"] == AGENT["methods"]
    assert found["dossiers"] == AGENT["dossiers"]
    assert found["persona"] == AGENT["persona"]


async def test_the_studio_sheet_always_carries_methods_and_dossiers(library: Api) -> None:
    """``GET /squad/v1/agents/{slug}`` (the Studio's Agentes tab, through the gateway) always
    brings the agent's methods and dossiers: no query parameter turns them on or off, and the
    customer header does not change them."""
    path = "/squad/v1/agents/analista"
    for headers in (admin(library), admin(library, "cliente-x")):
        response = await library.client.get(path, headers=headers)
        assert response.status_code == 200, response.text
        assert response.json()["methods"] == AGENT["methods"]
        assert response.json()["dossiers"] == AGENT["dossiers"]


async def test_list_has_no_persona_and_no_model(library: Api) -> None:
    """``test_lista_sem_persona_e_sem_model``."""
    (item,) = [i for i in await items(library, "agents") if i["slug"] == "analista"]
    assert item["archetype"] == "expert"
    assert "persona" not in item and "model" not in item


async def test_slug_taken_is_409(library: Api) -> None:
    """``test_slug_tomado_409``."""
    response = await library.client.post(f"{ADMIN}/agents", json=AGENT, headers=admin(library))
    assert response.status_code == 409
    assert response.json()["code"] == "slug_taken"


async def test_put_creates_v2_and_v1_stays_intact(library: Api, sql: Sql) -> None:
    """``test_put_cria_v2_e_v1_intacta``."""
    before = await sql.rows("SELECT name, persona FROM ai_crew.expert_version WHERE version = 1")
    response = await put(library, "agents", "analista", body(AGENT, name="Analista sênior"))
    assert response.json() == {
        "slug": "analista",
        "version": 2,
        "status": "published",
        "action": "new_version",
    }
    assert await versions(sql, "expert", "analista") == [(1, "published"), (2, "published")]
    assert (
        await sql.rows("SELECT name, persona FROM ai_crew.expert_version WHERE version = 1")
        == before
    )
    assert (await sheet(library, "agents", "analista"))["name"] == "Analista sênior"


async def test_put_identical_is_unchanged(library: Api, sql: Sql) -> None:
    """``test_put_igual_inalterado``."""
    response = await put(library, "agents", "analista", AGENT)
    assert response.json()["action"] == "unchanged"
    assert await versions(sql, "expert", "analista") == [(1, "published")]


async def test_put_identical_in_another_order_is_unchanged(library: Api) -> None:
    """``test_put_igual_em_outra_ordem_inalterado``: the ``ordinal`` is content, the order
    of the edges in the body is not."""
    await create(library, "methods", {"slug": "cinco-porques", "name": "5", "kind": "technique"})
    two = body(
        AGENT,
        methods=[
            {"method_slug": "swot", "purpose": "mapear", "modes": ["x"], "ordinal": 0},
            {"method_slug": "cinco-porques", "purpose": None, "modes": [], "ordinal": 1},
        ],
    )
    await put(library, "agents", "analista", two)
    reversed_body = body(two, methods=list(reversed(two["methods"])))
    assert (await put(library, "agents", "analista", reversed_body)).json()["action"] == "unchanged"


async def test_get_then_put_of_the_sheet_is_unchanged(library: Api) -> None:
    """``test_get_depois_put_da_ficha_inalterado`` (the front's GET → PUT round trip)."""
    found = await sheet(library, "agents", "analista")
    for key in ("uses_methods", "uses_dossiers", "uses_datasets", "default_knowledge"):
        assert key in found
    for key in ("avatar_url", "group", "traits", "max_tool_calls"):
        assert key in found
    assert (await put(library, "agents", "analista", editable(found))).json()[
        "action"
    ] == "unchanged"


async def test_put_omitting_a_field_resets_it(library: Api) -> None:
    """``test_put_que_omite_campo_nao_modelado_zera_o_campo``: PUT is a full replacement."""
    minimal = {"slug": "analista", "name": "Analista", "archetype": "expert"}
    assert (await put(library, "agents", "analista", minimal)).status_code == 200
    after = await sheet(library, "agents", "analista")
    assert after["uses_methods"] is False and after["uses_dossiers"] is False
    assert after["default_knowledge"] == [] and after["persona"] is None


async def test_put_and_get_of_a_missing_agent_are_404(library: Api) -> None:
    """``test_put_inexistente_404`` and ``test_get_inexistente_404``."""
    response = await put(library, "agents", "fantasma", body(AGENT, slug="fantasma"))
    assert response.status_code == 404
    missing = await library.client.get(f"{ADMIN}/agents/fantasma", headers=admin(library))
    assert missing.status_code == 404
    assert missing.headers["content-type"].startswith("application/problem+json")


async def test_missing_method_is_422_and_nothing_is_written(library: Api, sql: Sql) -> None:
    """``test_metodo_inexistente_422_nada_gravado``."""
    payload = body(AGENT, methods=[{"method_slug": "nao-existe", "ordinal": 0}])
    response = await put(library, "agents", "analista", payload)
    assert response.status_code == 422 and "nao-existe" in response.text
    assert response.json()["code"] == "invalid_reference"
    assert await versions(sql, "expert", "analista") == [(1, "published")]


async def test_missing_slice_is_422(library: Api) -> None:
    """``test_fatia_inexistente_422``."""
    payload = body(AGENT, dossiers=[{"dossier_slug": "setor", "slices": [{"filename": "z.md"}]}])
    response = await put(library, "agents", "analista", payload)
    assert response.status_code == 422 and "z.md" in response.text


async def test_archived_method_is_422(library: Api) -> None:
    """``test_metodo_arquivado_422``."""
    await create(library, "methods", {"slug": "velho", "name": "Velho", "kind": "technique"})
    deleted = await library.client.delete(f"{ADMIN}/methods/velho", headers=admin(library))
    assert deleted.status_code == 204
    payload = body(AGENT, methods=[{"method_slug": "velho", "ordinal": 0}])
    assert (await put(library, "agents", "analista", payload)).status_code == 422


async def test_model_is_inherited_and_never_returned(library: Api, sql: Sql) -> None:
    """``test_model_herdado_e_ausente_da_resposta``: the model the ingestor wrote survives
    the edit and never leaves the API."""
    await sql.execute("ALTER TABLE ai_crew.expert_version DISABLE TRIGGER USER")
    await sql.execute("UPDATE ai_crew.expert_version SET model = 'modelo-secreto'")
    await sql.execute("ALTER TABLE ai_crew.expert_version ENABLE TRIGGER USER")
    response = await put(library, "agents", "analista", body(AGENT, description="outra"))
    assert response.json()["version"] == 2
    assert await sql.rows("SELECT model FROM ai_crew.expert_version WHERE version = 2") == [
        ("modelo-secreto",)
    ]
    for answer in (
        await library.client.get(f"{ADMIN}/agents/analista", headers=admin(library)),
        await library.client.get(f"{ADMIN}/agents", headers=admin(library)),
    ):
        assert "modelo-secreto" not in answer.text and '"model"' not in answer.text


async def test_archiving_an_agent_in_use_is_409_with_the_list(library: Api, sql: Sql) -> None:
    """``test_delete_em_uso_409_lista``."""
    response = await library.client.delete(f"{ADMIN}/agents/analista", headers=admin(library))
    assert response.status_code == 409
    assert response.json()["referenced_by"] == [
        {"entity": "squad", "slug": "comite", "name": SQUAD["name"]}
    ]
    assert await sql.rows("SELECT archived_at FROM ai_crew.expert WHERE slug = 'analista'") == [
        (None,)
    ]


async def test_free_agent_archives_disappears_and_restores(library: Api, sql: Sql) -> None:
    """``test_delete_livre_204_some_da_lista_e_restore``."""
    await create(library, "agents", body(AGENT, slug="avulso", methods=[], dossiers=[]))
    path = f"{ADMIN}/agents/avulso"
    assert (await library.client.delete(path, headers=admin(library))).status_code == 204

    assert "avulso" not in {i["slug"] for i in await items(library, "agents")}
    assert (await library.client.get(path, headers=admin(library))).status_code == 404
    assert (await put(library, "agents", "avulso", body(AGENT, slug="avulso"))).status_code == 404
    assert (await library.client.delete(path, headers=admin(library))).status_code == 404
    assert await sql.rows("SELECT archived_by FROM ai_crew.expert WHERE slug = 'avulso'") == [
        ("user-1",)
    ]
    assert await versions(sql, "expert", "avulso") == [(1, "published")]

    again = await library.client.post(
        f"{ADMIN}/agents", json=body(AGENT, slug="avulso"), headers=admin(library)
    )
    assert again.status_code == 409 and "restore" in again.text
    assert again.json()["code"] == "slug_archived"

    restored = await library.client.post(f"{path}/restore", headers=admin(library))
    assert restored.status_code == 200 and restored.json()["slug"] == "avulso"
    assert (await library.client.post(f"{path}/restore", headers=admin(library))).status_code == 404


async def test_agent_only_in_an_old_squad_version_is_free(library: Api) -> None:
    """``test_agente_so_em_versao_antiga_de_squad_nao_conta``."""
    await create(library, "agents", body(AGENT, slug="substituto", methods=[], dossiers=[]))
    members = [{"agent_slug": "substituto", "role_id": "analista", "ordinal": 0}]
    new_cast = body(SQUAD, members=members, synthesizer_fallback_agent_slug=None)
    assert (await put(library, "squads", "comite", new_cast)).status_code == 200
    assert (
        await library.client.delete(f"{ADMIN}/agents/analista", headers=admin(library))
    ).status_code == 204


async def test_synthesizer_fallback_counts_as_use(library: Api) -> None:
    """``test_fallback_do_sintetizador_conta_como_uso``."""
    await create(library, "agents", body(AGENT, slug="substituto", methods=[], dossiers=[]))
    members = [{"agent_slug": "substituto", "role_id": "analista", "ordinal": 0}]
    await put(library, "squads", "comite", body(SQUAD, members=members))
    assert (
        await library.client.delete(f"{ADMIN}/agents/analista", headers=admin(library))
    ).status_code == 409


async def test_archived_agent_cannot_be_cast(library: Api) -> None:
    """``test_arquivado_some_da_sugestao_de_elenco``: v4 has no casting suggestion; the
    equivalent is that an archived agent is no longer a valid reference for a squad."""
    await create(library, "agents", body(AGENT, slug="avulso", methods=[], dossiers=[]))
    await library.client.delete(f"{ADMIN}/agents/avulso", headers=admin(library))
    members = [{"agent_slug": "avulso", "role_id": "analista", "ordinal": 0}]
    response = await put(
        library,
        "squads",
        "comite",
        body(SQUAD, members=members, synthesizer_fallback_agent_slug=None),
    )
    assert response.status_code == 422 and "avulso" in response.text


async def test_customer_items_stay_out_of_the_shared_library(library: Api, sql: Sql) -> None:
    """``test_escrita_de_squad_do_cliente_nao_aparece`` — and, A-6, they are the library of
    ``x-customer-id``."""
    await sql.expert("so-do-cliente", tenant="cliente-a")
    missing = await library.client.get(f"{ADMIN}/agents/so-do-cliente", headers=admin(library))
    assert missing.status_code == 404
    assert "so-do-cliente" not in {i["slug"] for i in await items(library, "agents")}
    customer = await items(library, "agents", customer="cliente-a")
    assert [i["slug"] for i in customer] == ["so-do-cliente"]


async def test_agent_without_badge_has_null_badge_and_empty_traits(library: Api) -> None:
    """``test_agente_sem_cracha_nasce_nulo_e_com_lista_vazia`` (the other badge scenarios
    need ``expert_version.avatar_url/group_label/traits``, absent from the replica — MAP-5)."""
    found = await sheet(library, "agents", "analista")
    assert (found["avatar_url"], found["group"], found["traits"]) == (None, None, [])
    assert "group_label" not in found


# ── methods (test_pg_routes_v3_methods.py) ───────────────────────────────────────────


async def test_method_sheet_with_visual_artifact(library: Api) -> None:
    """``test_ficha_com_artefato_visual``."""
    found = await sheet(library, "methods", "swot")
    assert found["visual_artifact_path"] == METHOD_VISUAL
    assert (found["kind"], found["body"]) == ("framework", METHOD["body"])


async def test_method_list_summary(library: Api) -> None:
    """``test_lista_resumo``."""
    found = {m["slug"]: m for m in await items(library, "methods")}
    assert {"swot", "rubrica"} <= set(found)
    assert (found["rubrica"]["kind"], found["rubrica"]["version"]) == ("rubric", 1)


async def test_method_put_changed_and_identical(library: Api, sql: Sql) -> None:
    """``test_put_muda_e_igual``."""
    current = body(METHOD, visual_artifact_path=METHOD_VISUAL)
    assert (await put(library, "methods", "swot", current)).json()["action"] == "unchanged"
    changed = await put(library, "methods", "swot", body(current, visual_artifact_path=None))
    assert changed.json()["action"] == "new_version"
    assert await versions(sql, "method", "swot") == [(1, "published"), (2, "published")]
    assert (await sheet(library, "methods", "swot"))["visual_artifact_path"] is None


async def test_missing_visual_artifact_is_422_and_nothing_written(api: Api) -> None:
    """``test_visual_artifact_inexistente_422``."""
    payload = body(METHOD, visual_artifact_path="nao/ha.html")
    response = await api.client.post(f"{ADMIN}/methods", json=payload, headers=admin(api))
    assert response.status_code == 422
    assert await items(api, "methods") == []


async def test_visual_artifact_of_another_category_is_422(library: Api) -> None:
    """``test_visual_artifact_de_outra_categoria_422``."""
    payload = body(METHOD, slug="outro", visual_artifact_path=READOUT)
    response = await library.client.post(f"{ADMIN}/methods", json=payload, headers=admin(library))
    assert response.status_code == 422


async def test_invalid_kind_is_422(api: Api) -> None:
    """``test_kind_invalido_422``."""
    payload = body(METHOD, kind="receita")
    response = await api.client.post(f"{ADMIN}/methods", json=payload, headers=admin(api))
    assert response.status_code == 422


async def test_method_in_use_by_agent_and_by_squad(library: Api) -> None:
    """``test_em_uso_por_agente_e_por_squad``."""
    by_agent = await library.client.delete(f"{ADMIN}/methods/swot", headers=admin(library))
    assert by_agent.status_code == 409
    assert by_agent.json()["referenced_by"] == [
        {"entity": "agent", "slug": "analista", "name": AGENT["name"]}
    ]
    by_squad = await library.client.delete(f"{ADMIN}/methods/rubrica", headers=admin(library))
    assert by_squad.json()["referenced_by"] == [
        {"entity": "squad", "slug": "comite", "name": SQUAD["name"]}
    ]


async def test_archived_referrer_does_not_count(library: Api) -> None:
    """``test_referenciador_arquivado_nao_conta``."""
    headers = admin(library)
    assert (
        await library.client.delete(f"{ADMIN}/squads/comite", headers=headers)
    ).status_code == 204
    assert (
        await library.client.delete(f"{ADMIN}/methods/rubrica", headers=headers)
    ).status_code == 204
    restored = await library.client.post(f"{ADMIN}/methods/rubrica/restore", headers=headers)
    assert restored.status_code == 200


async def test_method_archived_and_restored(api: Api, sql: Sql) -> None:
    """``test_arquivado_e_restaurado``."""
    await create(api, "methods", body(METHOD, slug="solto"))
    path = f"{ADMIN}/methods/solto"
    assert (await api.client.delete(path, headers=admin(api))).status_code == 204
    assert (await api.client.get(path, headers=admin(api))).status_code == 404
    assert await sql.rows(
        "SELECT archived_at IS NOT NULL FROM ai_crew.method WHERE slug = 'solto'"
    ) == [(True,)]
    restored = await api.client.post(f"{path}/restore", headers=admin(api))
    assert restored.status_code == 200 and restored.json()["name"] == METHOD["name"]


# ── dossiers (test_pg_routes_v3_dossiers.py) ─────────────────────────────────────────


async def slice_versions(sql: Sql) -> dict[str, list[tuple[int, str]]]:
    rows = await sql.rows(
        "SELECT s.filename, v.version, v.status FROM ai_crew.dossier_slice s"
        " JOIN ai_crew.dossier_slice_version v ON v.dossier_slice_id = s.id"
        " JOIN ai_crew.dossier d ON d.id = s.dossier_id WHERE d.slug = 'setor'"
        " ORDER BY s.filename, v.version"
    )
    found: dict[str, list[tuple[int, str]]] = {}
    for filename, version, status in rows:
        found.setdefault(str(filename), []).append((int(version), str(status)))
    return found


async def test_create_writes_published_slices(library: Api, sql: Sql) -> None:
    """``test_criar_grava_fatias_publicadas``."""
    assert await slice_versions(sql) == {"a.md": [(1, "published")], "b.md": [(1, "published")]}
    found = await sheet(library, "dossiers", "setor")
    assert found["slices"] == [{**s, "sources": []} for s in DOSSIER["slices"]]
    assert isinstance(found["id"], int)


async def test_list_counts_slices(library: Api) -> None:
    """``test_lista_conta_fatias``."""
    (item,) = [i for i in await items(library, "dossiers") if i["slug"] == "setor"]
    assert item["slices_count"] == 2


async def test_dossier_put_identical_is_unchanged(library: Api, sql: Sql) -> None:
    """``test_put_igual_inalterado`` (dossier)."""
    assert (await put(library, "dossiers", "setor", DOSSIER)).json()["action"] == "unchanged"
    assert await versions(sql, "dossier", "setor") == [(1, "published")]


async def test_editing_one_slice_does_not_version_the_others(library: Api, sql: Sql) -> None:
    """``test_editar_so_uma_fatia_nao_versiona_as_outras``."""
    changed = body(DOSSIER)
    changed["slices"][1]["body"] = "pix mudou"
    response = await put(library, "dossiers", "setor", changed)
    assert response.json() == {
        "slug": "setor",
        "version": 2,
        "status": "published",
        "action": "new_version",
    }
    assert await slice_versions(sql) == {
        "a.md": [(1, "published")],
        "b.md": [(1, "published"), (2, "published")],
    }
    slices = {s["filename"]: s for s in (await sheet(library, "dossiers", "setor"))["slices"]}
    assert slices["b.md"]["body"] == "pix mudou"


async def test_new_slice_comes_in(library: Api, sql: Sql) -> None:
    """``test_fatia_nova_entra``."""
    changed = body(DOSSIER)
    changed["slices"].append({"filename": "c.md", "slice": "Open finance", "ordinal": 2})
    assert (await put(library, "dossiers", "setor", changed)).status_code == 200
    assert (await slice_versions(sql))["c.md"] == [(1, "published")]
    (item,) = [i for i in await items(library, "dossiers") if i["slug"] == "setor"]
    assert item["slices_count"] == 3


async def test_omitted_slice_is_422(library: Api, sql: Sql) -> None:
    """``test_fatia_omitida_422``."""
    changed = body(DOSSIER)
    changed["slices"] = changed["slices"][:1]
    response = await put(library, "dossiers", "setor", changed)
    assert response.status_code == 422 and "b.md" in response.text
    assert await versions(sql, "dossier", "setor") == [(1, "published")]


async def test_repeated_slice_is_422(api: Api) -> None:
    """``test_fatia_repetida_422``."""
    payload = body(DOSSIER)
    payload["slices"].append(dict(payload["slices"][0]))
    response = await api.client.post(f"{ADMIN}/dossiers", json=payload, headers=admin(api))
    assert response.status_code == 422


async def test_dossier_in_use_by_agent_slice_and_by_seat(library: Api) -> None:
    """``test_em_uso_por_fatia_do_agente_e_por_assento``."""
    response = await library.client.delete(f"{ADMIN}/dossiers/setor", headers=admin(library))
    assert response.status_code == 409
    assert response.json()["referenced_by"] == [
        {"entity": "agent", "slug": "analista", "name": AGENT["name"]},
        {"entity": "squad", "slug": "comite", "name": SQUAD["name"]},
    ]


async def test_dossier_used_only_through_a_slice(library: Api, sql: Sql) -> None:
    """``test_dossie_usado_so_via_fatia``."""
    await create(library, "dossiers", body(DOSSIER, slug="outro"))
    reader = body(
        AGENT,
        slug="leitor",
        methods=[],
        dossiers=[{"dossier_slug": "outro", "slices": [{"filename": "b.md"}]}],
    )
    await create(library, "agents", reader)
    await sql.execute(
        "DELETE FROM ai_crew.expert_dossier"
        " WHERE dossier_id = (SELECT id FROM ai_crew.dossier WHERE slug = 'outro')"
    )
    response = await library.client.delete(f"{ADMIN}/dossiers/outro", headers=admin(library))
    assert response.status_code == 409
    assert response.json()["referenced_by"] == [
        {"entity": "agent", "slug": "leitor", "name": AGENT["name"]}
    ]


async def test_free_dossier_archives(api: Api) -> None:
    """``test_livre_arquiva``."""
    await create(api, "dossiers", DOSSIER)
    assert (
        await api.client.delete(f"{ADMIN}/dossiers/setor", headers=admin(api))
    ).status_code == 204
    assert await items(api, "dossiers") == []


# ── squads (test_pg_routes_v3_squads.py) ─────────────────────────────────────────────


async def test_full_squad_sheet_by_slug(library: Api) -> None:
    """``test_ficha_completa_por_slug``."""
    found = await sheet(library, "squads", "comite")
    assert found["members"] == SQUAD["members"]
    assert found["quality_gate_rubric"] == "rubrica"
    assert found["readout_template"] == READOUT
    assert found["synthesizer_fallback_agent_slug"] == "analista"
    assert found["phases"][0]["tasks"] == {"analista": "abrir"}
    assert found["phases"][0]["slots"] == {"s": "v"}
    assert found["roles"][0]["hint"] == "números"


async def test_created_squad_is_born_panel(library: Api, sql: Sql) -> None:
    """``test_criar_nasce_panel``."""
    assert await sql.rows(
        "SELECT v.origin, v.source_path FROM ai_crew.squad_version v"
        " JOIN ai_crew.squad s ON s.id = v.squad_id WHERE s.slug = 'comite'"
    ) == [("panel", None)]
    (item,) = [i for i in await items(library, "squads") if i["slug"] == "comite"]
    assert (item["origin"], item["members_count"]) == ("panel", 1)


async def test_squad_put_identical_is_unchanged(library: Api, sql: Sql) -> None:
    """``test_put_igual_inalterado`` (squad)."""
    assert (await put(library, "squads", "comite", SQUAD)).json()["action"] == "unchanged"
    assert await versions(sql, "squad", "comite") == [(1, "published")]


async def test_new_cast_is_v2_and_v1_keeps_its_own(library: Api, sql: Sql) -> None:
    """``test_put_novo_elenco_v2``."""
    roles = [*SQUAD["roles"], {"role_id": "juiz", "ordinal": 1}]
    response = await put(library, "squads", "comite", body(SQUAD, roles=roles))
    assert response.json()["action"] == "new_version"
    assert await versions(sql, "squad", "comite") == [(1, "published"), (2, "published")]
    assert await sql.rows(
        "SELECT v.version, count(r.*) FROM ai_crew.squad_version v"
        " JOIN ai_crew.squad s ON s.id = v.squad_id"
        " JOIN ai_crew.squad_role r ON r.squad_version_id = v.id"
        " WHERE s.slug = 'comite' GROUP BY 1 ORDER BY 1"
    ) == [(1, 1), (2, 2)]


async def test_missing_agent_in_squad_is_422_and_nothing_written(library: Api, sql: Sql) -> None:
    """``test_agente_inexistente_422_nada_gravado``."""
    members = [{"agent_slug": "fantasma", "role_id": "analista", "ordinal": 0}]
    response = await put(library, "squads", "comite", body(SQUAD, members=members))
    assert response.status_code == 422 and "fantasma" in response.text
    assert await versions(sql, "squad", "comite") == [(1, "published")]


async def test_readout_of_the_wrong_category_is_422(library: Api) -> None:
    """``test_readout_de_categoria_errada_422``."""
    response = await put(library, "squads", "comite", body(SQUAD, readout_template=METHOD_VISUAL))
    assert response.status_code == 422


async def test_ingestor_draft_is_listed_and_rewritten_by_put(api: Api, sql: Sql) -> None:
    """``test_rascunho_da_carga_listado_e_reescrito_no_put``: rewritten in place, never
    promoted by the PUT (D-8); origin and judge model survive."""
    await ingestor_draft(sql)
    (item,) = [i for i in await items(api, "squads") if i["slug"] == "em-andamento"]
    assert (item["status"], item["version"]) == ("draft", 1)

    found = await sheet(api, "squads", "em-andamento")
    assert found["status"] == "draft"
    payload = editable(found)
    assert (await put(api, "squads", "em-andamento", payload)).json()["action"] == "unchanged"
    payload["name"] = "Em andamento (revisto)"
    response = await put(api, "squads", "em-andamento", payload)
    assert response.json() == {
        "slug": "em-andamento",
        "version": 1,
        "status": "draft",
        "action": "draft_saved",
    }
    assert await versions(sql, "squad", "em-andamento") == [(1, "draft")]
    assert await sql.rows(
        "SELECT v.origin, v.quality_gate_judge_model, i.published_version_id IS NULL,"
        " v.published_at IS NULL FROM ai_crew.squad i"
        " JOIN ai_crew.squad_version v ON v.squad_id = i.id WHERE i.slug = 'em-andamento'"
    ) == [("squads-inprogress", "juiz-secreto", True, True)]


async def test_judge_model_never_leaves(api: Api, sql: Sql) -> None:
    """``test_juiz_nunca_sai``."""
    await ingestor_draft(sql)
    for answer in (
        await api.client.get(f"{ADMIN}/squads", headers=admin(api)),
        await api.client.get(f"{ADMIN}/squads/em-andamento", headers=admin(api)),
    ):
        assert answer.status_code == 200
        assert "juiz-secreto" not in answer.text and "judge" not in answer.text


async def test_squad_is_never_in_use(library: Api) -> None:
    """``test_squad_nunca_em_uso``."""
    headers = admin(library)
    assert (
        await library.client.delete(f"{ADMIN}/squads/comite", headers=headers)
    ).status_code == 204
    assert "comite" not in {i["slug"] for i in await items(library, "squads")}
    restored = await library.client.post(f"{ADMIN}/squads/comite/restore", headers=headers)
    assert restored.status_code == 200 and restored.json()["members"] == SQUAD["members"]


async def test_customer_squad_is_the_one_squad_of_its_slug(api: Api, sql: Sql) -> None:
    """``test_squad_do_cliente_invisivel``, revised by the squad audience (D-8): a squad has
    no library, so the slug of a customer's squad is taken for everyone."""
    await sql.identity("squad", "comite", tenant="cliente-a")
    bare = body(
        SQUAD,
        members=[],
        quality_gate_rubric=None,
        readout_template=None,
        synthesizer_fallback_agent_slug=None,
    )
    created = await api.client.post(f"{ADMIN}/squads", json=bare, headers=admin(api))
    assert created.status_code == 409, created.text


# ── edges (test_routes_v3_borda.py) ──────────────────────────────────────────────────

READS = [("get", e, "") for e in ENTITIES] + [("get", e, "/novo") for e in ENTITIES]
WRITES = (
    [("post", e, "") for e in ENTITIES]
    + [("put", e, "/novo") for e in ENTITIES]
    + [("delete", e, "/novo") for e in ENTITIES]
    + [("post", e, "/novo/restore") for e in ENTITIES]
)


async def call(api: Api, method: str, entity: str, suffix: str, headers: dict[str, str]) -> Any:
    kwargs: dict[str, Any] = {"headers": headers}
    if method in ("post", "put") and not suffix.endswith("/restore"):
        kwargs["json"] = BODIES[entity]
    return await getattr(api.client, method)(f"{ADMIN}/{entity}{suffix}", **kwargs)


async def test_without_a_token_every_route_is_401(api: Api) -> None:
    """``test_sem_sub_401``."""
    for method, entity, suffix in READS + WRITES:
        response = await call(api, method, entity, suffix, {})
        assert response.status_code == 401, (method, entity, suffix)


async def test_without_mjv_admin_every_route_is_403(api: Api) -> None:
    """``test_nao_admin_escrita_403`` — and, unlike v3 (``test_nao_admin_leitura_passa``),
    reads are 403 too: only ``mjv-admin`` uses the admin (A-2)."""
    member = api.headers(roles=("mjv-member",))
    for method, entity, suffix in READS + WRITES:
        response = await call(api, method, entity, suffix, member)
        assert response.status_code == 403, (method, entity, suffix)


async def test_invalid_body_is_401_or_403_before_422(api: Api) -> None:
    """``test_corpo_invalido_sem_sub_ainda_e_401`` and ``..._sem_admin_ainda_e_403``."""
    for entity in ENTITIES:
        garbage = {"lixo": True}
        anonymous = await api.client.post(f"{ADMIN}/{entity}", json=garbage)
        assert anonymous.status_code == 401
        member = await api.client.post(
            f"{ADMIN}/{entity}", json=garbage, headers=api.headers(roles=("mjv-member",))
        )
        assert member.status_code == 403


async def test_unknown_key_is_422(api: Api) -> None:
    """``test_chave_desconhecida_422``: server-stamped fields are refused."""
    for entity, payload in BODIES.items():
        response = await api.client.post(
            f"{ADMIN}/{entity}", json={**payload, "tenant_id": "cliente-x"}, headers=admin(api)
        )
        assert response.status_code == 422, entity
        assert "cliente-x" not in response.text  # 422 never echoes the input


async def test_llm_field_in_the_body_is_422(api: Api) -> None:
    """``test_campo_de_llm_no_corpo_e_422``."""
    agent = {**AGENT, "model": "qualquer"}
    squad = {**SQUAD, "quality_gate_judge_model": "qualquer"}
    for entity, payload in (("agents", agent), ("squads", squad)):
        response = await api.client.post(f"{ADMIN}/{entity}", json=payload, headers=admin(api))
        assert response.status_code == 422, entity


async def test_body_slug_different_from_the_path_is_422(api: Api) -> None:
    """``test_slug_do_corpo_diferente_do_caminho_422``."""
    for entity, payload in BODIES.items():
        response = await api.client.put(f"{ADMIN}/{entity}/outro", json=payload, headers=admin(api))
        assert response.status_code == 422, entity


@pytest.mark.parametrize("slug", ["Com Espaco", "a/b", "-comeca-com-hifen", ""])
async def test_invalid_slug_is_422(api: Api, slug: str) -> None:
    """``test_slug_invalido_422``."""
    response = await api.client.post(
        f"{ADMIN}/methods", json={**METHOD, "slug": slug}, headers=admin(api)
    )
    assert response.status_code == 422


async def test_member_in_a_missing_role_is_422(api: Api) -> None:
    """``test_membro_em_papel_inexistente_422``."""
    payload = {
        **SQUAD,
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "members": [{"agent_slug": "a", "role_id": "juiz", "ordinal": 0}],
    }
    response = await api.client.post(f"{ADMIN}/squads", json=payload, headers=admin(api))
    assert response.status_code == 422 and "juiz" in response.text


async def test_agent_repeated_in_the_cast_is_422(api: Api) -> None:
    """``test_agente_duplicado_no_elenco_422``."""
    payload = {
        **SQUAD,
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "members": [
            {"agent_slug": "a", "role_id": "analista", "ordinal": 0},
            {"agent_slug": "a", "role_id": "analista", "ordinal": 1},
        ],
    }
    response = await api.client.post(f"{ADMIN}/squads", json=payload, headers=admin(api))
    assert response.status_code == 422


async def test_archetype_outside_the_five_is_422(api: Api) -> None:
    """``test_arquetipo_fora_dos_cinco_422``."""
    response = await api.client.post(
        f"{ADMIN}/agents", json={**AGENT, "archetype": "persona"}, headers=admin(api)
    )
    assert response.status_code == 422


# ── full flow (success criterion) ────────────────────────────────────────────────────

OUTPUT: dict[str, Any] = {
    "type": "object",
    "properties": {"forcas": {"type": "array", "items": {"type": "string"}}},
    "required": ["forcas"],
    "additionalProperties": False,
}


async def test_method_agent_squad_publish_then_run_completes(api: Api, sql: Sql) -> None:
    """method → agent → squad (draft rewritten by PUT) → publish → ``POST /runs`` →
    ``COMPLETED`` with the fake LLM, for a tenant that sees the shared library."""
    await create(
        api,
        "methods",
        {"slug": "swot-fluxo", "name": "SWOT", "kind": "technique", "output_schema": OUTPUT},
    )
    await create(
        api,
        "agents",
        {
            "slug": "analista-fluxo",
            "name": "Analista",
            "archetype": "expert",
            "persona": "Você é um analista objetivo.",
            "uses_methods": True,
            "methods": [{"method_slug": "swot-fluxo", "ordinal": 0}],
            "max_tool_calls": 0,
        },
    )
    identity = await sql.identity("squad", "fluxo")
    await sql.version("squad", identity, published=False, name="Fluxo", origin="squads")
    squad = {
        "slug": "fluxo",
        "name": "Fluxo",
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "phases": [
            {
                "phase_id": "analise",
                "name": "Análise",
                "ordinal": 0,
                "participants": ["analista"],
                "task": "Mapear forças",
                "budget": 1,
                "completion_criteria": "Forças mapeadas",
            }
        ],
        "members": [{"agent_slug": "analista-fluxo", "role_id": "analista", "ordinal": 0}],
    }
    saved = await put(api, "squads", "fluxo", squad)
    assert saved.json()["action"] == "draft_saved"
    not_yet = await api.client.post(
        "/api/v1/runs", json={"workflow_key": "fluxo"}, headers=api.headers()
    )
    assert not_yet.status_code == 404  # a draft is not runnable

    published = await api.client.post(
        f"{ADMIN}/workflows/fluxo/versions/1/publish", headers=admin(api)
    )
    assert published.status_code == 200, published.text

    # Created without a customer the squad is Interno (D-2): the customer is refused (AUD-10)
    # until the admin associates it (AUD-05).
    refused = await api.client.post(
        "/api/v1/runs", json={"workflow_key": "fluxo"}, headers=api.headers(tenant_id=TENANT)
    )
    assert refused.status_code == 403
    associated = await api.client.put(
        "/squad/catalog/squads/fluxo/audience",
        json={"tenantIds": [TENANT], "allClients": False},
        headers=admin(api),
    )
    assert associated.status_code == 200, associated.text
    run = await api.client.post(
        "/api/v1/runs", json={"workflow_key": "fluxo"}, headers=api.headers(tenant_id=TENANT)
    )
    assert run.status_code == 202, run.text
    done = await wait_for_status(api, run.json()["run_id"], {"COMPLETED", "FAILED"})
    assert done["status"] == "COMPLETED", done.get("error")
