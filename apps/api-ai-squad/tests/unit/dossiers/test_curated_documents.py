"""Internal use cases that ingest the slices curated in the admin library."""

import pytest

from app.modules.dossiers.application.use_cases.curated_documents import (
    AddCuratedDocuments,
    CuratedDocument,
    GetIngestionStatus,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.shared.domain.errors import NotFoundError, PayloadTooLargeError

from .conftest import Env


def _add(env: Env) -> AddCuratedDocuments:
    return AddCuratedDocuments(
        uow_factory=env.store.uow,
        ids=env.ids,
        clock=env.clock,
        scheduler=env.scheduler,
        settings=env.settings,
    )


async def test_documents_of_a_shared_dossier_are_stored_and_scheduled(env: Env) -> None:
    dossier = env.store.seed_dossier("Mercado", tenant_id=None)
    created = await _add(env).execute(
        dossier.id,
        [CuratedDocument("a.md", "# A\n\ntexto"), CuratedDocument("b.md", "# B\n\noutro")],
    )
    assert len(created) == 2
    assert env.scheduler.scheduled == created
    stored = env.store.state.dossiers[dossier.id]
    assert stored.ingestion_status is IngestionStatus.INGESTING
    assert stored.total_bytes == len(b"# A\n\ntexto") + len(b"# B\n\noutro")


async def test_empty_and_repeated_documents_are_skipped(env: Env) -> None:
    dossier = env.store.seed_dossier("Mercado", tenant_id="t1")
    add = _add(env)
    first = await add.execute(
        dossier.id,
        [
            CuratedDocument("a.md", "igual"),
            CuratedDocument("b.md", "igual"),
            CuratedDocument("c.md", " "),
        ],
    )
    assert len(first) == 1
    assert await add.execute(dossier.id, [CuratedDocument("a.md", "igual")]) == []
    assert len(env.scheduler.scheduled) == 1


async def test_nothing_to_add_does_not_touch_the_dossier(env: Env) -> None:
    dossier = env.store.seed_dossier("Mercado", tenant_id=None)
    assert await _add(env).execute(dossier.id, [CuratedDocument("a.md", "")]) == []
    assert env.store.state.dossiers[dossier.id].ingestion_status is IngestionStatus.READY


async def test_missing_dossier_is_not_found(env: Env) -> None:
    with pytest.raises(NotFoundError):
        await _add(env).execute(42, [CuratedDocument("a.md", "texto")])


async def test_going_past_the_size_limit_stores_nothing(env: Env) -> None:
    dossier = env.store.seed_dossier("Mercado", tenant_id=None, total_bytes=990)
    with pytest.raises(PayloadTooLargeError):
        await _add(env).execute(dossier.id, [CuratedDocument("a.md", "x" * 20)])
    assert env.store.state.documents == {}
    assert env.scheduler.scheduled == []


async def test_ingestion_status(env: Env) -> None:
    dossier = env.store.seed_dossier("Mercado", tenant_id=None, status=IngestionStatus.FAILED)
    status = GetIngestionStatus(env.store.uow)
    assert await status.execute(dossier.id) is IngestionStatus.FAILED
    assert await status.execute(404) is None
