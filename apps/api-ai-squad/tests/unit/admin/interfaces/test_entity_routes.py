"""The six admin routes of each entity over the in-memory library (A10).

A bare FastAPI app with the real problem handlers, the real token authenticator and the
admin use cases over ``LibraryStore``: what is checked here is the HTTP contract (paths,
status codes, aliases, problem extensions, gate order), not the persistence.
"""

from typing import Any

import httpx
import jsonschema
import pytest

from app.shared.interfaces.http.problems import PROBLEM_JSON
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import (
    InMemoryExecutableWorkflowView,
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
)
from tests.fakes.tokens import TokenIssuer

from .admin_http import BASE, Env, admin_use_cases, make_app

METHOD: dict[str, Any] = {"slug": "swot", "name": "SWOT", "kind": "technique", "body": "Liste."}
AGENT: dict[str, Any] = {
    "slug": "analista",
    "name": "Analista",
    "archetype": "expert",
    "persona": "Você é cético.",
    "group": "Risco",
    "methods": [{"method_slug": "swot", "ordinal": 0}],
    "max_tool_calls": 2,
}


async def _create(env: Env, path: str, body: dict[str, Any], **kw: Any) -> httpx.Response:
    return await env.http.post(f"{BASE}/{path}", json=body, headers=env.admin(**kw))


# ─────────────────────────────── CRUD ───────────────────────────────


async def test_create_returns_201_location_and_the_save_result(env: Env) -> None:
    response = await _create(env, "methods", METHOD)
    assert response.status_code == 201
    assert response.headers["location"] == f"{BASE}/methods/swot"
    assert response.json() == {
        "slug": "swot",
        "version": 1,
        "status": "published",
        "action": "created",
    }


async def test_sheet_is_the_body_plus_metadata_with_group_alias(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    sheet = (await env.http.get(f"{BASE}/agents/analista", headers=env.admin())).json()
    assert sheet["group"] == "Risco"
    assert "group_label" not in sheet
    assert "model" not in sheet
    assert sheet["persona"] == "Você é cético."
    assert sheet["max_tool_calls"] == 2
    assert sheet["methods"] == [{"method_slug": "swot", "ordinal": 0, "purpose": None, "modes": []}]
    assert (sheet["version"], sheet["status"]) == (1, "published")


async def test_get_then_put_the_same_sheet_is_unchanged(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    sheet = (await env.http.get(f"{BASE}/agents/analista", headers=env.admin())).json()
    body = {
        k: v
        for k, v in sheet.items()
        if k not in {"version", "status", "updated_at", "published_at"}
    }
    response = await env.http.put(f"{BASE}/agents/analista", json=body, headers=env.admin())
    assert response.status_code == 200
    assert response.json()["action"] == "unchanged"


async def test_put_with_changes_creates_the_next_published_version(env: Env) -> None:
    await _create(env, "methods", METHOD)
    response = await env.http.put(
        f"{BASE}/methods/swot",
        json={**METHOD, "body": "Liste com evidências."},
        headers=env.admin(),
    )
    assert response.json() == {
        "slug": "swot",
        "version": 2,
        "status": "published",
        "action": "new_version",
    }


async def test_list_is_paged_by_cursor_and_never_shows_the_persona(env: Env) -> None:
    await _create(env, "methods", METHOD)
    for slug in ("a1", "a2", "a3"):
        await _create(env, "agents", {**AGENT, "slug": slug, "name": slug})
    first = (await env.http.get(f"{BASE}/agents?limit=2", headers=env.admin())).json()
    assert [i["slug"] for i in first["items"]] == ["a1", "a2"]
    assert first["items"][0]["group"] == "Risco"
    assert "persona" not in first["items"][0]
    second = (
        await env.http.get(
            f"{BASE}/agents",
            params={"limit": 2, "cursor": first["next_cursor"]},
            headers=env.admin(),
        )
    ).json()
    assert [i["slug"] for i in second["items"]] == ["a3"]
    assert second["next_cursor"] is None


async def test_archive_in_use_is_409_with_referenced_by(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    response = await env.http.delete(f"{BASE}/methods/swot", headers=env.admin())
    assert response.status_code == 409
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    problem = response.json()
    assert problem["code"] == "in_use"
    assert problem["referenced_by"] == [{"entity": "agent", "slug": "analista", "name": "Analista"}]


async def test_archive_then_restore(env: Env) -> None:
    await _create(env, "methods", METHOD)
    assert (await env.http.delete(f"{BASE}/methods/swot", headers=env.admin())).status_code == 204
    assert (await env.http.get(f"{BASE}/methods/swot", headers=env.admin())).status_code == 404
    again = await _create(env, "methods", METHOD)
    assert again.status_code == 409
    assert again.json()["code"] == "slug_archived"
    restored = await env.http.post(f"{BASE}/methods/swot/restore", headers=env.admin())
    assert restored.status_code == 200
    assert restored.json()["slug"] == "swot"
    twice = await env.http.post(f"{BASE}/methods/swot/restore", headers=env.admin())
    assert twice.status_code == 404


async def test_missing_references_are_one_422_with_every_problem(env: Env) -> None:
    body = {
        **AGENT,
        "methods": [{"method_slug": "nope", "ordinal": 0}],
        "dossiers": [{"dossier_slug": "ghost"}],
    }
    response = await _create(env, "agents", body)
    assert response.status_code == 422
    problem = response.json()
    assert problem["code"] == "invalid_reference"
    assert len(problem["problems"]) == 2


async def test_library_rule_violation_is_422_with_problems(env: Env) -> None:
    response = await _create(env, "methods", {**METHOD, "slug": "Bad Slug"})
    assert response.status_code == 422
    assert response.json()["problems"]


async def test_put_with_a_different_slug_is_422(env: Env) -> None:
    await _create(env, "methods", METHOD)
    response = await env.http.put(
        f"{BASE}/methods/swot", json={**METHOD, "slug": "outro"}, headers=env.admin()
    )
    assert response.status_code == 422


async def test_put_of_a_missing_item_is_404(env: Env) -> None:
    response = await env.http.put(f"{BASE}/methods/swot", json=METHOD, headers=env.admin())
    assert response.status_code == 404


async def test_dossier_sheet_has_id_and_ingestion_status_and_keeps_slices(env: Env) -> None:
    body = {
        "slug": "mercado",
        "name": "Mercado",
        "slices": [{"filename": "a.md", "slice": "A", "ordinal": 0, "body": "texto"}],
    }
    assert (await _create(env, "dossiers", body)).status_code == 201
    sheet = (await env.http.get(f"{BASE}/dossiers/mercado", headers=env.admin())).json()
    assert isinstance(sheet["id"], int)
    assert sheet["ingestion_status"] is None
    env.sync.statuses[sheet["id"]] = "READY"
    sheet = (await env.http.get(f"{BASE}/dossiers/mercado", headers=env.admin())).json()
    assert sheet["ingestion_status"] == "READY"
    assert [c[0] for c in env.sync.calls] == [sheet["id"]]
    assert [s["filename"] for s in sheet["slices"]] == ["a.md"]
    dropped = await env.http.put(
        f"{BASE}/dossiers/mercado", json={**body, "slices": []}, headers=env.admin()
    )
    assert dropped.status_code == 422
    listed = (await env.http.get(f"{BASE}/dossiers", headers=env.admin())).json()
    assert listed["items"][0]["slices_count"] == 1


async def test_squad_create_and_summary(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    squad = {
        "slug": "comite",
        "name": "Comitê",
        "roles": [{"role_id": "r", "ordinal": 0}],
        "phases": [
            {"phase_id": "p1", "ordinal": 0, "participants": ["r"], "completion_criteria": "ok"}
        ],
        "members": [{"agent_slug": "analista", "role_id": "r", "ordinal": 0}],
    }
    assert (await _create(env, "squads", squad)).status_code == 201
    sheet = (await env.http.get(f"{BASE}/squads/comite", headers=env.admin())).json()
    assert sheet["phases"][0]["completion_criteria"] == "ok"
    assert sheet["phases"][0]["hitl"] == "nunca"
    assert "quality_gate_judge_model" not in sheet
    listed = (await env.http.get(f"{BASE}/squads", headers=env.admin())).json()
    assert listed["items"][0] == {
        **{k: listed["items"][0][k] for k in ("updated_at", "description")},
        "slug": "comite",
        "name": "Comitê",
        "version": 1,
        "status": "published",
        "origin": "panel",
        "members_count": 1,
    }


def _squad_with_inject(*values: int | None) -> dict[str, Any]:
    return {
        "slug": "comite",
        "name": "Comitê",
        "roles": [{"role_id": "r", "ordinal": 0}],
        "phases": [
            {"phase_id": f"p{i}", "ordinal": i, "participants": ["r"], "inject_methods": v}
            for i, v in enumerate(values)
        ],
        "members": [{"agent_slug": "analista", "role_id": "r", "ordinal": 0}],
    }


async def test_squad_phase_inject_methods_null_zero_and_n_are_kept(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    assert (await _create(env, "squads", _squad_with_inject(None, 0, 3))).status_code == 201
    sheet = (await env.http.get(f"{BASE}/squads/comite", headers=env.admin())).json()
    assert [p["inject_methods"] for p in sheet["phases"]] == [None, 0, 3]

    changed = _squad_with_inject(2, None, 0)
    response = await env.http.put(f"{BASE}/squads/comite", json=changed, headers=env.admin())
    assert response.status_code == 200
    sheet = (await env.http.get(f"{BASE}/squads/comite", headers=env.admin())).json()
    assert [p["inject_methods"] for p in sheet["phases"]] == [2, None, 0]


async def test_squad_phase_inject_methods_omitted_reads_as_null(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    squad = _squad_with_inject(None)
    del squad["phases"][0]["inject_methods"]
    assert (await _create(env, "squads", squad)).status_code == 201
    sheet = (await env.http.get(f"{BASE}/squads/comite", headers=env.admin())).json()
    assert sheet["phases"][0]["inject_methods"] is None


async def test_squad_phase_negative_inject_methods_is_422_with_the_field_path(env: Env) -> None:
    await _create(env, "methods", METHOD)
    await _create(env, "agents", AGENT)
    await _create(env, "squads", _squad_with_inject(None))
    response = await env.http.put(
        f"{BASE}/squads/comite", json=_squad_with_inject(-1), headers=env.admin()
    )
    assert response.status_code == 422
    problem = response.json()
    assert problem["code"] == "validation_error"
    assert [(e["loc"], e["type"]) for e in problem["errors"]] == [
        (["body", "phases", 0, "inject_methods"], "greater_than_equal")
    ]


async def test_customer_header_acts_on_that_customer_library(env: Env) -> None:
    assert (await _create(env, "methods", METHOD, customer="acme")).status_code == 201
    shared = (await env.http.get(f"{BASE}/methods", headers=env.admin())).json()
    acme = (await env.http.get(f"{BASE}/methods", headers=env.admin("acme"))).json()
    assert shared["items"] == []
    assert [i["slug"] for i in acme["items"]] == ["swot"]
    # The shared library may reuse the slug of a customer one.
    assert (await _create(env, "methods", METHOD)).status_code == 201


# ─────────────────────────────── gates ───────────────────────────────


async def test_gate_order_401_then_403_then_422(env: Env) -> None:
    invalid = {"slug": "x", "model": "gpt"}
    anonymous = await env.http.post(f"{BASE}/agents", json=invalid)
    assert anonymous.status_code == 401
    member = await env.http.post(
        f"{BASE}/agents", json=invalid, headers=env.issuer.bearer(roles=("mjv-member",))
    )
    assert member.status_code == 403
    admin = await env.http.post(f"{BASE}/agents", json=invalid, headers=env.admin())
    assert admin.status_code == 422


async def test_reads_also_require_mjv_admin(env: Env) -> None:
    response = await env.http.get(
        f"{BASE}/methods", headers=env.issuer.bearer(roles=("mjv-member",))
    )
    assert response.status_code == 403


@pytest.mark.parametrize("field", ["model", "tenant_id", "origin", "content_hash"])
async def test_server_stamped_fields_are_rejected(env: Env, field: str) -> None:
    response = await _create(env, "agents", {**AGENT, field: "x"})
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


# ─────────────────────────────── OpenAPI ───────────────────────────────


def _resolve(spec: dict[str, Any], schema: dict[str, Any]) -> dict[str, Any]:
    ref = schema.get("$ref")
    if not isinstance(ref, str):
        return schema
    resolved: dict[str, Any] = spec["components"]["schemas"][ref.rsplit("/", 1)[-1]]
    return resolved


def _has_example(spec: dict[str, Any], media: dict[str, Any]) -> bool:
    if "example" in media or "examples" in media:
        return True
    schema = _resolve(spec, media.get("schema", {}))
    return "example" in schema or "examples" in schema


def test_openapi_documents_every_admin_route_with_valid_examples(issuer: TokenIssuer) -> None:
    store = LibraryStore()
    app = make_app(
        issuer,
        admin_use_cases(
            store,
            RecordingCatalogChangeListener(),
            RecordingDossierSliceSync(),
            InMemoryExecutableWorkflowView(),
        ),
    )
    spec = app.openapi()
    missing: list[str] = []
    for path, operations in spec["paths"].items():
        for method, operation in operations.items():
            where = f"{method.upper()} {path}"
            assert operation.get("summary"), where
            for media in operation.get("requestBody", {}).get("content", {}).values():
                if not _has_example(spec, media):
                    missing.append(f"{where} request")
            for status_code, response in operation["responses"].items():
                if not status_code.startswith("2"):
                    continue
                for media in response.get("content", {}).values():
                    if not _has_example(spec, media):
                        missing.append(f"{where} {status_code}")
    assert missing == []
    for name, schema in spec["components"]["schemas"].items():
        for example in schema.get("examples", []):
            document = {**schema, "components": spec["components"]}
            errors = list(jsonschema.Draft202012Validator(document).iter_errors(example))
            assert errors == [], name
