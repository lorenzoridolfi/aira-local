"""Identities, references, versions and slices: the same scenarios on the fake and on SQL (A6).

Requirements: CRUD-03..05, CRUD-09, EXEC-01..04. Each test runs twice (``[fake]``/``[sql]``);
a divergence between the in-memory spec and the ``ai_crew`` adapters fails one of them.
"""

from dataclasses import replace

import pytest

from app.modules.admin.application.ports.library import ResolvedReferences
from app.modules.admin.domain.canonical import content_hash, same_content
from app.modules.admin.domain.entities import (
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityKind,
    HumanReview,
    InheritedValues,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadRole,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.errors import InvalidReferenceError, SlugTakenError
from app.modules.admin.domain.scope import LibraryScope
from app.shared.domain.errors import ConcurrentModificationError, InvalidTransitionError
from tests.integration.admin.harness import (
    ACME,
    SHARED,
    FakeHarness,
    Harness,
    SqlHarness,
    agent,
    create,
    dossier,
    method,
    sheet_body,
    squad,
)

# ── round trips ──────────────────────────────────────────────────────────────


async def test_every_kind_round_trips_through_create_and_sheet(harness: Harness) -> None:
    await harness.seed_visual_artifact("methods/m.html", "method")
    await harness.seed_visual_artifact("readouts/r.html", "readout")
    schema = {"type": "object", "properties": {"x": {"type": "string"}}, "required": ["x"]}
    swot = method(
        "swot",
        description="d",
        sources=("s1",),
        modes=("rapido",),
        body="corpo",
        visual_artifact_path="methods/m.html",
        output_schema=schema,
    )
    rubric = method("rubrica", kind=MethodKind.RUBRIC)
    dos = dossier(
        "dos",
        DossierSlice("b.md", "B", 0, ("fonte",), "corpo b"),
        DossierSlice("a.md", "A", 1),
        index_body="indice",
    )
    ana = agent(
        "analista",
        persona="p",
        tensions=("t1", "t2"),
        uses_methods=True,
        uses_dossiers=True,
        default_knowledge=("k",),
        methods=(AgentMethodLink("swot", 0, "usar", ("rapido",)),),
        dossiers=(AgentDossierLink("dos", (AgentSliceLink("a.md", "ler"),)),),
        max_tool_calls=2,
    )
    sintese = agent("sintese", archetype=Archetype.SYNTHESIZER)
    comite = replace(
        squad(
            "comite",
            posture=("firme",),
            quality_gate_enabled=True,
            quality_gate_rubric="rubrica",
            readout_template="readouts/r.html",
            synthesizer_fallback_agent_slug="sintese",
            phases=(
                SquadPhase(
                    "p1",
                    0,
                    name="Fase",
                    seat_ordinals=(0,),
                    tasks={"r": "faça"},
                    slots={"k": [1]},
                    hitl=HumanReview.MANUAL,
                    budget=3,
                    completion_criteria="feito",
                ),
                SquadPhase("p2", 1),
            ),
        ),
        seats=(SquadSeat(0, "analista", dossier_slug="dos", legacy_role_id="r"),),
    )
    for body, kind in (
        (swot, EntityKind.METHOD),
        (rubric, EntityKind.METHOD),
        (dos, EntityKind.DOSSIER),
        (ana, EntityKind.AGENT),
        (sintese, EntityKind.AGENT),
        (comite, EntityKind.SQUAD),
    ):
        await create(harness, body, kind)

    for body, kind in (
        (swot, EntityKind.METHOD),
        (dos, EntityKind.DOSSIER),
        (ana, EntityKind.AGENT),
        (comite, EntityKind.SQUAD),
    ):
        assert same_content(await sheet_body(harness, kind, body.slug), body), kind


# ── identities ───────────────────────────────────────────────────────────────


async def test_same_slug_twice_in_one_library_is_taken_but_free_in_another(
    harness: Harness,
) -> None:
    await create(harness, method("swot"), EntityKind.METHOD)

    async with harness.uow() as uow:
        with pytest.raises(SlugTakenError):
            await uow.identities.create(EntityKind.METHOD, "swot", SHARED, created_by="ana")
    await create(harness, method("swot"), EntityKind.METHOD, ACME)
    assert isinstance(await sheet_body(harness, EntityKind.METHOD, "swot", ACME), MethodBody)


async def test_lock_finds_archived_identities_only_in_their_library(harness: Harness) -> None:
    await harness.seed(method("velho"), archived=True)

    async with harness.uow() as uow:
        row = await uow.identities.lock(EntityKind.METHOD, "velho", SHARED)
        other = await uow.identities.lock(EntityKind.METHOD, "velho", ACME)

    assert row is not None and row.archived
    assert other is None


# ── references ───────────────────────────────────────────────────────────────


async def test_every_missing_or_archived_reference_is_reported_at_once(harness: Harness) -> None:
    await harness.seed(method("arquivado"), archived=True)
    await harness.seed(dossier("dos", DossierSlice("a.md", "A", 0)))
    body = agent(
        methods=(AgentMethodLink("arquivado", 0), AgentMethodLink("nenhum", 1)),
        dossiers=(
            AgentDossierLink("dos", (AgentSliceLink("x.md"),)),
            AgentDossierLink("sumido", (AgentSliceLink("y.md"),)),
        ),
    )

    async with harness.uow() as uow:
        with pytest.raises(InvalidReferenceError) as caught:
            await uow.references.resolve(body, SHARED)

    assert sorted(caught.value.missing) == sorted(
        [
            "method 'arquivado'",
            "method 'nenhum'",
            "dossier 'sumido'",
            "slice of dossier 'dos': 'x.md'",
            "slice of dossier 'sumido': 'y.md'",
        ]
    )


async def test_squad_references_check_artifact_categories_and_fallback(harness: Harness) -> None:
    await harness.seed_visual_artifact("methods/m.html", "method")
    body = squad(
        members=(),
        roles=(SquadRole("r", 0),),
        readout_template="methods/m.html",
        synthesizer_fallback_agent_slug="ninguem",
        quality_gate_rubric="nada",
    )

    async with harness.uow() as uow:
        with pytest.raises(InvalidReferenceError) as caught:
            await uow.references.resolve(body, SHARED)

    assert sorted(caught.value.missing) == sorted(
        [
            "agent 'ninguem'",
            "method 'nada'",
            "visual artifact 'methods/m.html' of category 'readout'",
        ]
    )


async def test_customer_scope_sees_shared_and_own_and_own_wins(harness: Harness) -> None:
    shared_id = await harness.seed(method("swot"))
    own_id = await harness.seed(method("swot"), scope=ACME)
    await harness.seed(method("so-mjv"))
    await harness.seed(method("de-outro"), scope=LibraryScope.of_customer("outro"))
    body = agent(methods=(AgentMethodLink("swot", 0), AgentMethodLink("so-mjv", 1)))

    async with harness.uow() as uow:
        refs = await uow.references.resolve(body, ACME)
        shared_refs = await uow.references.resolve(body, SHARED)
        with pytest.raises(InvalidReferenceError):
            await uow.references.resolve(agent(methods=(AgentMethodLink("de-outro", 0),)), ACME)

    assert refs.methods["swot"] == own_id
    assert shared_refs.methods["swot"] == shared_id


# ── versions ─────────────────────────────────────────────────────────────────


async def test_rewriting_a_draft_keeps_number_status_and_pointer(harness: Harness) -> None:
    await harness.seed(method("a"))
    await harness.seed(method("b"))
    identity = await harness.seed(
        agent(methods=(AgentMethodLink("a", 0),)), status=VersionStatus.DRAFT
    )
    novo = agent(persona="nova", methods=(AgentMethodLink("b", 0),), max_tool_calls=5)

    async with harness.uow() as uow:
        current = await uow.reader.sheet(EntityKind.AGENT, "analista", SHARED)
        assert current is not None
        refs = await uow.references.resolve(novo, SHARED)
        await uow.versions.rewrite_draft(
            EntityKind.AGENT,
            current.version_id,
            body=novo,
            refs=refs,
            inherited=InheritedValues(),
            content_hash=content_hash(novo),
        )
        await uow.commit()

    async with harness.uow() as uow:
        after = await uow.reader.sheet(EntityKind.AGENT, "analista", SHARED)
        row = await uow.identities.lock(EntityKind.AGENT, "analista", SHARED)
    assert after is not None and row is not None
    assert (after.version, after.status, after.published_at) == (1, VersionStatus.DRAFT, None)
    assert row.id == identity and row.published_version_id is None
    assert same_content(after.body, novo)


async def test_a_published_version_is_never_rewritten(harness: Harness) -> None:
    await harness.seed(method("swot"))

    async with harness.uow() as uow:
        current = await uow.reader.sheet(EntityKind.METHOD, "swot", SHARED)
        assert current is not None
        with pytest.raises(InvalidTransitionError):
            await uow.versions.rewrite_draft(
                EntityKind.METHOD,
                current.version_id,
                body=method("swot", body="x"),
                refs=ResolvedReferences(),
                inherited=InheritedValues(),
                content_hash="x",
            )


async def test_new_version_is_max_plus_one_and_leaves_the_draft_beside_it(
    harness: Harness,
) -> None:
    identity = await harness.seed(method("swot", body="v1"))
    # the ingestor's draft v2 beside the published v1 (R-1)
    if isinstance(harness, FakeHarness):
        harness.store.add_version(
            identity, method("swot", body="rascunho"), status=VersionStatus.DRAFT
        )
    else:
        assert isinstance(harness, SqlHarness)
        await harness.sql.version(
            "method",
            identity,
            version=2,
            published=False,
            name="SWOT",
            kind="technique",
            body="rascunho",
        )

    async with harness.uow() as uow:
        ref = await uow.versions.insert_published(
            EntityKind.METHOD,
            identity,
            body=method("swot", body="v3"),
            refs=ResolvedReferences(),
            inherited=InheritedValues(),
            content_hash="h3",
        )
        await uow.commit()

    assert (ref.version, ref.status) == (3, VersionStatus.PUBLISHED)
    body = await sheet_body(harness, EntityKind.METHOD, "swot")
    assert isinstance(body, MethodBody) and body.body == "v3"


async def test_inherited_columns_come_from_the_given_version(harness: Harness) -> None:
    await harness.seed(agent("ana"), inherited=InheritedValues(model="modelo-x"))
    await harness.seed(
        squad("sq", members=()),
        inherited=InheritedValues(quality_gate_judge_model="opus", origin="squads"),
    )

    async with harness.uow() as uow:
        a = await uow.reader.sheet(EntityKind.AGENT, "ana", SHARED)
        s = await uow.reader.sheet(EntityKind.SQUAD, "sq", SHARED)
        assert a is not None and s is not None
        assert await uow.versions.inherited(EntityKind.AGENT, a.version_id) == InheritedValues(
            model="modelo-x"
        )
        assert await uow.versions.inherited(EntityKind.SQUAD, s.version_id) == InheritedValues(
            quality_gate_judge_model="opus", origin="squads"
        )


async def test_settings_belong_to_the_version(harness: Harness) -> None:
    identity = await harness.seed(method("swot", output_schema={"type": "object"}))

    async with harness.uow() as uow:
        await uow.versions.insert_published(
            EntityKind.METHOD,
            identity,
            body=method("swot"),
            refs=ResolvedReferences(),
            inherited=InheritedValues(),
            content_hash="h",
        )
        await uow.commit()

    body = await sheet_body(harness, EntityKind.METHOD, "swot")
    assert isinstance(body, MethodBody) and body.output_schema is None


async def test_phase_inject_methods_alone_is_kept_and_rewritten_per_version(
    harness: Harness,
) -> None:
    """MET-09: ``inject_methods`` alone creates the settings row; ``0`` is not ``null``."""
    v1 = squad(
        "sq",
        members=(),
        phases=(
            SquadPhase("p1", 0, inject_methods=0),
            SquadPhase("p2", 1, inject_methods=3, completion_criteria="feito"),
            SquadPhase("p3", 2),
        ),
    )
    identity = await harness.seed(v1)

    body = await sheet_body(harness, EntityKind.SQUAD, "sq")
    assert isinstance(body, SquadBody)
    assert [p.inject_methods for p in body.phases] == [0, 3, None]
    assert [p.completion_criteria for p in body.phases] == [None, "feito", None]

    v2 = replace(
        v1,
        phases=(
            SquadPhase("p1", 0),
            SquadPhase("p2", 1, inject_methods=0),
            SquadPhase("p3", 2, inject_methods=2),
        ),
    )
    async with harness.uow() as uow:
        await uow.versions.insert_published(
            EntityKind.SQUAD,
            identity,
            body=v2,
            refs=await uow.references.resolve(v2, SHARED),
            inherited=InheritedValues(),
            content_hash="h2",
        )
        await uow.commit()

    body = await sheet_body(harness, EntityKind.SQUAD, "sq")
    assert isinstance(body, SquadBody)
    assert [p.inject_methods for p in body.phases] == [None, 0, 2]
    assert [p.completion_criteria for p in body.phases] == [None, None, None]


# ── slices ───────────────────────────────────────────────────────────────────


async def test_slices_get_a_version_only_when_new_or_changed(harness: Harness) -> None:
    identity = await harness.seed(
        dossier("dos", DossierSlice("a.md", "A", 0, (), "a"), DossierSlice("b.md", "B", 1))
    )

    async with harness.uow() as uow:
        changes = await uow.versions.save_slices(
            identity,
            [
                DossierSlice("a.md", "A", 0, (), "a"),  # same
                DossierSlice("b.md", "B", 1, (), ""),  # "" == None: same
                DossierSlice("c.md", "C", 2),  # new
                DossierSlice("a.md", "A", 0, (), "a2"),  # changed (after the first)
            ],
        )
        await uow.commit()

    assert [(c.slice.filename, c.version) for c in changes] == [("c.md", 1), ("a.md", 2)]
    body = await sheet_body(harness, EntityKind.DOSSIER, "dos")
    assert isinstance(body, DossierBody)
    assert [(s.filename, s.body) for s in body.slices] == [
        ("a.md", "a2"),
        ("b.md", None),
        ("c.md", None),
    ]
    async with harness.uow() as uow:
        assert await uow.reader.existing_slice_filenames(identity) == {"a.md", "b.md", "c.md"}


async def test_slice_description_alone_makes_a_version_and_round_trips(harness: Harness) -> None:
    identity = await harness.seed(dossier("dos", DossierSlice("a.md", "A", 0, (), "a")))

    async with harness.uow() as uow:
        changes = await uow.versions.save_slices(
            identity, [DossierSlice("a.md", "A", 0, (), "a", "Resumo")]
        )
        await uow.commit()

    assert [(c.slice.filename, c.version) for c in changes] == [("a.md", 2)]
    body = await sheet_body(harness, EntityKind.DOSSIER, "dos")
    assert isinstance(body, DossierBody)
    assert [(s.filename, s.description) for s in body.slices] == [("a.md", "Resumo")]
    async with harness.uow() as uow:
        live = await uow.reader.live_slice(identity, "a.md")
    assert live is not None and live.slice.description == "Resumo"


# ── draft-mode save (AD-15) ──────────────────────────────────────────────────


async def test_insert_draft_leaves_the_pointer_and_draft_sheet_reads_it(harness: Harness) -> None:
    """``insert_draft`` = ``max + 1`` as draft, pointer untouched; ``draft_sheet`` finds it
    while ``sheet`` keeps the published one; a second draft is refused (INV-08)."""
    await harness.seed(agent())
    identity = await harness.seed(squad("sq"))
    async with harness.uow() as uow:
        assert await uow.reader.draft_sheet(EntityKind.SQUAD, identity) is None
        body = squad("sq", description="rascunho")
        ref = await uow.versions.insert_draft(
            EntityKind.SQUAD,
            identity,
            body=body,
            refs=await uow.references.resolve(body, SHARED),
            inherited=InheritedValues.initial(EntityKind.SQUAD),
            content_hash=content_hash(body),
        )
        await uow.commit()
    assert (ref.version, ref.status) == (2, VersionStatus.DRAFT)

    async with harness.uow() as uow:
        draft = await uow.reader.draft_sheet(EntityKind.SQUAD, identity)
        current = await uow.reader.sheet(EntityKind.SQUAD, "sq", SHARED)
    assert draft is not None and current is not None
    assert (draft.version, draft.status, draft.published_at) == (2, VersionStatus.DRAFT, None)
    assert same_content(draft.body, squad("sq", description="rascunho"))
    assert (current.version, current.status) == (1, VersionStatus.PUBLISHED)

    with pytest.raises(ConcurrentModificationError):
        async with harness.uow() as uow:
            await uow.versions.insert_draft(
                EntityKind.SQUAD,
                identity,
                body=squad("sq", description="outro"),
                refs=await uow.references.resolve(squad("sq"), SHARED),
                inherited=InheritedValues.initial(EntityKind.SQUAD),
                content_hash="h",
            )
            await uow.commit()
