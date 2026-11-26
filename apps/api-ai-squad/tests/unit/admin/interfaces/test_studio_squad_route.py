"""``PUT /squad/studio/squads/{slug}`` over the in-memory library (spec SSP-01..06).

The HTTP contract: the ``SquadDoPainel`` body (``extra="forbid"``, defaults, blank name), its
translation to the v4 squad (members, ``hitl``, synthesizer, ``recipe_origin``), the merge
with the current sheet (AD-16), ``acao`` in the vocabulary of ``writer.gravar_squad`` and the
gates (401/403, ``x-customer-id``). The e2e suite covers the SQL side.
"""

import copy
from typing import Any

import httpx

from app.modules.admin.domain.entities import (
    Archetype,
    EntityKind,
    HumanReview,
    SquadBody,
    SquadPhase,
    SquadRole,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.scope import LibraryScope
from tests.unit.admin.application.use_cases.conftest import agent, dossier, squad

from .admin_http import Env

PATH = "/squad/studio/squads"
READOUT = "readouts/comite.html"

PANEL: dict[str, Any] = {
    "name": "  Comitê  ",
    "recipe_slug": "comite-receita",
    "synthesizer_agent": "analista",
    "roles": [{"role_id": "r", "archetype": "expert", "hint": "quem decide", "ordinal": 0}],
    "phases": [
        {"phase_id": "p1", "name": "Análise", "participants": ["r"], "hitl": True, "ordinal": 0},
        {"phase_id": "p2", "tasks": {"r": "resuma"}, "ordinal": 1},
    ],
    "members": [{"role": "r", "agent": "analista", "dossier": "mercado", "ordinal": 0}],
}


def panel(**changes: Any) -> dict[str, Any]:
    return {**copy.deepcopy(PANEL), **changes}


async def put(env: Env, body: dict[str, Any], slug: str = "comite", **kw: Any) -> httpx.Response:
    return await env.http.put(f"{PATH}/{slug}", json=body, headers=env.admin(**kw))


def seed_library(env: Env) -> None:
    env.store.seed(agent())
    env.store.seed(dossier())


async def stored(env: Env, slug: str = "comite", scope: LibraryScope | None = None) -> SquadBody:
    """The latest version written (the draft when there is one)."""
    identity = env.store.identity(EntityKind.SQUAD, slug, scope)
    versions = [v for v in env.store.state.versions.values() if v.identity_id == identity]
    body = max(versions, key=lambda v: v.version).body
    assert isinstance(body, SquadBody)
    return body


async def test_panel_body_is_translated_to_the_v4_squad(env: Env) -> None:
    seed_library(env)
    response = await put(env, PANEL)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "slug": "comite",
        "version": 1,
        "status": "draft",
        "acao": "criar_identidade",
    }
    body = await stored(env)
    assert body.name == "Comitê"  # trimmed
    assert body.recipe_origin == "comite-receita"  # recipe_origin or recipe_slug
    assert body.orchestrator_title == "Facilitador"
    assert body.language == "pt-BR"
    assert body.synthesizer_fallback_agent_slug == "analista"
    assert body.description is None and body.context is None and body.backbone is None
    # v3 roles + members → seats; participants by name → the seats they convene
    assert body.seats == (
        SquadSeat(0, "analista", Archetype.EXPERT, "quem decide", "mercado", legacy_role_id="r"),
    )
    p1, p2 = body.phases
    assert (p1.seat_ordinals, p2.seat_ordinals) == ((0,), ())
    assert (p1.hitl, p2.hitl) == (HumanReview.MANUAL, HumanReview.NEVER)
    assert p2.name is None and dict(p2.tasks) == {"r": "resuma"}


async def test_a_mandatory_validation_saves_sempre(env: Env) -> None:
    """``gate_required`` (the corpus ``pausa_obrigatoria``) wins over ``hitl``."""
    seed_library(env)
    body = panel()
    body["phases"][0]["gate_required"] = True
    body["phases"][1]["gate_required"] = False

    response = await put(env, body)

    assert response.status_code == 200, response.text
    p1, p2 = (await stored(env)).phases
    assert (p1.hitl, p2.hitl) == (HumanReview.ALWAYS, HumanReview.NEVER)


async def test_panel_in_seats_sits_the_same_agent_twice_and_leaves_a_vacancy(env: Env) -> None:
    """Wave B: ``seats`` replaces ``roles`` + ``members``, ``seat_ordinals`` replaces
    ``participants``. A draft may keep a vacant seat."""
    seed_library(env)
    body = panel(
        roles=[],
        members=[],
        seats=[
            {"ordinal": 0, "agent_slug": "analista", "archetype": "expert", "focus": "o mercado"},
            {"ordinal": 1, "agent_slug": "analista", "dossier_slug": "mercado"},
            {"ordinal": 2, "archetype": "stakeholder"},
        ],
        phases=[
            {"phase_id": "p1", "seat_ordinals": [1], "ordinal": 0},
            {"phase_id": "p2", "seat_ordinals": [], "participants_all": True, "ordinal": 1},
        ],
    )
    response = await put(env, body)
    assert response.status_code == 200, response.text
    stored_body = await stored(env)
    assert [(s.ordinal, s.agent_slug, s.dossier_slug) for s in stored_body.seats] == [
        (0, "analista", None),
        (1, "analista", "mercado"),
        (2, None, None),
    ]
    p1, p2 = stored_body.phases
    assert (p1.seat_ordinals, p2.seat_ordinals, p2.participants_all) == ((1,), (), True)


async def test_the_studio_body_of_an_agent_in_two_seats(env: Env) -> None:
    """The Studio still sends roles + members: it gives the repeated agent a seat (role) of
    its own (``assentoNovo``) and convenes it by that seat id."""
    seed_library(env)
    body = panel(
        roles=[{"role_id": "r", "ordinal": 0}, {"role_id": "r-2", "ordinal": 1}],
        members=[
            {"role": "r", "agent": "analista", "ordinal": 0},
            {"role": "r-2", "agent": "analista", "ordinal": 1},
        ],
        phases=[
            {"phase_id": "p1", "participants": ["r-2"], "tasks": {"r-2": "conteste"}, "ordinal": 0}
        ],
    )
    response = await put(env, body)
    assert response.status_code == 200, response.text
    stored_body = await stored(env)
    assert [(s.agent_slug, s.legacy_role_id) for s in stored_body.seats] == [
        ("analista", "r"),
        ("analista", "r-2"),
    ]
    assert stored_body.phases[0].seat_ordinals == (1,)


async def test_explicit_recipe_origin_wins(env: Env) -> None:
    seed_library(env)
    await put(env, panel(recipe_origin="outra-origem"))
    assert (await stored(env)).recipe_origin == "outra-origem"


async def test_acao_follows_the_draft_decision(env: Env) -> None:
    seed_library(env)
    first = await put(env, panel(members=[]))
    again = await put(env, panel(members=[]))
    changed = await put(env, PANEL)
    assert [r.json()["acao"] for r in (first, again, changed)] == [
        "criar_identidade",
        "inalterado",
        "atualizar_rascunho",
    ]
    assert [r.json()["version"] for r in (first, again, changed)] == [1, 1, 1]


async def test_published_squad_gets_a_new_draft_version(env: Env) -> None:
    seed_library(env)
    identity = env.store.seed(squad())
    response = await put(env, PANEL)
    assert response.json() == {
        "slug": "comite",
        "version": 2,
        "status": "draft",
        "acao": "criar_rascunho",
    }
    assert env.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.DRAFT),
    ]


async def test_merge_keeps_what_the_panel_does_not_carry(env: Env) -> None:
    """AD-16: ``readout_template`` and the v4-only phase fields survive (matched by
    ``phase_id``); a phase new to the squad starts without them."""
    seed_library(env)
    env.store.seed_visual_artifact(READOUT, "readout")
    current = squad(
        readout_template=READOUT,
        phases=(
            SquadPhase(
                "p1",
                0,
                task="Analisar",
                budget=4,
                consolidate="síntese",
                writer="analista",
                completion_criteria="Riscos mapeados",
            ),
        ),
    )
    env.store.seed(current)
    response = await put(env, PANEL)
    assert response.json()["acao"] == "criar_rascunho"
    body = await stored(env)
    assert body.readout_template == READOUT
    p1, p2 = body.phases
    assert (p1.task, p1.budget, p1.consolidate, p1.writer, p1.completion_criteria) == (
        "Analisar",
        4,
        "síntese",
        "analista",
        "Riscos mapeados",
    )
    assert p1.name == "Análise" and p1.hitl is HumanReview.MANUAL  # the panel's fields replace
    assert (p2.task, p2.budget, p2.completion_criteria) == (None, None, None)


def seed_inject_methods(env: Env, value: int | None) -> None:
    env.store.seed(squad(phases=(SquadPhase("p1", 0, inject_methods=value),)))


def phases_with_p1(**p1: Any) -> list[dict[str, Any]]:
    phases = copy.deepcopy(PANEL["phases"])
    phases[0].update(p1)
    return phases


async def test_inject_methods_omitted_keeps_the_current_value(env: Env) -> None:
    """MET-10: the panel without ``inject_methods`` keeps it; a new phase starts at None."""
    seed_library(env)
    seed_inject_methods(env, 2)
    assert (await put(env, PANEL)).status_code == 200
    p1, p2 = (await stored(env)).phases
    assert (p1.inject_methods, p2.inject_methods) == (2, None)


async def test_inject_methods_explicit_null_goes_back_to_all(env: Env) -> None:
    seed_library(env)
    seed_inject_methods(env, 2)
    assert (await put(env, panel(phases=phases_with_p1(inject_methods=None)))).status_code == 200
    assert (await stored(env)).phases[0].inject_methods is None


async def test_inject_methods_zero_and_n_are_written(env: Env) -> None:
    seed_library(env)
    seed_inject_methods(env, None)
    for value in (0, 3):
        response = await put(env, panel(phases=phases_with_p1(inject_methods=value)))
        assert response.status_code == 200, response.text
        assert (await stored(env)).phases[0].inject_methods == value


async def test_inject_methods_negative_is_422(env: Env) -> None:
    seed_library(env)
    response = await put(env, panel(phases=phases_with_p1(inject_methods=-1)))
    assert response.status_code == 422
    assert env.store.commits == 0


async def test_unknown_keys_are_422(env: Env) -> None:
    seed_library(env)
    for body in (
        panel(tenant_id="acme"),
        panel(origin="panel"),
        panel(readout_template=READOUT),
        panel(members=[{"role": "r", "agent": "analista", "ordinal": 0, "agent_slug": "x"}]),
        panel(phases=[{"phase_id": "p1", "ordinal": 0, "budget": 3}]),
    ):
        response = await put(env, body)
        assert response.status_code == 422, body
    assert env.store.commits == 0


async def test_blank_name_missing_recipe_or_unknown_archetype_are_422(env: Env) -> None:
    seed_library(env)
    no_recipe = panel()
    del no_recipe["recipe_slug"]
    for body in (
        panel(name="   "),
        no_recipe,
        panel(roles=[{"role_id": "r", "archetype": "chefe", "ordinal": 0}]),
    ):
        response = await put(env, body)
        assert response.status_code == 422, body
    assert env.store.commits == 0


async def test_unknown_agent_is_invalid_reference_422(env: Env) -> None:
    seed_library(env)
    body = panel(members=[{"role": "r", "agent": "fantasma", "ordinal": 0}])
    response = await put(env, body)
    assert response.status_code == 422
    assert response.json()["type"].endswith("invalid_reference")
    assert env.store.commits == 0


async def test_requires_mjv_admin(env: Env) -> None:
    seed_library(env)
    assert (await env.http.put(f"{PATH}/comite", json=PANEL)).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    response = await env.http.put(f"{PATH}/comite", json=PANEL, headers=member)
    assert response.status_code == 403
    assert env.store.commits == 0


async def test_customer_header_creates_the_squad_associated_with_the_customer(env: Env) -> None:
    # Squad audience AUD-12/D-8: no customer library for a squad; the header associates it.
    seed_library(env)
    response = await put(env, PANEL, customer="acme")
    assert response.json()["acao"] == "criar_identidade"
    identity = env.store.identity(EntityKind.SQUAD, "comite")
    assert env.store.state.identities[identity].tenant_id is None
    assert env.store.state.squad_tenants[identity] == {"acme"}
    acme = LibraryScope.of_customer("acme")
    assert (await stored(env, scope=acme)).name == "Comitê"


# ─────────────────────── POST …/suggest-experts (SSE-01..09) ───────────────────────

SUGGEST = "/squad/studio/squads/comite/suggest-experts"


def _seed_cast(env: Env) -> None:
    env.store.seed(agent("analista"))
    env.store.seed(
        squad("comite", roles=(SquadRole("r", 0), SquadRole("juiz", 1)), members=(), phases=()),
        status=VersionStatus.DRAFT,
    )


async def test_suggest_experts_answers_the_studio_contract(env: Env) -> None:
    _seed_cast(env)
    env.advisor.output = {
        "escolhas": [
            {"assento": 0, "agente": "analista", "novo": None, "motivo": "lê"},
            {"assento": 1, "agente": None, "novo": {"nome": "Juiz", "descricao": "d"}},
        ]
    }
    response = await env.http.post(SUGGEST, headers=env.admin())
    assert response.status_code == 200, response.text
    assert response.json() == {
        "suggestions": [
            {"ordinal": 0, "roleId": "r", "slug": "analista", "name": "Analista", "motivo": "lê"}
        ],
        "gaps": [{"ordinal": 1, "roleId": "juiz", "nome": "Juiz", "descricao": "d", "motivo": ""}],
    }


async def test_suggest_experts_errors_are_problem_json(env: Env) -> None:
    assert (await env.http.post(SUGGEST)).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.post(SUGGEST, headers=member)).status_code == 403
    assert (await env.http.post(SUGGEST, headers=env.admin())).status_code == 404

    _seed_cast(env)
    env.advisor.error = "provider down at https://secret"
    failed = await env.http.post(SUGGEST, headers=env.admin())
    assert failed.status_code == 502
    assert failed.json()["detail"] == "não foi possível sugerir a mesa agora"
    assert "secret" not in failed.text


PUBLISH = f"{PATH}/comite/publish"


async def test_publish_promotes_the_latest_draft(env: Env) -> None:
    seed_library(env)
    identity = env.store.seed(squad())
    await put(env, PANEL)  # a new draft (version 2) beside the published one
    response = await env.http.post(PUBLISH, headers=env.admin())
    assert response.status_code == 200, response.text
    assert response.json() == {"slug": "comite", "version": 2, "status": "published"}
    statuses = {
        v.version: v.status for v in env.store.state.versions.values() if v.identity_id == identity
    }
    assert statuses == {1: VersionStatus.PUBLISHED, 2: VersionStatus.PUBLISHED}


async def test_publish_without_draft_is_409(env: Env) -> None:
    seed_library(env)
    env.store.seed(squad())
    response = await env.http.post(PUBLISH, headers=env.admin())
    assert response.status_code == 409
    assert response.json()["code"] == "invalid_transition"


async def test_publish_blocked_draft_is_422_with_problems(env: Env) -> None:
    seed_library(env)
    await put(env, panel(phases=[]))
    response = await env.http.post(PUBLISH, headers=env.admin())
    assert response.status_code == 422, response.text
    assert response.json()["problems"]


async def test_publish_errors_are_problem_json(env: Env) -> None:
    assert (await env.http.post(PUBLISH)).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.post(PUBLISH, headers=member)).status_code == 403
    missing = await env.http.post(PUBLISH, headers=env.admin())
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_found"


UNPUBLISH = f"{PATH}/comite/unpublish"


async def test_unpublish_leaves_a_copy_of_the_published_version_as_draft(env: Env) -> None:
    seed_library(env)
    identity = env.store.seed(squad())
    response = await env.http.post(UNPUBLISH, headers=env.admin())
    assert response.status_code == 200, response.text
    assert response.json() == {"slug": "comite", "version": 2, "status": "draft"}
    assert env.store.state.identities[identity].published_version_id is None
    own = (v for v in env.store.state.versions.values() if v.identity_id == identity)
    versions = {v.version: v for v in own}
    assert versions[1].status is VersionStatus.PUBLISHED  # INV-10: never turned back
    assert versions[2].body == versions[1].body
    # And it can be published again from the panel.
    again = await env.http.post(PUBLISH, headers=env.admin())
    assert again.json() == {"slug": "comite", "version": 2, "status": "published"}


async def test_unpublish_with_a_draft_keeps_it_as_the_only_draft(env: Env) -> None:
    seed_library(env)
    identity = env.store.seed(squad())
    await put(env, PANEL)  # draft v2 beside the published v1
    response = await env.http.post(UNPUBLISH, headers=env.admin())
    assert response.json() == {"slug": "comite", "version": 2, "status": "draft"}
    statuses = {
        v.version: v.status for v in env.store.state.versions.values() if v.identity_id == identity
    }
    assert statuses == {1: VersionStatus.PUBLISHED, 2: VersionStatus.DRAFT}
    assert env.store.state.identities[identity].published_version_id is None


async def test_unpublish_errors(env: Env) -> None:
    assert (await env.http.post(UNPUBLISH)).status_code == 401
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.post(UNPUBLISH, headers=member)).status_code == 403
    assert (await env.http.post(UNPUBLISH, headers=env.admin())).status_code == 404
    seed_library(env)
    await put(env, PANEL)  # a squad that was never published
    not_published = await env.http.post(UNPUBLISH, headers=env.admin())
    assert not_published.status_code == 409
    assert not_published.json()["code"] == "invalid_transition"


async def test_a_v3_phase_citing_someone_outside_the_cast_is_422(env: Env) -> None:
    """A name no seat answers to would be dropped by ``convene`` and the phase would convene
    nobody for it in silence: the write names it instead (22/10)."""
    seed_library(env)
    body = panel(phases=[{"phase_id": "p1", "participants": ["fantasma"], "ordinal": 0}])
    response = await put(env, body)
    assert response.status_code == 422, response.text
    assert "'fantasma'" in response.text
