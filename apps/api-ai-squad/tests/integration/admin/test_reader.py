"""``SqlAlchemyLibraryReader`` over the real ``ai_crew`` schema (A5: CRUD-01, CRUD-02, ADM-02)."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.cast import CastCandidate
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    EntityKind,
    HumanReview,
    MethodBody,
    SquadBody,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.common import AiCrewFeatures
from app.modules.admin.infrastructure.persistence.reader import SqlAlchemyLibraryReader
from app.shared.application.pagination import PageRequest
from tests.integration.admin.sql_seed import Sql

SHARED = LibraryScope.shared()
CUSTOMER = LibraryScope.of_customer("tenant-a")


@pytest.fixture
async def reader(
    sessions: async_sessionmaker[AsyncSession], features: AiCrewFeatures
) -> AsyncIterator[SqlAlchemyLibraryReader]:
    async with sessions() as session:
        yield SqlAlchemyLibraryReader(session, features)


async def test_list_is_the_active_items_of_the_exact_library_ordered_by_slug(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    await sql.method("zeta")
    await sql.method("alfa", description="d", kind="rubric")
    await sql.method("arquivado", archived=True)
    await sql.method("do-cliente", tenant="tenant-a")

    shared = await reader.list_page(EntityKind.METHOD, SHARED, PageRequest())
    customer = await reader.list_page(EntityKind.METHOD, CUSTOMER, PageRequest())

    assert [s.slug for s in shared.items] == ["alfa", "zeta"]
    assert shared.items[0].method_kind == "rubric"
    assert shared.items[0].description == "d"
    assert [s.slug for s in customer.items] == ["do-cliente"]


async def test_list_pages_with_an_opaque_cursor(sql: Sql, reader: SqlAlchemyLibraryReader) -> None:
    for slug in ("a", "b", "c"):
        await sql.method(slug)

    first = await reader.list_page(EntityKind.METHOD, SHARED, PageRequest(limit=2))
    second = await reader.list_page(
        EntityKind.METHOD, SHARED, PageRequest(cursor=first.next_cursor, limit=2)
    )

    assert [s.slug for s in first.items] == ["a", "b"]
    assert first.next_cursor is not None
    assert [s.slug for s in second.items] == ["c"]
    assert second.next_cursor is None


async def test_summaries_carry_the_kind_specific_fields(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    dossier_id, _ = await sql.dossier("dos")
    await sql.dossier_slice(dossier_id, "a.md")
    await sql.dossier_slice(dossier_id, "b.md")
    expert_id, _ = await sql.expert("ana", archetype="evaluator", persona="segredo")
    _, squad_version = await sql.squad("sq", origin="squads")
    await sql.insert("squad_role", squad_version_id=squad_version, role_id="r", ordinal=0)
    await sql.insert("squad_seat", squad_version_id=squad_version, expert_id=expert_id, ordinal=0)
    await sql.insert("squad_seat", squad_version_id=squad_version, ordinal=1)  # a vacancy

    dossier = (await reader.list_page(EntityKind.DOSSIER, SHARED, PageRequest())).items[0]
    agent = (await reader.list_page(EntityKind.AGENT, SHARED, PageRequest())).items[0]
    squad = (await reader.list_page(EntityKind.SQUAD, SHARED, PageRequest())).items[0]

    assert dossier.slices_count == 2
    assert agent.archetype == "evaluator"
    assert agent.avatar_url is None  # the dumped schema has no badge columns (MAP-5)
    assert squad.origin == "squads"
    assert squad.members_count == 1


async def test_sheet_shows_the_published_version_even_with_a_newer_draft_beside_it(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    method_id, _ = await sql.method("m", body="publicada")
    await sql.version(
        "method", method_id, version=2, published=False, name="m", kind="technique", body="nova"
    )

    sheet = await reader.sheet(EntityKind.METHOD, "m", SHARED)

    assert sheet is not None
    assert sheet.version == 1
    assert sheet.status is VersionStatus.PUBLISHED
    assert isinstance(sheet.body, MethodBody)
    assert sheet.body.body == "publicada"


async def test_without_a_pointer_the_sheet_is_the_highest_version_even_a_draft(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    squad_id = await sql.identity("squad", "rascunho")
    await sql.version("squad", squad_id, published=False, name="Rascunho", origin="panel")

    sheet = await reader.sheet(EntityKind.SQUAD, "rascunho", SHARED)

    assert sheet is not None
    assert sheet.status is VersionStatus.DRAFT
    assert sheet.published_at is None


async def test_archived_or_other_library_items_have_no_sheet(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    await sql.method("arq", archived=True)
    await sql.method("cli", tenant="tenant-a")

    assert await reader.sheet(EntityKind.METHOD, "arq", SHARED) is None
    assert await reader.sheet(EntityKind.METHOD, "cli", SHARED) is None
    assert await reader.sheet(EntityKind.METHOD, "cli", CUSTOMER) is not None


async def test_agent_sheet_has_edges_settings_and_never_the_model(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    m1, _ = await sql.method("m1")
    m2, _ = await sql.method("m2")
    dossier_id, _ = await sql.dossier("dos")
    slice_id = await sql.dossier_slice(dossier_id, "f.md")
    grupo_id, _ = await sql.dossier("grupo")
    _, version_id = await sql.expert(
        "ana", persona="p", model="modelo-x", tensions=["x", "y"], uses_methods=True
    )
    await sql.insert(
        "expert_method", expert_version_id=version_id, method_id=m2, ordinal=0, purpose="pp"
    )
    await sql.insert("expert_method", expert_version_id=version_id, method_id=m1, ordinal=1)
    await sql.insert("expert_dossier", expert_version_id=version_id, dossier_id=grupo_id)
    await sql.insert(
        "expert_dossier_slice",
        expert_version_id=version_id,
        dossier_slice_id=slice_id,
        purpose="ler",
    )
    await sql.insert("orch_expert_settings", expert_version_id=version_id, max_tool_calls=4)

    sheet = await reader.sheet(EntityKind.AGENT, "ana", SHARED)

    assert sheet is not None
    body = sheet.body
    assert isinstance(body, AgentBody)
    assert body.persona == "p"
    assert body.tensions == ("x", "y")
    assert body.methods == (
        AgentMethodLink("m2", 0, "pp", ()),
        AgentMethodLink("m1", 1, None, ()),
    )
    assert body.dossiers == (
        AgentDossierLink("dos", (AgentSliceLink("f.md", "ler"),)),
        AgentDossierLink("grupo", ()),
    )
    assert body.max_tool_calls == 4
    assert "modelo-x" not in repr(sheet)


async def test_method_sheet_has_visual_artifact_and_output_schema(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    _, version_id = await sql.method("m")
    artifact = await sql.visual_artifact("methods/m.html", "method")
    await sql.insert(
        "method_visual_artifact", method_version_id=version_id, visual_artifact_id=artifact
    )
    schema = {"type": "object", "properties": {"x": {"type": "string"}}}
    await sql.insert("orch_method_settings", method_version_id=version_id, output_schema=schema)

    sheet = await reader.sheet(EntityKind.METHOD, "m", SHARED)

    assert sheet is not None
    assert isinstance(sheet.body, MethodBody)
    assert sheet.body.visual_artifact_path == "methods/m.html"
    assert sheet.body.output_schema == schema


async def test_dossier_sheet_lists_the_current_version_of_each_slice(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    dossier_id, _ = await sql.dossier("dos", index_body="indice")
    await sql.dossier_slice(dossier_id, "b.md", ordinal=0, body="b1")
    slice_a = await sql.dossier_slice(dossier_id, "a.md", ordinal=1, body="a1")
    await sql.version("dossier_slice", slice_a, version=2, slice="a.md", ordinal=1, body="a2")

    sheet = await reader.sheet(EntityKind.DOSSIER, "dos", SHARED)

    assert sheet is not None
    assert isinstance(sheet.body, DossierBody)
    assert sheet.body.index_body == "indice"
    assert [(s.filename, s.body) for s in sheet.body.slices] == [("b.md", "b1"), ("a.md", "a2")]
    assert await reader.existing_slice_filenames(dossier_id) == {"a.md", "b.md"}


async def test_squad_sheet_has_seats_phases_and_links(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    expert_id, _ = await sql.expert("ana")
    fallback_id, _ = await sql.expert("sintese")
    dossier_id, _ = await sql.dossier("dos")
    rubric_id, _ = await sql.method("rubrica")
    readout = await sql.visual_artifact("readouts/r.html", "readout")
    _, v = await sql.squad(
        "sq",
        quality_gate_judge_model="opus",
        synthesizer_fallback_expert_id=fallback_id,
        posture=["firme"],
    )
    await sql.insert("squad_role", squad_version_id=v, role_id="r", ordinal=0, hint="h")
    await sql.insert(
        "squad_phase",
        squad_version_id=v,
        phase_id="p2",
        ordinal=1,
        hitl="sempre",
        budget=2,
        tasks={"r": "faça"},
    )
    await sql.insert("squad_phase", squad_version_id=v, phase_id="p1", ordinal=0, gate="ok")
    await sql.insert(
        "orch_phase_settings", squad_version_id=v, phase_id="p1", completion_criteria="crit"
    )
    await sql.insert(
        "squad_expert",
        squad_version_id=v,
        expert_id=expert_id,
        role_id="r",
        ordinal=0,
        dossier_id=dossier_id,
    )
    await sql.insert(
        "squad_seat",
        squad_version_id=v,
        ordinal=0,
        expert_id=expert_id,
        archetype="expert",
        focus="h",
        dossier_id=dossier_id,
        legacy_role_id="r",
    )
    await sql.insert("squad_seat", squad_version_id=v, ordinal=1)
    await sql.insert("squad_phase_seat", squad_version_id=v, phase_id="p2", seat_ordinal=0)
    await sql.insert("squad_method", squad_version_id=v, method_id=rubric_id)
    await sql.insert("squad_visual_artifact", squad_version_id=v, visual_artifact_id=readout)

    sheet = await reader.sheet(EntityKind.SQUAD, "sq", SHARED)

    assert sheet is not None
    body = sheet.body
    assert isinstance(body, SquadBody)
    assert body.posture == ("firme",)
    assert body.seats == (
        SquadSeat(0, "ana", Archetype.EXPERT, "h", "dos", legacy_role_id="r"),
        SquadSeat(1),
    )
    assert [p.phase_id for p in body.phases] == ["p1", "p2"]
    assert body.phases[0].completion_criteria == "crit"
    assert body.phases[0].tasks == {}
    assert body.phases[1].hitl is HumanReview.ALWAYS
    assert body.phases[1].tasks == {"r": "faça"}
    assert [p.seat_ordinals for p in body.phases] == [(), (0,)]
    assert body.quality_gate_rubric == "rubrica"
    assert body.readout_template == "readouts/r.html"
    assert body.synthesizer_fallback_agent_slug == "sintese"
    assert "opus" not in repr(sheet)


async def test_badge_columns_are_read_when_the_database_has_them(
    sql: Sql, sessions: async_sessionmaker[AsyncSession]
) -> None:
    await sql.execute(
        "ALTER TABLE ai_crew.expert_version ADD COLUMN avatar_url text,"
        " ADD COLUMN group_label text, ADD COLUMN traits text[] NOT NULL DEFAULT '{}'"
    )
    await sql.expert("ana", avatar_url="a.png", group_label="G", traits=["t"])
    features = AiCrewFeatures()

    async with sessions() as session:
        reader = SqlAlchemyLibraryReader(session, features)
        summary = (await reader.list_page(EntityKind.AGENT, SHARED, PageRequest())).items[0]
        sheet = await reader.sheet(EntityKind.AGENT, "ana", SHARED)

    assert (summary.avatar_url, summary.group_label, summary.traits) == ("a.png", "G", ("t",))
    assert sheet is not None
    assert isinstance(sheet.body, AgentBody)
    assert sheet.body.traits == ("t",)


async def test_cast_candidates_are_the_visible_active_agents_and_the_customer_wins(
    sql: Sql, reader: SqlAlchemyLibraryReader
) -> None:
    """AD-22: what a squad of the scope may seat, never the persona or the model."""
    await sql.expert("ana", description="lê", tensions=["x"], persona="segredo", model="modelo-x")
    await sql.expert("comum", description="do acervo")
    await sql.expert("comum", tenant="tenant-a", description="do cliente")
    await sql.expert("so-do-b", tenant="tenant-b")
    await sql.expert("velho", archived=True)

    shared = await reader.cast_candidates(SHARED)
    customer = await reader.cast_candidates(CUSTOMER)

    assert [(c.slug, c.description) for c in shared] == [("ana", "lê"), ("comum", "do acervo")]
    assert shared[0] == CastCandidate("ana", "ana", "expert", "lê", ("x",))
    assert [(c.slug, c.description) for c in customer] == [
        ("ana", "lê"),
        ("comum", "do cliente"),
    ]
