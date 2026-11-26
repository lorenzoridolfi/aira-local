"""T18: projection of ``ai_crew`` squads/experts onto Workflow and Participant (D-2, D-4)."""

import json
import logging

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.catalog import DEFAULT_OUTPUT_SCHEMA
from app.modules.orchestration.domain.workflow import HumanReview, MethodRef
from app.modules.orchestration.infrastructure.persistence.workflow_projection import (
    SqlAlchemyCatalogRepository,
    SqlAlchemyWorkflowRepository,
)
from tests.integration.catalog.conftest import DEFAULTS, OTHER_TENANT, TENANT, Seeder


@pytest.fixture
def workflows(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemyWorkflowRepository:
    return SqlAlchemyWorkflowRepository(sessions, defaults=DEFAULTS)


@pytest.fixture
def catalog(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemyCatalogRepository:
    return SqlAlchemyCatalogRepository(sessions, defaults=DEFAULTS)


async def _committee(seeder: Seeder, *, tenant: str | None = None) -> tuple[int, int]:
    """A published squad with three phases: framing (orchestrator only), analysis, review."""
    swot = await seeder.method("swot", tenant=tenant)
    rubric = await seeder.method("rubric", tenant=tenant)
    analyst, _ = await seeder.expert("analyst", methods=[swot], tenant=tenant)
    critic, _ = await seeder.expert("critic", methods=[rubric, swot], tenant=tenant)
    squad_id = await seeder.squad("committee", tenant=tenant)
    version_id = await seeder.squad_version(squad_id, name="Comitê")
    await seeder.role(version_id, "analysts", 0)
    await seeder.role(version_id, "critics", 1)
    await seeder.seat(version_id, analyst, "analysts", 0)
    await seeder.seat(version_id, critic, "critics", 1)
    await seeder.phase(version_id, "0", 0, name="Enquadrar", gate="framing", hitl="manual")
    await seeder.phase(
        version_id,
        "1",
        1,
        participants=["analysts"],
        name="Analisar",
        task="Levantar forças e fraquezas",
        budget=2,
        tasks={"orchestrator": "Peça uma SWOT", "analysts": "Foque no mercado"},
    )
    await seeder.phase(version_id, "2", 2, participants=["analysts", "critics"], name="Revisar")
    await seeder.point("squad", squad_id, version_id)
    return squad_id, version_id


async def test_active_workflow_follows_the_d2_chain(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository
) -> None:
    _, version_id = await _committee(seeder)

    workflow = await workflows.get_active("committee", tenant_id=TENANT)

    assert workflow is not None
    assert (workflow.id, workflow.key, workflow.version, workflow.name) == (
        version_id,
        "committee",
        1,
        "Comitê",
    )
    assert workflow.is_active
    framing, analysis, review = workflow.steps
    # MAP-1: a phase without participants is an orchestrator-only step.
    assert framing.allowed_methods == frozenset()
    assert framing.goal == "Enquadrar"
    assert framing.completion_criteria == "framing"
    assert framing.max_delegations == DEFAULTS.max_delegations_per_step
    assert framing.human_review is HumanReview.MANUAL
    assert analysis.allowed_methods == {MethodRef("analyst", "swot")}
    assert analysis.goal == "Levantar forças e fraquezas"
    assert analysis.name == "Analisar"
    assert analysis.max_delegations == 2
    # MAP-2: role guidance re-keyed by participant key; orchestrator key kept.
    assert dict(analysis.role_guidance) == {
        "orchestrator": "Peça uma SWOT",
        "analyst": "Foque no mercado",
    }
    assert review.allowed_methods == {
        MethodRef("analyst", "swot"),
        MethodRef("critic", "rubric"),
        MethodRef("critic", "swot"),
    }


async def test_phase_settings_override_gate_and_budget(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository
) -> None:
    _, version_id = await _committee(seeder)
    await seeder.execute(
        "INSERT INTO ai_crew.orch_phase_settings (squad_version_id, phase_id,"
        " completion_criteria, max_delegations) VALUES (:v, '1', 'SWOT completa', 0)",
        v=version_id,
    )

    workflow = await workflows.get_active("committee", tenant_id=TENANT)

    assert workflow is not None
    step = workflow.steps[1]
    assert (step.completion_criteria, step.max_delegations) == ("SWOT completa", 0)


async def test_archived_expert_and_method_leave_the_allowed_methods(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository, caplog: pytest.LogCaptureFixture
) -> None:
    _, version_id = await _committee(seeder)
    await seeder.execute("UPDATE ai_crew.expert SET archived_at = now() WHERE slug = 'critic'")
    await seeder.execute("UPDATE ai_crew.method SET archived_at = now() WHERE slug = 'swot'")
    await seeder.role(version_id, "ghosts", 2)

    with caplog.at_level(logging.WARNING):
        workflow = await workflows.get_active("committee", tenant_id=TENANT)

    assert workflow is not None
    assert workflow.all_method_refs() == frozenset()
    assert any(r.message == "workflow_role_without_expert" for r in caplog.records)


async def test_squad_resolves_by_global_slug_whatever_the_audience(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository
) -> None:
    # Squad audience D-8/AUD-11: the slug is global and the projection only checks "active";
    # who may START a run is the SquadAudienceGate, and an existing run is never re-checked.
    await _committee(seeder)
    foreign = await seeder.squad("secret", tenant=OTHER_TENANT)
    foreign_version = await seeder.squad_version(foreign)
    await seeder.phase(foreign_version, "x", 0)
    await seeder.point("squad", foreign, foreign_version)

    for tenant in (TENANT, OTHER_TENANT):
        found = await workflows.get_active("committee", tenant_id=tenant)
        assert found is not None and found.name == "Comitê"
    assert await workflows.get_active("secret", tenant_id=TENANT) is not None
    assert await workflows.get_by_id(foreign_version, tenant_id=TENANT) is not None


async def test_unpublished_archived_or_empty_squads_do_not_run(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository
) -> None:
    draft_only = await seeder.squad("draft-only")
    await seeder.squad_version(draft_only, published=False)
    archived_id, archived_version = await _committee(seeder)
    await seeder.execute(
        "UPDATE ai_crew.squad SET archived_at = now() WHERE id = :i", i=archived_id
    )
    empty = await seeder.squad("empty")
    empty_version = await seeder.squad_version(empty)
    await seeder.point("squad", empty, empty_version)

    assert await workflows.get_active("draft-only", tenant_id=TENANT) is None
    assert await workflows.get_active("committee", tenant_id=TENANT) is None
    assert await workflows.get_by_id(archived_version, tenant_id=TENANT) is None
    assert await workflows.get_active("empty", tenant_id=TENANT) is None


async def test_versions_history_and_inactive_version_by_id(
    seeder: Seeder, workflows: SqlAlchemyWorkflowRepository
) -> None:
    squad_id, v1 = await _committee(seeder)
    v2 = await seeder.squad_version(squad_id, version=2, published=False, name="Rascunho")
    await seeder.phase(v2, "a", 0, name="A")

    history = await workflows.list_versions("committee", tenant_id=TENANT)
    draft = await workflows.get_by_id(v2, tenant_id=TENANT)

    assert [(v.version, v.status, v.is_active) for v in history] == [
        (1, "published", True),
        (2, "draft", False),
    ]
    assert history[0].workflow_id == v1 and history[0].published_at is not None
    assert draft is not None and not draft.is_active and draft.version == 2
    assert await workflows.list_versions("missing", tenant_id=TENANT) == []


async def test_participant_projection_with_settings_and_defaults(
    seeder: Seeder, catalog: SqlAlchemyCatalogRepository
) -> None:
    swot = await seeder.method("swot", description="Matriz SWOT", body="Liste forças")
    rubric = await seeder.method("rubric")
    _, version_id = await seeder.expert(
        "analyst",
        methods=[swot, rubric],
        model="modelo-do-catalogo",
        persona="Você é analista",
        uses_dossiers=True,
        purposes={swot: "avaliar o mercado"},
    )
    rubric_version = await seeder.method_version_id(rubric)
    schema = {
        "type": "object",
        "properties": {"score": {"type": "number"}},
        "required": ["score"],
        "additionalProperties": False,
    }
    await seeder.execute(
        "INSERT INTO ai_crew.orch_method_settings (method_version_id, output_schema,"
        " instructions) VALUES (:v, CAST(:s AS jsonb), 'Dê uma nota')",
        v=rubric_version,
        s=json.dumps(schema),
    )

    participant = await catalog.get_participant("analyst", tenant_id=TENANT)

    assert participant is not None
    assert participant.id == version_id and participant.version == 1
    assert participant.system_prompt == "Você é analista"
    assert "modelo-do-catalogo" not in repr(participant)  # MAP-3: never read
    assert participant.max_tool_calls == DEFAULTS.max_tool_calls
    swot_method, rubric_method = participant.methods
    assert swot_method.key == "swot"
    assert swot_method.description == "Matriz SWOT\nNeste participante: avaliar o mercado"
    assert swot_method.instructions == "Liste forças"
    assert swot_method.output_schema == DEFAULT_OUTPUT_SCHEMA
    assert swot_method.uses_dossier is True
    assert rubric_method.instructions == "Dê uma nota"
    assert rubric_method.output_schema == schema

    await seeder.execute(
        "INSERT INTO ai_crew.orch_expert_settings (expert_version_id, system_prompt,"
        " max_tool_calls) VALUES (:v, 'Prompt próprio', 0)",
        v=version_id,
    )
    overridden = await catalog.get_participant("analyst", tenant_id=TENANT)
    assert overridden is not None
    assert (overridden.system_prompt, overridden.max_tool_calls) == ("Prompt próprio", 0)


async def test_participants_listing_scopes_by_tenant(
    seeder: Seeder, catalog: SqlAlchemyCatalogRepository
) -> None:
    swot = await seeder.method("swot")
    hidden = await seeder.method("hidden", archived=True)
    await seeder.expert("analyst", methods=[swot, hidden], name="Analista MJV")
    await seeder.expert("analyst", methods=[swot], tenant=TENANT, name="Analista do tenant")
    await seeder.expert("spy", tenant=OTHER_TENANT)
    await seeder.expert("retired", archived=True)

    listed = await catalog.list_participants(tenant_id=TENANT)
    shared_view = await catalog.list_participants(tenant_id=OTHER_TENANT)

    assert [(p.key, p.name) for p in listed] == [("analyst", "Analista do tenant")]
    assert [(p.key, p.name) for p in shared_view] == [
        ("analyst", "Analista MJV"),
        ("spy", "spy"),
    ]
    assert [m.key for m in shared_view[0].methods] == ["swot"]
    assert await catalog.get_participant("spy", tenant_id=TENANT) is None
    assert await catalog.get_participant("retired", tenant_id=TENANT) is None
