"""Version cycle of a squad on the fake and on SQL (A8: WF-01, WF-02)."""

import pytest

from app.modules.admin.domain.entities import (
    AgentMethodLink,
    EntityKind,
    MethodKind,
    SquadBody,
    VersionStatus,
)
from app.modules.admin.domain.scope import LibraryScope
from app.shared.domain.errors import InvalidTransitionError
from tests.integration.admin.harness import ACME, SHARED, Harness, agent, method, squad


async def versions(
    h: Harness, slug: str = "comite", scope: LibraryScope = SHARED
) -> list[tuple[int, VersionStatus, bool]]:
    async with h.uow() as uow:
        found = await uow.workflows.list_versions(slug, scope)
    assert found is not None
    return [(v.version, v.status, v.is_active) for v in found]


async def test_versions_list_drafts_beside_the_active_one(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    squad_id = await harness.seed(squad("comite", ("ana",)))
    await harness.add_draft(squad_id, squad("comite", ("ana",), name="Rascunho"))

    assert await versions(harness) == [
        (1, VersionStatus.PUBLISHED, True),
        (2, VersionStatus.DRAFT, False),
    ]
    async with harness.uow() as uow:
        # Squad audience D-8: no library — a customer scope sees the same (only) squad
        assert await uow.workflows.list_versions(
            "comite", ACME
        ) == await uow.workflows.list_versions("comite", SHARED)
        assert await uow.workflows.list_versions("nenhum", SHARED) is None
        found = await uow.workflows.lock_version("comite", 2, SHARED)
        assert found is not None and found[0].id == squad_id and found[1].version == 2
        assert await uow.workflows.lock_version("comite", 9, SHARED) is None


async def test_archived_squads_have_no_versions_to_manage(harness: Harness) -> None:
    await harness.seed(squad("comite", ()), archived=True)

    async with harness.uow() as uow:
        assert await uow.workflows.list_versions("comite", SHARED) is None


async def test_publish_turns_the_draft_into_the_active_version(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    squad_id = await harness.seed(squad("comite", ("ana",)))
    await harness.add_draft(squad_id, squad("comite", ("ana",), name="Nova"))

    async with harness.uow() as uow:
        locked = await uow.workflows.lock_version("comite", 2, SHARED)
        assert locked is not None
        await uow.workflows.publish(squad_id, locked[1].version_id)
        await uow.commit()

    assert await versions(harness) == [
        (1, VersionStatus.PUBLISHED, False),
        (2, VersionStatus.PUBLISHED, True),
    ]
    async with harness.uow() as uow:
        sheet = await uow.reader.sheet(EntityKind.SQUAD, "comite", SHARED)
        assert sheet is not None and isinstance(sheet.body, SquadBody)
        assert sheet.body.name == "Nova" and sheet.published_at is not None
        locked = await uow.workflows.lock_version("comite", 2, SHARED)
        assert locked is not None
        with pytest.raises(InvalidTransitionError):
            await uow.workflows.publish(squad_id, locked[1].version_id)


async def test_activate_rolls_back_to_a_published_version_only(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    squad_id = await harness.seed(squad("comite", ("ana",)))
    await harness.add_draft(squad_id, squad("comite", ("ana",), name="Nova"))
    async with harness.uow() as uow:
        draft = await uow.workflows.lock_version("comite", 2, SHARED)
        first = await uow.workflows.lock_version("comite", 1, SHARED)
        assert draft is not None and first is not None
        with pytest.raises(InvalidTransitionError):
            await uow.workflows.activate(squad_id, draft[1].version_id)

    async with harness.uow() as uow:
        await uow.workflows.publish(squad_id, draft[1].version_id)
        await uow.workflows.activate(squad_id, first[1].version_id)
        await uow.commit()

    assert await versions(harness) == [
        (1, VersionStatus.PUBLISHED, True),
        (2, VersionStatus.PUBLISHED, False),
    ]


async def test_publish_blockers_list_missing_phases_and_unpublished_targets(
    harness: Harness,
) -> None:
    await harness.seed(method("swot"))
    await harness.seed(method("rubrica", kind=MethodKind.RUBRIC), status=VersionStatus.DRAFT)
    await harness.seed(agent("ana", methods=(AgentMethodLink("swot", 0),)))
    await harness.seed(agent("bia"))
    ok = await harness.seed(squad("ok", ("ana",)), status=VersionStatus.DRAFT)
    blocked = await harness.seed(
        squad("bloqueado", ("ana", "bia"), phases=(), quality_gate_rubric="rubrica"),
        status=VersionStatus.DRAFT,
    )
    async with harness.uow() as uow:
        row = await uow.identities.lock(EntityKind.AGENT, "bia", SHARED)
        assert row is not None
        await uow.identities.archive(EntityKind.AGENT, row.id, archived_by="x")
        await uow.commit()

    async with harness.uow() as uow:
        ok_version = await uow.workflows.lock_version("ok", 1, SHARED)
        blocked_version = await uow.workflows.lock_version("bloqueado", 1, SHARED)
        assert ok_version is not None and blocked_version is not None
        assert ok_version[0].id == ok and blocked_version[0].id == blocked
        assert await uow.workflows.publish_blockers(ok_version[1].version_id) == ()
        assert sorted(await uow.workflows.publish_blockers(blocked_version[1].version_id)) == [
            "agent 'bia' is not published",
            "method 'rubrica' is not published",
            "the version has no phases",
        ]
