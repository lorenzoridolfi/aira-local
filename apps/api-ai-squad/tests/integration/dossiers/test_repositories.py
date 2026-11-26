"""T25: SQL adapters of the dossiers module over the real ``ai_crew`` schema (DOS-01/04/05)."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.document import (
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ConflictError, ValidationError
from app.shared.infrastructure.clock import UuidV7Generator
from tests.fakes.dossiers_providers import FakeEmbeddingGateway, FakeReranker, hash_embedding
from tests.integration.dossiers.conftest import EMBEDDING_DIMENSIONS

TENANT = "tenant-a"
OTHER = "tenant-b"
MODEL = "fake-embed-v1"
IDS = UuidV7Generator()
T0 = datetime(2026, 10, 5, tzinfo=UTC)


def _conforms(factory: SqlAlchemyDossierUnitOfWorkFactory) -> UnitOfWorkFactory[DossierUnitOfWork]:
    return factory


async def _create(uow_factory: SqlAlchemyDossierUnitOfWorkFactory, name: str, tenant: str) -> int:
    async with uow_factory() as uow:
        dossier = await uow.dossiers.create(
            name=name, description="d", tenant_id=tenant, created_by="user-1"
        )
        await uow.commit()
    return dossier.id


async def _insert_shared(
    session_factory: async_sessionmaker[AsyncSession], slug: str, *, archived: bool = False
) -> int:
    async with session_factory() as session:
        dossier_id = (
            await session.execute(
                text(
                    "INSERT INTO ai_crew.dossier (slug, archived_at) VALUES (:s, :a) RETURNING id"
                ),
                {"s": slug, "a": T0 if archived else None},
            )
        ).scalar_one()
        version_id = (
            await session.execute(
                text(
                    "INSERT INTO ai_crew.dossier_version (dossier_id, name, version, status,"
                    " content_hash, published_at) VALUES (:d, :n, 1, 'published', 'h', now())"
                    " RETURNING id"
                ),
                {"d": dossier_id, "n": slug.title()},
            )
        ).scalar_one()
        await session.execute(
            text("UPDATE ai_crew.dossier SET published_version_id = :v WHERE id = :d"),
            {"v": version_id, "d": dossier_id},
        )
        await session.commit()
    return int(dossier_id)


def _document(dossier_id: int, content: str, *, offset: int = 0) -> Document:
    return Document(
        id=IDS.new_id(),
        dossier_id=dossier_id,
        title="doc",
        content_type=ContentType.MARKDOWN,
        checksum=compute_checksum(content),
        size_bytes=len(content.encode()),
        content=content,
        status=DocumentStatus.PENDING,
        error=None,
        created_at=T0 + timedelta(seconds=offset),
    )


def _chunk(document: Document, ordinal: int, content: str, *, model: str = MODEL) -> Chunk:
    return Chunk(
        id=IDS.new_id(),
        dossier_id=document.dossier_id,
        document_id=document.id,
        ordinal=ordinal,
        section_path=("Seção", f"Parte {ordinal}"),
        content=content,
        token_count=len(content) // 4 + 1,
        embedding=hash_embedding(content, EMBEDDING_DIMENSIONS),
        embedding_model=model,
    )


async def _with_chunks(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory, dossier_id: int, *texts: str, offset: int = 0
) -> list[Chunk]:
    document = _document(dossier_id, "\n".join(texts), offset=offset)
    chunks = [_chunk(document, i, t) for i, t in enumerate(texts)]
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.chunks.replace_for_document(document.id, chunks)
        await uow.commit()
    return chunks


async def test_create_writes_identity_published_version_and_ingestion(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    dossier_id = await _create(uow_factory, "Mercado de Crédito", TENANT)

    async with session_factory() as session:
        row = (
            await session.execute(
                text(
                    "SELECT d.slug, d.tenant_id, d.created_by, v.version, v.status, v.name,"
                    " v.published_at IS NOT NULL AS published, i.status AS ingestion"
                    " FROM ai_crew.dossier d"
                    " JOIN ai_crew.dossier_version v ON v.id = d.published_version_id"
                    " JOIN ai_crew.orch_dossier_ingestion i ON i.dossier_id = d.id"
                    " WHERE d.id = :id"
                ),
                {"id": dossier_id},
            )
        ).one()
    assert row.slug == "mercado-de-credito"
    assert (row.tenant_id, row.created_by) == (TENANT, "user-1")
    assert (row.version, row.status, row.published) == (1, "published", True)
    assert row.name == "Mercado de Crédito"
    assert row.ingestion == "READY"


async def test_slug_collision_gets_numeric_suffix_within_owner_and_shared(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await _insert_shared(session_factory, "relatorio")
    first = await _create(uow_factory, "Relatório", TENANT)
    second = await _create(uow_factory, "Relatório", TENANT)
    other_tenant = await _create(uow_factory, "Relatório", OTHER)

    async with uow_factory() as uow:
        keys = [
            (await uow.dossiers.get(first, tenant_id=TENANT)),
            (await uow.dossiers.get(second, tenant_id=TENANT)),
            (await uow.dossiers.get(other_tenant, tenant_id=OTHER)),
        ]
    assert [d.key for d in keys if d] == ["relatorio-2", "relatorio-3", "relatorio-2"]


async def test_visibility_follows_tenant_shared_and_archived(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    own = await _create(uow_factory, "Próprio", TENANT)
    foreign = await _create(uow_factory, "Alheio", OTHER)
    shared = await _insert_shared(session_factory, "compartilhado")
    archived = await _insert_shared(session_factory, "arquivado", archived=True)

    async with uow_factory() as uow:
        assert await uow.dossiers.get(own, tenant_id=TENANT) is not None
        assert await uow.dossiers.get(foreign, tenant_id=TENANT) is None
        visible_shared = await uow.dossiers.get(shared, tenant_id=TENANT)
        assert visible_shared is not None
        assert visible_shared.tenant_id is None
        assert visible_shared.ingestion_status is IngestionStatus.READY  # no ingestion row
        assert await uow.dossiers.get(archived, tenant_id=TENANT) is None
        many = await uow.dossiers.get_many([foreign, shared, own, archived, 999], tenant_id=TENANT)
        assert [d.id for d in many] == [shared, own]
        assert await uow.dossiers.get_for_ingestion(foreign) is not None


async def test_save_ingestion_upserts_status_and_bytes(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    shared = await _insert_shared(session_factory, "sem-linha")
    async with uow_factory() as uow:
        dossier = await uow.dossiers.get_for_ingestion(shared)
        assert dossier is not None
        dossier.reserve_bytes(10, max_bytes=100)
        dossier.start_ingestion()
        await uow.dossiers.save_ingestion(dossier)
        await uow.commit()
    async with uow_factory() as uow:
        stored = await uow.dossiers.get_for_ingestion(shared)
    assert stored is not None
    assert (stored.ingestion_status, stored.total_bytes) == (IngestionStatus.INGESTING, 10)


async def test_duplicate_checksum_conflicts_and_keeps_transaction_usable(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    dossier_id = await _create(uow_factory, "Dedupe", TENANT)
    first = _document(dossier_id, "mesmo conteúdo")
    async with uow_factory() as uow:
        await uow.documents.add(first)
        with pytest.raises(ConflictError):
            await uow.documents.add(_document(dossier_id, "mesmo conteúdo"))
        # The savepoint rolled back only the failed insert.
        found = await uow.documents.get_by_checksum(dossier_id, first.checksum)
        assert found is not None
        assert found.id == first.id
        await uow.commit()

    async with uow_factory() as uow:
        documents = await uow.documents.list_for_dossier(dossier_id)
        found = await uow.documents.get(first.id)
        assert found is not None
        found.mark_failed("EmbeddingError")
        await uow.documents.save(found)
        await uow.commit()
    assert [d.id for d in documents] == [first.id]
    async with uow_factory() as uow:
        assert await uow.documents.statuses_for_dossier(dossier_id) == [DocumentStatus.FAILED]
        assert await uow.documents.list_pending_ids() == []


async def test_list_pending_ids_oldest_first(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    dossier_id = await _create(uow_factory, "Pendentes", TENANT)
    newer = _document(dossier_id, "b", offset=10)
    older = _document(dossier_id, "a", offset=0)
    async with uow_factory() as uow:
        await uow.documents.add(newer)
        await uow.documents.add(older)
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.documents.list_pending_ids() == [older.id, newer.id]


def _deliverable(tenant: str, run_id: UUID) -> Document:
    return Document(
        id=IDS.new_id(),
        dossier_id=None,
        title="Entregável",
        content_type=ContentType.MARKDOWN,
        checksum=compute_checksum(f"{tenant}{run_id}"),
        size_bytes=1,
        content="x",
        status=DocumentStatus.READY,
        error=None,
        created_at=T0,
        tenant_id=tenant,
        kind=DocumentKind.DELIVERABLE,
        run_id=run_id,
    )


async def test_get_deliverable_for_tenant_filters_by_run_and_tenant(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    """CHR-05: a run's deliverable answers only to its own tenant."""
    run = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a90")
    document = _deliverable(TENANT, run)
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.commit()

    async with uow_factory() as uow:
        found = await uow.documents.get_deliverable_for_tenant(run, tenant_id=TENANT)
        assert found is not None and found.id == document.id
        assert await uow.documents.get_deliverable_for_tenant(run, tenant_id=OTHER) is None
        missing = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a91")
        assert await uow.documents.get_deliverable_for_tenant(missing, tenant_id=TENANT) is None


async def test_search_never_returns_chunks_of_another_dossier(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    a = await _create(uow_factory, "A", TENANT)
    b = await _create(uow_factory, "B", TENANT)
    same = "taxa de juros do crédito consignado"
    chunks_a = await _with_chunks(uow_factory, a, same, "inadimplência regional")
    await _with_chunks(uow_factory, b, same, "inadimplência regional")

    query_vector = hash_embedding(same, EMBEDDING_DIMENSIONS)
    async with uow_factory() as uow:
        by_vector = await uow.chunks.search_vector(
            query_vector, dossier_ids=[a], embedding_model=MODEL, limit=30
        )
        by_text = await uow.chunks.search_text(
            "juros crédito", dossier_ids=[a], embedding_model=MODEL, limit=30
        )
    assert {s.chunk.dossier_id for s in by_vector} == {a}
    assert {s.chunk.dossier_id for s in by_text} == {a}
    assert by_vector[0].chunk.id == chunks_a[0].id
    assert by_vector[0].score == pytest.approx(1.0)
    assert [s.chunk.id for s in by_text] == [chunks_a[0].id]
    assert by_text[0].chunk.section_path == ("Seção", "Parte 0")
    # vector stores float4: the round trip keeps ~7 significant digits
    assert by_text[0].chunk.embedding == pytest.approx(chunks_a[0].embedding, rel=1e-5)


async def test_chunks_of_another_embedding_model_are_ignored(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    dossier_id = await _create(uow_factory, "Modelos", TENANT)
    document = _document(dossier_id, "x")
    current = _chunk(document, 0, "crédito rural")
    stale = _chunk(document, 1, "crédito rural", model="old-model")
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.chunks.replace_for_document(document.id, [current, stale])
        await uow.commit()
    async with uow_factory() as uow:
        vector = await uow.chunks.search_vector(
            current.embedding, dossier_ids=[dossier_id], embedding_model=MODEL, limit=30
        )
        textual = await uow.chunks.search_text(
            "crédito", dossier_ids=[dossier_id], embedding_model=MODEL, limit=30
        )
        listed = await uow.chunks.list_for_dossiers([dossier_id], embedding_model=MODEL)
        totals = await uow.chunks.token_totals([dossier_id], embedding_model=MODEL)
    assert [s.chunk.id for s in vector] == [current.id]
    assert [s.chunk.id for s in textual] == [current.id]
    assert [c.id for c in listed] == [current.id]
    assert totals == {dossier_id: current.token_count}


async def test_empty_dossier_filter_is_refused(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    async with uow_factory() as uow:
        with pytest.raises(ValidationError):
            await uow.chunks.search_vector(
                (0.0,) * EMBEDDING_DIMENSIONS, dossier_ids=[], embedding_model=MODEL, limit=5
            )
        with pytest.raises(ValidationError):
            await uow.chunks.search_text("x", dossier_ids=[], embedding_model=MODEL, limit=5)
        with pytest.raises(ValidationError):
            await uow.chunks.list_for_dossiers([], embedding_model=MODEL)


async def test_replace_is_idempotent_and_listing_follows_document_order(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    a = await _create(uow_factory, "Ordem A", TENANT)
    b = await _create(uow_factory, "Ordem B", TENANT)
    later = await _with_chunks(uow_factory, a, "a-later-0", "a-later-1", offset=10)
    earlier = await _with_chunks(uow_factory, a, "a-earlier-0", offset=0)
    in_b = await _with_chunks(uow_factory, b, "b-0", offset=0)

    async with uow_factory() as uow:
        await uow.chunks.replace_for_document(later[0].document_id, later)  # re-ingestion
        await uow.commit()
    async with uow_factory() as uow:
        listed = await uow.chunks.list_for_dossiers([b, a], embedding_model=MODEL)
        totals = await uow.chunks.token_totals([a, b], embedding_model=MODEL)
    expected: list[UUID] = [c.id for c in [*in_b, *earlier, *later]]
    assert [c.id for c in listed] == expected
    assert totals == {
        a: sum(c.token_count for c in [*earlier, *later]),
        b: in_b[0].token_count,
    }


async def test_hybrid_search_over_sql_stays_inside_the_dossier(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    a = await _create(uow_factory, "Híbrida A", TENANT)
    b = await _create(uow_factory, "Híbrida B", TENANT)
    texts = ("spread bancário e juros", "carteira de crédito imobiliário", "juros futuros")
    await _with_chunks(uow_factory, a, *texts)
    await _with_chunks(uow_factory, b, *texts)
    search = HybridSearch(
        uow_factory=_conforms(uow_factory),
        embeddings=FakeEmbeddingGateway(dimensions=EMBEDDING_DIMENSIONS, model=MODEL),
        reranker=FakeReranker(),
        settings=DossierSettings(),
    )

    hits = await search.search("juros", dossier_ids=[a], top_k=8)

    assert hits
    assert {h.chunk.dossier_id for h in hits} == {a}
    assert {h.chunk.content for h in hits} == set(texts)
