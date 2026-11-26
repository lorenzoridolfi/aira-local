"""Store do catálogo (`store_catalog`) contra Postgres real — marcado `pg`.

O `prepared_db` recria o schema `crew` via Alembic (que também **semeia** o catálogo a
partir de `catalog_seed`). Estes testes exercitam a leitura: shape camelCase, ordenação,
filtro por status, ausência → None e a capability (seed vazio ⇒ False).

Fora do gate default (precisa de `AI_SQUAD_TEST_DB` + `-m pg`).
"""

import pytest

import catalog_seed
import store_catalog

pytestmark = pytest.mark.pg


async def test_list_experts_shape_and_order(prepared_db):
    experts = await store_catalog.list_experts()
    assert len(experts) == len(catalog_seed.EXPERTS)
    # Ordem preservada (ordinal = ordem do seed).
    assert [e["id"] for e in experts] == [e["id"] for e in catalog_seed.EXPERTS]
    first = experts[0]
    # Campos obrigatórios sempre presentes; camelCase.
    for key in ("id", "name", "role", "description", "traits", "sexo", "idade", "tone", "skills"):
        assert key in first
    assert isinstance(first["traits"], list)
    assert isinstance(first["skills"], list)


async def test_get_expert_and_missing(prepared_db):
    seed_expert = catalog_seed.EXPERTS[0]
    got = await store_catalog.get_expert(seed_expert["id"])
    assert got is not None
    assert got["id"] == seed_expert["id"]
    # Skills desserializadas com folders/files como listas.
    if got["skills"]:
        sk = got["skills"][0]
        assert isinstance(sk["files"], list)
        assert isinstance(sk["folders"], list)
    assert await store_catalog.get_expert("inexistente-xyz") is None


async def test_list_squads_default_live_and_filter(prepared_db):
    live = await store_catalog.list_squads("live")
    preview = await store_catalog.list_squads("preview")
    allq = await store_catalog.list_squads("all")
    seed_live = [q for q in catalog_seed.SQUADS if q.get("status", "live") == "live"]
    seed_preview = [q for q in catalog_seed.SQUADS if q.get("status") == "preview"]
    assert len(live) == len(seed_live)
    assert len(preview) == len(seed_preview)
    assert len(allq) == len(catalog_seed.SQUADS)
    assert all(q["status"] == "live" for q in live)
    assert all(q["status"] == "preview" for q in preview)


async def test_squad_shape_members_and_engine_slug(prepared_db):
    squads = await store_catalog.list_squads("all")
    by_id = {q["id"]: q for q in squads}
    for seed_q in catalog_seed.SQUADS:
        got = by_id[seed_q["id"]]
        for key in ("id", "name", "mission", "status", "leadId", "leadTitle", "keywords", "members"):
            assert key in got, (seed_q["id"], key)
        assert [m["expertId"] for m in got["members"]] == [m["expert_id"] for m in seed_q.get("members", [])]
        if seed_q.get("engine_slug"):
            assert got["engineSlug"] == seed_q["engine_slug"]


async def test_get_squad_missing(prepared_db):
    assert await store_catalog.get_squad("nao-existe") is None


async def test_suggestion_and_triage_script(prepared_db):
    sug = await store_catalog.get_active_suggestion()
    if catalog_seed.SUGGESTIONS:
        assert sug == {"squadId": catalog_seed.SUGGESTIONS[0]["squad_id"],
                       "message": catalog_seed.SUGGESTIONS[0]["message"]}
    script = await store_catalog.get_triage_script()
    assert script["analysis"] == catalog_seed.TRIAGE_SCRIPT["analysis"]
    assert script["match"] == catalog_seed.TRIAGE_SCRIPT["match"]
    assert script["finalize"] == catalog_seed.TRIAGE_SCRIPT["finalize"]
    assert script["checkpoint"] == catalog_seed.TRIAGE_SCRIPT["checkpoint"]


async def test_edit_grant_empty_seed_is_false(prepared_db):
    # Seed vazio (decisão do usuário): qualquer sub ⇒ False.
    assert await store_catalog.get_edit_grant("qualquer-sub") is False
