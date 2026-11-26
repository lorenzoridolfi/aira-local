"""``SaveEntity.save_draft`` over the in-memory library (decision AD-15, spec SSP-03).

The draft-mode save of the Studio's squad: an upsert that never publishes.
"""

from dataclasses import replace

import pytest

from app.modules.admin.domain.entities import (
    EntityKind,
    InheritedValues,
    SquadBody,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.errors import (
    InvalidBodyError,
    InvalidReferenceError,
    SlugArchivedError,
)
from app.modules.admin.domain.results import SaveAction, SaveResult
from app.modules.admin.domain.scope import LibraryScope
from app.shared.domain.errors import ForbiddenError, ValidationError

from .conftest import ACME, ADMIN, MEMBER, SHARED, Admin, agent, dossier, squad

SQUAD = EntityKind.SQUAD


async def _draft(admin: Admin, body: SquadBody, scope: LibraryScope = SHARED) -> SaveResult:
    return await admin.save.save_draft(SQUAD, body.slug, body, ADMIN, scope)


async def test_missing_identity_is_created_with_a_v1_draft(admin: Admin) -> None:
    admin.store.seed(agent())
    result = await _draft(admin, squad())
    assert (result.slug, result.version, result.status, result.action) == (
        "comite",
        1,
        VersionStatus.DRAFT,
        SaveAction.CREATED,
    )
    identity = admin.store.identity(SQUAD, "comite")
    assert admin.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    assert admin.store.state.identities[identity].published_version_id is None
    assert admin.store.state.identities[identity].created_by == "admin-1"
    assert admin.store.inherited_of(identity).origin == "panel"
    assert admin.listener.calls == [(SQUAD, "comite", SHARED)]


async def test_same_draft_again_is_unchanged_and_writes_nothing(admin: Admin) -> None:
    admin.store.seed(agent())
    await _draft(admin, squad())
    commits, calls = admin.store.commits, list(admin.listener.calls)
    result = await _draft(admin, squad())
    assert (result.version, result.status, result.action) == (
        1,
        VersionStatus.DRAFT,
        SaveAction.UNCHANGED,
    )
    assert admin.store.commits == commits and admin.listener.calls == calls


async def test_changed_draft_is_rewritten_in_place(admin: Admin) -> None:
    admin.store.seed(agent())
    admin.store.seed(agent("outro"))
    await _draft(admin, squad(members=()))
    result = await _draft(admin, squad(members=("analista", "outro")))
    assert (result.version, result.status, result.action) == (
        1,
        VersionStatus.DRAFT,
        SaveAction.DRAFT_SAVED,
    )
    identity = admin.store.identity(SQUAD, "comite")
    assert admin.store.versions_of(identity) == [(1, VersionStatus.DRAFT)]
    sheet = await admin.get.execute(SQUAD, "comite", ADMIN, SHARED)
    assert isinstance(sheet.sheet.body, SquadBody)
    assert [s.agent_slug for s in sheet.sheet.body.seats] == ["analista", "outro"]


async def test_published_and_changed_inserts_next_version_as_draft(admin: Admin) -> None:
    admin.store.seed(agent())
    identity = admin.store.seed(squad(), inherited=InheritedValues(origin="ingest"))
    result = await _draft(admin, squad(description="nova"))
    assert (result.version, result.status, result.action) == (
        2,
        VersionStatus.DRAFT,
        SaveAction.DRAFT_CREATED,
    )
    assert admin.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.DRAFT),
    ]
    # Never published: the pointer and the sheet stay on v1; origin is inherited.
    published = admin.store.state.identities[identity].published_version_id
    assert published is not None and admin.store.state.versions[published].version == 1
    sheet = await admin.get.execute(SQUAD, "comite", ADMIN, SHARED)
    assert (sheet.sheet.version, sheet.sheet.status) == (1, VersionStatus.PUBLISHED)
    draft = next(v for v in admin.store.state.versions.values() if v.status is VersionStatus.DRAFT)
    assert draft.inherited.origin == "ingest"


async def test_draft_beside_published_is_the_one_compared_and_rewritten(admin: Admin) -> None:
    admin.store.seed(agent())
    identity = admin.store.seed(squad())
    await _draft(admin, squad(description="rascunho"))
    same = await _draft(admin, squad(description="rascunho"))
    assert (same.version, same.status, same.action) == (
        2,
        VersionStatus.DRAFT,
        SaveAction.UNCHANGED,
    )
    # Equal to the published v1 but not to the draft: the draft is rewritten.
    back = await _draft(admin, squad())
    assert (back.version, back.action) == (2, SaveAction.DRAFT_SAVED)
    assert admin.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.DRAFT),
    ]


async def test_published_and_same_is_unchanged(admin: Admin) -> None:
    admin.store.seed(agent())
    identity = admin.store.seed(squad())
    commits = admin.store.commits
    result = await _draft(admin, squad())
    assert (result.version, result.status, result.action) == (
        1,
        VersionStatus.PUBLISHED,
        SaveAction.UNCHANGED,
    )
    assert admin.store.commits == commits
    assert admin.store.versions_of(identity) == [(1, VersionStatus.PUBLISHED)]


async def test_unknown_or_archived_references_are_422_and_nothing_written(admin: Admin) -> None:
    admin.store.seed(agent("arquivado"), archived=True)
    body = replace(
        squad(),
        seats=(
            SquadSeat(0, "fantasma", dossier_slug="sem-dossie"),
            SquadSeat(1, "arquivado"),
        ),
        quality_gate_rubric="sem-metodo",
    )
    with pytest.raises(InvalidReferenceError) as info:
        await _draft(admin, body)
    assert set(info.value.missing) == {
        "agent 'fantasma'",
        "agent 'arquivado'",
        "dossier 'sem-dossie'",
        "method 'sem-metodo'",
    }
    assert admin.store.commits == 0
    with pytest.raises(KeyError):
        admin.store.identity(SQUAD, "comite")


async def test_references_are_checked_before_unchanged(admin: Admin) -> None:
    admin.store.seed(agent())
    await _draft(admin, squad())
    identity = admin.store.identity(EntityKind.AGENT, "analista")
    admin.store.state.identities[identity].archived_at = admin.store.now()
    with pytest.raises(InvalidReferenceError):
        await _draft(admin, squad())


async def test_requires_the_mjv_admin_role(admin: Admin) -> None:
    admin.store.seed(agent())
    with pytest.raises(ForbiddenError):
        await admin.save.save_draft(SQUAD, "comite", squad(), MEMBER, SHARED)
    assert admin.store.commits == 0


async def test_body_rules_slug_and_kind_are_checked(admin: Admin) -> None:
    with pytest.raises(InvalidBodyError):
        await _draft(admin, squad(name="  ", members=()))
    with pytest.raises(ValidationError):
        await admin.save.save_draft(SQUAD, "outro", squad(members=()), ADMIN, SHARED)
    with pytest.raises(ValidationError):
        await admin.save.save_draft(SQUAD, "mercado", dossier(), ADMIN, SHARED)
    assert admin.store.commits == 0


async def test_archived_identity_is_a_conflict(admin: Admin) -> None:
    admin.store.seed(squad(members=()), archived=True)
    with pytest.raises(SlugArchivedError):
        await _draft(admin, squad(members=()))


async def test_customer_scope_does_not_split_the_squad_library(admin: Admin) -> None:
    """Squad audience D-8/D-9: a squad has no library — with a customer scope the save acts on
    the one squad of that slug (a new draft beside its published v1), never on a copy."""
    admin.store.seed(agent())
    shared = admin.store.seed(squad())
    result = await _draft(admin, squad(description="do cliente"), scope=ACME)
    assert (result.version, result.action) == (2, SaveAction.DRAFT_CREATED)
    assert admin.store.identity(SQUAD, "comite", ACME) == shared
    assert admin.store.state.identities[shared].tenant_id is None
    assert admin.store.versions_of(shared) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.DRAFT),
    ]


async def test_creating_with_a_customer_associates_the_new_squad(admin: Admin) -> None:
    """AUD-12: a squad created with ``x-customer-id`` is associated with that customer."""
    admin.store.seed(agent())
    result = await _draft(admin, squad(), scope=ACME)
    assert (result.version, result.action) == (1, SaveAction.CREATED)
    own = admin.store.identity(SQUAD, "comite")
    assert admin.store.state.identities[own].tenant_id is None
    assert admin.store.state.squad_tenants[own] == {"acme"}
