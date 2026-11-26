"""T34: published ``ai_crew`` dossier slices become ingested v4 documents (TD-9, DOS-06)."""

from sqlalchemy import TextClause, text
from sqlalchemy.ext.asyncio import AsyncEngine

from scripts.ingest_ai_crew_dossiers import ingest
from tests.integration.catalog.conftest import Seeder
from tests.integration.conftest import PostgresServer
from tests.integration.scripts.conftest import script_settings

AI_CREW_TABLES = ("dossier", "dossier_version", "dossier_slice", "dossier_slice_version")


async def _dossier_with_slices(seeder: Seeder, slug: str, bodies: list[str | None]) -> int:
    dossier_id = await seeder.identity("dossier", slug)
    version_id = int(
        await seeder.scalar(
            "INSERT INTO ai_crew.dossier_version (dossier_id, name, version, status,"
            " content_hash, published_at) VALUES (:d, :n, 1, 'published', 'h', now())"
            " RETURNING id",
            d=dossier_id,
            n=slug.title(),
        )
    )
    await seeder.point("dossier", dossier_id, version_id)
    for ordinal, body in enumerate(bodies):
        slice_id = int(
            await seeder.scalar(
                "INSERT INTO ai_crew.dossier_slice (dossier_id, filename) VALUES (:d, :f)"
                " RETURNING id",
                d=dossier_id,
                f=f"{slug}-{ordinal}.md",
            )
        )
        slice_version = int(
            await seeder.scalar(
                "INSERT INTO ai_crew.dossier_slice_version (dossier_slice_id, slice, body,"
                " ordinal, version, status, content_hash, published_at)"
                " VALUES (:s, :name, :b, :o, 1, 'published', 'h', now()) RETURNING id",
                s=slice_id,
                name=f"Fatia {ordinal}",
                b=body,
                o=ordinal,
            )
        )
        await seeder.point("dossier_slice", slice_id, slice_version)
    return dossier_id


def _ai_crew_snapshot(server: PostgresServer, database: str) -> str:
    return "\n".join(
        server.psql(database, f"SELECT * FROM ai_crew.{table} ORDER BY id")  # noqa: S608
        for table in AI_CREW_TABLES
    )


async def test_dry_run_plans_without_writing(
    migrated_database: str, engine: AsyncEngine, seeder: Seeder
) -> None:
    await _dossier_with_slices(seeder, "mercado", ["# Mercado\n\nTexto A.", "# B\n\nTexto B."])

    report = await ingest(script_settings(migrated_database), apply=False)

    assert (report.planned, report.created) == (2, 0)
    async with engine.connect() as conn:
        assert await conn.scalar(_count("orch_document")) == 0


async def test_apply_ingests_each_published_slice_once_without_touching_ai_crew(
    migrated_database: str,
    engine: AsyncEngine,
    seeder: Seeder,
    postgres_server: PostgresServer,
    fresh_database: str,
) -> None:
    dossier_id = await _dossier_with_slices(
        seeder, "mercado", ["# Mercado\n\nTexto A.", "# B\n\nTexto B.", None]
    )
    before = _ai_crew_snapshot(postgres_server, fresh_database)

    report = await ingest(script_settings(migrated_database), apply=True)
    again = await ingest(script_settings(migrated_database), apply=True)

    assert (report.created, report.ingested, report.failed) == (2, 2, 0)
    assert (again.created, again.already_present) == (0, 2)
    assert _ai_crew_snapshot(postgres_server, fresh_database) == before
    async with engine.connect() as conn:
        assert await conn.scalar(_count("orch_document", "status = 'READY'")) == 2
        assert await conn.scalar(_count("orch_chunk")) >= 2
        status = await conn.scalar(
            text("SELECT status FROM ai_crew.orch_dossier_ingestion WHERE dossier_id = :d"),
            {"d": dossier_id},
        )
    assert status == "READY"


def _count(table: str, where: str = "true") -> TextClause:
    return text(f"SELECT count(*) FROM ai_crew.{table} WHERE {where}")  # noqa: S608
