"""Ingest the published ``ai_crew`` dossier slices as v4 documents (TD-9, DOS-06).

Usage::

    python -m scripts.ingest_ai_crew_dossiers            # dry run: prints the plan
    python -m scripts.ingest_ai_crew_dossiers --apply    # writes and ingests

Every published ``dossier_slice_version.body`` of a visible dossier (published, not
archived) becomes one ``orch_document`` of that dossier, then is chunked and embedded with
the configured search provider. Only the project's own tables are written
(``orch_document``, ``orch_chunk``, ``orch_dossier_ingestion``); ``ai_crew`` is only read.

Idempotent: a slice whose body is already a document of the dossier (same checksum) is
skipped. Shared dossiers are read-only through the API (``AddDocument``), which is why this
script writes through the repositories directly instead.
"""

import argparse
import asyncio
import logging
import sys
from dataclasses import dataclass, field

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.bootstrap.settings import Settings
from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.use_cases.ingest_document import IngestDocument
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentStatus,
    compute_checksum,
)
from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.modules.dossiers.infrastructure.providers.cohere import CohereConfig
from app.modules.dossiers.infrastructure.providers.factory import (
    SearchProviders,
    build_search_providers,
)
from app.shared.domain.errors import PayloadTooLargeError
from app.shared.infrastructure.clock import SystemClock, UuidV7Generator
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)

logger = logging.getLogger("ingest_ai_crew_dossiers")

_PUBLISHED_SLICES = text(
    """
    SELECT d.id AS dossier_id, d.slug, s.filename, sv.slice, sv.body
    FROM ai_crew.dossier d
    JOIN ai_crew.dossier_slice s ON s.dossier_id = d.id
    JOIN ai_crew.dossier_slice_version sv
      ON sv.id = s.published_version_id AND sv.dossier_slice_id = s.id
    WHERE d.archived_at IS NULL
      AND d.published_version_id IS NOT NULL
      AND sv.status = 'published'
      AND coalesce(btrim(sv.body), '') <> ''
    ORDER BY d.id, sv.ordinal, s.id
    """
)


@dataclass(frozen=True, slots=True)
class Slice:
    dossier_id: int
    dossier_slug: str
    title: str
    body: str


@dataclass(slots=True)
class Report:
    applied: bool
    planned: int = 0
    already_present: int = 0
    created: int = 0
    ingested: int = 0
    failed: int = 0
    too_large: list[str] = field(default_factory=list)


async def read_slices(engine: AsyncEngine) -> list[Slice]:
    async with engine.connect() as conn:
        rows = (await conn.execute(_PUBLISHED_SLICES)).mappings().all()
    return [
        Slice(
            dossier_id=int(row["dossier_id"]),
            dossier_slug=str(row["slug"]),
            title=str(row["slice"] or row["filename"]),
            body=str(row["body"]),
        )
        for row in rows
    ]


def _providers(settings: Settings) -> SearchProviders:
    cohere: CohereConfig | None = None
    key: str | None = None
    if settings.search_provider.value != "fake":
        if settings.cohere_api_key is None:
            raise SystemExit("COHERE_API_KEY is required when SEARCH_PROVIDER=cohere")
        if settings.cohere_embed_model is None or settings.cohere_rerank_model is None:
            raise SystemExit("COHERE_EMBED_MODEL and COHERE_RERANK_MODEL are required")
        key = settings.cohere_api_key.get_secret_value()
        cohere = CohereConfig(
            embed_model=settings.cohere_embed_model,
            rerank_model=settings.cohere_rerank_model,
            dimensions=settings.embedding_dimensions,
            timeout_seconds=settings.cohere_timeout_seconds,
        )
    api_key = key
    return build_search_providers(
        settings.search_provider.value,
        dimensions=settings.embedding_dimensions,
        cohere=cohere,
        api_key=(lambda: api_key) if api_key is not None else None,
        embed_batch_size=settings.cohere_embed_batch_size,
    )


async def ingest(settings: Settings, *, apply: bool) -> Report:
    if settings.database_url is None:
        raise SystemExit("DATABASE_URL is required")
    engine = create_engine(DatabaseConfig(url=settings.database_url.get_secret_value()))
    report = Report(applied=apply)
    try:
        slices = await read_slices(engine)
        uow_factory = SqlAlchemyDossierUnitOfWorkFactory(create_session_factory(engine))
        dossier_settings = DossierSettings(
            max_bytes=settings.dossier_max_bytes,
            embed_batch_size=settings.cohere_embed_batch_size,
            default_top_k=settings.retrieval_top_k,
        )
        ids, clock = UuidV7Generator(), SystemClock()
        ingest_document: IngestDocument | None = None
        if apply:
            providers = _providers(settings)
            ingest_document = IngestDocument(
                uow_factory=uow_factory,
                embeddings=providers.embeddings,
                ids=ids,
                settings=dossier_settings,
            )

        for item in slices:
            checksum = compute_checksum(item.body)
            size = len(item.body.encode("utf-8"))
            async with uow_factory() as uow:
                dossier = await uow.dossiers.get_for_ingestion(item.dossier_id)
                if dossier is None:
                    continue
                if await uow.documents.get_by_checksum(dossier.id, checksum) is not None:
                    report.already_present += 1
                    continue
                try:
                    dossier.reserve_bytes(size, max_bytes=dossier_settings.max_bytes)
                except PayloadTooLargeError:
                    report.too_large.append(f"{item.dossier_slug}/{item.title}")
                    continue
                report.planned += 1
                if ingest_document is None:
                    continue
                dossier.start_ingestion()
                document = Document(
                    id=ids.new_id(),
                    dossier_id=dossier.id,
                    title=item.title,
                    content_type=ContentType.MARKDOWN,
                    checksum=checksum,
                    size_bytes=size,
                    content=item.body,
                    status=DocumentStatus.PENDING,
                    error=None,
                    created_at=clock.now(),
                )
                await uow.documents.add(document)
                await uow.dossiers.save_ingestion(dossier)
                await uow.commit()
            report.created += 1
            await ingest_document.execute(document.id)
            async with uow_factory() as uow:
                stored = await uow.documents.get(document.id)
            if stored is not None and stored.status is DocumentStatus.READY:
                report.ingested += 1
            else:
                report.failed += 1
        return report
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--apply", action="store_true", help="write and ingest (default: plan)")
    args = parser.parse_args(argv)
    report = asyncio.run(ingest(Settings(), apply=args.apply))
    mode = "apply" if report.applied else "dry-run"
    logger.info(
        "%s: planned=%d already_present=%d created=%d ingested=%d failed=%d too_large=%d",
        mode,
        report.planned,
        report.already_present,
        report.created,
        report.ingested,
        report.failed,
        len(report.too_large),
    )
    for name in report.too_large:
        logger.warning("skipped (dossier over DOSSIER_MAX_BYTES): %s", name)
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
