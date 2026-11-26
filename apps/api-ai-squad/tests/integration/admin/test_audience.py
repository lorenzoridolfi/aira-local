"""Squad audience over the real ``ai_crew`` schema (AUD-05..07, AUD-12, D-8/D-9).

``SqlAlchemySquadAudienceRepository`` (the N:N ``squad_tenant`` + ``squad.all_clients``/
``personalizar``) and the library-less squad of the admin: a global slug, references in the
shared library, and the association made when a squad is created with a customer.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.audience import SquadAudience
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.errors import InvalidReferenceError, SlugTakenError
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.audience import (
    SqlAlchemySquadAudienceRepository,
)
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from tests.integration.admin.harness import agent, squad
from tests.integration.admin.sql_seed import Sql

T1 = "tenant-1"
T2 = "tenant-2"
ACME = LibraryScope.of_customer("acme")


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemySquadAudienceRepository:
    return SqlAlchemySquadAudienceRepository(sessions)


async def test_map_has_every_active_squad_with_its_audience(
    sql: Sql, repo: SqlAlchemySquadAudienceRepository
) -> None:
    await sql.squad("interno", name="Interno")
    await sql.squad("geral", name="Geral", all_clients=True)
    dupla, _ = await sql.squad("dupla", tenant=T1, name="Dupla")
    await sql.insert("squad_tenant", squad_id=dupla, tenant_id=T2)
    await sql.squad("velho", tenant=T1, name="Velho", archived=True)

    found = await repo.map()

    assert dict(found) == {
        "dupla": SquadAudience(frozenset({T1, T2})),
        "geral": SquadAudience(all_clients=True),
        "interno": SquadAudience(),
    }


async def test_replace_swaps_the_whole_audience_and_keeps_personalizar(
    sql: Sql, repo: SqlAlchemySquadAudienceRepository
) -> None:
    squad_id, _ = await sql.squad("comite", tenant=T1, name="Comitê")
    await repo.set_personalizar("comite", ligado=True)

    found = await repo.replace(
        "comite", tenant_ids=frozenset({T1, "acme"}), all_clients=True, by="adm"
    )

    assert found == SquadAudience(frozenset({T1, "acme"}), all_clients=True, personalizar=True)
    rows = await sql.rows(
        "SELECT tenant_id, created_by FROM ai_crew.squad_tenant WHERE squad_id = :s"
        " ORDER BY tenant_id",
        s=squad_id,
    )
    # the kept row keeps its author; only the new one is written by the caller
    assert rows == [("acme", "adm"), (T1, None)]

    emptied = await repo.replace("comite", tenant_ids=frozenset(), all_clients=False, by="adm")
    assert emptied == SquadAudience(personalizar=True)
    assert await repo.get("comite") == emptied


async def test_missing_or_archived_squad_is_none(
    sql: Sql, repo: SqlAlchemySquadAudienceRepository
) -> None:
    await sql.squad("velho", name="Velho", archived=True)
    for slug in ("velho", "nunca"):
        assert await repo.get(slug) is None
        assert (
            await repo.replace(slug, tenant_ids=frozenset({T1}), all_clients=False, by="adm")
            is None
        )
        assert await repo.set_personalizar(slug, ligado=True) is None
    assert await sql.rows("SELECT * FROM ai_crew.squad_tenant") == []


# ── AUD-12: the admin's squad has no library ─────────────────────────────────


async def test_creating_with_a_customer_associates_the_squad(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    uow_factory = SqlAlchemyLibraryUnitOfWorkFactory(sessions)
    async with uow_factory() as uow:
        squad_id = await uow.identities.create(EntityKind.SQUAD, "comite", ACME, created_by="adm")
        await uow.identities.create(
            EntityKind.SQUAD, "interno", LibraryScope.shared(), created_by="adm"
        )
        await uow.commit()

    assert await sql.rows("SELECT squad_id, tenant_id, created_by FROM ai_crew.squad_tenant") == [
        (squad_id, "acme", "adm")
    ]
    async with uow_factory() as uow:
        # D-8: the slug is global — any scope finds it, and no scope may take it again
        found = await uow.identities.lock(EntityKind.SQUAD, "comite", LibraryScope.shared())
        assert found is not None and found.id == squad_id and found.tenant_id is None
        with pytest.raises(SlugTakenError):
            await uow.identities.create(
                EntityKind.SQUAD, "comite", LibraryScope.of_customer("beta"), created_by="adm"
            )


async def test_squad_references_resolve_in_the_shared_library(
    sessions: async_sessionmaker[AsyncSession], sql: Sql
) -> None:
    await sql.expert("analista")
    await sql.expert("so-do-cliente", tenant="acme")
    uow_factory = SqlAlchemyLibraryUnitOfWorkFactory(sessions)
    async with uow_factory() as uow:
        refs = await uow.references.resolve(squad("comite", ("analista",)), ACME)
        assert set(refs.agents) == {"analista"}
        with pytest.raises(InvalidReferenceError):
            await uow.references.resolve(squad("comite", ("so-do-cliente",)), ACME)
        # an agent still sees its customer's library (D-9 is about squads only)
        await uow.references.resolve(agent("a"), ACME)
