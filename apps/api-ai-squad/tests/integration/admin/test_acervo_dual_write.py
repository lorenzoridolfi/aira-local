"""Wave A of the vault model is dual-write: a save through the v3 body also stores the vault's
shape (``v4_0012_acervo_aditivo``, task A8), with the rules of ``domain/acervo.py``.

SQL only: the in-memory spec has no vault tables to compare.
"""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    AgentDossierLink,
    AgentSliceLink,
    Archetype,
    DossierSlice,
    EntityKind,
    HumanReview,
    HumanValidation,
    MethodBody,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    ValidationDegree,
)
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from tests.integration.admin.harness import (
    SHARED,
    SqlHarness,
    agent,
    create,
    dossier,
    method,
    sheet_body,
    squad,
)
from tests.integration.admin.sql_seed import Sql


async def test_a_save_also_writes_seats_lines_sources_and_the_quality_gate(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    await create(harness, method("rubrica", sources=("Livro X",)), EntityKind.METHOD)
    await create(
        harness,
        dossier("setor", DossierSlice("a.md", "A", 0), DossierSlice("b.md", "B", 1)),
        EntityKind.DOSSIER,
    )
    await create(
        harness,
        agent(
            "analista",
            dossiers=(
                AgentDossierLink(
                    "setor", (AgentSliceLink("a.md", "mercado"), AgentSliceLink("b.md", "mercado"))
                ),
            ),
        ),
        EntityKind.AGENT,
    )
    await create(harness, agent("critico", archetype=Archetype.EVALUATOR), EntityKind.AGENT)
    comite = acervo.from_v3(
        squad(
            "comite",
            quality_gate_enabled=True,
            quality_gate_rubric="rubrica",
            phases=(
                SquadPhase("p1", 0, hitl=HumanReview.ALWAYS, gate="winner"),
                SquadPhase("p2", 1),
            ),
        ),
        (SquadRole("painel", 0, Archetype.EXPERT, "o mercado"), SquadRole("vaga", 1)),
        (SquadMember("critico", "painel", 1), SquadMember("analista", "painel", 0)),
        {"p1": ("painel",), "p2": ("critico", "all")},
    )
    await create(harness, comite, EntityKind.SQUAD)

    seats = await sql.rows(
        "SELECT s.ordinal, x.slug, s.legacy_role_id, s.focus FROM ai_crew.squad_seat s "
        "LEFT JOIN ai_crew.expert x ON x.id = s.expert_id ORDER BY s.ordinal"
    )
    assert seats == [
        (0, "analista", "painel", "o mercado"),
        (1, "critico", "painel", "o mercado"),
        (2, None, "vaga", None),
    ]
    sitting = await sql.rows(
        "SELECT phase_id, seat_ordinal FROM ai_crew.squad_phase_seat ORDER BY 1, 2"
    )
    assert sitting == [("p1", 0), ("p1", 1), ("p2", 1)]
    phases = await sql.rows(
        "SELECT phase_id, participants_all, participation, gate_required, checkpoint "
        "FROM ai_crew.squad_phase ORDER BY ordinal"
    )
    assert phases == [("p1", False, "gate", True, "winner"), ("p2", True, "none", False, None)]
    lines = await sql.rows(
        "SELECT l.ordinal, l.purpose, count(ls.dossier_slice_id) "
        "FROM ai_crew.expert_dossier_line l LEFT JOIN ai_crew.expert_dossier_line_slice ls "
        "ON ls.expert_version_id = l.expert_version_id AND ls.line_ordinal = l.ordinal "
        "GROUP BY 1, 2"
    )
    assert lines == [(0, "mercado", 2)]
    assert await sql.scalar("SELECT sources_v2 FROM ai_crew.method_version") == [{"ref": "Livro X"}]
    assert await sql.scalar("SELECT quality_gate FROM ai_crew.squad_version") == {
        "ativa": True,
        "amostras": 1,
        "ancoragem": True,
        "rubrica": "rubrica",
    }


async def test_seats_also_write_the_v3_cast_until_wave_c(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    """The v3 tables are derived from the seats: a seat of its own becomes a role of its own,
    and a repeated agent keeps only its first seat in ``squad_expert`` (one row per agent)."""
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    await create(harness, agent("analista"), EntityKind.AGENT)
    twice = squad(
        "duas-vezes",
        seats=(
            SquadSeat(0, "analista", Archetype.EXPERT, "o mercado", legacy_role_id="painel"),
            SquadSeat(1, "analista", Archetype.EVALUATOR, "o contraponto"),
        ),
        phases=(SquadPhase("p1", 0, seat_ordinals=(1,)), SquadPhase("p2", 1, seat_ordinals=(0, 1))),
    )
    await create(harness, twice, EntityKind.SQUAD)

    assert await sql.rows(
        "SELECT role_id, archetype, hint FROM ai_crew.squad_role ORDER BY ordinal"
    ) == [("painel", "expert", "o mercado"), ("assento-1", "evaluator", "o contraponto")]
    assert await sql.rows("SELECT role_id, ordinal FROM ai_crew.squad_expert") == [("painel", 0)]
    assert await sql.rows(
        "SELECT phase_id, participants FROM ai_crew.squad_phase ORDER BY ordinal"
    ) == [("p1", ["assento-1"]), ("p2", ["painel", "assento-1"])]
    assert await sql.rows(
        "SELECT ordinal, legacy_role_id FROM ai_crew.squad_seat ORDER BY ordinal"
    ) == [(0, "painel"), (1, "assento-1")]
    body = await sheet_body(harness, EntityKind.SQUAD, "duas-vezes")
    assert isinstance(body, SquadBody)
    assert [(s.agent_slug, s.focus) for s in body.seats] == [
        ("analista", "o mercado"),
        ("analista", "o contraponto"),
    ]


async def test_a_squad_with_nothing_declared_has_no_quality_gate_block(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    await create(harness, squad("vazio", members=()), EntityKind.SQUAD)

    assert await sql.scalar("SELECT quality_gate IS NULL FROM ai_crew.squad_version") is True


async def test_a_method_keeps_what_it_generates_and_its_human_validation(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    criteria = method(
        "guiding-criteria",
        generates=("matriz-de-decisao", "criterios"),
        human_validation=HumanValidation(ValidationDegree.SUGGESTED, "o cliente valida"),
    )
    await create(harness, criteria, EntityKind.METHOD)
    await create(harness, method("swot"), EntityKind.METHOD)

    body = await sheet_body(harness, EntityKind.METHOD, "guiding-criteria")
    assert isinstance(body, MethodBody)
    assert body.generates == ("matriz-de-decisao", "criterios")
    assert body.human_validation == HumanValidation(ValidationDegree.SUGGESTED, "o cliente valida")
    assert await sql.rows(
        "SELECT m.slug, v.human_validation FROM ai_crew.method_version v "
        "JOIN ai_crew.method m ON m.id = v.method_id ORDER BY m.slug"
    ) == [("guiding-criteria", {"grau": "sugerida", "motivo": "o cliente valida"}), ("swot", None)]


async def test_only_a_tension_that_names_an_agent_becomes_an_edge(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    await create(harness, agent("critico"), EntityKind.AGENT)
    await create(harness, agent("analista", tensions=("em prosa", "critico")), EntityKind.AGENT)

    body = await sheet_body(harness, EntityKind.AGENT, "analista")
    assert isinstance(body, type(agent()))
    assert body.tensions == ("em prosa", "critico")
    assert await sql.rows(
        "SELECT o.slug FROM ai_crew.expert_tension t "
        "JOIN ai_crew.expert o ON o.id = t.other_expert_id"
    ) == [("critico",)]


async def test_a_tension_pins_the_other_agent_against_the_purge_but_not_against_archiving(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    harness = SqlHarness(SqlAlchemyLibraryUnitOfWorkFactory(sessions), sql)
    await create(harness, agent("critico"), EntityKind.AGENT)
    await create(harness, agent("analista", tensions=("critico",)), EntityKind.AGENT)

    async with harness.uow() as uow:
        row = await uow.identities.lock(EntityKind.AGENT, "critico", SHARED)
        assert row is not None
        assert await uow.usage.who_uses(EntityKind.AGENT, row.id) == ()
        assert [r.slug for r in await uow.usage.who_pins(EntityKind.AGENT, row.id)] == ["analista"]
