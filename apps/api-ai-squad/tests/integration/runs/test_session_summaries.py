"""LIB-03: ``SqlAlchemySessionSummaryReader`` over the real ``orch_run`` and ``squad_version``.

Two tenants, newest first, the name and recipe of the version each run EXECUTED (a later
version of the same squad does not rename old runs), status and challenge mapped as the domain
says.
"""

from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import Run
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.modules.orchestration.infrastructure.persistence.session_summaries import (
    SqlAlchemySessionSummaryReader,
)
from tests.integration.conftest import PostgresServer
from tests.integration.runs.conftest import RunsDatabase
from tests.integration.runs.test_repositories import NOW, TENANT, UowFactory, insert, new_run

OTHER_TENANT = "tenant-b"


def second_version(server: PostgresServer, db: RunsDatabase) -> int:
    """Version 2 of the template squad, published, renamed and with a recipe."""
    return int(
        server.psql(
            db.name,
            "INSERT INTO ai_crew.squad_version "
            "(squad_id, name, origin, version, status, published_at, content_hash, recipe_origin) "
            "SELECT id, 'Squad renomeado', 'squads', 2, 'published', now(), 'h2', "
            "'crisis-committee' FROM ai_crew.squad WHERE slug = 'squad-exemplo' RETURNING id",
        ).splitlines()[0]
    )


async def test_lists_tenant_runs_newest_first_with_the_executed_version(
    postgres_server: PostgresServer,
    runs_database: RunsDatabase,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    v2 = second_version(postgres_server, runs_database)
    old = new_run(runs_database, input={"challenge": "Vale o crédito rural?"})
    new = new_run(
        runs_database,
        workflow_id=v2,
        workflow_version=2,
        input={"tema": "expansão"},
        now=NOW + timedelta(minutes=5),
    )
    foreign = new_run(runs_database, tenant_id=OTHER_TENANT, now=NOW + timedelta(minutes=10))
    for run in (old, new, foreign):
        await insert(uow_factory, run)

    reader = SqlAlchemySessionSummaryReader(session_factory)
    found = list(await reader.for_tenant(TENANT))

    assert [s.id for s in found] == [new.id, old.id]
    latest, oldest = found
    assert (latest.squad, latest.squad_slug, latest.recipe) == (
        "Squad renomeado",
        "squad-exemplo",
        "crisis-committee",
    )
    assert (oldest.squad, oldest.recipe) == ("Squad exemplo", "")
    assert latest.challenge == "expansão"
    assert oldest.challenge == "Vale o crédito rural?"
    assert latest.status is SessionStatus.RUNNING  # QUEUED is shown as running
    assert latest.created == NOW + timedelta(minutes=5)
    assert [s.id for s in await reader.for_tenant(OTHER_TENANT)] == [foreign.id]


async def test_maps_the_stored_status(
    runs_database: RunsDatabase,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run: Run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        stored = await uow.runs.get(run.id)
        assert stored is not None
        stored.cancel(now=NOW + timedelta(seconds=1))
        await uow.runs.save(stored, owner=None)
        await uow.commit()

    [found] = await SqlAlchemySessionSummaryReader(session_factory).for_tenant(TENANT)

    assert found.status is SessionStatus.INTERRUPTED


async def test_tenant_without_runs_is_empty(
    runs_database: RunsDatabase, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    assert list(await SqlAlchemySessionSummaryReader(session_factory).for_tenant("ninguem")) == []
