"""The archive of the Studio (PFS-04): the list of archived items and the purge.

Archiving is a soft delete that keeps the slug reserved; the purge is the only way out, and
only for an archived squad or agent. It takes every version; an agent still cast in some
squad version (archived squads included) or a squad with runs stays.
"""

import pytest

from app.modules.admin.domain.entities import EntityKind, VersionStatus
from app.modules.admin.domain.errors import NotArchivedError, PurgeBlockedError
from app.modules.admin.domain.results import Reference
from app.shared.domain.errors import ForbiddenError, NotFoundError, ValidationError

from .conftest import ACME, ADMIN, MEMBER, SHARED, Admin, agent, method, squad


async def test_list_archived_is_the_scope_library_with_who_and_when(admin: Admin) -> None:
    admin.store.seed(method("ativo"))
    admin.store.seed(method("b"), archived=True)
    admin.store.seed(method("a"), archived=True)
    admin.store.seed(method("do-cliente"), scope=ACME, archived=True)

    shared = await admin.list_archived.execute(EntityKind.METHOD, ADMIN, SHARED)
    own = await admin.list_archived.execute(EntityKind.METHOD, ADMIN, ACME)

    assert [s.slug for s in shared] == ["a", "b"]
    assert [s.slug for s in own] == ["do-cliente"]
    assert shared[0].archived_by == "seed"
    assert shared[0].archived_at == admin.store.now()
    assert shared[0].version == 1 and shared[0].status is VersionStatus.PUBLISHED


async def test_archive_then_list_archived_shows_the_caller(admin: Admin) -> None:
    admin.store.seed(agent())
    await admin.archive.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    [item] = await admin.list_archived.execute(EntityKind.AGENT, ADMIN, SHARED)
    assert (item.slug, item.archived_by) == ("analista", "admin-1")


async def test_purge_takes_every_version_and_frees_the_slug(admin: Admin) -> None:
    admin.store.seed(agent())
    identity = admin.store.seed(squad())
    admin.store.add_version(identity, squad(name="Rascunho"), status=VersionStatus.DRAFT)
    await admin.archive.execute(EntityKind.SQUAD, "comite", ADMIN, SHARED)

    await admin.purge.execute(EntityKind.SQUAD, "comite", ADMIN, SHARED)

    assert not admin.store.exists(identity)
    assert admin.store.versions_of(identity) == []
    assert await admin.list_archived.execute(EntityKind.SQUAD, ADMIN, SHARED) == ()
    created = await admin.save.create(squad(), ADMIN, SHARED)  # the slug is free again
    assert created.version == 1
    assert (EntityKind.SQUAD, "comite", SHARED) in admin.listener.calls


async def test_purge_of_an_active_item_conflicts(admin: Admin) -> None:
    identity = admin.store.seed(agent())
    with pytest.raises(NotArchivedError):
        await admin.purge.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    assert admin.store.exists(identity)


async def test_purge_of_a_missing_item_is_not_found(admin: Admin) -> None:
    with pytest.raises(NotFoundError):
        await admin.purge.execute(EntityKind.SQUAD, "never", ADMIN, SHARED)


async def test_purge_of_an_agent_cast_in_any_squad_version_is_blocked(admin: Admin) -> None:
    """Even an archived squad pins the agent: its versions point to it with ``RESTRICT``."""
    admin.store.seed(agent())
    admin.store.seed(squad("velho"), archived=True)
    admin.store.state.identities[
        admin.store.identity(EntityKind.AGENT, "analista")
    ].archived_at = admin.store.now()
    with pytest.raises(PurgeBlockedError) as info:
        await admin.purge.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    assert info.value.references == (Reference(EntityKind.SQUAD, "velho", "Velho"),)

    await admin.purge.execute(EntityKind.SQUAD, "velho", ADMIN, SHARED)
    await admin.purge.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    assert await admin.list_archived.execute(EntityKind.AGENT, ADMIN, SHARED) == ()


async def test_purge_of_a_squad_with_runs_is_blocked(admin: Admin) -> None:
    admin.store.seed(agent())
    identity = admin.store.seed(squad(), archived=True)
    admin.store.add_run(identity)
    with pytest.raises(PurgeBlockedError):
        await admin.purge.execute(EntityKind.SQUAD, "comite", ADMIN, SHARED)
    assert admin.store.exists(identity)


async def test_methods_and_dossiers_are_never_purged(admin: Admin) -> None:
    admin.store.seed(method(), archived=True)
    with pytest.raises(ValidationError):
        await admin.purge.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)


async def test_archive_routes_require_the_mjv_admin_role(admin: Admin) -> None:
    admin.store.seed(agent(), archived=True)
    with pytest.raises(ForbiddenError):
        await admin.list_archived.execute(EntityKind.AGENT, MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.purge.execute(EntityKind.AGENT, "analista", MEMBER, SHARED)
    assert admin.store.commits == 0
