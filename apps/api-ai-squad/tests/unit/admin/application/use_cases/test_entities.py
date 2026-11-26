"""Library CRUD use cases over the in-memory library (v3 behaviour, spec CRUD-01..09)."""

from dataclasses import replace

import pytest

from app.modules.admin.application.use_cases.entities import SaveEntityUseCase
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentMethodLink,
    DossierBody,
    EntityKind,
    InheritedValues,
    MethodBody,
    SquadBody,
    VersionStatus,
)
from app.modules.admin.domain.errors import (
    InUseError,
    InvalidBodyError,
    InvalidReferenceError,
    SlugArchivedError,
    SlugTakenError,
)
from app.modules.admin.domain.results import Reference, SaveAction
from app.shared.application.pagination import PageRequest
from app.shared.domain.errors import ForbiddenError, NotFoundError, ValidationError
from tests.fakes.admin_library import InMemoryLibraryUnitOfWork
from tests.fakes.admin_ports import SimpleSchemaChecker

from .conftest import ACME, ADMIN, MEMBER, SHARED, Admin, agent, dossier, method, piece, squad

# ───────────────────────────── authorization ─────────────────────────────


async def test_every_operation_requires_the_mjv_admin_role(admin: Admin) -> None:
    """Scopes do not open the admin module: ``catalog:admin`` without the role is refused."""
    admin.store.seed(method())
    with pytest.raises(ForbiddenError):
        await admin.list.execute(EntityKind.METHOD, PageRequest(), MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.get.execute(EntityKind.METHOD, "swot", MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.save.create(method("novo"), MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.save.update(EntityKind.METHOD, "swot", method(), MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.archive.execute(EntityKind.METHOD, "swot", MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.restore.execute(EntityKind.METHOD, "swot", MEMBER, SHARED)
    assert admin.store.commits == 0


# ───────────────────────────── list and sheet ─────────────────────────────


async def test_list_is_the_scope_library(admin: Admin) -> None:
    admin.store.seed(method("b"))
    admin.store.seed(method("a"))
    admin.store.seed(method("own"), scope=ACME)
    shared = await admin.list.execute(EntityKind.METHOD, PageRequest(), ADMIN, SHARED)
    own = await admin.list.execute(EntityKind.METHOD, PageRequest(), ADMIN, ACME)
    assert [s.slug for s in shared.items] == ["a", "b"]
    assert [s.slug for s in own.items] == ["own"]


async def test_sheet_of_missing_or_archived_is_not_found(admin: Admin) -> None:
    admin.store.seed(method("gone"), archived=True)
    for slug in ("gone", "never"):
        with pytest.raises(NotFoundError):
            await admin.get.execute(EntityKind.METHOD, slug, ADMIN, SHARED)


async def test_dossier_sheet_carries_its_id_and_rag_status(admin: Admin) -> None:
    identity = admin.store.seed(dossier("mercado", piece("a.md")))
    admin.slice_sync.statuses[identity] = "READY"
    found = await admin.get.execute(EntityKind.DOSSIER, "mercado", ADMIN, SHARED)
    assert found.sheet.identity_id == identity and found.ingestion_status == "READY"
    plain = await admin.get.execute(EntityKind.DOSSIER, "mercado", ADMIN, SHARED)
    assert plain.ingestion_status == "READY"
    admin.store.seed(method())
    other = await admin.get.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    assert other.ingestion_status is None


async def test_unknown_rag_status_does_not_fail_the_sheet(admin: Admin) -> None:
    admin.store.seed(dossier("mercado"))

    async def broken(dossier_id: int) -> str | None:
        raise RuntimeError("rag down")

    admin.slice_sync.ingestion_status = broken  # type: ignore[method-assign]
    found = await admin.get.execute(EntityKind.DOSSIER, "mercado", ADMIN, SHARED)
    assert found.ingestion_status is None


# ───────────────────────────── create ─────────────────────────────


async def test_create_publishes_v1_and_announces(admin: Admin) -> None:
    result = await admin.save.create(method("novo"), ADMIN, SHARED)
    assert (result.slug, result.version, result.status, result.action) == (
        "novo",
        1,
        VersionStatus.PUBLISHED,
        SaveAction.CREATED,
    )
    identity = admin.store.identity(EntityKind.METHOD, "novo")
    assert admin.store.versions_of(identity) == [(1, VersionStatus.PUBLISHED)]
    assert admin.listener.calls == [(EntityKind.METHOD, "novo", SHARED)]


async def test_create_in_a_customer_library_records_creator_and_owner(admin: Admin) -> None:
    await admin.save.create(method("m"), ADMIN, ACME)
    identity = admin.store.identity(EntityKind.METHOD, "m", ACME)
    assert admin.store.state.identities[identity].tenant_id == "acme"
    assert admin.store.state.identities[identity].created_by == "admin-1"
    with pytest.raises(KeyError):
        admin.store.identity(EntityKind.METHOD, "m", SHARED)


async def test_create_over_active_or_archived_slug_conflicts(admin: Admin) -> None:
    admin.store.seed(method("ativo"))
    admin.store.seed(method("arquivado"), archived=True)
    with pytest.raises(SlugTakenError):
        await admin.save.create(method("ativo"), ADMIN, SHARED)
    with pytest.raises(SlugArchivedError):
        await admin.save.create(method("arquivado"), ADMIN, SHARED)
    # The same slug in another library is free (partial unique indexes).
    await admin.save.create(method("ativo"), ADMIN, ACME)


async def test_create_squad_starts_with_origin_panel(admin: Admin) -> None:
    admin.store.seed(agent())
    await admin.save.create(squad(), ADMIN, SHARED)
    identity = admin.store.identity(EntityKind.SQUAD, "comite")
    assert admin.store.inherited_of(identity) == InheritedValues(origin="panel")


async def test_create_as_draft_keeps_v1_a_draft_with_nothing_published(admin: Admin) -> None:
    """AD-21: the Studio's "create squad"."""
    admin.store.seed(agent())
    result = await admin.save.create(squad(), ADMIN, SHARED, draft=True)
    assert (result.version, result.status, result.action) == (
        1,
        VersionStatus.DRAFT,
        SaveAction.CREATED,
    )
    identity = admin.store.identity(EntityKind.SQUAD, "comite")
    assert admin.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    assert admin.store.inherited_of(identity) == InheritedValues(origin="panel")
    assert admin.listener.calls[-1] == (EntityKind.SQUAD, "comite", SHARED)
    with pytest.raises(SlugTakenError):
        await admin.save.create(squad(), ADMIN, SHARED, draft=True)


async def test_body_rules_are_checked_before_touching_the_library(admin: Admin) -> None:
    with pytest.raises(InvalidBodyError) as info:
        await admin.save.create(replace(method("Bad Slug"), name=" "), ADMIN, SHARED)
    assert len(info.value.problems) == 2
    with pytest.raises(InvalidBodyError) as schema:
        await admin.save.create(
            method("m", output_schema={"type": "object", "properties": {"x": {"type": "bogus"}}}),
            ADMIN,
            SHARED,
        )
    assert "output_schema" in schema.value.problems[0]
    assert admin.store.commits == 0


async def test_invalid_references_are_all_reported(admin: Admin) -> None:
    body = agent(methods=(AgentMethodLink("x", 0), AgentMethodLink("y", 1)))
    with pytest.raises(InvalidReferenceError) as info:
        await admin.save.create(body, ADMIN, SHARED)
    assert info.value.missing == ("method 'x'", "method 'y'")
    assert admin.store.commits == 0


# ───────────────────────────── update ─────────────────────────────


async def test_update_of_published_inserts_next_published_version(admin: Admin) -> None:
    identity = admin.store.seed(agent(), inherited=InheritedValues(model="modelo-x"))
    result = await admin.save.update(
        EntityKind.AGENT, "analista", agent(description="nova"), ADMIN, SHARED
    )
    assert (result.version, result.status, result.action) == (
        2,
        VersionStatus.PUBLISHED,
        SaveAction.NEW_VERSION,
    )
    assert admin.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.PUBLISHED),
    ]
    assert admin.store.inherited_of(identity).model == "modelo-x"
    assert admin.listener.calls == [(EntityKind.AGENT, "analista", SHARED)]


async def test_update_of_draft_rewrites_it_and_keeps_it_draft(admin: Admin) -> None:
    identity = admin.store.seed(method(), status=VersionStatus.DRAFT)
    result = await admin.save.update(
        EntityKind.METHOD, "swot", method(description="nova"), ADMIN, SHARED
    )
    assert (result.version, result.status, result.action) == (
        1,
        VersionStatus.DRAFT,
        SaveAction.DRAFT_SAVED,
    )
    assert admin.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    sheet = await admin.get.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    assert isinstance(sheet.sheet.body, MethodBody) and sheet.sheet.body.description == "nova"


async def test_update_with_draft_beside_published_creates_new_version_and_keeps_draft(
    admin: Admin,
) -> None:
    """R-1: the ingestor's draft beside the published version is left alone."""
    identity = admin.store.seed(method(description="v1"))
    admin.store.add_version(identity, method(description="ingestor"), status=VersionStatus.DRAFT)
    result = await admin.save.update(
        EntityKind.METHOD, "swot", method(description="admin"), ADMIN, SHARED
    )
    assert (result.version, result.action) == (3, SaveAction.NEW_VERSION)
    assert admin.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.DRAFT),
        (3, VersionStatus.PUBLISHED),
    ]


async def test_unchanged_content_writes_nothing(admin: Admin) -> None:
    admin.store.seed(method(modes=("a", "b")))
    commits = admin.store.commits
    result = await admin.save.update(
        EntityKind.METHOD, "swot", method(modes=("a", "b")), ADMIN, SHARED
    )
    assert (result.version, result.action) == (1, SaveAction.UNCHANGED)
    assert admin.store.commits == commits and admin.listener.calls == []


async def test_unchanged_still_validates_references_first(admin: Admin) -> None:
    """v3 order: references are resolved before the "unchanged" comparison."""
    admin.store.seed(method("m"))
    admin.store.seed(agent(methods=(AgentMethodLink("m", 0),)))
    identity = admin.store.identity(EntityKind.METHOD, "m")
    admin.store.state.identities[identity].archived_at = admin.store.now()
    with pytest.raises(InvalidReferenceError):
        await admin.save.update(
            EntityKind.AGENT, "analista", agent(methods=(AgentMethodLink("m", 0),)), ADMIN, SHARED
        )


async def test_update_slug_must_match_the_path_and_the_kind(admin: Admin) -> None:
    admin.store.seed(method())
    with pytest.raises(ValidationError):
        await admin.save.update(EntityKind.METHOD, "swot", method("outro"), ADMIN, SHARED)
    with pytest.raises(ValidationError):
        await admin.save.update(EntityKind.AGENT, "swot", method(), ADMIN, SHARED)


async def test_update_of_missing_or_archived_is_not_found(admin: Admin) -> None:
    admin.store.seed(method("gone"), archived=True)
    for slug in ("gone", "never"):
        with pytest.raises(NotFoundError):
            await admin.save.update(EntityKind.METHOD, slug, method(slug), ADMIN, SHARED)


async def test_update_in_customer_scope_does_not_see_shared_item(admin: Admin) -> None:
    admin.store.seed(method())
    with pytest.raises(NotFoundError):
        await admin.save.update(EntityKind.METHOD, "swot", method(), ADMIN, ACME)


# ───────────────────────────── dossier slices ─────────────────────────────


async def test_dossier_save_schedules_only_changed_slices(admin: Admin) -> None:
    identity = admin.store.seed(dossier("mercado", piece("a.md"), piece("b.md", ordinal=1)))
    body = dossier("mercado", piece("a.md"), piece("b.md", "novo", 1), piece("c.md", ordinal=2))
    await admin.save.update(EntityKind.DOSSIER, "mercado", body, ADMIN, SHARED)
    ((dossier_id, scope, changes),) = admin.slice_sync.calls
    assert dossier_id == identity and scope == SHARED
    assert sorted(c.slice.filename for c in changes) == ["b.md", "c.md"]


async def test_dossier_create_schedules_every_slice(admin: Admin) -> None:
    await admin.save.create(dossier("novo", piece("a.md")), ADMIN, SHARED)
    ((_, _, changes),) = admin.slice_sync.calls
    assert [c.slice.filename for c in changes] == ["a.md"]


async def test_dossier_update_must_keep_every_slice(admin: Admin) -> None:
    admin.store.seed(dossier("mercado", piece("a.md"), piece("b.md", ordinal=1)))
    with pytest.raises(InvalidBodyError) as info:
        await admin.save.update(
            EntityKind.DOSSIER, "mercado", dossier("mercado", piece("a.md")), ADMIN, SHARED
        )
    assert "'b.md'" in info.value.problems[0]


async def test_side_effect_failures_do_not_fail_the_save(admin: Admin) -> None:
    admin.listener.fail = True
    admin.slice_sync.fail = True
    result = await admin.save.create(dossier("novo", piece("a.md")), ADMIN, SHARED)
    assert result.action is SaveAction.CREATED
    assert admin.store.identity(EntityKind.DOSSIER, "novo") > 0


# ───────────────────────────── archive and restore ─────────────────────────────


async def test_archive_refuses_items_in_use_by_any_library(admin: Admin) -> None:
    admin.store.seed(agent())
    admin.store.seed(squad("cliente"), scope=ACME)
    with pytest.raises(InUseError) as info:
        await admin.archive.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    assert info.value.references == (Reference(EntityKind.SQUAD, "cliente", "Cliente"),)
    assert admin.listener.calls == []


async def test_archive_then_restore(admin: Admin) -> None:
    identity = admin.store.seed(method())
    await admin.archive.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    assert admin.store.is_archived(identity)
    assert admin.store.state.identities[identity].archived_by == "admin-1"
    with pytest.raises(NotFoundError):
        await admin.archive.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    restored = await admin.restore.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    assert restored.sheet.identity_id == identity and not admin.store.is_archived(identity)
    assert admin.listener.calls == [
        (EntityKind.METHOD, "swot", SHARED),
        (EntityKind.METHOD, "swot", SHARED),
    ]


async def test_restore_of_active_or_missing_is_not_found(admin: Admin) -> None:
    admin.store.seed(method())
    for slug in ("swot", "never"):
        with pytest.raises(NotFoundError):
            await admin.restore.execute(EntityKind.METHOD, slug, ADMIN, SHARED)


async def test_archive_of_missing_is_not_found(admin: Admin) -> None:
    with pytest.raises(NotFoundError):
        await admin.archive.execute(EntityKind.SQUAD, "never", ADMIN, SHARED)


async def test_squad_is_never_in_use(admin: Admin) -> None:
    admin.store.seed(agent())
    admin.store.seed(squad())
    await admin.archive.execute(EntityKind.SQUAD, "comite", ADMIN, SHARED)


# ───────────────────────────── concurrency ─────────────────────────────


async def test_concurrent_creation_of_the_same_slug_is_a_conflict(admin: Admin) -> None:
    """Two creations racing: the loser's commit sees the slug and answers 409, never 500."""
    rival = SaveEntityUseCase(
        uow_factory=admin.store.uow,
        schema_checker=SimpleSchemaChecker(),
        listener=admin.listener,
        slice_sync=admin.slice_sync,
    )
    raced = False

    def racing_uow() -> InMemoryLibraryUnitOfWork:
        uow = admin.store.uow()
        real_commit = uow.commit

        async def commit() -> None:
            nonlocal raced
            if not raced:
                raced = True
                await rival.create(method("novo"), ADMIN, SHARED)
            await real_commit()

        uow.commit = commit  # type: ignore[method-assign]
        return uow

    loser = SaveEntityUseCase(
        uow_factory=racing_uow,
        schema_checker=SimpleSchemaChecker(),
        listener=admin.listener,
        slice_sync=admin.slice_sync,
    )
    with pytest.raises(SlugTakenError):
        await loser.create(method("novo"), ADMIN, SHARED)
    identity = admin.store.identity(EntityKind.METHOD, "novo")
    assert admin.store.versions_of(identity) == [(1, VersionStatus.PUBLISHED)]


async def test_body_types_cover_every_kind(admin: Admin) -> None:
    admin.store.seed(agent())
    for body in (method("m"), agent("a2"), dossier("d"), squad("s")):
        result = await admin.save.create(body, ADMIN, SHARED)
        assert result.action is SaveAction.CREATED
    assert isinstance(
        (await admin.get.execute(EntityKind.SQUAD, "s", ADMIN, SHARED)).sheet.body, SquadBody
    )
    assert isinstance(
        (await admin.get.execute(EntityKind.AGENT, "a2", ADMIN, SHARED)).sheet.body, AgentBody
    )
    assert isinstance(
        (await admin.get.execute(EntityKind.DOSSIER, "d", ADMIN, SHARED)).sheet.body, DossierBody
    )
