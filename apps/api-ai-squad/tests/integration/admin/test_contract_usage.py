"""Usage ("em uso"), archive and restore on the fake and on SQL (A7: CRUD-06, CRUD-07).

Only the current version of an active identity of any library counts as a user; older
versions and archived identities never do; a squad is never in use.
"""

from dataclasses import replace

from app.modules.admin.application.ports.library import ResolvedReferences
from app.modules.admin.domain.entities import (
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    DossierSlice,
    EntityBody,
    EntityKind,
    InheritedValues,
    MethodKind,
    SquadSeat,
)
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.scope import LibraryScope
from tests.integration.admin.harness import (
    ACME,
    SHARED,
    Harness,
    agent,
    dossier,
    method,
    squad,
)


async def who_uses(
    h: Harness, kind: EntityKind, slug: str, scope: LibraryScope = SHARED
) -> tuple[Reference, ...]:
    async with h.uow() as uow:
        row = await uow.identities.lock(kind, slug, scope)
        assert row is not None
        return await uow.usage.who_uses(kind, row.id)


async def new_version(h: Harness, kind: EntityKind, identity: int, body: EntityBody) -> None:
    async with h.uow() as uow:
        await uow.versions.insert_published(
            kind,
            identity,
            body=body,
            refs=ResolvedReferences(),
            inherited=InheritedValues.initial(kind),
            content_hash="h",
        )
        await uow.commit()


async def test_an_agent_is_used_by_squads_as_member_or_fallback_of_any_library(
    harness: Harness,
) -> None:
    await harness.seed(agent("ana"))
    await harness.seed(agent("bia"))
    await harness.seed(squad("comite", ("ana",)))
    await harness.seed(squad("do-cliente", ("ana",)), scope=ACME)
    await harness.seed(squad("reserva", (), synthesizer_fallback_agent_slug="bia", roles=()))

    assert await who_uses(harness, EntityKind.AGENT, "ana") == (
        Reference(EntityKind.SQUAD, "comite", "Comite"),
        Reference(EntityKind.SQUAD, "do-cliente", "Do-Cliente"),
    )
    assert await who_uses(harness, EntityKind.AGENT, "bia") == (
        Reference(EntityKind.SQUAD, "reserva", "Reserva"),
    )


async def test_older_versions_and_archived_users_do_not_count(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    squad_id = await harness.seed(squad("comite", ("ana",)))
    await harness.seed(squad("velho", ("ana",)), archived=True)

    await new_version(harness, EntityKind.SQUAD, squad_id, squad("comite", (), roles=()))

    assert await who_uses(harness, EntityKind.AGENT, "ana") == ()


async def test_a_method_is_used_by_agents_and_by_squads_as_rubric(harness: Harness) -> None:
    await harness.seed(method("swot"))
    await harness.seed(method("rubrica", kind=MethodKind.RUBRIC))
    await harness.seed(agent("ana", methods=(AgentMethodLink("swot", 0),)))
    await harness.seed(agent("bia"))
    await harness.seed(squad("comite", ("bia",), quality_gate_rubric="rubrica"))

    assert await who_uses(harness, EntityKind.METHOD, "swot") == (
        Reference(EntityKind.AGENT, "ana", "Ana"),
    )
    assert await who_uses(harness, EntityKind.METHOD, "rubrica") == (
        Reference(EntityKind.SQUAD, "comite", "Comite"),
    )


async def test_a_dossier_is_used_through_groups_slices_and_squad_members(
    harness: Harness,
) -> None:
    await harness.seed(dossier("grupo"))
    await harness.seed(dossier("fatiado", DossierSlice("a.md", "A", 0)))
    await harness.seed(dossier("do-membro"))
    await harness.seed(agent("ana", dossiers=(AgentDossierLink("grupo"),)))
    await harness.seed(
        agent("bia", dossiers=(AgentDossierLink("fatiado", (AgentSliceLink("a.md"),)),))
    )
    await harness.seed(agent("cid"))
    comite = squad("comite", ())
    await harness.seed(replace(comite, seats=(SquadSeat(0, "cid", dossier_slug="do-membro"),)))

    assert await who_uses(harness, EntityKind.DOSSIER, "grupo") == (
        Reference(EntityKind.AGENT, "ana", "Ana"),
    )
    assert await who_uses(harness, EntityKind.DOSSIER, "fatiado") == (
        Reference(EntityKind.AGENT, "bia", "Bia"),
    )
    assert await who_uses(harness, EntityKind.DOSSIER, "do-membro") == (
        Reference(EntityKind.SQUAD, "comite", "Comite"),
    )


async def test_references_carry_the_current_name_once(harness: Harness) -> None:
    await harness.seed(agent("ana"))
    squad_id = await harness.seed(squad("comite", ("ana",), synthesizer_fallback_agent_slug="ana"))
    async with harness.uow() as uow:
        refs = await uow.references.resolve(squad("comite", ("ana",), name="Novo Nome"), SHARED)
        await uow.versions.insert_published(
            EntityKind.SQUAD,
            squad_id,
            body=squad("comite", ("ana",), name="Novo Nome"),
            refs=refs,
            inherited=InheritedValues.initial(EntityKind.SQUAD),
            content_hash="h",
        )
        await uow.commit()

    assert await who_uses(harness, EntityKind.AGENT, "ana") == (
        Reference(EntityKind.SQUAD, "comite", "Novo Nome"),
    )


async def test_a_squad_is_never_in_use(harness: Harness) -> None:
    await harness.seed(squad("comite", ()))

    assert await who_uses(harness, EntityKind.SQUAD, "comite") == ()


async def test_archive_then_restore_once(harness: Harness) -> None:
    await harness.seed(method("swot"))
    await harness.seed(method("ativo"))

    async with harness.uow() as uow:
        row = await uow.identities.lock(EntityKind.METHOD, "swot", SHARED)
        assert row is not None
        await uow.identities.archive(EntityKind.METHOD, row.id, archived_by="ana")
        await uow.commit()

    async with harness.uow() as uow:
        archived = await uow.identities.lock(EntityKind.METHOD, "swot", SHARED)
        assert archived is not None and archived.archived
        assert await uow.reader.sheet(EntityKind.METHOD, "swot", SHARED) is None
        assert not await uow.identities.restore(EntityKind.METHOD, "swot", ACME)
        assert not await uow.identities.restore(EntityKind.METHOD, "ativo", SHARED)
        assert not await uow.identities.restore(EntityKind.METHOD, "nenhum", SHARED)
        assert await uow.identities.restore(EntityKind.METHOD, "swot", SHARED)
        await uow.commit()

    async with harness.uow() as uow:
        assert await uow.reader.sheet(EntityKind.METHOD, "swot", SHARED) is not None
        assert not await uow.identities.restore(EntityKind.METHOD, "swot", SHARED)
