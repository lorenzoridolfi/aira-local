"""``ClientLayerRepository`` over ``ai_crew.client_layer_doc`` (``v4_0014_client_layer``).

Each call is one short transaction of its own. Every statement filters by the whole layer key:
``tenant_id`` and ``squad_slug`` (``IS NOT DISTINCT FROM``, the customer's own layer has no
squad), so a document id of another layer never matches. The guidelines are an upsert on the
partial unique index ``uq_client_layer_doc_diretrizes``: a second writer replaces the body
instead of failing.
"""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Row
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.client_layer import (
    ClientLayer,
    ClientLayerDoc,
    LayerDocKind,
    LayerDocOrigin,
    LayerKey,
    LayerSource,
)
from app.modules.admin.infrastructure.persistence import tables as t

_doc = t.client_layer_doc


def _in_layer(key: LayerKey) -> ColumnElement[bool]:
    return (_doc.c.tenant_id == key.tenant_id) & _doc.c.squad_slug.is_not_distinct_from(
        key.squad_slug
    )


def _encode_source(source: LayerSource | None) -> dict[str, str] | None:
    if source is None:
        return None
    out = {"localizador": source.locator, "tipo": source.type}
    if source.captured_at is not None:
        out["capturado_em"] = source.captured_at.isoformat()
    return out


def _decode_source(raw: Any) -> LayerSource | None:
    if not isinstance(raw, dict) or not raw.get("localizador"):
        return None
    captured = raw.get("capturado_em")
    return LayerSource(
        locator=str(raw["localizador"]),
        type=str(raw.get("tipo") or ""),
        captured_at=datetime.fromisoformat(captured) if isinstance(captured, str) else None,
    )


def _from_row(row: Row[Any]) -> ClientLayerDoc:
    return ClientLayerDoc(
        id=row.id,
        key=LayerKey(tenant_id=row.tenant_id, squad_slug=row.squad_slug),
        kind=LayerDocKind(row.kind),
        name=row.nome,
        description=row.descricao or "",
        body_md=row.corpo_md,
        origin=LayerDocOrigin(row.origem),
        source=_decode_source(row.fonte),
        updated_at=row.updated_at,
    )


def _values(doc: ClientLayerDoc) -> dict[str, Any]:
    return {
        "nome": doc.name,
        "descricao": doc.description,
        "corpo_md": doc.body_md,
        "origem": doc.origin.value,
        "fonte": _encode_source(doc.source),
        "updated_at": doc.updated_at,
    }


class SqlAlchemyClientLayerRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = session_factory

    async def layer(self, key: LayerKey) -> ClientLayer:
        async with self._sessions() as session:
            rows = (
                await session.execute(
                    select(_doc).where(_in_layer(key)).order_by(_doc.c.nome, _doc.c.created_at)
                )
            ).all()
        docs = [_from_row(row) for row in rows]
        guidelines = next((d for d in docs if d.kind is LayerDocKind.GUIDELINES), None)
        return ClientLayer(
            guidelines=guidelines,
            documents=tuple(d for d in docs if d.kind is LayerDocKind.DOCUMENT),
        )

    async def get(self, key: LayerKey, doc_id: UUID) -> ClientLayerDoc | None:
        async with self._sessions() as session:
            row = (
                await session.execute(select(_doc).where(_in_layer(key), _doc.c.id == doc_id))
            ).one_or_none()
        return None if row is None else _from_row(row)

    async def save_guidelines(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc:
        values = _values(doc)
        statement = (
            insert(_doc)
            .values(
                id=doc.id,
                tenant_id=doc.key.tenant_id,
                squad_slug=doc.key.squad_slug,
                kind=LayerDocKind.GUIDELINES.value,
                created_by=by,
                updated_by=by,
                **values,
            )
            .on_conflict_do_update(
                index_elements=[_doc.c.tenant_id, func.coalesce(_doc.c.squad_slug, "")],
                index_where=_doc.c.kind == LayerDocKind.GUIDELINES.value,
                set_={"corpo_md": doc.body_md, "updated_at": doc.updated_at, "updated_by": by},
            )
            .returning(*_doc.c)
        )
        async with self._sessions() as session, session.begin():
            row = (await session.execute(statement)).one()
        return _from_row(row)

    async def delete_guidelines(self, key: LayerKey) -> None:
        async with self._sessions() as session, session.begin():
            await session.execute(
                delete(_doc).where(_in_layer(key), _doc.c.kind == LayerDocKind.GUIDELINES.value)
            )

    async def add(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc:
        statement = (
            insert(_doc)
            .values(
                id=doc.id,
                tenant_id=doc.key.tenant_id,
                squad_slug=doc.key.squad_slug,
                kind=doc.kind.value,
                created_by=by,
                updated_by=by,
                **_values(doc),
            )
            .returning(*_doc.c)
        )
        async with self._sessions() as session, session.begin():
            row = (await session.execute(statement)).one()
        return _from_row(row)

    async def update(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc | None:
        statement = (
            update(_doc)
            .where(_in_layer(doc.key), _doc.c.id == doc.id)
            .values(updated_by=by, **_values(doc))
            .returning(*_doc.c)
        )
        async with self._sessions() as session, session.begin():
            row = (await session.execute(statement)).one_or_none()
        return None if row is None else _from_row(row)

    async def delete(self, key: LayerKey, doc_id: UUID) -> bool:
        async with self._sessions() as session, session.begin():
            deleted = (
                await session.execute(
                    delete(_doc).where(_in_layer(key), _doc.c.id == doc_id).returning(_doc.c.id)
                )
            ).first()
        return deleted is not None
