"""AUD-09: the triage's candidates — the published squads in the tenant's audience."""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.triage_suggestion import TriageCandidate
from app.modules.orchestration.infrastructure.persistence.triage_candidates import (
    SqlAlchemyTriageCandidateReader,
)
from tests.integration.catalog.conftest import OTHER_TENANT, TENANT, Seeder


@pytest.fixture
def reader(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemyTriageCandidateReader:
    return SqlAlchemyTriageCandidateReader(sessions)


async def _published(
    seeder: Seeder,
    slug: str,
    *,
    tenant: str | None = None,
    name: str = "Squad",
    description: str | None = None,
    archived: bool = False,
    all_clients: bool = False,
) -> int:
    squad_id = await seeder.squad(slug, tenant=tenant, archived=archived, all_clients=all_clients)
    version_id = await seeder.squad_version(squad_id, name=name, description=description)
    await seeder.point("squad", squad_id, version_id)
    return squad_id


async def test_published_squads_of_the_tenant_with_the_published_texts(
    seeder: Seeder, reader: SqlAlchemyTriageCandidateReader
) -> None:
    churn = await _published(
        seeder, "churn", tenant=TENANT, name="Churn v1", description="Reter clientes"
    )
    # a later draft does not change what the triage reads: the run executes the published one
    await seeder.squad_version(churn, version=2, published=False, name="Churn rascunho")
    await _published(seeder, "filas", tenant=TENANT, name="Filas")
    await _published(seeder, "do-outro", tenant=OTHER_TENANT)
    await _published(seeder, "arquivado", tenant=TENANT, archived=True)
    await seeder.squad_version(await seeder.squad("so-rascunho", tenant=TENANT), published=False)

    assert await reader.for_tenant(TENANT) == [
        TriageCandidate("churn", "Churn v1", "Reter clientes"),
        TriageCandidate("filas", "Filas", ""),
    ]


async def test_internal_squads_are_never_a_candidate_for_a_customer(
    seeder: Seeder, reader: SqlAlchemyTriageCandidateReader
) -> None:
    # D-2/AUD-09: a squad with no customer and no all_clients is Interno
    await _published(seeder, "interno", name="Interno")
    await _published(seeder, "comite", tenant=TENANT, name="Comitê do tenant")

    assert await reader.for_tenant(TENANT) == [TriageCandidate("comite", "Comitê do tenant", "")]
    assert await reader.for_tenant(OTHER_TENANT) == []


async def test_multi_customer_squads_are_candidates_of_each_customer(
    seeder: Seeder, reader: SqlAlchemyTriageCandidateReader
) -> None:
    # D-10: a squad may serve several customers (N:N)
    shared_by_two = await _published(seeder, "dupla", tenant=TENANT, name="Dupla")
    await seeder.associate(shared_by_two, OTHER_TENANT)

    assert await reader.for_tenant(TENANT) == [TriageCandidate("dupla", "Dupla", "")]
    assert await reader.for_tenant(OTHER_TENANT) == [TriageCandidate("dupla", "Dupla", "")]


async def test_general_squad_is_a_candidate_only_where_associated(
    seeder: Seeder, reader: SqlAlchemyTriageCandidateReader
) -> None:
    # TSA-01: "Geral" (all_clients) alone does not reach the triage; an association does
    await _published(seeder, "geral", name="Geral", all_clients=True)
    await _published(
        seeder, "geral-do-tenant", tenant=TENANT, name="Geral do tenant", all_clients=True
    )

    assert await reader.for_tenant(TENANT) == [
        TriageCandidate("geral-do-tenant", "Geral do tenant", "")
    ]
    assert await reader.for_tenant("tenant-c") == []


async def test_mjv_without_customer_sees_every_published_active_squad(
    seeder: Seeder, reader: SqlAlchemyTriageCandidateReader
) -> None:
    await _published(seeder, "interno", name="Interno")
    await _published(seeder, "do-outro", tenant=OTHER_TENANT, name="Do outro")
    await _published(seeder, "arquivado", archived=True)
    await seeder.squad_version(await seeder.squad("so-rascunho"), published=False)

    assert await reader.for_tenant("mjv", unscoped=True) == [
        TriageCandidate("do-outro", "Do outro", ""),
        TriageCandidate("interno", "Interno", ""),
    ]
