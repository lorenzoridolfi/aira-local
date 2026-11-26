"""``SqlAlchemyCatalogCardReader`` over the real ``ai_crew`` schema (LIB-01/02/04).

Two tenants plus the shared library: agent precedence by slug, archived identities and
methods, current versions, squads published only and in the tenant's audience (AUD-08, D-10;
no library, no precedence), members and badge columns present or not (MAP-5).
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.infrastructure.persistence.catalog import SqlAlchemyCatalogCardReader
from app.modules.admin.infrastructure.persistence.common import AiCrewFeatures
from tests.integration.admin.sql_seed import Sql

T1 = "tenant-1"
T2 = "tenant-2"


@pytest.fixture
def reader(
    sessions: async_sessionmaker[AsyncSession], features: AiCrewFeatures
) -> SqlAlchemyCatalogCardReader:
    return SqlAlchemyCatalogCardReader(sessions, features)


async def test_experts_scope_precedence_archived_and_order(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    await sql.expert("zeca", name="Zeca", description="do acervo")
    await sql.expert("analista", name="Analista", description="do acervo")
    await sql.expert("analista", tenant=T1, name="analista do T1", description="do T1")
    await sql.expert("critico", tenant=T2, name="Crítico do T2")
    await sql.expert("antigo", name="Antigo", archived=True)
    await sql.expert("cliente", name="Bia", archetype="stakeholder", persona="SEGREDO")

    t1 = await reader.experts(T1)
    t2 = await reader.experts(T2)

    assert [(e.slug, e.name, e.description) for e in t1] == [
        ("analista", "analista do T1", "do T1"),
        ("cliente", "Bia", None),
        ("zeca", "Zeca", "do acervo"),
    ]
    assert [e.slug for e in t2] == ["analista", "cliente", "critico", "zeca"]
    assert next(e for e in t2 if e.slug == "analista").name == "Analista"
    assert "SEGREDO" not in repr(t1)
    # the dumped schema has no badge columns (MAP-5)
    assert all((e.avatar_url, e.group_label, e.traits) == (None, None, ()) for e in t1)


async def test_expert_current_version_is_the_published_else_the_highest(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    published_id, _ = await sql.expert("pub", name="Publicada")
    await sql.version(
        "expert", published_id, version=2, published=False, name="Rascunho", archetype="expert"
    )
    draft_id = await sql.identity("expert", "draft")
    await sql.version(
        "expert", draft_id, version=1, point=False, name="Draft 1", archetype="expert"
    )
    await sql.version(
        "expert", draft_id, version=2, published=False, name="Draft 2", archetype="expert"
    )

    # "draft" has no pointer: its highest version is the current one
    names = {e.slug: e.name for e in await reader.experts(T1)}

    assert names == {"pub": "Publicada", "draft": "Draft 2"}


async def test_expert_skills_in_link_order_without_archived_methods(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    m1, _ = await sql.method("swot-analysis", name="SWOT", description="Forças e fraquezas")
    m2, _ = await sql.method("market-sizing", name="Market sizing", description="TAM")
    m3, _ = await sql.method("velho", archived=True)
    _, version_id = await sql.expert("analista")
    await sql.insert("expert_method", expert_version_id=version_id, method_id=m1, ordinal=1)
    await sql.insert(
        "expert_method", expert_version_id=version_id, method_id=m2, ordinal=0, purpose="Medir"
    )
    await sql.insert("expert_method", expert_version_id=version_id, method_id=m3, ordinal=2)

    (expert,) = await reader.experts(T1)

    assert [(m.slug, m.name, m.description) for m in expert.methods] == [
        ("market-sizing", "Market sizing", "Medir"),
        ("swot-analysis", "SWOT", "Forças e fraquezas"),
    ]


async def test_badge_columns_are_read_when_the_database_has_them(
    sql: Sql, sessions: async_sessionmaker[AsyncSession]
) -> None:
    await sql.execute(
        "ALTER TABLE ai_crew.expert_version ADD COLUMN avatar_url text,"
        " ADD COLUMN group_label text, ADD COLUMN traits text[] NOT NULL DEFAULT '{}'"
    )
    await sql.expert("ana", avatar_url="a.png", group_label="G", traits=["t"])

    (expert,) = await SqlAlchemyCatalogCardReader(sessions, AiCrewFeatures()).experts(T1)

    assert (expert.avatar_url, expert.group_label, expert.traits) == ("a.png", "G", ("t",))


async def test_no_items_is_an_empty_list(reader: SqlAlchemyCatalogCardReader) -> None:
    assert list(await reader.experts(T1)) == []
    assert list(await reader.squads(T1)) == []


async def _seed_squads(sql: Sql) -> None:
    """``comite`` "Geral" (all_clients), ``sprint`` associated with T1 (a newer draft on top),
    ``painel`` associated with T1 and T2, ``interno`` with no customer (Interno), ``ideia`` T1
    draft-only, ``so-t2`` T2's, archived ``velho`` (Geral)."""
    await sql.squad("comite", name="Comitê", description="do acervo", all_clients=True)
    sprint_id, _ = await sql.squad(
        "sprint", tenant=T1, name="Sprint", orchestrator_title="Facilitador"
    )
    await sql.version(
        "squad", sprint_id, version=2, published=False, name="Sprint v2", origin="panel"
    )
    painel_id, _ = await sql.squad("painel", tenant=T1, name="Painel")
    await sql.insert("squad_tenant", squad_id=painel_id, tenant_id=T2)
    await sql.squad("interno", name="Interno")
    await sql.squad("ideia", tenant=T1, name="Ideia do T1", published=False)
    await sql.squad("so-t2", tenant=T2, name="Só T2")
    await sql.squad("velho", name="Velho", archived=True, all_clients=True)


async def test_squads_published_in_the_tenants_audience(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    await _seed_squads(sql)

    squads = await reader.squads(T1)

    # drafts never listed; Interno and another customer's squads are out; "sprint" read in its
    # published version
    assert [(s.slug, s.name) for s in squads] == [
        ("comite", "Comitê"),
        ("painel", "Painel"),
        ("sprint", "Sprint"),
    ]
    assert all(s.published_version_id is not None for s in squads)
    assert squads[0].description == "do acervo"


async def test_squads_of_the_other_tenant(sql: Sql, reader: SqlAlchemyCatalogCardReader) -> None:
    await _seed_squads(sql)

    squads = await reader.squads(T2)

    assert [(s.slug, s.name) for s in squads] == [
        ("comite", "Comitê"),
        ("painel", "Painel"),
        ("so-t2", "Só T2"),
    ]


async def test_mjv_without_customer_sees_every_published_squad(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    await _seed_squads(sql)

    squads = await reader.squads("mjv", unscoped=True)

    assert [s.slug for s in squads] == ["comite", "interno", "painel", "so-t2", "sprint"]


async def test_squad_members_and_linked_methods(
    sql: Sql, reader: SqlAlchemyCatalogCardReader
) -> None:
    rubric, _ = await sql.method("readout-workshop")
    other, _ = await sql.method("decision-matrix")
    ana_id, ana_version = await sql.expert("ana")
    await sql.insert("expert_method", expert_version_id=ana_version, method_id=rubric, ordinal=0)
    await sql.insert("expert_method", expert_version_id=ana_version, method_id=other, ordinal=1)
    bia_id, _ = await sql.expert("bia")
    gone_id, _ = await sql.expert("sumido", archived=True)
    alheio_id, _ = await sql.expert("alheio", tenant=T2)
    _, version_id = await sql.squad(
        "comite",
        name="Comitê",
        orchestrator_title="Facilitador",
        context="PROMPT",
        all_clients=True,
    )
    await sql.insert("squad_role", squad_version_id=version_id, role_id="r", ordinal=0)
    for ordinal, expert_id in enumerate([bia_id, gone_id, ana_id, alheio_id]):
        await sql.insert(
            "squad_seat",
            squad_version_id=version_id,
            expert_id=expert_id,
            legacy_role_id="r",
            ordinal=ordinal,
        )
    await sql.insert("squad_method", squad_version_id=version_id, method_id=rubric)

    (squad,) = await reader.squads(T1)

    assert squad.orchestrator_title == "Facilitador"
    assert [(m.expert_slug, m.available, m.method_slugs) for m in squad.members] == [
        ("bia", True, ()),
        ("sumido", False, ()),
        ("ana", True, ("readout-workshop", "decision-matrix")),
        ("alheio", False, ()),
    ]
    assert "PROMPT" not in repr(squad)
