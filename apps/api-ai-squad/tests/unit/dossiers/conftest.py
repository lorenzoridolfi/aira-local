from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID, uuid4

import pytest

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.domain.chunk import Chunk
from app.shared.application.principal import Principal
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.dossiers_providers import (
    FakeEmbeddingGateway,
    FakeReranker,
    RecordingIngestionScheduler,
    hash_embedding,
)
from tests.fakes.dossiers_store import InMemoryDossierStore


@dataclass
class Env:
    store: InMemoryDossierStore
    embeddings: FakeEmbeddingGateway
    reranker: FakeReranker
    scheduler: RecordingIngestionScheduler
    clock: FakeClock
    ids: SequentialIdGenerator
    settings: DossierSettings

    def chunk(
        self,
        dossier_id: int,
        content: str,
        *,
        ordinal: int = 0,
        document_id: UUID | None = None,
        model: str | None = None,
        token_count: int = 10,
    ) -> Chunk:
        return Chunk(
            id=uuid4(),
            dossier_id=dossier_id,
            document_id=document_id or uuid4(),
            ordinal=ordinal,
            section_path=("S",),
            content=content,
            token_count=token_count,
            embedding=hash_embedding(content, self.embeddings.dimensions),
            embedding_model=model or self.embeddings.model,
        )

    def seed_chunks(self, dossier_id: int, contents: Sequence[str]) -> list[Chunk]:
        document_id = uuid4()
        chunks = [
            self.chunk(dossier_id, c, ordinal=i, document_id=document_id)
            for i, c in enumerate(contents)
        ]
        self.store.seed_chunks(*chunks)
        return chunks


@pytest.fixture
def env() -> Env:
    return Env(
        store=InMemoryDossierStore(),
        embeddings=FakeEmbeddingGateway(dimensions=16),
        reranker=FakeReranker(),
        scheduler=RecordingIngestionScheduler(),
        clock=FakeClock(),
        ids=SequentialIdGenerator(),
        settings=DossierSettings(max_bytes=1000, embed_batch_size=2),
    )


@pytest.fixture
def alice() -> Principal:
    return Principal(sub="alice", tenant_id="t1", scopes=frozenset({"runs:read", "runs:write"}))


@pytest.fixture
def bob() -> Principal:
    return Principal(sub="bob", tenant_id="t2", scopes=frozenset({"runs:read", "runs:write"}))
