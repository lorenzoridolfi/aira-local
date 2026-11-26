"""``v4_0021_phase_version`` over Postgres (spec ``api-ai-squad-v4-versao-da-fase-refeita``):
``PhaseVersionRepository`` (VER-01..03, VER-05). Same behaviour as the in-memory fake
(``tests/fakes/orchestration_store.py``)."""

from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.integration.runs.conftest import RunsDatabase

from .test_repositories import NOW, UowFactory, insert, new_run

LATER = NOW + timedelta(minutes=5)


def content(body: str) -> dict[str, object]:
    return {
        "text": body,
        "primitive": "synthesis",
        "contributors": [],
        "contributors_ok": 0,
        "contributors_total": 0,
        "phase_ok": True,
    }


async def test_archive_numbers_each_phase_from_1_and_lists_newest_first(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run, other = new_run(runs_database), new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, other)

    async with uow_factory() as uow:
        first = await uow.phase_versions.archive(
            run.id, "ideias", content("v1"), created_at=NOW, superseded_at=LATER
        )
        second = await uow.phase_versions.archive(
            run.id, "ideias", content("v2"), created_at=NOW, superseded_at=LATER
        )
        frame = await uow.phase_versions.archive(
            run.id, "enquadrar", content("e1"), created_at=NOW, superseded_at=LATER
        )
        await uow.phase_versions.archive(
            other.id, "ideias", content("outro"), created_at=NOW, superseded_at=LATER
        )
        await uow.commit()

    assert (first, second, frame) == (1, 2, 1)
    async with uow_factory() as uow:
        counts = await uow.phase_versions.counts(run.id)
        listed = await uow.phase_versions.list_for_phase(run.id, "ideias")
        none = await uow.phase_versions.list_for_phase(run.id, "sintese")
    assert counts == {"ideias": 2, "enquadrar": 1}
    assert [(v.version, v.content["text"]) for v in listed] == [(2, "v2"), (1, "v1")]
    assert listed[0].created_at == NOW and listed[0].superseded_at == LATER
    assert none == []


async def test_the_versions_go_with_the_run(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        await uow.phase_versions.archive(
            run.id, "ideias", content("v1"), created_at=NOW, superseded_at=LATER
        )
        await uow.commit()

    async with session_factory() as session:
        await session.execute(text("DELETE FROM ai_crew.orch_run WHERE id = :r"), {"r": run.id})
        await session.commit()
        left = (
            await session.execute(
                text("SELECT count(*) FROM ai_crew.orch_phase_version WHERE run_id = :r"),
                {"r": run.id},
            )
        ).scalar_one()
    assert left == 0
