"""A retrievable passage of a document (``orch_chunk``).

``tenant_id`` repeats the document's owner so the corpus filter runs on the chunk table alone:
a chunk without a dossier is only ever returned to its tenant (RAG-07).
"""

from dataclasses import dataclass, field
from types import MappingProxyType
from uuid import UUID

type Embedding = tuple[float, ...]


@dataclass(frozen=True, slots=True)
class Chunk:
    id: UUID
    dossier_id: int | None
    document_id: UUID
    ordinal: int
    section_path: tuple[str, ...]
    content: str
    token_count: int
    embedding: Embedding
    embedding_model: str
    metadata: MappingProxyType[str, str] = field(default_factory=lambda: MappingProxyType({}))
    tenant_id: str | None = None
