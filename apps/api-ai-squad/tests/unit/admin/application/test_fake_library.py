"""Behaviour of the in-memory library: it is the executable spec the SQL adapters follow."""

from dataclasses import replace
from datetime import UTC, datetime

import pytest

from app.modules.admin.application.ports.library import ResolvedReferences
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityKind,
    InheritedValues,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.errors import InvalidReferenceError, SlugTakenError
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.pagination import PageRequest
from app.shared.domain.errors import ConcurrentModificationError, InvalidTransitionError
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import SimpleSchemaChecker

SHARED = LibraryScope.shared()
ACME = LibraryScope.of_customer("acme")
T0 = datetime(2026, 10, 5, 12, tzinfo=UTC)


def method(slug: str = "swot", **kw: object) -> MethodBody:
    return replace(MethodBody(slug=slug, name=slug.upper(), kind=MethodKind.TECHNIQUE), **kw)  # type: ignore[arg-type]


def agent(slug: str = "analista", **kw: object) -> AgentBody:
    return replace(AgentBody(slug=slug, name=slug.title(), archetype=Archetype.EXPERT), **kw)  # type: ignore[arg-type]


def squad(
    slug: str = "comite", members: tuple[str, ...] = ("analista",), **kw: object
) -> SquadBody:
    body = SquadBody(
        slug=slug,
        name=slug.title(),
        seats=tuple(SquadSeat(i, a, legacy_role_id="r") for i, a in enumerate(members)),
        phases=(SquadPhase("p1", 0),),
    )
    return replace(body, **kw)  # type: ignore[arg-type]


@pytest.fixture
def store() -> LibraryStore:
    return LibraryStore(now=lambda: T0)


async def test_list_is_scope_exact_active_ordered_and_paginated(store: LibraryStore) -> None:
    for slug in ("c", "a", "b"):
        store.seed(method(slug))
    store.seed(method("z"), archived=True)
    store.seed(method("own"), scope=ACME)
    async with store.uow() as uow:
        first = await uow.reader.list_page(EntityKind.METHOD, SHARED, PageRequest(limit=2))
        assert [s.slug for s in first.items] == ["a", "b"]
        assert first.items[0].method_kind == "technique"
        second = await uow.reader.list_page(
            EntityKind.METHOD, SHARED, PageRequest(cursor=first.next_cursor, limit=2)
        )
        assert [s.slug for s in second.items] == ["c"] and second.next_cursor is None
        own = await uow.reader.list_page(EntityKind.METHOD, ACME, PageRequest())
        assert [s.slug for s in own.items] == ["own"]


async def test_sheet_shows_the_published_version_even_with_a_draft_beside(
    store: LibraryStore,
) -> None:
    identity = store.seed(method(description="v1"))
    store.add_version(identity, method(description="draft"), status=VersionStatus.DRAFT)
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.METHOD, "swot", SHARED)
    assert sheet is not None and sheet.version == 1 and sheet.status is VersionStatus.PUBLISHED
    assert isinstance(sheet.body, MethodBody) and sheet.body.description == "v1"


async def test_without_pointer_the_highest_version_is_current(store: LibraryStore) -> None:
    store.seed(squad(members=()), status=VersionStatus.DRAFT)
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.SQUAD, "comite", SHARED)
        archived = await uow.reader.sheet(EntityKind.SQUAD, "nope", SHARED)
    assert sheet is not None and sheet.status is VersionStatus.DRAFT and archived is None


async def test_create_and_insert_published_moves_pointer(store: LibraryStore) -> None:
    async with store.uow() as uow:
        identity = await uow.identities.create(EntityKind.METHOD, "m", SHARED, created_by="admin")
        ref = await uow.versions.insert_published(
            EntityKind.METHOD,
            identity,
            body=method("m"),
            refs=ResolvedReferences(),
            inherited=InheritedValues(),
            content_hash="h",
        )
        await uow.commit()
    assert (ref.version, ref.status) == (1, VersionStatus.PUBLISHED)
    async with store.uow() as uow:
        row = await uow.identities.lock(EntityKind.METHOD, "m", SHARED)
    assert row is not None and row.published_version_id == ref.version_id


async def test_rewrite_draft_keeps_number_and_refuses_published(store: LibraryStore) -> None:
    identity = store.seed(method(), status=VersionStatus.DRAFT)
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.METHOD, "swot", SHARED)
        assert sheet is not None
        await uow.versions.rewrite_draft(
            EntityKind.METHOD,
            sheet.version_id,
            body=method(description="new"),
            refs=ResolvedReferences(),
            inherited=InheritedValues(),
            content_hash="h",
        )
        await uow.commit()
    assert store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    published = store.seed(method("pub"))
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.METHOD, "pub", SHARED)
        assert sheet is not None
        with pytest.raises(InvalidTransitionError):
            await uow.versions.rewrite_draft(
                EntityKind.METHOD,
                sheet.version_id,
                body=method("pub"),
                refs=ResolvedReferences(),
                inherited=InheritedValues(),
                content_hash="h",
            )
    assert store.versions_of(published) == [(1, VersionStatus.PUBLISHED)]


async def test_inherited_values_are_kept_per_version(store: LibraryStore) -> None:
    identity = store.seed(agent(), inherited=InheritedValues(model="modelo-x"))
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.AGENT, "analista", SHARED)
        assert sheet is not None
        assert (
            await uow.versions.inherited(EntityKind.AGENT, sheet.version_id)
        ).model == "modelo-x"
    assert store.inherited_of(identity).model == "modelo-x"
    squad_id = store.seed(squad(members=()))
    assert store.inherited_of(squad_id).origin == "panel"


async def test_references_report_every_missing_item(store: LibraryStore) -> None:
    store.seed(method("ok"))
    store.seed(method("gone"), archived=True)
    body = agent(
        methods=(AgentMethodLink("ok", 0), AgentMethodLink("gone", 1), AgentMethodLink("x", 2)),
        dossiers=(AgentDossierLink("d", (AgentSliceLink("f.md"),)),),
    )
    async with store.uow() as uow:
        with pytest.raises(InvalidReferenceError) as info:
            await uow.references.resolve(body, SHARED)
    assert info.value.missing == (
        "method 'gone'",
        "method 'x'",
        "dossier 'd'",
        "slice of dossier 'd': 'f.md'",
    )


async def test_customer_scope_sees_shared_and_own_and_own_wins(store: LibraryStore) -> None:
    shared_id = store.seed(method("m"))
    own_id = store.seed(method("m"), scope=ACME)
    store.seed(method("only-shared"))
    store.seed(method("other"), scope=LibraryScope.of_customer("globex"))
    body = agent(methods=(AgentMethodLink("m", 0), AgentMethodLink("only-shared", 1)))
    async with store.uow() as uow:
        refs = await uow.references.resolve(body, ACME)
        shared_refs = await uow.references.resolve(body, SHARED)
        with pytest.raises(InvalidReferenceError):
            await uow.references.resolve(agent(methods=(AgentMethodLink("other", 0),)), ACME)
    assert refs.methods["m"] == own_id and shared_refs.methods["m"] == shared_id


async def test_squad_and_method_references(store: LibraryStore) -> None:
    store.seed(agent("a"))
    store.seed(method("rubrica"))
    store.seed_visual_artifact("readout.html", "readout")
    store.seed_visual_artifact("method.html", "method")
    body = squad(
        members=("a",),
        quality_gate_rubric="rubrica",
        readout_template="readout.html",
        synthesizer_fallback_agent_slug="a",
    )
    async with store.uow() as uow:
        refs = await uow.references.resolve(body, SHARED)
        assert set(refs.agents) == {"a"} and set(refs.methods) == {"rubrica"}
        assert set(refs.visual_artifacts) == {"readout.html"}
        with pytest.raises(InvalidReferenceError) as info:
            await uow.references.resolve(method(visual_artifact_path="readout.html"), SHARED)
    assert info.value.missing == ("visual artifact 'readout.html' of category 'method'",)


async def test_who_uses_counts_current_versions_of_active_items_of_any_owner(
    store: LibraryStore,
) -> None:
    target = store.seed(agent("a"))
    store.seed(squad("s1", members=("a",)))
    store.seed(squad("s2", members=("a",)), archived=True)
    old = store.seed(squad("s3", members=("a",)))
    store.add_version(old, squad("s3", members=()), status=VersionStatus.PUBLISHED)
    async with store.uow() as uow:
        refs = await uow.usage.who_uses(EntityKind.AGENT, target)
    assert refs == (Reference(EntityKind.SQUAD, "s1", "S1"),)
    # A customer squad that references a shared agent also keeps it in use.
    store2 = LibraryStore(now=lambda: T0)
    shared_agent = store2.seed(agent("a"))
    store2.seed(squad("s4", members=("a",)), scope=ACME)
    async with store2.uow() as uow:
        assert [r.slug for r in await uow.usage.who_uses(EntityKind.AGENT, shared_agent)] == ["s4"]


async def test_dossier_in_use_through_a_slice(store: LibraryStore) -> None:
    dossier = store.seed(DossierBody(slug="d", name="D", slices=(DossierSlice("f.md", "F", 0),)))
    store.seed(agent(dossiers=(AgentDossierLink("d", (AgentSliceLink("f.md"),)),)))
    async with store.uow() as uow:
        refs = await uow.usage.who_uses(EntityKind.DOSSIER, dossier)
        assert [r.entity for r in refs] == [EntityKind.AGENT]
        assert await uow.usage.who_uses(EntityKind.SQUAD, dossier) == ()


async def test_archive_and_restore(store: LibraryStore) -> None:
    identity = store.seed(method())
    async with store.uow() as uow:
        await uow.identities.archive(EntityKind.METHOD, identity, archived_by="admin")
        await uow.commit()
    assert store.is_archived(identity)
    async with store.uow() as uow:
        row = await uow.identities.lock(EntityKind.METHOD, "swot", SHARED)
        assert row is not None and row.archived
        assert await uow.identities.restore(EntityKind.METHOD, "swot", SHARED)
        assert not await uow.identities.restore(EntityKind.METHOD, "swot", SHARED)
        await uow.commit()
    assert not store.is_archived(identity)


async def test_slices_are_versioned_on_their_own(store: LibraryStore) -> None:
    dossier = store.seed(DossierBody(slug="d", name="D", slices=(DossierSlice("a.md", "A", 0),)))
    async with store.uow() as uow:
        unchanged = await uow.versions.save_slices(dossier, [DossierSlice("a.md", "A", 0, body="")])
        changed = await uow.versions.save_slices(
            dossier, [DossierSlice("a.md", "A2", 0), DossierSlice("b.md", "B", 1)]
        )
        assert unchanged == ()
        assert [(c.slice.filename, c.version) for c in changed] == [("a.md", 2), ("b.md", 1)]
        assert await uow.reader.existing_slice_filenames(dossier) == {"a.md", "b.md"}
        await uow.commit()
    async with store.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.DOSSIER, "d", SHARED)
        page = await uow.reader.list_page(EntityKind.DOSSIER, SHARED, PageRequest())
    assert sheet is not None and isinstance(sheet.body, DossierBody)
    assert [s.slice for s in sheet.body.slices] == ["A2", "B"]
    assert page.items[0].slices_count == 2


async def test_concurrent_creation_of_the_same_slug(store: LibraryStore) -> None:
    first, second = store.uow(), store.uow()
    async with first, second:
        for uow in (first, second):
            await uow.identities.create(EntityKind.METHOD, "m", SHARED, created_by="x")
        await first.commit()
        with pytest.raises(SlugTakenError):
            await second.commit()


async def test_concurrent_unrelated_writes_fail_with_concurrent_modification(
    store: LibraryStore,
) -> None:
    identity = store.seed(method())
    first, second = store.uow(), store.uow()
    async with first, second:
        await first.identities.archive(EntityKind.METHOD, identity, archived_by="x")
        await first.commit()
        await second.identities.restore(EntityKind.METHOD, "swot", SHARED)
        with pytest.raises(ConcurrentModificationError):
            await second.commit()


async def test_uncommitted_work_is_discarded(store: LibraryStore) -> None:
    async with store.uow() as uow:
        await uow.identities.create(EntityKind.METHOD, "m", SHARED, created_by="x")
    async with store.uow() as uow:
        assert await uow.identities.lock(EntityKind.METHOD, "m", SHARED) is None
    with pytest.raises(SlugTakenError):
        async with store.uow() as uow:
            await uow.identities.create(EntityKind.METHOD, "n", SHARED, created_by="x")
            await uow.identities.create(EntityKind.METHOD, "n", SHARED, created_by="x")


async def test_workflow_versions_publish_and_activate(store: LibraryStore) -> None:
    store.seed(agent("a"))
    identity = store.seed(squad())
    draft = store.add_version(identity, squad(name="Rascunho"), status=VersionStatus.DRAFT)
    async with store.uow() as uow:
        versions = await uow.workflows.list_versions("comite", SHARED)
        assert versions is not None
        assert [(v.version, v.status, v.is_active) for v in versions] == [
            (1, VersionStatus.PUBLISHED, True),
            (2, VersionStatus.DRAFT, False),
        ]
        assert await uow.workflows.publish_blockers(draft) == ()
        await uow.workflows.publish(identity, draft)
        with pytest.raises(InvalidTransitionError):
            await uow.workflows.publish(identity, draft)
        locked = await uow.workflows.lock_version("comite", 1, SHARED)
        assert locked is not None
        await uow.workflows.activate(identity, locked[1].version_id)
        await uow.commit()
    async with store.uow() as uow:
        versions = await uow.workflows.list_versions("comite", SHARED)
        assert versions is not None
        assert [(v.version, v.is_active) for v in versions] == [(1, True), (2, False)]
        assert await uow.workflows.list_versions("nope", SHARED) is None
        assert await uow.workflows.lock_version("comite", 9, SHARED) is None


async def test_activate_refuses_a_draft(store: LibraryStore) -> None:
    identity = store.seed(squad(members=()), status=VersionStatus.DRAFT)
    async with store.uow() as uow:
        locked = await uow.workflows.lock_version("comite", 1, SHARED)
        assert locked is not None
        with pytest.raises(InvalidTransitionError):
            await uow.workflows.activate(identity, locked[1].version_id)


async def test_publish_blockers_list_unpublished_targets_and_missing_phases(
    store: LibraryStore,
) -> None:
    store.seed(agent("a"), status=VersionStatus.DRAFT)
    store.seed(method("rubrica"))
    rubric = store.identity(EntityKind.METHOD, "rubrica")
    identity = store.seed(
        squad(members=("a",), phases=(), quality_gate_rubric="rubrica"), status=VersionStatus.DRAFT
    )
    async with store.uow() as uow:
        await uow.identities.archive(EntityKind.METHOD, rubric, archived_by="x")
        locked = await uow.workflows.lock_version("comite", 1, SHARED)
        assert locked is not None and locked[0].id == identity
        assert await uow.workflows.publish_blockers(locked[1].version_id) == (
            "the version has no phases",
            "agent 'a' is not published",
            "method 'rubrica' is not published",
        )


def test_simple_schema_checker() -> None:
    checker = SimpleSchemaChecker()
    assert checker.problems({"type": "object", "properties": {"a": {"type": "string"}}}) == []
    assert checker.problems({"type": "objekt"}) == ["$: unknown type 'objekt'"]
    assert checker.problems({"type": "object", "properties": {"a": 1}}) == [
        "$.a must be a schema object"
    ]
