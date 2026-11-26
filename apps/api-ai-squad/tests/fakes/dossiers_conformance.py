"""Static proof that the dossiers fakes satisfy their ports (checked by mypy)."""

from app.modules.dossiers.application.ports.providers import (
    DocumentSummarizer,
    EmbeddingGateway,
    IngestionScheduler,
    ObjectStorage,
    Reranker,
    TextExtractor,
)
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.infrastructure.extraction.text_extractor import LibraryTextExtractor
from app.modules.dossiers.infrastructure.storage.s3 import S3ObjectStorage
from tests.fakes.dossiers_providers import (
    FakeDocumentSummarizer,
    FakeEmbeddingGateway,
    FakeReranker,
    FakeTextExtractor,
    InMemoryObjectStorage,
    RecordingIngestionScheduler,
)
from tests.fakes.dossiers_store import InMemoryDossierStore

_uow: DossierUnitOfWork = InMemoryDossierStore().uow()
_embeddings: EmbeddingGateway = FakeEmbeddingGateway()
_reranker: Reranker = FakeReranker()
_scheduler: IngestionScheduler = RecordingIngestionScheduler()
_extractor: TextExtractor = FakeTextExtractor()
_library_extractor: TextExtractor = LibraryTextExtractor()
_storage: ObjectStorage = InMemoryObjectStorage()
_s3: ObjectStorage = S3ObjectStorage(bucket="b", region="us-east-1")
_summarizer: DocumentSummarizer = FakeDocumentSummarizer()
