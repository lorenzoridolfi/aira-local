"""T4/T5: ``SessionCatalog.load_plan`` and ``SessionMaterial`` over a squad written by the
admin (LG-13, LG-31, LG-32, LG-33; design §4)."""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.admin.domain.entities import (
    AgentMethodLink,
    EntityKind,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
)
from app.modules.admin.domain.scope import LibraryScope
from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    StrategicContext,
)
from app.modules.orchestration.infrastructure.persistence.session_catalog import (
    SqlAlchemySessionCatalog,
    SqlAlchemySessionMaterial,
)
from tests.integration.catalog.admin_seed import (
    ADMIN,
    AdminSeeder,
    agent,
    dossier,
    method,
    opportunity_committee,
)
from tests.integration.catalog.conftest import OTHER_TENANT, TENANT


@pytest.fixture
def admin(engine: AsyncEngine, sessions: async_sessionmaker[AsyncSession]) -> AdminSeeder:
    return AdminSeeder(engine, sessions)


@pytest.fixture
def catalog(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemySessionCatalog:
    return SqlAlchemySessionCatalog(sessions)


@pytest.fixture
def material(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemySessionMaterial:
    return SqlAlchemySessionMaterial(sessions)


def _members(plan: SessionPlan, phase: str) -> list[str]:
    found = next(p for p in plan.phases if p.key == phase)
    return [seat.expert_key for seat in found.members]


async def test_load_plan_builds_the_whole_committee(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    workflow_id = await opportunity_committee(admin)

    plan = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert plan is not None
    assert (plan.squad_name, plan.orchestrator_title, plan.language) == (
        "Comitê de oportunidade",
        "Presidente do comitê",
        "pt-BR",
    )
    assert plan.context == "Banco médio avaliando open finance."
    assert plan.posture == ("Seja direto", "Sem jargão")
    assert [p.key for p in plan.phases] == ["enquadrar", "divergir", "debate", "todos", "sintese"]

    framing, diverge, debate, everyone, synthesis = plan.phases
    assert framing.primitive == "frame-challenge"
    assert framing.gate == "Briefing aprovado"
    assert framing.members == ()
    assert framing.orchestrator_task(auto=True) == "Siga"
    # D-11: by role_id, by agent slug and ``all``.
    assert _members(plan, "divergir") == ["estrategista", "cetico"]
    assert _members(plan, "debate") == ["estrategista", "analista-financeiro"]
    assert _members(plan, "todos") == [
        "estrategista",
        "cetico",
        "analista-financeiro",
        "voz-do-usuario",
    ]
    # Only text tasks survive; the seat task is ``tasks[slug]`` then ``tasks[role_id]``.
    assert dict(diverge.tasks) == {"estrategia": "Mapeie", "cetico": "Ataque"}
    assert diverge.task_for(diverge.members[0]) == "Mapeie"
    assert diverge.task_for(diverge.members[1]) == "Ataque"
    assert diverge.consolidate is ConsolidateMode.SYNTHESIZE  # null → synthesize (D-10)
    assert (debate.primitive, debate.rounds, debate.variant) == (
        "round-robin",
        ("abertura", "replica"),
        "duelo",
    )
    assert debate.consolidate is ConsolidateMode.RECORD
    assert everyone.consolidate is ConsolidateMode.NONE
    assert synthesis.primitive == "synthesis"
    assert synthesis.members == ()
    # v4_0012: who sits comes from ``squad_phase_seat``; ``participants`` keeps only the
    # wildcards (``all``, and ``synthesizer`` for the legacy synthesizer bind).
    assert debate.participants == ()
    assert everyone.participants == ("all",)
    assert framing.participants == ()
    # IN-01: ``squad_phase.artifact`` (the trail name), ``None`` when not authored.
    assert diverge.artifact == "02-divergencia"
    assert framing.artifact is None


async def test_seats_carry_persona_methods_and_slices(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    workflow_id = await opportunity_committee(admin)
    await admin.set_system_prompt("cetico", "Prompt de execução do cético")

    plan = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert plan is not None
    seats = {s.expert_key: s for s in plan.phases[3].members}
    strategist = seats["estrategista"]
    assert strategist == Seat(
        expert_key="estrategista",
        version=1,
        name="Estrategista",
        role_id="estrategia",
        persona="Persona do estrategista",
        # Declared slices with their purpose, in the card's order (D-7, ``v4_0012``).
        dossier_slices=(
            SeatSlice("setor-financeiro/tendencias.md", "Para ler o movimento"),
            SeatSlice("setor-financeiro/estrutura.md", "Para o mapa"),
        ),
        methods=(
            SeatMethod("matriz-swot", "Mapear o terreno", ("divergir", "convergir")),
            SeatMethod("pre-mortem"),
        ),
        archetype="expert",
    )
    skeptic = seats["cetico"]
    # orch_expert_settings.system_prompt wins over expert_version.persona.
    assert skeptic.persona == "Prompt de execução do cético"
    # The seat dossier restricts to that dossier: every slice of it, in slice order.
    assert skeptic.dossier_slices == (
        SeatSlice("oportunidade/mercado.md"),
        SeatSlice("oportunidade/contexto.md"),
    )
    assert skeptic.methods == (SeatMethod("pre-mortem", "Atacar a tese"),)
    # uses_methods / uses_dossiers off: nothing offered even with links.
    analyst = seats["analista-financeiro"]
    assert (analyst.methods, analyst.dossier_slices) == ((), ())
    # A whole dossier attached to the agent: every published slice of it.
    assert [s.ref for s in seats["voz-do-usuario"].dossier_slices] == [
        "setor-financeiro/tendencias.md",
        "setor-financeiro/estrutura.md",
        "setor-financeiro/regulacao.md",
    ]
    assert plan.synthesizer == Seat(
        expert_key="sintetizador",
        version=1,
        name="Sintetizador",
        role_id="synthesizer",
        persona="Persona do sintetizador",
        archetype="expert",
    )


async def test_plan_carries_the_strategic_context_and_the_convocation_summaries(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    """CONV-01: what only the orchestrator reads, from columns that already exist."""
    await admin.create(
        MethodBody(
            slug="jtbd", name="JTBD", kind=MethodKind.TECHNIQUE, description="Jobs to be done",
            body="# JTBD",
        )
    )  # fmt: skip
    await admin.create(
        agent(
            "pesquisadora", "Pesquisadora", description="Lê o usuário", persona="Persona",
            uses_methods=True, methods=(AgentMethodLink("jtbd", 0, "Achar o job"),),
        )
    )  # fmt: skip
    await admin.create(
        SquadBody(
            slug="squad-estrategico",
            name="Squad estratégico",
            context_strategic=" Mirar PMEs ",
            objective_goal="Crescer",
            objective_decision="Lançar?",
            seats=(SquadSeat(0, "pesquisadora", legacy_role_id="pesquisa"),),
            phases=(
                SquadPhase("ouvir", 0, name="Ouvir", primitive="fanout", participants_all=True),
            ),
        )
    )
    workflow_id = await admin.published_squad_version("squad-estrategico")

    plan = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert plan is not None
    assert plan.strategic == StrategicContext("Mirar PMEs", "Crescer", "Lançar?", "")
    (seat,) = plan.phases[0].members
    assert (seat.description, seat.archetype) == ("Lê o usuário", "expert")
    assert seat.methods == (SeatMethod("jtbd", "Achar o job", description="Jobs to be done"),)


async def test_phase_carries_the_authored_method_cut(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    """MET-11: ``orch_phase_settings.inject_methods`` per phase; a phase with no row (or a row
    with ``NULL``) has no cut."""
    await admin.create(agent("pesquisadora", "Pesquisadora", persona="Persona"))
    await admin.create(
        SquadBody(
            slug="squad-corte",
            name="Squad com corte",
            seats=(SquadSeat(0, "pesquisadora", legacy_role_id="pesquisa"),),
            phases=(
                # a row exists (completion criteria) but the cut is NULL
                SquadPhase("nulo", 0, primitive="fanout", participants_all=True,
                           completion_criteria="Feito"),
                SquadPhase("zero", 1, primitive="fanout", participants_all=True, inject_methods=0),
                SquadPhase("dois", 2, primitive="fanout", participants_all=True, inject_methods=2),
                SquadPhase("sem-linha", 3, primitive="fanout", participants_all=True),
            ),
        )
    )  # fmt: skip
    workflow_id = await admin.published_squad_version("squad-corte")

    plan = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert plan is not None
    assert [(p.key, p.inject_methods) for p in plan.phases] == [
        ("nulo", None),
        ("zero", 0),
        ("dois", 2),
        ("sem-linha", None),
    ]


async def test_visibility_follows_the_workflow_repository(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    workflow_id = await opportunity_committee(admin)
    # D-9: the squad's agent is shared; x-customer-id only associates the squad (AUD-12)
    await admin.create(agent("so-do-cliente", "Só do cliente", persona="p"))
    await admin.create(
        SquadBody(
            slug="comite-do-cliente",
            name="Comitê do cliente",
            seats=(SquadSeat(0, "so-do-cliente", legacy_role_id="r"),),
            phases=(SquadPhase("unica", 0, seat_ordinals=(0,)),),
        ),
        scope=LibraryScope.of_customer(TENANT),
    )
    own = await admin.published_squad_version("comite-do-cliente")

    own_plan = await catalog.load_plan(own, tenant_id=TENANT)
    assert own_plan is not None
    assert own_plan.orchestrator_title == "Facilitador"  # legacy default
    assert [s.expert_key for s in own_plan.phases[0].members] == ["so-do-cliente"]
    # AUD-11: the plan of an existing run is never re-checked against the audience
    assert await catalog.load_plan(own, tenant_id=OTHER_TENANT) is not None
    assert await catalog.load_plan(workflow_id, tenant_id=OTHER_TENANT) is not None
    assert await catalog.load_plan(999_999, tenant_id=TENANT) is None


async def test_material_opens_published_bodies_without_authoring_noise(
    admin: AdminSeeder, material: SqlAlchemySessionMaterial
) -> None:
    await opportunity_committee(admin)

    assert await material.open_slice("setor-financeiro/estrutura.md", tenant_id=TENANT) == (
        "---\nsources:\n  - BCB 2025\n---\n# Estrutura\n\nBancos dominam."
    )
    assert await material.open_method("matriz-swot", tenant_id=TENANT) == (
        "# Matriz SWOT\n\nPasso 1: forças."
    )
    assert await material.open_slice("setor-financeiro/nada.md", tenant_id=TENANT) is None
    assert await material.open_slice("estrutura.md", tenant_id=TENANT) is None
    assert await material.open_method("inexistente", tenant_id=TENANT) is None


async def test_material_resolves_the_tenant_entry_first(
    admin: AdminSeeder, material: SqlAlchemySessionMaterial
) -> None:
    await opportunity_committee(admin)
    tenant_scope = LibraryScope.of_customer(TENANT)
    await admin.create(dossier("setor-financeiro", ("propria.md", "# Própria")), scope=tenant_scope)
    await admin.create(method("matriz-swot", "SWOT do cliente"), scope=tenant_scope)
    await admin.create(method("rascunho", "nunca publicado"), draft=True)

    assert await material.open_slice("setor-financeiro/propria.md", tenant_id=TENANT) == (
        "# Própria"
    )
    # The tenant's dossier wins as a whole: the shared file is not mixed in.
    assert await material.open_slice("setor-financeiro/estrutura.md", tenant_id=TENANT) is None
    assert (
        await material.open_slice("setor-financeiro/estrutura.md", tenant_id=OTHER_TENANT)
        is not None
    )
    assert await material.open_method("matriz-swot", tenant_id=TENANT) == "SWOT do cliente"
    assert await material.open_method("matriz-swot", tenant_id=OTHER_TENANT) == (
        "# Matriz SWOT\n\nPasso 1: forças."
    )
    assert await material.open_method("rascunho", tenant_id=TENANT) is None


async def test_the_same_agent_sits_twice_and_a_phase_convenes_only_one_seat(
    admin: AdminSeeder, catalog: SqlAlchemySessionCatalog
) -> None:
    """MD-11/D-2 (``v4_0012``): the seat is ``(squad_version, ordinal)``, not the agent; the
    phase convenes seats. The v3 body cannot write this yet (wave B), so the seat goes in SQL."""
    workflow_id = await opportunity_committee(admin)
    async with admin.engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO ai_crew.squad_seat (squad_version_id, ordinal, expert_id, "
                "legacy_role_id) SELECT :v, 4, id, 'segunda-cadeira' FROM ai_crew.expert "
                "WHERE slug = 'estrategista'"
            ),
            {"v": workflow_id},
        )
        await conn.execute(
            text(
                "DELETE FROM ai_crew.squad_phase_seat "
                "WHERE squad_version_id = :v AND phase_id = 'debate'"
            ),
            {"v": workflow_id},
        )
        await conn.execute(
            text(
                "INSERT INTO ai_crew.squad_phase_seat (squad_version_id, phase_id, seat_ordinal) "
                "VALUES (:v, 'debate', 4)"
            ),
            {"v": workflow_id},
        )

    plan = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert plan is not None
    debate = next(p for p in plan.phases if p.key == "debate")
    assert [(s.expert_key, s.role_id) for s in debate.members] == [
        ("estrategista", "segunda-cadeira")
    ]
    assert _members(plan, "todos") == [
        "estrategista",
        "cetico",
        "analista-financeiro",
        "voz-do-usuario",
        "estrategista",
    ]


async def _run_for(admin: AdminSeeder, workflow_id: int) -> uuid.UUID:
    async with admin.engine.begin() as conn:
        value = (
            await conn.execute(
                text(
                    "INSERT INTO ai_crew.orch_run (squad_id, squad_version_id, workflow_key, "
                    "workflow_version, tenant_id, status, limits, created_by) "
                    "SELECT squad_id, id, 'opportunity-committee', 1, :t, 'QUEUED', '{}', 'u' "
                    "FROM ai_crew.squad_version WHERE id = :v RETURNING id"
                ),
                {"t": TENANT, "v": workflow_id},
            )
        ).scalar_one()
    return uuid.UUID(str(value))


async def _pin_kinds(admin: AdminSeeder, run_id: uuid.UUID) -> dict[str, int]:
    async with admin.engine.begin() as conn:
        rows = await conn.execute(
            text("SELECT kind, count(*) FROM ai_crew.orch_run_pin WHERE run_id = :r GROUP BY 1"),
            {"r": run_id},
        )
        return {kind: int(n) for kind, n in rows}


async def test_a_run_keeps_the_versions_it_started_with(
    admin: AdminSeeder,
    catalog: SqlAlchemySessionCatalog,
    material: SqlAlchemySessionMaterial,
) -> None:
    """D-1: the first load of a run pins agent, method and slice versions; what the admin
    publishes afterwards reaches run-less reads (and new runs), never the pinned run."""
    workflow_id = await opportunity_committee(admin)
    run_id = await _run_for(admin, workflow_id)
    old_method = await material.open_method("matriz-swot", tenant_id=TENANT)
    old_slice = await material.open_slice("setor-financeiro/tendencias.md", tenant_id=TENANT)
    started = await catalog.load_plan(workflow_id, tenant_id=TENANT, run_id=run_id)
    assert started is not None
    pinned = await _pin_kinds(admin, run_id)
    assert set(pinned) == {"expert", "method", "dossier_slice"}

    save = admin._save()
    shared = LibraryScope.shared()
    estrategista = next(
        s for p in started.phases for s in p.members if s.expert_key == "estrategista"
    )
    await save.update(
        EntityKind.AGENT,
        "estrategista",
        agent("estrategista", "Estrategista", persona="Persona NOVA"),
        ADMIN,
        shared,
    )
    await save.update(
        EntityKind.METHOD, "matriz-swot", method("matriz-swot", "# Corpo NOVO"), ADMIN, shared
    )
    await save.update(
        EntityKind.DOSSIER,
        "setor-financeiro",
        dossier(
            "setor-financeiro",
            ("tendencias.md", "# Tendências NOVAS"),
            ("estrutura.md", "# Estrutura"),
            ("regulacao.md", "# Regulação\nResolução 1."),
            ("novo.md", "# Recorte que nasceu depois"),
        ),
        ADMIN,
        shared,
    )

    resumed = await catalog.load_plan(workflow_id, tenant_id=TENANT, run_id=run_id)
    fresh = await catalog.load_plan(workflow_id, tenant_id=TENANT)

    assert resumed == started
    assert await _pin_kinds(admin, run_id) == pinned  # the second load does not re-pin
    assert fresh is not None
    now = next(s for p in fresh.phases for s in p.members if s.expert_key == "estrategista")
    assert (estrategista.persona, now.persona) == ("Persona do estrategista", "Persona NOVA")
    # the bodies the lens opens: pinned for the run, current without it
    assert await material.open_method("matriz-swot", tenant_id=TENANT, run_id=run_id) == (
        old_method
    )
    assert await material.open_method("matriz-swot", tenant_id=TENANT) == "# Corpo NOVO"
    assert (
        await material.open_slice("setor-financeiro/tendencias.md", tenant_id=TENANT, run_id=run_id)
        == old_slice
    )
    assert (
        await material.open_slice("setor-financeiro/tendencias.md", tenant_id=TENANT)
        == "# Tendências NOVAS"
    )
