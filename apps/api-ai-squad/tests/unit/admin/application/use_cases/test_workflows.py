"""``workflows`` use cases: version history, executable view, publish and activate."""

import pytest

from app.modules.admin.application.ports.integrations import (
    ExecutableMethod,
    ExecutableStep,
    ExecutableWorkflow,
)
from app.modules.admin.domain.entities import EntityKind, VersionStatus
from app.modules.admin.domain.errors import InvalidBodyError
from app.shared.domain.errors import ForbiddenError, InvalidTransitionError, NotFoundError

from .conftest import ACME, ADMIN, MEMBER, SHARED, Admin, agent, squad


def _draft_beside_published(admin: Admin) -> int:
    admin.store.seed(agent())
    identity = admin.store.seed(squad(description="v1"))
    admin.store.add_version(identity, squad(description="v2"), status=VersionStatus.DRAFT)
    return identity


async def test_every_operation_requires_the_mjv_admin_role(admin: Admin) -> None:
    _draft_beside_published(admin)
    with pytest.raises(ForbiddenError):
        await admin.get_workflow.execute("comite", MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.get_version.execute("comite", 1, MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.publish.execute("comite", 2, MEMBER, SHARED)
    with pytest.raises(ForbiddenError):
        await admin.activate.execute("comite", 1, MEMBER, SHARED)


async def test_get_workflow_lists_versions_and_the_active_one(admin: Admin) -> None:
    _draft_beside_published(admin)
    details = await admin.get_workflow.execute("comite", ADMIN, SHARED)
    assert [(v.version, v.status, v.is_active) for v in details.versions] == [
        (1, VersionStatus.PUBLISHED, True),
        (2, VersionStatus.DRAFT, False),
    ]
    assert details.active is not None and details.active.version == 1


async def test_workflow_without_published_version_has_no_active_one(admin: Admin) -> None:
    admin.store.seed(agent())
    admin.store.seed(squad(), status=VersionStatus.DRAFT)
    details = await admin.get_workflow.execute("comite", ADMIN, SHARED)
    assert details.active is None and len(details.versions) == 1


async def test_get_workflow_of_missing_or_archived_is_not_found(admin: Admin) -> None:
    admin.store.seed(agent())
    admin.store.seed(squad("gone"), archived=True)
    admin.store.seed(squad("own"), scope=ACME)
    for key in ("gone", "never"):
        with pytest.raises(NotFoundError):
            await admin.get_workflow.execute(key, ADMIN, SHARED)
    # Squad audience D-8: a squad has no library — any scope reads the one squad of the slug.
    assert (await admin.get_workflow.execute("own", ADMIN, ACME)).key == "own"
    assert (await admin.get_workflow.execute("own", ADMIN, SHARED)).key == "own"


async def test_get_version_returns_the_executable_view(admin: Admin) -> None:
    _draft_beside_published(admin)
    details = await admin.get_workflow.execute("comite", ADMIN, SHARED)
    v1 = details.versions[0]
    executable = ExecutableWorkflow(
        workflow_id=v1.version_id,
        key="comite",
        version=1,
        name="Comite",
        steps=(
            ExecutableStep(
                key="p1",
                name="p1",
                goal="p1",
                completion_criteria="",
                max_delegations=5,
                methods=(ExecutableMethod("analista", "swot", "SWOT", {"type": "object"}),),
            ),
        ),
    )
    admin.view.workflows[v1.version_id] = executable
    found = await admin.get_version.execute("comite", 1, ADMIN, SHARED)
    assert found.info == v1 and found.executable == executable
    draft = await admin.get_version.execute("comite", 2, ADMIN, SHARED)
    assert draft.executable is None and draft.info.status is VersionStatus.DRAFT


async def test_get_version_of_missing_version_or_workflow_is_not_found(admin: Admin) -> None:
    _draft_beside_published(admin)
    with pytest.raises(NotFoundError, match="no version 9"):
        await admin.get_version.execute("comite", 9, ADMIN, SHARED)
    with pytest.raises(NotFoundError, match="workflow 'never'"):
        await admin.get_version.execute("never", 1, ADMIN, SHARED)


async def test_publish_moves_the_pointer_and_announces(admin: Admin) -> None:
    identity = _draft_beside_published(admin)
    info = await admin.publish.execute("comite", 2, ADMIN, SHARED)
    assert (info.version, info.status, info.is_active) == (2, VersionStatus.PUBLISHED, True)
    assert admin.store.versions_of(identity) == [
        (1, VersionStatus.PUBLISHED),
        (2, VersionStatus.PUBLISHED),
    ]
    assert admin.listener.calls == [(EntityKind.SQUAD, "comite", SHARED)]


async def test_publish_of_published_version_conflicts(admin: Admin) -> None:
    _draft_beside_published(admin)
    with pytest.raises(InvalidTransitionError):
        await admin.publish.execute("comite", 1, ADMIN, SHARED)
    assert admin.listener.calls == []


async def test_publish_is_gated_by_phases_and_published_references(admin: Admin) -> None:
    admin.store.seed(agent("rascunho"), status=VersionStatus.DRAFT)
    admin.store.seed(agent("ok"))
    admin.store.seed(squad(members=("rascunho", "ok")), status=VersionStatus.DRAFT)
    with pytest.raises(InvalidBodyError) as info:
        await admin.publish.execute("comite", 1, ADMIN, SHARED)
    assert info.value.problems == ("agent 'rascunho' is not published",)
    admin.store.seed(squad("vazio", members=(), phases=()), status=VersionStatus.DRAFT)
    with pytest.raises(InvalidBodyError, match="no phases"):
        await admin.publish.execute("vazio", 1, ADMIN, SHARED)
    assert admin.store.commits == 0


async def test_publish_of_missing_is_not_found(admin: Admin) -> None:
    _draft_beside_published(admin)
    with pytest.raises(NotFoundError):
        await admin.publish.execute("comite", 7, ADMIN, SHARED)
    with pytest.raises(NotFoundError):
        await admin.publish.execute("never", 1, ADMIN, SHARED)


async def test_activate_rolls_back_to_a_published_version(admin: Admin) -> None:
    _draft_beside_published(admin)
    await admin.publish.execute("comite", 2, ADMIN, SHARED)
    info = await admin.activate.execute("comite", 1, ADMIN, SHARED)
    assert (info.version, info.is_active) == (1, True)
    details = await admin.get_workflow.execute("comite", ADMIN, SHARED)
    assert details.active is not None and details.active.version == 1
    assert len(admin.listener.calls) == 2


async def test_activate_of_draft_conflicts_and_missing_is_not_found(admin: Admin) -> None:
    _draft_beside_published(admin)
    with pytest.raises(InvalidTransitionError):
        await admin.activate.execute("comite", 2, ADMIN, SHARED)
    with pytest.raises(NotFoundError):
        await admin.activate.execute("comite", 3, ADMIN, SHARED)


async def test_listener_failure_does_not_fail_publish(admin: Admin) -> None:
    _draft_beside_published(admin)
    admin.listener.fail = True
    info = await admin.publish.execute("comite", 2, ADMIN, SHARED)
    assert info.status is VersionStatus.PUBLISHED
