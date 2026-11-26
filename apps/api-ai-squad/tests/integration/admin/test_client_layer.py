"""Client layer over the real schema (``v4_0014_client_layer``): isolation by customer and
squad, the guidelines upsert on the partial unique index, and the JSON source."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.client_layer import (
    ClientLayerDoc,
    LayerDocKind,
    LayerDocOrigin,
    LayerKey,
    LayerSource,
)
from app.modules.admin.infrastructure.persistence.client_layer import (
    SqlAlchemyClientLayerRepository,
)

NOW = datetime(2026, 10, 22, 12, 0, tzinfo=UTC)
ACME = LayerKey("acme")
ACME_COMITE = LayerKey("acme", "comite")
GLOBEX = LayerKey("globex")


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlAlchemyClientLayerRepository:
    return SqlAlchemyClientLayerRepository(sessions)


def _doc(
    key: LayerKey,
    *,
    kind: LayerDocKind = LayerDocKind.DOCUMENT,
    name: str = "Doc",
    body: str = "corpo",
    origin: LayerDocOrigin = LayerDocOrigin.TEXT,
    source: LayerSource | None = None,
    doc_id: UUID | None = None,
) -> ClientLayerDoc:
    return ClientLayerDoc(
        id=doc_id or uuid4(),
        key=key,
        kind=kind,
        name=name,
        description="",
        body_md=body,
        origin=origin,
        source=source,
        updated_at=NOW,
    )


async def test_guidelines_upsert_per_layer(repo: SqlAlchemyClientLayerRepository) -> None:
    first = await repo.save_guidelines(
        _doc(ACME, kind=LayerDocKind.GUIDELINES, body="v1"), by="adm"
    )
    second = await repo.save_guidelines(
        _doc(ACME, kind=LayerDocKind.GUIDELINES, body="v2"), by="adm"
    )
    squad = await repo.save_guidelines(
        _doc(ACME_COMITE, kind=LayerDocKind.GUIDELINES, body="squad"), by="adm"
    )

    assert second.id == first.id
    assert second.body_md == "v2"
    assert squad.id != first.id
    assert (await repo.layer(ACME)).guidelines == second
    assert (await repo.layer(ACME_COMITE)).guidelines == squad

    await repo.delete_guidelines(ACME)
    assert (await repo.layer(ACME)).guidelines is None
    assert (await repo.layer(ACME_COMITE)).guidelines == squad


async def test_documents_are_isolated_and_keep_their_source(
    repo: SqlAlchemyClientLayerRepository,
) -> None:
    source = LayerSource(locator="https://acme.com/", type="url", captured_at=NOW)
    link = await repo.add(_doc(ACME, name="B", origin=LayerDocOrigin.LINK, source=source), by="adm")
    typed = await repo.add(_doc(ACME, name="A"), by="adm")
    await repo.add(_doc(GLOBEX, name="G"), by="adm")

    layer = await repo.layer(ACME)
    assert [d.name for d in layer.documents] == ["A", "B"]
    assert layer.documents[1].source == source
    assert await repo.get(GLOBEX, link.id) is None
    assert await repo.get(ACME_COMITE, link.id) is None
    assert await repo.update(_doc(GLOBEX, doc_id=typed.id, name="X"), by="adm") is None
    assert not await repo.delete(GLOBEX, typed.id)

    later = NOW + timedelta(minutes=1)
    updated = await repo.update(
        ClientLayerDoc(
            id=typed.id,
            key=ACME,
            kind=LayerDocKind.DOCUMENT,
            name="A2",
            description="d",
            body_md="novo",
            origin=LayerDocOrigin.TEXT,
            source=None,
            updated_at=later,
        ),
        by="adm",
    )
    assert updated is not None
    assert (updated.name, updated.body_md, updated.updated_at) == ("A2", "novo", later)
    assert await repo.delete(ACME, typed.id)
    assert await repo.get(ACME, typed.id) is None
