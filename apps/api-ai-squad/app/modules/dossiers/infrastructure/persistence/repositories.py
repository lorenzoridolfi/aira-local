"""SQLAlchemy adapters of the dossiers persistence ports.

Every chunk query filters by the configured ``embedding_model`` and by its owner in SQL:
either ``dossier_id = ANY(:ids)`` (an empty dossier filter is refused before any SQL runs) or
a :class:`KnowledgeScope` (the client corpus: ``dossier_id IS NULL AND tenant_id = :t``, plus
the visible dossiers).
Vector search enables ``hnsw.iterative_scan`` with ``SET LOCAL`` (transaction scoped, so it
is compatible with RDS Proxy): with a filtered HNSW scan it keeps scanning until ``limit``
rows pass the filter instead of returning fewer.
"""

import hashlib
from collections.abc import Sequence
from types import MappingProxyType
from typing import Any, cast
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    BindParameter,
    ColumnClause,
    ColumnElement,
    Row,
    Select,
    Table,
    and_,
    any_,
    bindparam,
    delete,
    false,
    func,
    insert,
    literal_column,
    or_,
    select,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.types import TypeEngine

from app.modules.dossiers.application.ports.repositories import ScoredChunk
from app.modules.dossiers.domain.chunk import Chunk, Embedding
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
)
from app.modules.dossiers.domain.dossier import (
    Dossier,
    IngestionStatus,
    require_dossier_ids,
    slugify,
)
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.modules.dossiers.infrastructure.persistence.ai_crew_tables import (
    dossier,
    dossier_version,
)
from app.modules.dossiers.infrastructure.persistence.models import (
    ChunkModel,
    DocumentModel,
    DossierIngestionModel,
)
from app.shared.domain.errors import ConflictError

_ingestion = cast(Table, DossierIngestionModel.__table__)
_document = cast(Table, DocumentModel.__table__)
_chunk = cast(Table, ChunkModel.__table__)
_BIGINT_ARRAY: TypeEngine[Any] = ARRAY(BigInteger())
_UUID_ARRAY: TypeEngine[Any] = ARRAY(PG_UUID(as_uuid=True))
#: How many corpus documents a listing returns at most (newest first).
MAX_LISTED_DOCUMENTS = 200

_TS_CONFIG: ColumnClause[Any] = literal_column("'portuguese'::regconfig")


def _ids_param(ids: Sequence[int]) -> BindParameter[Any]:
    """A ``bigint[]`` bind parameter for ``= ANY(...)`` and ``array_position``."""
    return bindparam(None, list(ids), type_=_BIGINT_ARRAY)


def _visible(tenant_id: str) -> ColumnElement[bool]:
    """D-4: shared collection (``tenant_id IS NULL``) plus the tenant's own; never archived."""
    return and_(
        dossier.c.archived_at.is_(None),
        or_(dossier.c.tenant_id.is_(None), dossier.c.tenant_id == tenant_id),
    )


def _dossier_select() -> Select[*tuple[Any, ...]]:
    return (
        select(
            dossier.c.id,
            dossier.c.slug,
            dossier.c.tenant_id,
            dossier.c.created_by,
            dossier_version.c.name,
            dossier_version.c.description,
            func.coalesce(_ingestion.c.status, IngestionStatus.READY.value).label("status"),
            func.coalesce(_ingestion.c.total_bytes, 0).label("total_bytes"),
        )
        .select_from(dossier)
        .join(dossier_version, dossier_version.c.id == dossier.c.published_version_id)
        .outerjoin(_ingestion, _ingestion.c.dossier_id == dossier.c.id)
    )


def _to_dossier(row: Row[*tuple[Any, ...]]) -> Dossier:
    return Dossier(
        id=row.id,
        key=row.slug,
        name=row.name,
        description=row.description,
        tenant_id=row.tenant_id,
        created_by=row.created_by,
        ingestion_status=IngestionStatus(row.status),
        total_bytes=int(row.total_bytes),
    )


class SqlAlchemyDossierRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self, *, name: str, description: str | None, tenant_id: str, created_by: str
    ) -> Dossier:
        slug = await self._free_slug(slugify(name), tenant_id)
        try:
            async with self._session.begin_nested():
                dossier_id = (
                    await self._session.execute(
                        insert(dossier)
                        .values(slug=slug, tenant_id=tenant_id, created_by=created_by)
                        .returning(dossier.c.id)
                    )
                ).scalar_one()
                version_id = (
                    await self._session.execute(
                        insert(dossier_version)
                        .values(
                            dossier_id=dossier_id,
                            name=name,
                            description=description,
                            version=1,
                            status="published",
                            content_hash=_content_hash(name, description),
                            published_at=func.now(),
                        )
                        .returning(dossier_version.c.id)
                    )
                ).scalar_one()
                await self._session.execute(
                    update(dossier)
                    .where(dossier.c.id == dossier_id)
                    .values(published_version_id=version_id)
                )
                await self._session.execute(
                    insert(_ingestion).values(
                        dossier_id=dossier_id,
                        status=IngestionStatus.READY.value,
                        total_bytes=0,
                    )
                )
        except IntegrityError as error:
            raise ConflictError("dossier slug already taken") from error
        return Dossier(
            id=dossier_id,
            key=slug,
            name=name,
            description=description,
            tenant_id=tenant_id,
            created_by=created_by,
            ingestion_status=IngestionStatus.READY,
            total_bytes=0,
        )

    async def _free_slug(self, base: str, tenant_id: str) -> str:
        """The slug is unique within its owner; it also avoids the shared collection's slugs
        so a tenant dossier never shadows a shared one by accident."""
        rows = await self._session.execute(
            select(dossier.c.slug).where(
                or_(dossier.c.tenant_id.is_(None), dossier.c.tenant_id == tenant_id),
                or_(dossier.c.slug == base, dossier.c.slug.like(f"{base}-%")),
            )
        )
        taken = set(rows.scalars())
        slug, n = base, 2
        while slug in taken:
            slug, n = f"{base}-{n}", n + 1
        return slug

    async def get(self, dossier_id: int, *, tenant_id: str) -> Dossier | None:
        row = (
            await self._session.execute(
                _dossier_select().where(dossier.c.id == dossier_id, _visible(tenant_id))
            )
        ).first()
        return _to_dossier(row) if row is not None else None

    async def get_many(self, dossier_ids: Sequence[int], *, tenant_id: str) -> list[Dossier]:
        ids = list(dict.fromkeys(dossier_ids))
        if not ids:
            return []
        rows = await self._session.execute(
            _dossier_select().where(dossier.c.id.in_(ids), _visible(tenant_id))
        )
        found = {row.id: _to_dossier(row) for row in rows}
        return [found[i] for i in ids if i in found]

    async def visible_ids(self, *, tenant_id: str, shared_slugs: Sequence[str]) -> list[int]:
        rows = await self._session.execute(
            select(dossier.c.id)
            .where(
                dossier.c.archived_at.is_(None),
                or_(
                    dossier.c.tenant_id == tenant_id,
                    and_(
                        dossier.c.tenant_id.is_(None),
                        dossier.c.slug.in_(list(dict.fromkeys(shared_slugs))),
                    ),
                ),
            )
            .order_by(dossier.c.id)
        )
        return [int(i) for i in rows.scalars()]

    async def get_for_ingestion(self, dossier_id: int) -> Dossier | None:
        row = (
            await self._session.execute(_dossier_select().where(dossier.c.id == dossier_id))
        ).first()
        return _to_dossier(row) if row is not None else None

    async def save_ingestion(self, dossier_: Dossier) -> None:
        statement = pg_insert(_ingestion).values(
            dossier_id=dossier_.id,
            status=dossier_.ingestion_status.value,
            total_bytes=dossier_.total_bytes,
        )
        await self._session.execute(
            statement.on_conflict_do_update(
                index_elements=[_ingestion.c.dossier_id],
                set_={
                    "status": statement.excluded.status,
                    "total_bytes": statement.excluded.total_bytes,
                    "updated_at": func.now(),
                },
            )
        )


def _content_hash(name: str, description: str | None) -> str:
    return hashlib.sha256(f"{name}\n{description or ''}".encode()).hexdigest()


def _to_document(row: Row[*tuple[Any, ...]]) -> Document:
    return Document(
        id=row.id,
        dossier_id=row.dossier_id,
        title=row.title,
        content_type=ContentType(row.content_type),
        checksum=row.checksum,
        size_bytes=int(row.size_bytes),
        content=row.content,
        status=DocumentStatus(row.status),
        error=row.error,
        created_at=row.created_at,
        tenant_id=row.tenant_id,
        kind=DocumentKind(row.kind),
        run_id=row.run_id,
        storage_key=row.storage_key,
        source_type=row.source_type,
        source_name=row.source_name,
        stage=_stage(row.stage),
        summary=row.summary,
        summary_status=_summary_status(row.summary_status),
        failure_code=_failure_code(row.failure_code),
    )


def _stage(value: str | None) -> AttachmentStage | None:
    return AttachmentStage(value) if value is not None else None


def _summary_status(value: str | None) -> SummaryStatus | None:
    return SummaryStatus(value) if value is not None else None


def _failure_code(value: str | None) -> FailureCode | None:
    return FailureCode(value) if value is not None else None


def _pipeline_values(document: Document) -> dict[str, str | None]:
    return {
        "stage": document.stage.value if document.stage is not None else None,
        "summary": document.summary,
        "summary_status": (
            document.summary_status.value if document.summary_status is not None else None
        ),
        "failure_code": document.failure_code.value if document.failure_code is not None else None,
    }


def _corpus_document(tenant_id: str) -> ColumnElement[bool]:
    """A document of the tenant's own corpus (attachment or deliverable, never a dossier)."""
    return and_(_document.c.tenant_id == tenant_id, _document.c.kind != DocumentKind.DOSSIER.value)


class SqlAlchemyDocumentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, document: Document) -> None:
        # A savepoint keeps the surrounding transaction usable after a unique violation.
        try:
            async with self._session.begin_nested():
                await self._session.execute(
                    insert(_document).values(
                        id=document.id,
                        dossier_id=document.dossier_id,
                        title=document.title,
                        content_type=document.content_type.value,
                        checksum=document.checksum,
                        size_bytes=document.size_bytes,
                        content=document.content,
                        status=document.status.value,
                        error=document.error,
                        created_at=document.created_at,
                        tenant_id=document.tenant_id,
                        kind=document.kind.value,
                        run_id=document.run_id,
                        storage_key=document.storage_key,
                        source_type=document.source_type,
                        source_name=document.source_name,
                        **_pipeline_values(document),
                    )
                )
        except IntegrityError as error:
            raise ConflictError("document already in dossier") from error

    async def get(self, document_id: UUID) -> Document | None:
        row = (
            await self._session.execute(select(_document).where(_document.c.id == document_id))
        ).first()
        return _to_document(row) if row is not None else None

    async def get_by_checksum(self, dossier_id: int, checksum: str) -> Document | None:
        row = (
            await self._session.execute(
                select(_document).where(
                    _document.c.dossier_id == dossier_id, _document.c.checksum == checksum
                )
            )
        ).first()
        return _to_document(row) if row is not None else None

    async def save(self, document: Document) -> None:
        await self._session.execute(
            update(_document)
            .where(_document.c.id == document.id)
            .values(
                status=document.status.value,
                error=document.error,
                content=document.content,
                checksum=document.checksum,
                size_bytes=document.size_bytes,
                **_pipeline_values(document),
            )
        )

    async def list_for_dossier(self, dossier_id: int) -> list[Document]:
        rows = await self._session.execute(
            select(_document)
            .where(_document.c.dossier_id == dossier_id)
            .order_by(_document.c.created_at, _document.c.id)
        )
        return [_to_document(row) for row in rows]

    async def statuses_for_dossier(self, dossier_id: int) -> list[DocumentStatus]:
        rows = await self._session.execute(
            select(_document.c.status).where(_document.c.dossier_id == dossier_id)
        )
        return [DocumentStatus(status) for status in rows.scalars()]

    async def list_pending_ids(self) -> list[UUID]:
        rows = await self._session.execute(
            select(_document.c.id)
            .where(_document.c.status == DocumentStatus.PENDING.value)
            .order_by(_document.c.created_at, _document.c.id)
        )
        return list(rows.scalars())

    async def get_for_tenant(self, document_id: UUID, *, tenant_id: str) -> Document | None:
        row = (
            await self._session.execute(
                select(_document).where(_document.c.id == document_id, _corpus_document(tenant_id))
            )
        ).first()
        return _to_document(row) if row is not None else None

    async def get_attachment_state(
        self, document_id: UUID, *, tenant_id: str
    ) -> AttachmentState | None:
        row = (
            await self._session.execute(
                select(
                    _document.c.status,
                    _document.c.stage,
                    _document.c.summary_status,
                    _document.c.failure_code,
                ).where(
                    _document.c.id == document_id,
                    _document.c.tenant_id == tenant_id,
                    _document.c.kind == DocumentKind.ATTACHMENT.value,
                )
            )
        ).first()
        if row is None:
            return None
        return AttachmentState(
            status=DocumentStatus(row.status),
            stage=_stage(row.stage),
            summary_status=_summary_status(row.summary_status),
            failure_code=_failure_code(row.failure_code),
        )

    async def list_for_tenant(
        self, *, tenant_id: str, kind: DocumentKind | None = None
    ) -> list[Document]:
        where = _corpus_document(tenant_id)
        if kind is not None:
            where = and_(where, _document.c.kind == kind.value)
        rows = await self._session.execute(
            select(_document)
            .where(where)
            .order_by(_document.c.created_at.desc(), _document.c.id.desc())
            .limit(MAX_LISTED_DOCUMENTS)
        )
        return [_to_document(row) for row in rows]

    async def delete(self, document_id: UUID) -> None:
        await self._session.execute(delete(_document).where(_document.c.id == document_id))

    async def get_deliverable(self, run_id: UUID) -> Document | None:
        row = (
            await self._session.execute(
                select(_document).where(
                    _document.c.run_id == run_id,
                    _document.c.kind == DocumentKind.DELIVERABLE.value,
                )
            )
        ).first()
        return _to_document(row) if row is not None else None

    async def get_deliverable_for_tenant(self, run_id: UUID, *, tenant_id: str) -> Document | None:
        row = (
            await self._session.execute(
                select(_document).where(
                    _document.c.run_id == run_id,
                    _document.c.kind == DocumentKind.DELIVERABLE.value,
                    _document.c.tenant_id == tenant_id,
                )
            )
        ).first()
        return _to_document(row) if row is not None else None

    async def attachment_ids_of(self, document_ids: Sequence[UUID], *, tenant_id: str) -> set[UUID]:
        ids = list(dict.fromkeys(document_ids))
        if not ids:
            return set()
        rows = await self._session.execute(
            select(_document.c.id).where(
                _document.c.id == any_(bindparam(None, ids, type_=_UUID_ARRAY)),
                _document.c.tenant_id == tenant_id,
                _document.c.kind == DocumentKind.ATTACHMENT.value,
            )
        )
        return set(rows.scalars())

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> dict[UUID, AttachmentSummaryView]:
        ids = list(dict.fromkeys(document_ids))
        if not ids:
            return {}
        rows = await self._session.execute(
            select(
                _document.c.id, _document.c.title, _document.c.status, _document.c.summary
            ).where(
                _document.c.id == any_(bindparam(None, ids, type_=_UUID_ARRAY)),
                _document.c.tenant_id == tenant_id,
                _document.c.kind == DocumentKind.ATTACHMENT.value,
            )
        )
        return {
            row.id: AttachmentSummaryView(
                id=row.id, title=row.title, status=DocumentStatus(row.status), summary=row.summary
            )
            for row in rows
        }

    async def titles(self, document_ids: Sequence[UUID]) -> dict[UUID, tuple[str, DocumentKind]]:
        ids = list(dict.fromkeys(document_ids))
        if not ids:
            return {}
        rows = await self._session.execute(
            select(_document.c.id, _document.c.title, _document.c.kind).where(
                _document.c.id == any_(bindparam(None, ids, type_=_UUID_ARRAY))
            )
        )
        return {row.id: (row.title, DocumentKind(row.kind)) for row in rows}


def _to_chunk(row: Row[*tuple[Any, ...]]) -> Chunk:
    embedding: list[float] = row.embedding
    metadata: dict[str, Any] = row.metadata or {}
    return Chunk(
        id=row.id,
        dossier_id=row.dossier_id,
        document_id=row.document_id,
        ordinal=row.ordinal,
        section_path=tuple(row.section_path or ()),
        content=row.content,
        token_count=row.token_count,
        embedding=tuple(float(v) for v in embedding),
        embedding_model=row.embedding_model,
        metadata=MappingProxyType({str(k): str(v) for k, v in metadata.items()}),
        tenant_id=row.tenant_id,
    )


_CHUNK_COLUMNS = (
    _chunk.c.id,
    _chunk.c.dossier_id,
    _chunk.c.document_id,
    _chunk.c.ordinal,
    _chunk.c.section_path,
    _chunk.c.content,
    _chunk.c.token_count,
    _chunk.c.embedding,
    _chunk.c.embedding_model,
    _chunk.c.metadata,
    _chunk.c.tenant_id,
)


def _scope_filter(scope: KnowledgeScope, embedding_model: str) -> ColumnElement[bool]:
    """The client corpus (RAG-07): the tenant's chunks without a dossier, plus the chunks of
    the visible dossiers. Without ``scope.tenant_corpus`` only the dossiers remain (D-10/D-11);
    with neither, nothing. ``scope.only_documents`` (CHR-05, TD-1, ANX-44) narrows it further,
    never widens it; it lives in the scope so the vector AND the text rankings both honour it."""
    owners: list[ColumnElement[bool]] = []
    if scope.tenant_corpus:
        owners.append(and_(_chunk.c.dossier_id.is_(None), _chunk.c.tenant_id == scope.tenant_id))
    if scope.dossier_ids:
        owners.append(_chunk.c.dossier_id == any_(_ids_param(scope.dossier_ids)))
    owner = or_(*owners) if owners else false()
    where = and_(owner, _chunk.c.embedding_model == embedding_model)
    if scope.only_documents:
        where = and_(
            where,
            _chunk.c.document_id
            == any_(bindparam(None, list(scope.only_documents), type_=_UUID_ARRAY)),
        )
    return where


class SqlAlchemyChunkRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _filter(self, dossier_ids: Sequence[int], embedding_model: str) -> ColumnElement[bool]:
        ids = list(require_dossier_ids(dossier_ids))
        return and_(
            _chunk.c.dossier_id == any_(_ids_param(ids)),
            _chunk.c.embedding_model == embedding_model,
        )

    async def replace_for_document(self, document_id: UUID, chunks: Sequence[Chunk]) -> None:
        await self._session.execute(delete(_chunk).where(_chunk.c.document_id == document_id))
        if not chunks:
            return
        await self._session.execute(
            insert(_chunk),
            [
                {
                    "id": c.id,
                    "dossier_id": c.dossier_id,
                    "document_id": c.document_id,
                    "ordinal": c.ordinal,
                    "section_path": list(c.section_path),
                    "content": c.content,
                    "token_count": c.token_count,
                    "embedding": list(c.embedding),
                    "embedding_model": c.embedding_model,
                    "metadata": dict(c.metadata),
                    "tenant_id": c.tenant_id,
                }
                for c in chunks
            ],
        )

    async def search_vector(
        self,
        embedding: Embedding,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        where = self._filter(dossier_ids, embedding_model)
        await self._session.execute(text("SET LOCAL hnsw.iterative_scan = relaxed_order"))
        distance = ChunkModel.embedding.cosine_distance(list(embedding))
        rows = await self._session.execute(
            select(*_CHUNK_COLUMNS, distance.label("distance"))
            .where(where)
            .order_by(distance, _chunk.c.id)
            .limit(limit)
        )
        # relaxed_order may return rows slightly out of order: re-sort exactly.
        scored = [ScoredChunk(_to_chunk(row), 1.0 - float(row.distance)) for row in rows]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored

    async def search_text(
        self,
        query: str,
        *,
        dossier_ids: Sequence[int],
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        where = self._filter(dossier_ids, embedding_model)
        ts_query = func.websearch_to_tsquery(_TS_CONFIG, query)
        rank = func.ts_rank(_chunk.c.tsv, ts_query)
        rows = await self._session.execute(
            select(*_CHUNK_COLUMNS, rank.label("rank"))
            .where(where, _chunk.c.tsv.op("@@")(ts_query))
            .order_by(rank.desc(), _chunk.c.id)
            .limit(limit)
        )
        return [ScoredChunk(_to_chunk(row), float(row.rank)) for row in rows]

    async def list_for_dossiers(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> list[Chunk]:
        ids = list(require_dossier_ids(dossier_ids))
        where = self._filter(ids, embedding_model)
        rows = await self._session.execute(
            select(*_CHUNK_COLUMNS)
            .join(_document, _document.c.id == _chunk.c.document_id)
            .where(where)
            .order_by(
                func.array_position(_ids_param(ids), _chunk.c.dossier_id),
                _document.c.created_at,
                _chunk.c.document_id,
                _chunk.c.ordinal,
            )
        )
        return [_to_chunk(row) for row in rows]

    async def token_totals(
        self, dossier_ids: Sequence[int], *, embedding_model: str
    ) -> dict[int, int]:
        where = self._filter(dossier_ids, embedding_model)
        rows = await self._session.execute(
            select(_chunk.c.dossier_id, func.sum(_chunk.c.token_count))
            .where(where)
            .group_by(_chunk.c.dossier_id)
        )
        return {int(dossier_id): int(total) for dossier_id, total in rows}

    async def search_vector_in(
        self,
        embedding: Embedding,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        where = _scope_filter(scope, embedding_model)
        await self._session.execute(text("SET LOCAL hnsw.iterative_scan = relaxed_order"))
        distance = ChunkModel.embedding.cosine_distance(list(embedding))
        rows = await self._session.execute(
            select(*_CHUNK_COLUMNS, distance.label("distance"))
            .where(where)
            .order_by(distance, _chunk.c.id)
            .limit(limit)
        )
        scored = [ScoredChunk(_to_chunk(row), 1.0 - float(row.distance)) for row in rows]
        scored.sort(key=lambda s: (-s.score, s.chunk.id))
        return scored

    async def search_text_in(
        self,
        query: str,
        *,
        scope: KnowledgeScope,
        embedding_model: str,
        limit: int,
    ) -> list[ScoredChunk]:
        where = _scope_filter(scope, embedding_model)
        ts_query = func.websearch_to_tsquery(_TS_CONFIG, query)
        rank = func.ts_rank(_chunk.c.tsv, ts_query)
        rows = await self._session.execute(
            select(*_CHUNK_COLUMNS, rank.label("rank"))
            .where(where, _chunk.c.tsv.op("@@")(ts_query))
            .order_by(rank.desc(), _chunk.c.id)
            .limit(limit)
        )
        return [ScoredChunk(_to_chunk(row), float(row.rank)) for row in rows]
