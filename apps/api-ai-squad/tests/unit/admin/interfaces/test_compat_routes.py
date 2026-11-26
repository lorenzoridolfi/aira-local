"""Studio compatibility routes over the in-memory library (the e2e suite covers the rest)."""

from dataclasses import replace

from app.modules.admin.domain.entities import (
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    EntityKind,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.pagination import MAX_PAGE_SIZE
from tests.unit.admin.application.use_cases.conftest import agent, dossier, method, piece, squad

from .admin_http import Env

ACME = LibraryScope.of_customer("acme")


async def test_v3_list_returns_every_page_as_a_bare_list(env: Env) -> None:
    total = MAX_PAGE_SIZE + 5
    for n in range(total):
        env.store.seed(method(f"m{n:03d}"))
    response = await env.http.get("/squad/v1/methods", headers=env.admin())
    assert response.status_code == 200
    body = response.json()
    assert isinstance(body, list) and len(body) == total
    assert [m["slug"] for m in body] == sorted(f"m{n:03d}" for n in range(total))


async def test_compat_routes_require_mjv_admin(env: Env) -> None:
    env.store.seed(method())
    assert (await env.http.get("/squad/v1/methods")).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    for path in (
        "/squad/v1/methods",
        "/squad/v1/methods/swot/usage",
        "/squad/v1/dossiers",
        "/squad/v1/dossiers/mercado/slices/a.md",
    ):
        assert (await env.http.get(path, headers=member)).status_code == 403, path


async def test_v1_methods_list_carries_the_shelf_fields(env: Env) -> None:
    env.store.seed(method("swot", sources=("Humphrey",), modes=("rapido",), body="Força"))
    [item] = (await env.http.get("/squad/v1/methods", headers=env.admin())).json()
    assert set(item) == {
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
    assert (item["sources"], item["modes"], item["size"], item["shared"]) == (
        ["Humphrey"],
        ["rapido"],
        len("Força".encode()),  # bytes, not characters
        True,
    )


async def test_v1_methods_with_customer_header_add_the_customer_library(env: Env) -> None:
    env.store.seed(method("own"), scope=ACME)
    env.store.seed(method("swot", name="Do cliente"), scope=ACME)
    env.store.seed(method("swot"))
    env.store.seed(method("shared"))
    listed = (await env.http.get("/squad/v1/methods", headers=env.admin("acme"))).json()
    assert [(m["slug"], m["shared"], m["name"]) for m in listed] == [
        ("own", False, "OWN"),
        ("shared", True, "SHARED"),
        ("swot", False, "Do cliente"),
    ]
    alone = (await env.http.get("/squad/v1/methods", headers=env.admin())).json()
    assert [(m["slug"], m["shared"]) for m in alone] == [("shared", True), ("swot", True)]
    blank = (await env.http.get("/squad/v1/methods", headers=env.admin("  "))).json()
    assert [m["slug"] for m in blank] == ["shared", "swot"]


async def test_v1_method_sheet_looks_in_the_customer_library_first(env: Env) -> None:
    env.store.seed(method("swot", name="Do cliente"), scope=ACME)
    env.store.seed(method("swot"))
    env.store.seed(method("own"), scope=ACME)
    own = await env.http.get("/squad/v1/methods/swot", headers=env.admin("acme"))
    assert own.status_code == 200 and own.json()["name"] == "Do cliente"
    assert "shared" not in own.json() and "body" in own.json()
    shared = await env.http.get("/squad/v1/methods/swot", headers=env.admin())
    assert shared.json()["name"] == "SWOT"
    assert (
        await env.http.get("/squad/v1/methods/own", headers=env.admin("acme"))
    ).status_code == 200
    assert (await env.http.get("/squad/v1/methods/own", headers=env.admin())).status_code == 404
    missing = await env.http.get("/squad/v1/methods/nenhum", headers=env.admin("acme"))
    assert missing.status_code == 404 and missing.json()["detail"]


async def test_v1_other_entities_ignore_the_customer_header(env: Env) -> None:
    env.store.seed(agent("own"), scope=ACME)
    env.store.seed(agent("shared"))
    listed = await env.http.get("/squad/v1/agents", headers=env.admin("acme"))
    assert [a["slug"] for a in listed.json()] == ["shared"]
    assert "shared" not in listed.json()[0]
    assert (
        await env.http.get("/squad/v1/agents/own", headers=env.admin("acme"))
    ).status_code == 404
    usage = await env.http.get("/squad/v1/agents/shared/usage", headers=env.admin())
    assert usage.status_code == 404  # the usage route is the methods' only


async def test_v1_method_usage_names_agents_as_expert(env: Env) -> None:
    env.store.seed(method("swot"))
    env.store.seed(agent(methods=(AgentMethodLink("swot", 0),)))
    usage = await env.http.get("/squad/v1/methods/swot/usage", headers=env.admin())
    assert usage.json() == {
        "referenciado_por": [{"entidade": "expert", "slug": "analista", "name": "Analista"}]
    }
    refused = await env.http.delete("/squad/v1/methods/swot", headers=env.admin())
    assert refused.status_code == 409
    assert refused.json()["referenciado_por"][0]["entidade"] == "expert"
    assert env.store.identity(EntityKind.METHOD, "swot") > 0
    missing = await env.http.get("/squad/v1/methods/nenhum/usage", headers=env.admin())
    assert missing.status_code == 404


async def test_v1_method_usage_with_customer_header_finds_the_customer_copy(env: Env) -> None:
    env.store.seed(method("own"), scope=ACME)
    usage = await env.http.get("/squad/v1/methods/own/usage", headers=env.admin("acme"))
    assert usage.status_code == 200 and usage.json() == {"referenciado_por": []}
    assert (
        await env.http.get("/squad/v1/methods/own/usage", headers=env.admin())
    ).status_code == 404


async def test_studio_methods_routes_are_gone(env: Env) -> None:
    env.store.seed(method("swot"))
    for path in ("/squad/studio/methods", "/squad/studio/methods/swot"):
        assert (await env.http.get(path, headers=env.admin())).status_code == 404, path


# ═══════════════════════════════ /squad/v1/dossiers (AD-18) ═══════════════════════════════


async def test_v1_dossiers_list_carries_the_library_fields(env: Env) -> None:
    env.store.seed(
        dossier("mercado", piece("b.md", "Força", ordinal=1), piece("a.md", ordinal=0)),
    )
    env.store.seed(dossier("own"), scope=ACME)
    listed = (await env.http.get("/squad/v1/dossiers", headers=env.admin("acme"))).json()
    assert [d["slug"] for d in listed] == ["mercado"]  # always the shared library
    [item] = listed
    assert set(item) == {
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
    assert (item["slices_count"], item["origin"]) == (2, "panel")
    assert [(s["filename"], s["ordinal"], s["size"], s["updated_at"]) for s in item["slices"]] == [
        ("a.md", 0, len(b"texto"), None),
        ("b.md", 1, len("Força".encode()), None),
    ]
    assert all("body" not in s for s in item["slices"])


async def test_v1_dossier_slice_get_and_put(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md", "Juros.")))
    base = "/squad/v1/dossiers/mercado/slices"
    got = await env.http.get(f"{base}/a.md", headers=env.admin())
    assert got.json() == {
        "dossier": "mercado",
        "filename": "a.md",
        "slice": "a",
        "body": "Juros.",
        "description": None,
    }
    assert (await env.http.get(f"{base}/z.md", headers=env.admin())).status_code == 404
    new = await env.http.put(
        f"{base}/b.md", json={"slice": "B", "body": "Novo"}, headers=env.admin()
    )
    assert new.status_code == 201 and new.json()["acao"] == "criar_identidade"
    edited = await env.http.put(
        f"{base}/a.md", json={"slice": "A", "body": "Outro"}, headers=env.admin()
    )
    assert edited.status_code == 200 and edited.json()["filename"] == "a.md"
    with_ordinal = await env.http.put(
        f"{base}/c.md", json={"slice": "C", "body": "c", "ordinal": 9}, headers=env.admin()
    )
    assert with_ordinal.status_code == 422
    [item] = (await env.http.get("/squad/v1/dossiers", headers=env.admin())).json()
    assert [(s["filename"], s["ordinal"]) for s in item["slices"]] == [("a.md", 0), ("b.md", 1)]


async def test_v1_dossier_slice_description_is_saved_kept_and_cleared(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md", "Juros.")))
    url = "/squad/v1/dossiers/mercado/slices/a.md"

    async def description() -> object:
        got = await env.http.get(url, headers=env.admin())
        [item] = (await env.http.get("/squad/v1/dossiers", headers=env.admin())).json()
        assert item["slices"][0]["description"] == got.json()["description"]
        return got.json()["description"]

    saved = {"slice": "a", "body": "Juros.", "description": "Taxas do BC"}
    assert (await env.http.put(url, json=saved, headers=env.admin())).status_code == 200
    assert await description() == "Taxas do BC"
    # Left out (an upload, a rename): the current description stays.
    renamed = {"slice": "A", "body": "Juros."}
    assert (await env.http.put(url, json=renamed, headers=env.admin())).status_code == 200
    assert await description() == "Taxas do BC"
    # Sent blank: cleared.
    cleared = {"slice": "A", "body": "Juros.", "description": "  "}
    assert (await env.http.put(url, json=cleared, headers=env.admin())).status_code == 200
    assert await description() is None


async def test_v1_dossier_slice_delete_takes_it_out_and_frees_the_name(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md", "Juros."), piece("b.md", ordinal=1)))
    base = "/squad/v1/dossiers/mercado/slices"
    gone = await env.http.delete(f"{base}/a.md", headers=env.admin())
    assert gone.status_code == 204
    assert (await env.http.get(f"{base}/a.md", headers=env.admin())).status_code == 404
    assert (await env.http.delete(f"{base}/a.md", headers=env.admin())).status_code == 404
    [item] = (await env.http.get("/squad/v1/dossiers", headers=env.admin())).json()
    assert [s["filename"] for s in item["slices"]] == ["b.md"]
    assert [names for _, names in env.sync.removed] == [("a.md",)]
    # The dossier saves without listing it, and the name is free for a new document.
    body = {
        "slug": "mercado",
        "name": "Mercado",
        "slices": [{"filename": "b.md", "slice": "b", "ordinal": 1, "body": "texto"}],
    }
    kept = await env.http.put("/squad/v1/dossiers/mercado", json=body, headers=env.admin())
    assert kept.status_code == 200, kept.text
    again = await env.http.put(
        f"{base}/a.md", json={"slice": "A", "body": "Nova"}, headers=env.admin()
    )
    assert again.status_code == 201


async def test_v1_dossier_slice_delete_declared_by_an_agent_is_409(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md"), piece("b.md", ordinal=1)))
    link = AgentDossierLink("mercado", (AgentSliceLink("a.md"),))
    env.store.seed(agent("analista", dossiers=(link,)))
    env.store.seed(agent("geral", dossiers=(AgentDossierLink("mercado"),)))
    base = "/squad/v1/dossiers/mercado/slices"
    refused = await env.http.delete(f"{base}/a.md", headers=env.admin())
    assert refused.status_code == 409
    assert refused.json()["referenciado_por"] == [
        {"entidade": "expert", "slug": "analista", "name": "Analista"}
    ]
    # Using the whole dossier does not block: that agent just stops seeing the file.
    assert (await env.http.delete(f"{base}/b.md", headers=env.admin())).status_code == 204


async def test_v1_dossier_slice_move_keeps_the_agent_link(env: Env) -> None:
    env.store.seed(dossier("mercado", replace(piece("a.md", "Juros."), description="Taxas")))
    env.store.seed(dossier("tese", piece("x.md")))
    env.store.seed(
        agent("analista", dossiers=(AgentDossierLink("mercado", (AgentSliceLink("a.md"),)),))
    )
    moved = await env.http.post(
        "/squad/v1/dossiers/mercado/slices/a.md/move", json={"para": "tese"}, headers=env.admin()
    )
    assert moved.status_code == 204
    got = await env.http.get("/squad/v1/dossiers/tese/slices/a.md", headers=env.admin())
    assert (got.json()["body"], got.json()["description"]) == ("Juros.", "Taxas")
    old = await env.http.get("/squad/v1/dossiers/mercado/slices/a.md", headers=env.admin())
    assert old.status_code == 404
    # Same slice, same edge: the agent that declared it now blocks removing it in the target.
    refused = await env.http.delete("/squad/v1/dossiers/tese/slices/a.md", headers=env.admin())
    assert refused.status_code == 409
    assert [r["slug"] for r in refused.json()["referenciado_por"]] == ["analista"]
    assert [names for _, names in env.sync.removed] == [("a.md",)]
    assert [c.slice.filename for _, _, changes in env.sync.calls for c in changes][-1] == "a.md"


async def test_v1_dossier_slice_move_refusals(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md")))
    env.store.seed(dossier("tese", piece("a.md")))
    url = "/squad/v1/dossiers/mercado/slices/a.md/move"
    clash = await env.http.post(url, json={"para": "tese"}, headers=env.admin())
    assert clash.status_code == 409 and "already exists" in clash.text
    missing = await env.http.post(url, json={"para": "nada"}, headers=env.admin())
    assert missing.status_code == 404
    same = await env.http.post(url, json={"para": "mercado"}, headers=env.admin())
    assert same.status_code == 422
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.post(url, json={"para": "tese"}, headers=member)).status_code == 403
    assert (await env.http.delete(url.removesuffix("/move"), headers=member)).status_code == 403


async def test_v1_dossier_archive_in_use_is_409_referenciado_por(env: Env) -> None:
    env.store.seed(dossier("mercado"))
    env.store.seed(agent("analista"))
    env.store.seed(replace(squad(), seats=(SquadSeat(0, "analista", dossier_slug="mercado"),)))
    refused = await env.http.delete("/squad/v1/dossiers/mercado", headers=env.admin())
    assert refused.status_code == 409
    body = refused.json()
    assert "bloqueadores" not in body and body["detail"]
    assert body["referenciado_por"] == [{"entidade": "squad", "slug": "comite", "name": "Comite"}]


async def test_v1_other_entities_keep_the_plain_summary(env: Env) -> None:
    env.store.seed(agent("analista"))
    [item] = (await env.http.get("/squad/v1/agents", headers=env.admin())).json()
    assert "slices" not in item and "origin" not in item
    gone = await env.http.get("/squad/v1/agents/analista/slices/a.md", headers=env.admin())
    assert gone.status_code == 404  # the slice routes are the dossiers' only


async def test_studio_dossiers_routes_are_gone(env: Env) -> None:
    env.store.seed(dossier("mercado", piece("a.md")))
    for path in ("/squad/studio/dossiers", "/squad/studio/dossiers/mercado/slices/a.md"):
        assert (await env.http.get(path, headers=env.admin())).status_code == 404, path


async def test_v1_squad_create_registers_a_draft(env: Env) -> None:
    """AD-21: the Studio's "create squad" is born a v1 draft; the PUT keeps rewriting it."""
    body = {"slug": "squad-novo", "name": "Novo squad"}
    created = await env.http.post("/squad/v1/squads", json=body, headers=env.admin())
    assert created.status_code == 201, created.text
    assert created.json() == {
        "slug": "squad-novo",
        "version": 1,
        "status": "draft",
        "acao": "criar_identidade",
    }
    identity = env.store.identity(EntityKind.SQUAD, "squad-novo")
    assert env.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    [item] = (await env.http.get("/squad/v1/squads", headers=env.admin())).json()
    assert (item["slug"], item["status"]) == ("squad-novo", "draft")
    sheet = (await env.http.get("/squad/v1/squad/squad-novo", headers=env.admin())).json()
    assert sheet["status"] == "draft"

    again = await env.http.post("/squad/v1/squads", json=body, headers=env.admin())
    assert again.status_code == 409

    edited = {**body, "description": "decide algo"}
    saved = await env.http.put("/squad/v1/squads/squad-novo", json=edited, headers=env.admin())
    assert saved.json() == {
        "slug": "squad-novo",
        "version": 1,
        "status": "draft",
        "acao": "salvar_rascunho",
    }
    assert env.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]


LAYOUT = {
    "cabecalho": "cabecalho-da-crise",
    "abas": [{"value": "rec", "label": "Recomendação", "modulos": ["veredito", ["a", "b"]]}],
}


async def test_v1_squad_keeps_the_deliverable_layout_the_author_chose(env: Env) -> None:
    """v4_0013: the tabs and modules of the deliverable go to the version and come back."""
    body = {"slug": "comite-novo", "name": "Comitê", "deliverable_layout": LAYOUT}
    created = await env.http.post("/squad/v1/squads", json=body, headers=env.admin())
    assert created.status_code == 201, created.text

    sheet = (await env.http.get("/squad/v1/squad/comite-novo", headers=env.admin())).json()
    assert sheet["deliverable_layout"] == LAYOUT

    cleared = await env.http.put(
        "/squad/v1/squads/comite-novo",
        json={**body, "deliverable_layout": None},
        headers=env.admin(),
    )
    assert cleared.status_code == 200, cleared.text
    sheet = (await env.http.get("/squad/v1/squad/comite-novo", headers=env.admin())).json()
    assert sheet["deliverable_layout"] is None


async def test_v1_squad_rejects_a_malformed_deliverable_layout(env: Env) -> None:
    body = {"slug": "comite-novo", "name": "Comitê", "deliverable_layout": {"abas": []}}
    refused = await env.http.post("/squad/v1/squads", json=body, headers=env.admin())
    assert refused.status_code == 422


async def test_v1_other_entities_are_still_created_published(env: Env) -> None:
    created = await env.http.post(
        "/squad/v1/methods",
        json={"slug": "swot", "name": "SWOT", "kind": "technique"},
        headers=env.admin(),
    )
    assert created.json()["status"] == "published"


async def test_v1_templates_lists_the_readouts_the_library_has(env: Env) -> None:
    """22/10: the Studio offers only templates the database has (no 422 on save)."""
    env.store.seed_visual_artifact("library/visual-artifacts/readout-b.html", "readout")
    env.store.seed_visual_artifact("library/visual-artifacts/readout-a.html", "readout")
    env.store.seed_visual_artifact("library/visual-artifacts/_readout.html", "partial")

    listed = await env.http.get("/squad/v1/templates", headers=env.admin())

    assert listed.status_code == 200, listed.text
    assert listed.json() == [
        {"path": "library/visual-artifacts/readout-a.html"},
        {"path": "library/visual-artifacts/readout-b.html"},
    ]
