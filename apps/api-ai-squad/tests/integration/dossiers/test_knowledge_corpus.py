"""Client corpus over the real schema (spec ``api-ai-squad-v4-rag-do-cliente``): the
``v4_0010`` constraints and the tenant isolation of every SQL path (RAG-07)."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.facade import KnowledgeFacade
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.use_cases.ingest_document import IngestDocument
from app.modules.dossiers.application.use_cases.knowledge import (
    IndexDeliverable,
    ResolveAttachments,
    SessionDeliverableKnowledge,
    SessionIndexState,
)
from app.modules.dossiers.domain.chunk import Chunk
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    AttachmentState,
    AttachmentSummaryView,
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    FailureCode,
    SummaryStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.shared.domain.errors import ConflictError, NotFoundError
from app.shared.infrastructure.clock import UuidV7Generator
from tests.fakes.clock import FakeClock
from tests.fakes.dossiers_providers import (
    FakeDocumentSummarizer,
    FakeEmbeddingGateway,
    FakeReranker,
    FakeTextExtractor,
    InMemoryObjectStorage,
    RecordingIngestionScheduler,
    hash_embedding,
)
from tests.integration.dossiers.conftest import EMBEDDING_DIMENSIONS
from tests.integration.dossiers.test_repositories import _insert_shared

TENANT = "tenant-a"
OTHER = "tenant-b"
MODEL = "fake-embed-v1"
IDS = UuidV7Generator()
T0 = datetime(2026, 10, 21, tzinfo=UTC)
RUN = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a80")


def _corpus_document(
    tenant: str, content: str, *, kind: DocumentKind = DocumentKind.ATTACHMENT, offset: int = 0
) -> Document:
    return Document(
        id=IDS.new_id(),
        dossier_id=None,
        title=f"{tenant}-{kind.value}-{offset}",
        content_type=ContentType.PLAIN,
        checksum=compute_checksum(content),
        size_bytes=len(content.encode()),
        content=content,
        status=DocumentStatus.READY,
        error=None,
        created_at=T0 + timedelta(seconds=offset),
        tenant_id=tenant,
        kind=kind,
        run_id=RUN if kind is DocumentKind.DELIVERABLE else None,
        storage_key=f"tenants/{tenant}/squad/attachments/x/a.pdf"
        if kind is DocumentKind.ATTACHMENT
        else None,
        source_type="application/pdf" if kind is DocumentKind.ATTACHMENT else None,
    )


def _chunk(document: Document, content: str, *, dossier_id: int | None = None) -> Chunk:
    return Chunk(
        id=IDS.new_id(),
        dossier_id=dossier_id if dossier_id is not None else document.dossier_id,
        document_id=document.id,
        ordinal=0,
        section_path=(),
        content=content,
        token_count=5,
        embedding=hash_embedding(content, EMBEDDING_DIMENSIONS),
        embedding_model=MODEL,
        tenant_id=document.tenant_id,
    )


async def _store(uow_factory: SqlAlchemyDossierUnitOfWorkFactory, document: Document) -> Chunk:
    chunk = _chunk(document, document.content)
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.chunks.replace_for_document(document.id, [chunk])
        await uow.commit()
    return chunk


async def _dossier_document(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    dossier_id: int,
    tenant: str | None,
    content: str,
) -> Chunk:
    document = Document(
        id=IDS.new_id(),
        dossier_id=dossier_id,
        title="slice.md",
        content_type=ContentType.MARKDOWN,
        checksum=compute_checksum(content),
        size_bytes=len(content.encode()),
        content=content,
        status=DocumentStatus.READY,
        error=None,
        created_at=T0,
        tenant_id=tenant,
    )
    return await _store(uow_factory, document)


def _search(uow_factory: SqlAlchemyDossierUnitOfWorkFactory) -> HybridSearch:
    return HybridSearch(
        uow_factory=uow_factory,
        embeddings=FakeEmbeddingGateway(dimensions=EMBEDDING_DIMENSIONS, model=MODEL),
        reranker=FakeReranker(),
        settings=DossierSettings(),
    )


async def test_the_corpus_of_a_tenant_never_returns_another_tenants_rows(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    mine = await _store(uow_factory, _corpus_document(TENANT, "prazo de entrega do contrato"))
    await _store(uow_factory, _corpus_document(OTHER, "prazo de entrega do contrato", offset=1))
    shared_used = await _insert_shared(session_factory, "setor-financeiro")
    shared_unused = await _insert_shared(session_factory, "setor-saude")
    used = await _dossier_document(uow_factory, shared_used, None, "prazo de entrega do setor")
    await _dossier_document(uow_factory, shared_unused, None, "prazo de entrega da saude")

    async with uow_factory() as uow:
        visible = await uow.dossiers.visible_ids(
            tenant_id=TENANT, shared_slugs=["setor-financeiro"]
        )
    assert visible == [shared_used]
    hits = await _search(uow_factory).search_scope(
        "prazo de entrega", scope=KnowledgeScope.of(TENANT, dossier_ids=visible), top_k=10
    )

    assert {h.chunk.id for h in hits} == {mine.id, used.id}


async def test_attachment_ids_of_keeps_only_the_tenants(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    mine = await _store(uow_factory, _corpus_document(TENANT, "margem do produto"))
    theirs = await _store(uow_factory, _corpus_document(OTHER, "margem do produto", offset=1))

    async with uow_factory() as uow:
        assert await uow.documents.attachment_ids_of(
            [mine.document_id, theirs.document_id], tenant_id=TENANT
        ) == {mine.document_id}


async def test_only_documents_restricts_both_rankings_to_the_sessions_deliverable(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    """CHR-05 / TD-1: the chat of one session reads only its own deliverable, by vector AND
    by text, even with another deliverable of the same tenant matching the question."""
    content = "prazo de entrega do contrato"
    first = _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE)
    second = replace(
        _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE, offset=1),
        run_id=UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a81"),
    )
    mine = await _store(uow_factory, first)
    await _store(uow_factory, second)
    scope = KnowledgeScope.of(TENANT, only_documents=(first.id,))

    async with uow_factory() as uow:
        by_vector = await uow.chunks.search_vector_in(
            hash_embedding(content, EMBEDDING_DIMENSIONS),
            scope=scope,
            embedding_model=MODEL,
            limit=10,
        )
        by_text = await uow.chunks.search_text_in(
            "prazo de entrega", scope=scope, embedding_model=MODEL, limit=10
        )
        everything = await uow.chunks.search_text_in(
            "prazo de entrega", scope=KnowledgeScope.of(TENANT), embedding_model=MODEL, limit=10
        )

    assert [r.chunk.id for r in by_vector] == [mine.id]
    assert [r.chunk.id for r in by_text] == [mine.id]
    assert len(everything) == 2  # without the restriction both deliverables match


async def test_only_documents_never_reads_another_tenants_document(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    content = "margem do produto"
    document = _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE)
    await _store(uow_factory, document)
    scope = KnowledgeScope.of(OTHER, only_documents=(document.id,))

    async with uow_factory() as uow:
        by_vector = await uow.chunks.search_vector_in(
            hash_embedding(content, EMBEDDING_DIMENSIONS),
            scope=scope,
            embedding_model=MODEL,
            limit=10,
        )
        by_text = await uow.chunks.search_text_in(
            content, scope=scope, embedding_model=MODEL, limit=10
        )
    hits = await _search(uow_factory).search_scope(content, scope=scope, top_k=5)

    assert (by_vector, by_text, hits) == ([], [], [])


def _facade(uow_factory: SqlAlchemyDossierUnitOfWorkFactory) -> KnowledgeFacade:
    search = _search(uow_factory)
    scheduler = RecordingIngestionScheduler()
    settings = DossierSettings()
    return KnowledgeFacade(
        uow_factory=uow_factory,
        search=search,
        index_deliverable=IndexDeliverable(
            uow_factory=uow_factory,
            ids=IDS,
            clock=FakeClock(),
            scheduler=scheduler,
            settings=settings,
        ),
        resolve_attachments=ResolveAttachments(uow_factory),
        session_knowledge=SessionDeliverableKnowledge(
            uow_factory=uow_factory, search=search, scheduler=scheduler, settings=settings
        ),
    )


async def test_spaced_search_never_mixes_sessions_deliverables_and_dossiers(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """ANX-44..48 (D-10/D-11), one tenant: "XPTO" in the deliverable of session A, in an
    attachment of A and in an attachment of B. B's search with B's attachments reads neither
    A's deliverable nor A's attachment; the dossier space reads no corpus document at all."""
    content = "o termo XPTO aparece aqui"
    await _store(uow_factory, _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE))
    of_a = await _store(uow_factory, _corpus_document(TENANT, content, offset=1))
    of_b = await _store(uow_factory, _corpus_document(TENANT, content, offset=2))
    shared = await _insert_shared(session_factory, "setor-xpto")
    in_dossier = await _dossier_document(uow_factory, shared, None, "o termo XPTO no dossiê")
    facade = _facade(uow_factory)

    got = await facade.search_spaced(
        "termo XPTO",
        tenant_id=TENANT,
        session_attachment_ids=[of_b.document_id],
        shared_dossier_slugs=["setor-xpto"],
        top_k=10,
    )
    without = await facade.search_spaced(
        "termo XPTO",
        tenant_id=TENANT,
        session_attachment_ids=[],
        shared_dossier_slugs=["setor-xpto"],
        top_k=10,
    )

    assert [p.chunk_id for p in got.attachments] == [str(of_b.id)]
    assert str(of_a.id) not in {p.chunk_id for p in got.attachments}
    assert [p.chunk_id for p in got.dossiers] == [str(in_dossier.id)]
    assert {p.kind for p in got.dossiers} == {DocumentKind.DOSSIER.value}
    assert without.attachments == []
    assert [p.chunk_id for p in without.dossiers] == [str(in_dossier.id)]


async def test_attachment_summaries_in_the_order_asked_and_only_the_tenants(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    first = replace(
        _corpus_document(TENANT, "a"), summary="resumo de a", summary_status=SummaryStatus.READY
    )
    second = _corpus_document(TENANT, "b", offset=1)
    foreign = _corpus_document(OTHER, "c", offset=2)
    deliverable = _corpus_document(TENANT, "d", kind=DocumentKind.DELIVERABLE, offset=3)
    for document in (first, second, foreign, deliverable):
        await _store(uow_factory, document)
    facade = _facade(uow_factory)

    got = await facade.attachment_summaries([second.id, first.id], tenant_id=TENANT)

    assert got == [
        AttachmentSummaryView(second.id, second.title, DocumentStatus.READY, None),
        AttachmentSummaryView(first.id, first.title, DocumentStatus.READY, "resumo de a"),
    ]
    for outsider in (foreign.id, deliverable.id):
        with pytest.raises(NotFoundError):
            await facade.attachment_summaries([first.id, outsider], tenant_id=TENANT)


async def test_session_chat_reads_only_its_deliverable_never_attachments(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    """ANX-49/50: "XPTO" in the run's deliverable, in an attachment tied to that run (as the
    ones listed in its input), in another attachment of the tenant and in another run's
    deliverable. The chat of the run reads only its own deliverable's chunk."""
    content = "o termo XPTO aparece aqui"
    deliverable = await _store(
        uow_factory, _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE)
    )
    in_input = await _store(
        uow_factory, replace(_corpus_document(TENANT, content, offset=1), run_id=RUN)
    )
    loose = await _store(uow_factory, _corpus_document(TENANT, content, offset=2))
    other_run = await _store(
        uow_factory,
        replace(
            _corpus_document(TENANT, content, kind=DocumentKind.DELIVERABLE, offset=3),
            run_id=UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a81"),
        ),
    )
    facade = _facade(uow_factory)

    got = await facade.session_passages("termo XPTO", tenant_id=TENANT, run_id=RUN)
    everything = await _search(uow_factory).search_scope(
        "termo XPTO", scope=KnowledgeScope.of(TENANT), top_k=10
    )

    assert got.state is SessionIndexState.READY
    assert [p.chunk_id for p in got.passages] == [str(deliverable.id)]
    assert {p.kind for p in got.passages} == {DocumentKind.DELIVERABLE.value}
    # without the restriction the attachments and the other deliverable do match the term
    assert {h.chunk.id for h in everything} == {
        deliverable.id,
        in_input.id,
        loose.id,
        other_run.id,
    }


async def test_tenant_reads_list_get_and_delete(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    attachment = _corpus_document(TENANT, "a")
    deliverable = _corpus_document(TENANT, "b", kind=DocumentKind.DELIVERABLE, offset=1)
    chunk = await _store(uow_factory, attachment)
    await _store(uow_factory, deliverable)

    async with uow_factory() as uow:
        listed = await uow.documents.list_for_tenant(tenant_id=TENANT)
        only = await uow.documents.list_for_tenant(tenant_id=TENANT, kind=DocumentKind.ATTACHMENT)
        assert [d.id for d in listed] == [deliverable.id, attachment.id]
        assert [d.id for d in only] == [attachment.id]
        assert await uow.documents.get_for_tenant(attachment.id, tenant_id=OTHER) is None
        got = await uow.documents.get_for_tenant(attachment.id, tenant_id=TENANT)
        assert got is not None and got.storage_key == attachment.storage_key
        assert (await uow.documents.get_deliverable(RUN)) is not None
        titles = await uow.documents.titles([attachment.id])
        assert titles == {attachment.id: (attachment.title, DocumentKind.ATTACHMENT)}
        await uow.documents.delete(attachment.id)
        await uow.commit()

    async with uow_factory() as uow:
        rows = await uow.chunks.search_vector_in(
            chunk.embedding, scope=KnowledgeScope.of(TENANT), embedding_model=MODEL, limit=10
        )
    assert chunk.id not in {r.chunk.id for r in rows}  # the chunks went with the document


async def test_attachment_pipeline_fields_round_trip(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    """ANX-03/13/14/30: stage, extracted text, summary and failure code are written and read
    back; the light state read is scoped to the tenant's attachments."""
    document = replace(
        _corpus_document(TENANT, ""),
        status=DocumentStatus.PENDING,
        stage=AttachmentStage.STORED,
    )
    deliverable = _corpus_document(TENANT, "d", kind=DocumentKind.DELIVERABLE, offset=1)
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.documents.add(deliverable)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.documents.get_attachment_state(document.id, tenant_id=TENANT) == (
            AttachmentState(DocumentStatus.PENDING, AttachmentStage.STORED, None, None)
        )
        assert await uow.documents.get_attachment_state(document.id, tenant_id=OTHER) is None
        assert await uow.documents.get_attachment_state(deliverable.id, tenant_id=TENANT) is None

    text_ = "texto extraído do pdf"
    document.advance(AttachmentStage.SUMMARIZING)
    document.extracted(text_, compute_checksum(text_), len(text_.encode()))
    document.mark_summary("resumo do anexo")
    document.mark_ready()
    async with uow_factory() as uow:
        await uow.documents.save(document)
        await uow.commit()

    async with uow_factory() as uow:
        got = await uow.documents.get(document.id)
        assert got is not None
        assert (got.content, got.checksum, got.size_bytes) == (
            text_,
            compute_checksum(text_),
            len(text_.encode()),
        )
        assert (got.status, got.stage, got.summary, got.summary_status, got.failure_code) == (
            DocumentStatus.READY,
            None,
            "resumo do anexo",
            SummaryStatus.READY,
            None,
        )

    document.mark_failed("ExtractionError", FailureCode.NO_TEXT)
    async with uow_factory() as uow:
        await uow.documents.save(document)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.documents.get_attachment_state(document.id, tenant_id=TENANT) == (
            AttachmentState(DocumentStatus.FAILED, None, SummaryStatus.READY, FailureCode.NO_TEXT)
        )


async def test_an_ingested_attachment_has_its_summary_and_chunks(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    """ANX-03/14/24: the attachment stored by the upload (``content`` empty) is extracted,
    indexed and summarized through the real schema."""
    text_ = "# Contrato\n\nPrazo de entrega de 90 dias e multa de 2%."
    document = replace(
        _corpus_document(TENANT, ""),
        status=DocumentStatus.PENDING,
        stage=AttachmentStage.STORED,
    )
    assert document.storage_key is not None
    storage = InMemoryObjectStorage()
    storage.objects[document.storage_key] = (text_.encode(), "application/pdf")
    async with uow_factory() as uow:
        await uow.documents.add(document)
        await uow.commit()

    await IngestDocument(
        uow_factory=uow_factory,
        embeddings=FakeEmbeddingGateway(dimensions=EMBEDDING_DIMENSIONS, model=MODEL),
        ids=IDS,
        settings=DossierSettings(),
        storage=storage,
        extractor=FakeTextExtractor(),
        summarizer=FakeDocumentSummarizer(),
    ).execute(document.id)

    async with uow_factory() as uow:
        got = await uow.documents.get(document.id)
        assert got is not None
        assert (got.status, got.stage, got.summary_status, got.failure_code) == (
            DocumentStatus.READY,
            None,
            SummaryStatus.READY,
            None,
        )
        assert got.summary and got.content == text_
        assert (got.checksum, got.size_bytes) == (compute_checksum(text_), len(text_.encode()))
    hits = await _search(uow_factory).search_scope(
        "prazo de entrega", scope=KnowledgeScope.of(TENANT), top_k=5
    )
    assert hits and {h.chunk.document_id for h in hits} == {document.id}


async def test_one_deliverable_per_run(uow_factory: SqlAlchemyDossierUnitOfWorkFactory) -> None:
    await _store(uow_factory, _corpus_document(TENANT, "x", kind=DocumentKind.DELIVERABLE))
    with pytest.raises(ConflictError):
        await _store(
            uow_factory, _corpus_document(TENANT, "y", kind=DocumentKind.DELIVERABLE, offset=1)
        )


@pytest.mark.parametrize(
    "statement",
    [
        # an attachment without its tenant
        "INSERT INTO ai_crew.orch_document (title, content_type, checksum, size_bytes, content,"
        " status, kind) VALUES ('a', 'text/plain', 'c', 1, 'x', 'READY', 'attachment')",
        # a dossier document without its dossier
        "INSERT INTO ai_crew.orch_document (title, content_type, checksum, size_bytes, content,"
        " status, kind, tenant_id) VALUES ('a', 'text/plain', 'c', 1, 'x', 'READY', 'dossier',"
        " 'tenant-a')",
        # a deliverable without its run
        "INSERT INTO ai_crew.orch_document (title, content_type, checksum, size_bytes, content,"
        " status, kind, tenant_id) VALUES ('a', 'text/plain', 'c', 1, 'x', 'READY',"
        " 'deliverable', 'tenant-a')",
    ],
)
async def test_the_schema_refuses_ownerless_documents(
    session_factory: async_sessionmaker[AsyncSession], statement: str
) -> None:
    async with session_factory() as session:
        with pytest.raises(IntegrityError):
            await session.execute(text(statement))
