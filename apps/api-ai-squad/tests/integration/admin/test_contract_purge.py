"""The archive of the Studio on the fake and on SQL (PFS-04): the list of archived items, who
pins an item, runs, and the purge with every version.

On SQL the purge crosses the ``RESTRICT`` edges (``orch_*_settings``, ``squad_expert →
squad_role``) and the INV-10 trigger, which ``v4_0008_purge_archived`` opens only for the
published version of an archived squad or agent.
"""

import pytest
from sqlalchemy.exc import DBAPIError

from app.modules.admin.domain.entities import (
    AgentMethodLink,
    EntityKind,
    VersionStatus,
)
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.scope import LibraryScope
from tests.integration.admin.harness import ACME, SHARED, Harness, agent, method, squad
from tests.integration.admin.sql_seed import Sql


async def lock_id(h: Harness, kind: EntityKind, slug: str, scope: LibraryScope = SHARED) -> int:
    async with h.uow() as uow:
        row = await uow.identities.lock(kind, slug, scope)
    assert row is not None
    return row.id


async def purge(h: Harness, kind: EntityKind, identity_id: int) -> None:
    async with h.uow() as uow:
        await uow.identities.purge(kind, identity_id)
        await uow.commit()


async def test_list_archived_has_the_current_version_and_who_archived(harness: Harness) -> None:
    await harness.seed(method("ativo"))
    await harness.seed(method("b"), archived=True)
    await harness.seed(method("a"), archived=True)
    await harness.seed(method("dele"), scope=ACME, archived=True)

    async with harness.uow() as uow:
        shared = await uow.reader.list_archived(EntityKind.METHOD, SHARED)
        own = await uow.reader.list_archived(EntityKind.METHOD, ACME)

    assert [(s.slug, s.archived_by, s.version) for s in shared] == [
        ("a", "seed", 1),
        ("b", "seed", 1),
    ]
    assert all(s.archived_at is not None for s in shared)
    assert [s.slug for s in own] == ["dele"]


async def test_list_archived_of_squads_ignores_the_scope(harness: Harness) -> None:
    await harness.seed(agent())
    await harness.seed(squad("parado"), archived=True)
    await harness.seed(squad("do-cliente"), scope=ACME, archived=True)
    async with harness.uow() as uow:
        found = await uow.reader.list_archived(EntityKind.SQUAD, SHARED)
    assert [(s.slug, s.members_count) for s in found] == [("do-cliente", 1), ("parado", 1)]


async def test_who_pins_counts_every_version_of_every_squad(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    await harness.seed(agent("bia"))
    await harness.seed(agent("livre"))
    await harness.seed(squad("velho", ("ana",)), archived=True)
    await harness.seed(squad("reserva", (), synthesizer_fallback_agent_slug="bia", roles=()))

    async with harness.uow() as uow:
        ana = await uow.usage.who_pins(EntityKind.AGENT, await _id(harness, "ana"))
        bia = await uow.usage.who_pins(EntityKind.AGENT, await _id(harness, "bia"))
        free = await uow.usage.who_pins(EntityKind.AGENT, await _id(harness, "livre"))

    assert ana == (Reference(EntityKind.SQUAD, "velho", "Velho"),)
    assert bia == (Reference(EntityKind.SQUAD, "reserva", "Reserva"),)
    assert free == ()


async def _id(h: Harness, slug: str) -> int:
    return await lock_id(h, EntityKind.AGENT, slug)


async def test_purge_of_an_archived_squad_takes_every_version_and_frees_the_slug(
    harness: Harness,
) -> None:
    await harness.seed(agent())
    squad_id = await harness.seed(squad(), scope=ACME)  # with an audience row
    await harness.add_draft(squad_id, squad(name="Rascunho"))
    async with harness.uow() as uow:
        await uow.identities.archive(EntityKind.SQUAD, squad_id, archived_by="ana")
        await uow.commit()

    async with harness.uow() as uow:
        assert not await uow.usage.has_runs(squad_id)
    await purge(harness, EntityKind.SQUAD, squad_id)

    assert await harness.version_count(EntityKind.SQUAD, squad_id) == 0
    async with harness.uow() as uow:
        assert await uow.identities.lock(EntityKind.SQUAD, "comite", SHARED) is None
        assert await uow.reader.list_archived(EntityKind.SQUAD, SHARED) == ()
    reborn = await harness.seed(squad())
    assert reborn != squad_id


async def test_purge_of_an_archived_agent_takes_its_versions(harness: Harness) -> None:
    await harness.seed(method())
    body = agent(methods=(AgentMethodLink("swot", 0),), max_tool_calls=3)
    agent_id = await harness.seed(body)
    await harness.add_draft(agent_id, agent(name="Novo nome"))
    async with harness.uow() as uow:
        await uow.identities.archive(EntityKind.AGENT, agent_id, archived_by="ana")
        await uow.commit()

    await purge(harness, EntityKind.AGENT, agent_id)

    assert await harness.version_count(EntityKind.AGENT, agent_id) == 0
    async with harness.uow() as uow:
        assert await uow.identities.lock(EntityKind.AGENT, "analista", SHARED) is None
        assert (
            await uow.usage.who_uses(
                EntityKind.METHOD, await lock_id(harness, EntityKind.METHOD, "swot")
            )
            == ()
        )


async def test_a_squad_with_a_run_has_runs(harness: Harness) -> None:
    await harness.seed(agent())
    squad_id = await harness.seed(squad(), archived=True)
    await harness.add_run(squad_id)
    async with harness.uow() as uow:
        assert await uow.usage.has_runs(squad_id)


async def test_the_archived_summary_carries_the_current_status(harness: Harness) -> None:
    await harness.seed(agent(), archived=True, status=VersionStatus.DRAFT)
    async with harness.uow() as uow:
        [item] = await uow.reader.list_archived(EntityKind.AGENT, SHARED)
    assert item.status is VersionStatus.DRAFT


# ── the INV-10 trigger after v4_0008 (SQL only) ──────────────────────────────

_PUBLISHED = (
    "INSERT INTO ai_crew.squad_version (squad_id, name, origin, version, status, content_hash,"
    " published_at) VALUES (:s, 'A', 'panel', 1, 'published', 'h', now()) RETURNING id"
)
_DRAFT = (
    "INSERT INTO ai_crew.squad_version (squad_id, name, origin, version, status, content_hash)"
    " VALUES (:s, 'A', 'panel', 1, 'draft', 'h') RETURNING id"
)
_COUNT = "SELECT count(*) FROM ai_crew.squad_version WHERE id = :v"
_DELETE = "DELETE FROM ai_crew.squad_version WHERE id = :v"
_RENAME = "UPDATE ai_crew.squad_version SET name = 'B' WHERE id = :v"


async def test_inv10_opens_only_the_delete_of_an_archived_owner(sql: Sql) -> None:
    squad_id = await sql.squad_identity("ativo")
    version_id = await sql.scalar(_PUBLISHED, s=squad_id)
    with pytest.raises(DBAPIError, match="INV-10"):
        await sql.execute(_DELETE, v=version_id)
    with pytest.raises(DBAPIError, match="INV-10"):
        await sql.execute(_RENAME, v=version_id)

    await sql.execute("UPDATE ai_crew.squad SET archived_at = now() WHERE id = :s", s=squad_id)
    with pytest.raises(DBAPIError, match="INV-10"):  # archived: UPDATE stays refused
        await sql.execute(_RENAME, v=version_id)
    await sql.execute(_DELETE, v=version_id)
    assert await sql.scalar(_COUNT, v=version_id) == 0


async def test_a_draft_version_really_leaves_on_delete(sql: Sql) -> None:
    """The old function returned NEW (null on DELETE), which silently skipped the row."""
    squad_id = await sql.squad_identity("rascunho")
    version_id = await sql.scalar(_DRAFT, s=squad_id)
    await sql.execute(_DELETE, v=version_id)
    assert await sql.scalar(_COUNT, v=version_id) == 0
