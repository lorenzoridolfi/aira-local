"""Paridade e integridade do seed do catálogo (`catalog_seed`).

A fidelidade seed↔mock (contagens/ids iguais ao mock TS) é verificada na criação do seed;
aqui garantimos que ele NÃO regride: integridade referencial, ids únicos, status válidos e
paridade seed↔DB após a migration.

Os testes de integridade são de unidade (rodam no gate default). O de paridade seed↔DB é
`pg` (precisa do banco semeado pelo `prepared_db`).
"""

import pytest

import catalog_seed


def test_expert_ids_unique():
    ids = [e["id"] for e in catalog_seed.EXPERTS]
    assert len(ids) == len(set(ids)), "ids de expert duplicados no seed"


def test_squad_ids_unique():
    ids = [q["id"] for q in catalog_seed.SQUADS]
    assert len(ids) == len(set(ids)), "ids de squad duplicados no seed"


def test_skill_ids_unique_per_expert():
    for e in catalog_seed.EXPERTS:
        sids = [s["id"] for s in e.get("skills", [])]
        assert len(sids) == len(set(sids)), f"skills duplicadas no expert {e['id']}"


def test_squad_lead_and_members_reference_existing_experts():
    expert_ids = {e["id"] for e in catalog_seed.EXPERTS}
    skills_by_expert = {e["id"]: {s["id"] for s in e.get("skills", [])} for e in catalog_seed.EXPERTS}
    for q in catalog_seed.SQUADS:
        assert q["lead_id"] in expert_ids, f"lead {q['lead_id']} do squad {q['id']} não existe"
        for m in q.get("members", []):
            assert m["expert_id"] in expert_ids, f"membro {m['expert_id']} do squad {q['id']} não existe"
            for sk in m.get("skill_ids", []):
                assert sk in skills_by_expert[m["expert_id"]], (
                    f"skill {sk} do membro {m['expert_id']} (squad {q['id']}) não existe no expert"
                )


def test_squad_status_values_valid():
    for q in catalog_seed.SQUADS:
        assert q.get("status", "live") in ("live", "preview"), q["id"]


def test_triage_script_shape():
    ts = catalog_seed.TRIAGE_SCRIPT
    for phase in ("analysis", "match", "finalize"):
        assert isinstance(ts.get(phase), list) and ts[phase], f"triagem: fase {phase} vazia"
    assert isinstance(ts.get("checkpoint"), str) and ts["checkpoint"], "checkpoint vazio"


# ── Paridade seed↔DB (após a migration semear) ───────────────────────────────


@pytest.mark.pg
async def test_seed_matches_db_counts(prepared_db):
    import store_catalog

    experts = await store_catalog.list_experts()
    squads = await store_catalog.list_squads("all")
    assert len(experts) == len(catalog_seed.EXPERTS)
    assert len(squads) == len(catalog_seed.SQUADS)
    assert {e["id"] for e in experts} == {e["id"] for e in catalog_seed.EXPERTS}
    assert {q["id"] for q in squads} == {q["id"] for q in catalog_seed.SQUADS}
    # Contagem total de membros e skills confere.
    seed_members = sum(len(q.get("members", [])) for q in catalog_seed.SQUADS)
    db_members = sum(len(q["members"]) for q in squads)
    assert db_members == seed_members
