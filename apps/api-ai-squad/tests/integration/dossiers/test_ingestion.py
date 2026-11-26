"""T26: document → chunks with (fake) embeddings → ``READY``, through the real database."""

from datetime import UTC, datetime

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.application.use_cases.add_document import (
    AddDocument,
    AddDocumentCommand,
)
from app.modules.dossiers.application.use_cases.ingest_document import (
    IngestDocument,
    ResumePendingIngestions,
)
from app.modules.dossiers.domain.document import DocumentStatus
from app.modules.dossiers.domain.dossier import Dossier, IngestionStatus
from app.modules.dossiers.infrastructure.ingestion.scheduler import InProcessIngestionScheduler
from app.modules.dossiers.infrastructure.persistence.unit_of_work import (
    SqlAlchemyDossierUnitOfWorkFactory,
)
from app.modules.dossiers.infrastructure.providers.fake import (
    HashEmbeddingGateway,
    PassThroughReranker,
)
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.infrastructure.clock import SystemClock, UuidV7Generator
from tests.fakes.dossiers_providers import FakeDocumentSummarizer, FakeTextExtractor
from tests.integration.dossiers.conftest import EMBEDDING_DIMENSIONS

PRINCIPAL = Principal(sub="user-1", tenant_id="tenant-a", scopes=frozenset({"runs:write"}))
MARKDOWN = """# Crédito

## Juros
A taxa de juros do crédito consignado caiu no trimestre.

## Inadimplência
A inadimplência regional subiu no Nordeste.
"""


def _port(factory: SqlAlchemyDossierUnitOfWorkFactory) -> UnitOfWorkFactory[DossierUnitOfWork]:
    return factory


async def create_dossier(uow: UnitOfWorkFactory[DossierUnitOfWork], name: str) -> Dossier:
    """Arrange a tenant dossier straight through the repository (creation is the admin's)."""
    async with uow() as work:
        dossier = await work.dossiers.create(
            name=name, description=None, tenant_id=PRINCIPAL.tenant_id, created_by=PRINCIPAL.sub
        )
        await work.commit()
    return dossier


async def test_document_is_ingested_in_background_and_becomes_searchable(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    uow = _port(uow_factory)
    embeddings = HashEmbeddingGateway(dimensions=EMBEDDING_DIMENSIONS)
    settings = DossierSettings()
    ids = UuidV7Generator()
    ingest = IngestDocument(
        uow_factory=uow,
        embeddings=embeddings,
        ids=ids,
        settings=settings,
        storage=None,
        extractor=FakeTextExtractor(),
        summarizer=FakeDocumentSummarizer(),
    )
    scheduler = InProcessIngestionScheduler(ingest.execute)
    add = AddDocument(
        uow_factory=uow, ids=ids, clock=SystemClock(), scheduler=scheduler, settings=settings
    )
    dossier = await create_dossier(uow, "Crédito")

    result = await add.execute(
        AddDocumentCommand(
            dossier_id=dossier.id, title="Relatório", content=MARKDOWN, content_type="text/markdown"
        ),
        PRINCIPAL,
    )
    assert result.created
    await scheduler.wait_idle()

    async with uow_factory() as session:
        stored = await session.dossiers.get(dossier.id, tenant_id=PRINCIPAL.tenant_id)
        document = await session.documents.get(result.document.id)
        chunks = await session.chunks.list_for_dossiers(
            [dossier.id], embedding_model=embeddings.model
        )
    assert stored is not None
    assert stored.ingestion_status is IngestionStatus.READY
    assert stored.total_bytes == len(MARKDOWN.encode())
    assert document is not None
    assert document.status is DocumentStatus.READY
    assert [c.section_path for c in chunks] == [("Crédito", "Juros"), ("Crédito", "Inadimplência")]

    search = HybridSearch(
        uow_factory=uow, embeddings=embeddings, reranker=PassThroughReranker(), settings=settings
    )
    hits = await search.search("inadimplência Nordeste", dossier_ids=[dossier.id], top_k=1)
    assert [h.chunk.section_path for h in hits] == [("Crédito", "Inadimplência")]


async def test_pending_documents_are_resumed_at_startup(
    uow_factory: SqlAlchemyDossierUnitOfWorkFactory,
) -> None:
    uow = _port(uow_factory)
    embeddings = HashEmbeddingGateway(dimensions=EMBEDDING_DIMENSIONS)
    settings = DossierSettings()
    ids = UuidV7Generator()

    class Dropped:
        """A process that died before ingesting: the document stays PENDING."""

        async def schedule(self, document_id: object) -> None:
            return None

    dossier = await create_dossier(uow, "Retomada")
    added = await AddDocument(
        uow_factory=uow, ids=ids, clock=SystemClock(), scheduler=Dropped(), settings=settings
    ).execute(
        AddDocumentCommand(
            dossier_id=dossier.id, title="t", content="# A\ntexto", content_type="text/plain"
        ),
        PRINCIPAL,
    )

    ingest = IngestDocument(
        uow_factory=uow,
        embeddings=embeddings,
        ids=ids,
        settings=settings,
        storage=None,
        extractor=FakeTextExtractor(),
        summarizer=FakeDocumentSummarizer(),
    )
    scheduler = InProcessIngestionScheduler(ingest.execute)
    resumed = await ResumePendingIngestions(uow, scheduler).execute()
    await scheduler.wait_idle()

    async with uow_factory() as session:
        document = await session.documents.get(added.document.id)
        stored = await session.dossiers.get(dossier.id, tenant_id=PRINCIPAL.tenant_id)
    assert resumed == 1
    assert document is not None
    assert document.status is DocumentStatus.READY
    assert stored is not None
    assert stored.ingestion_status is IngestionStatus.READY
    assert datetime.now(UTC) >= document.created_at
