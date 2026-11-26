import errno
import logging
from dataclasses import replace
from pathlib import Path
from uuid import UUID

import pytest

from app.modules.dossiers.application.config import DossierSettings
from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.ports.providers import EmbeddingInputType, StorageError
from app.modules.dossiers.application.use_cases.add_document import (
    AddDocument,
    AddDocumentCommand,
)
from app.modules.dossiers.application.use_cases.get_dossier import GetDossier
from app.modules.dossiers.application.use_cases.ingest_document import (
    IngestDocument,
    ResumePendingIngestions,
)
from app.modules.dossiers.application.use_cases.search_dossiers import (
    SearchDossiers,
    SearchDossiersQuery,
)
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    ContentType,
    Document,
    DocumentKind,
    DocumentStatus,
    FailureCode,
    SummaryStatus,
)
from app.modules.dossiers.domain.dossier import IngestionStatus
from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    ForbiddenError,
    NotFoundError,
    PayloadTooLargeError,
    ValidationError,
)
from tests.fakes.dossiers_providers import (
    FakeDocumentSummarizer,
    FakeTextExtractor,
    InMemoryObjectStorage,
)
from tests.fakes.dossiers_store import InMemoryDossierUnitOfWork
from tests.unit.dossiers.conftest import Env


def _add(env: Env) -> AddDocument:
    return AddDocument(
        uow_factory=env.store.uow,
        ids=env.ids,
        clock=env.clock,
        scheduler=env.scheduler,
        settings=env.settings,
    )


def _ingest(
    env: Env,
    *,
    storage: InMemoryObjectStorage | None = None,
    extractor: FakeTextExtractor | None = None,
    summarizer: FakeDocumentSummarizer | None = None,
) -> IngestDocument:
    return IngestDocument(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        ids=env.ids,
        settings=env.settings,
        storage=storage if storage is not None else InMemoryObjectStorage(),
        extractor=extractor or FakeTextExtractor(),
        summarizer=summarizer or FakeDocumentSummarizer(),
    )


def _cmd(
    dossier_id: int, content: str = "# T\n\nConteúdo.", title: str = "doc"
) -> AddDocumentCommand:
    return AddDocumentCommand(
        dossier_id=dossier_id, title=title, content=content, content_type="text/markdown"
    )


async def test_add_document_schedules_ingestion(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    result = await _add(env).execute(_cmd(dossier.id), alice)
    assert result.created
    assert result.document.status is DocumentStatus.PENDING
    assert env.scheduler.scheduled == [result.document.id]
    stored = env.store.state.dossiers[dossier.id]
    assert stored.ingestion_status is IngestionStatus.INGESTING
    assert stored.total_bytes == len("# T\n\nConteúdo.".encode())


async def test_add_same_content_twice_is_deduplicated(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    first = await _add(env).execute(_cmd(dossier.id), alice)
    second = await _add(env).execute(_cmd(dossier.id, title="outro título"), alice)
    assert not second.created
    assert second.document.id == first.document.id
    assert env.scheduler.scheduled == [first.document.id]
    assert env.store.state.dossiers[dossier.id].total_bytes == first.document.size_bytes


async def test_dossier_size_limit_gives_payload_too_large(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1", total_bytes=990)
    with pytest.raises(PayloadTooLargeError):
        await _add(env).execute(_cmd(dossier.id, content="x" * 11), alice)
    assert env.store.state.documents == {}
    assert env.scheduler.scheduled == []


def test_default_limit_is_five_megabytes() -> None:
    assert DossierSettings().max_bytes == 5 * 1024 * 1024


async def test_add_document_to_other_tenant_dossier_is_not_found(env: Env, bob: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    with pytest.raises(NotFoundError):
        await _add(env).execute(_cmd(dossier.id), bob)


async def test_shared_dossier_is_read_only_for_tenants(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("MJV", tenant_id=None)
    with pytest.raises(ForbiddenError):
        await _add(env).execute(_cmd(dossier.id), alice)


@pytest.mark.parametrize(
    ("content", "content_type"), [("", "text/plain"), ("x", "application/pdf")]
)
async def test_add_document_validates_input(
    env: Env, alice: Principal, content: str, content_type: str
) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    with pytest.raises(ValidationError):
        await _add(env).execute(
            AddDocumentCommand(
                dossier_id=dossier.id, title="t", content=content, content_type=content_type
            ),
            alice,
        )


async def test_ingestion_chunks_embeds_in_batches_and_marks_ready(
    env: Env, alice: Principal
) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    text = "\n\n".join(f"# S{i}\n\nConteúdo da seção {i}." for i in range(5))
    added = await _add(env).execute(_cmd(dossier.id, content=text), alice)

    await _ingest(env).execute(added.document.id)

    batches = [len(texts) for texts, _ in env.embeddings.calls]
    assert batches == [2, 2, 1]
    assert {kind for _, kind in env.embeddings.calls} == {EmbeddingInputType.SEARCH_DOCUMENT}
    chunks = sorted(env.store.state.chunks.values(), key=lambda c: c.ordinal)
    assert [c.section_path for c in chunks] == [(f"S{i}",) for i in range(5)]
    assert all(c.embedding_model == env.embeddings.model for c in chunks)
    assert all(c.dossier_id == dossier.id for c in chunks)
    assert env.store.state.documents[added.document.id].status is DocumentStatus.READY
    assert env.store.state.dossiers[dossier.id].ingestion_status is IngestionStatus.READY


async def test_ingestion_is_idempotent_for_ready_documents(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    added = await _add(env).execute(_cmd(dossier.id), alice)
    await _ingest(env).execute(added.document.id)
    calls = len(env.embeddings.calls)
    await _ingest(env).execute(added.document.id)
    assert len(env.embeddings.calls) == calls


async def test_ingestion_failure_marks_document_and_dossier_failed(
    env: Env, alice: Principal, caplog: pytest.LogCaptureFixture
) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    added = await _add(env).execute(_cmd(dossier.id, content="segredo do cliente"), alice)
    env.embeddings.fail = True
    with caplog.at_level(logging.WARNING):
        await _ingest(env).execute(added.document.id)
    doc = env.store.state.documents[added.document.id]
    assert doc.status is DocumentStatus.FAILED
    assert doc.error == "EmbeddingError"
    assert env.store.state.dossiers[dossier.id].ingestion_status is IngestionStatus.FAILED
    assert env.store.state.chunks == {}
    assert not any("segredo" in r.getMessage() for r in caplog.records)
    assert any("ingestion_failed" in r.getMessage() for r in caplog.records)


async def test_dossier_stays_ingesting_while_another_document_is_pending(
    env: Env, alice: Principal
) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    first = await _add(env).execute(_cmd(dossier.id, content="um"), alice)
    await _add(env).execute(_cmd(dossier.id, content="dois"), alice)
    await _ingest(env).execute(first.document.id)
    assert env.store.state.dossiers[dossier.id].ingestion_status is IngestionStatus.INGESTING


async def test_resume_pending_ingestions_reschedules_them(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    a = await _add(env).execute(_cmd(dossier.id, content="um"), alice)
    b = await _add(env).execute(_cmd(dossier.id, content="dois"), alice)
    env.scheduler.scheduled.clear()
    count = await ResumePendingIngestions(env.store.uow, env.scheduler).execute()
    assert count == 2
    assert env.scheduler.scheduled == [a.document.id, b.document.id]


ATTACHMENT_TEXT = "\n\n".join(f"# S{i}\n\nConteúdo da seção {i}." for i in range(3))


def _seed_attachment(
    env: Env,
    storage: InMemoryObjectStorage,
    data: bytes = ATTACHMENT_TEXT.encode(),
    *,
    source_type: str = "application/pdf",
) -> Document:
    """An attachment as ``StreamAttachment`` leaves it: original stored, ``content`` empty."""
    document_id = env.ids.new_id()
    key = f"tenants/t1/squad/attachments/{document_id}/contrato.pdf"
    storage.objects[key] = (data, source_type)
    document = Document(
        id=document_id,
        dossier_id=None,
        title="contrato.pdf",
        content_type=ContentType.PLAIN,
        checksum="sha-of-the-original",
        size_bytes=len(data),
        content="",
        status=DocumentStatus.PENDING,
        error=None,
        created_at=env.clock.now(),
        tenant_id="t1",
        kind=DocumentKind.ATTACHMENT,
        storage_key=key,
        source_type=source_type,
        source_name="contrato.pdf",
        stage=AttachmentStage.STORED,
    )
    env.store.state.documents[document.id] = document
    return document


def _prefix(document: Document) -> str:
    assert document.storage_key is not None
    return document.storage_key.rsplit("/", 1)[0]


async def test_attachment_goes_through_the_stages_and_ends_ready_with_summary(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    storage = InMemoryObjectStorage()
    summarizer = FakeDocumentSummarizer()
    document = _seed_attachment(env, storage)
    committed: list[tuple[DocumentStatus, AttachmentStage | None]] = []
    original_commit = InMemoryDossierUnitOfWork.commit

    async def recording_commit(self: InMemoryDossierUnitOfWork) -> None:
        await original_commit(self)
        stored = env.store.state.documents[document.id]
        committed.append((stored.status, stored.stage))

    monkeypatch.setattr(InMemoryDossierUnitOfWork, "commit", recording_commit)

    await _ingest(env, storage=storage, summarizer=summarizer).execute(document.id)

    assert committed == [
        (DocumentStatus.PENDING, AttachmentStage.EXTRACTING),
        (DocumentStatus.PENDING, AttachmentStage.INDEXING),
        (DocumentStatus.PENDING, AttachmentStage.SUMMARIZING),
        (DocumentStatus.READY, None),
    ]
    stored = env.store.state.documents[document.id]
    assert stored.content == ATTACHMENT_TEXT
    assert stored.size_bytes == len(ATTACHMENT_TEXT.encode())
    assert stored.summary_status is SummaryStatus.READY and stored.summary
    assert summarizer.calls == [("contrato.pdf", ATTACHMENT_TEXT, "t1")]
    prefix = _prefix(document)
    assert storage.objects[f"{prefix}/extracted.md"][0] == ATTACHMENT_TEXT.encode()
    assert storage.objects[f"{prefix}/summary.md"][0] == stored.summary.encode()
    assert any(c.document_id == document.id for c in env.store.state.chunks.values())


async def test_attachment_chunks_equal_those_of_the_same_content_by_the_old_path(
    env: Env, alice: Principal
) -> None:
    storage = InMemoryObjectStorage()
    attachment = _seed_attachment(env, storage)
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    added = await _add(env).execute(_cmd(dossier.id, content=ATTACHMENT_TEXT), alice)

    await _ingest(env, storage=storage).execute(attachment.id)
    await _ingest(env).execute(added.document.id)

    def chunks_of(document_id: UUID) -> list[tuple[object, ...]]:
        chunks = [c for c in env.store.state.chunks.values() if c.document_id == document_id]
        return [
            (c.ordinal, c.section_path, c.content, c.token_count, c.embedding, c.embedding_model)
            for c in sorted(chunks, key=lambda c: c.ordinal)
        ]

    assert chunks_of(attachment.id) and chunks_of(attachment.id) == chunks_of(added.document.id)


async def test_attachment_without_text_fails_with_no_text(env: Env) -> None:
    storage = InMemoryObjectStorage()
    document = _seed_attachment(env, storage, b"  \n\n  ")

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code, stored.stage) == (
        DocumentStatus.FAILED,
        FailureCode.NO_TEXT,
        None,
    )
    assert env.store.state.chunks == {}
    assert env.embeddings.calls == []


async def test_attachment_text_over_the_limit_fails_with_too_large(env: Env) -> None:
    storage = InMemoryObjectStorage()
    document = _seed_attachment(env, storage, b"x" * (env.settings.max_bytes + 1))

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code) == (DocumentStatus.FAILED, FailureCode.TOO_LARGE)


async def test_unreadable_attachment_fails_with_unreadable(env: Env) -> None:
    storage = InMemoryObjectStorage()
    extractor = FakeTextExtractor()
    extractor.fail = True
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage, extractor=extractor).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code, stored.error) == (
        DocumentStatus.FAILED,
        FailureCode.UNREADABLE,
        "ExtractionError",
    )


async def test_put_text_failure_fails_with_storage(env: Env) -> None:
    storage = InMemoryObjectStorage()
    storage.fail_put_text = True
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code) == (DocumentStatus.FAILED, FailureCode.STORAGE)
    assert env.store.state.chunks == {}


async def test_summary_put_failure_fails_with_storage(env: Env) -> None:
    class FailsOnSummary(InMemoryObjectStorage):
        async def put_text(self, key: str, text: str) -> None:
            if key.endswith("/summary.md"):
                raise StorageError("object storage put failed")
            await super().put_text(key, text)

    storage = FailsOnSummary()
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code) == (DocumentStatus.FAILED, FailureCode.STORAGE)


async def test_download_failure_fails_with_storage(env: Env) -> None:
    storage = InMemoryObjectStorage()
    storage.fail_download = True
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code) == (DocumentStatus.FAILED, FailureCode.STORAGE)


async def test_no_space_left_fails_with_no_disk(env: Env) -> None:
    class NoSpace(InMemoryObjectStorage):
        async def download_to(self, key: str, path: Path) -> None:
            self.downloaded_to.append(path)
            try:
                raise OSError(errno.ENOSPC, "No space left on device")
            except OSError as error:  # the S3 adapter wraps it in StorageError
                raise StorageError("object storage download failed") from error

    storage = NoSpace()
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code) == (DocumentStatus.FAILED, FailureCode.NO_DISK)
    assert storage.downloaded_to and not storage.downloaded_to[0].exists()


async def test_unexpected_error_fails_with_internal(env: Env) -> None:
    storage = InMemoryObjectStorage()
    env.embeddings.fail = True
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.failure_code, stored.error) == (
        DocumentStatus.FAILED,
        FailureCode.INTERNAL,
        "EmbeddingError",
    )


async def test_failed_summary_leaves_the_attachment_ready_and_searchable(env: Env) -> None:
    storage = InMemoryObjectStorage()
    summarizer = FakeDocumentSummarizer()
    summarizer.fail = True
    document = _seed_attachment(env, storage)

    await _ingest(env, storage=storage, summarizer=summarizer).execute(document.id)

    stored = env.store.state.documents[document.id]
    assert (stored.status, stored.summary_status, stored.summary) == (
        DocumentStatus.READY,
        SummaryStatus.FAILED,
        None,
    )
    assert f"{_prefix(document)}/summary.md" not in storage.objects
    assert any(c.document_id == document.id for c in env.store.state.chunks.values())


async def test_the_temporary_file_is_removed_after_success_and_failure(env: Env) -> None:
    storage = InMemoryObjectStorage()
    ok = _seed_attachment(env, storage)
    empty = _seed_attachment(env, storage, b" ")

    await _ingest(env, storage=storage).execute(ok.id)
    await _ingest(env, storage=storage).execute(empty.id)

    assert len(storage.downloaded_to) == 2
    assert not any(path.exists() for path in storage.downloaded_to)


async def test_attachment_failure_logs_never_the_content(
    env: Env, caplog: pytest.LogCaptureFixture
) -> None:
    storage = InMemoryObjectStorage()
    storage.fail_put_text = True
    document = _seed_attachment(env, storage, b"segredo do cliente")
    with caplog.at_level(logging.INFO):
        await _ingest(env, storage=storage).execute(document.id)
    assert not any("segredo" in r.getMessage() for r in caplog.records)
    assert any("ingestion_failed" in r.getMessage() for r in caplog.records)


async def test_attachment_resumed_at_any_stage_restarts_from_the_extraction(env: Env) -> None:
    storage = InMemoryObjectStorage()
    extractor = FakeTextExtractor()
    seeded = _seed_attachment(env, storage)
    env.store.state.documents[seeded.id] = replace(
        seeded, stage=AttachmentStage.SUMMARIZING, content="texto antigo"
    )
    env.scheduler.scheduled.clear()

    assert await ResumePendingIngestions(env.store.uow, env.scheduler).execute() == 1
    await _ingest(env, storage=storage, extractor=extractor).execute(env.scheduler.scheduled[0])

    stored = env.store.state.documents[seeded.id]
    assert extractor.calls and stored.content == ATTACHMENT_TEXT
    assert (stored.status, stored.summary_status) == (DocumentStatus.READY, SummaryStatus.READY)


async def test_get_dossier_lists_documents_without_content(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    await _add(env).execute(_cmd(dossier.id), alice)
    details = await GetDossier(env.store.uow).execute(dossier.id, alice)
    assert details.dossier.id == dossier.id
    assert len(details.documents) == 1
    assert not hasattr(details.documents[0], "content")


async def test_get_dossier_hides_other_tenants(env: Env, bob: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    with pytest.raises(NotFoundError):
        await GetDossier(env.store.uow).execute(dossier.id, bob)


async def test_shared_dossier_is_visible_to_every_tenant(env: Env, bob: Principal) -> None:
    dossier = env.store.seed_dossier("MJV", tenant_id=None)
    details = await GetDossier(env.store.uow).execute(dossier.id, bob)
    assert details.dossier.tenant_id is None


def _searcher(env: Env) -> SearchDossiers:
    hybrid = HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=env.settings,
    )
    return SearchDossiers(uow_factory=env.store.uow, search=hybrid, settings=env.settings)


async def test_search_requires_visible_dossiers(env: Env, bob: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, ["crédito"])
    with pytest.raises(NotFoundError):
        await _searcher(env).execute(
            SearchDossiersQuery(dossier_ids=(dossier.id,), query="crédito", top_k=None), bob
        )


async def test_search_uses_default_top_k(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    env.seed_chunks(dossier.id, [f"crédito {i}" for i in range(20)])
    hits = await _searcher(env).execute(
        SearchDossiersQuery(dossier_ids=(dossier.id,), query="crédito", top_k=None), alice
    )
    assert len(hits) == env.settings.default_top_k


async def test_search_rejects_top_k_out_of_range(env: Env, alice: Principal) -> None:
    dossier = env.store.seed_dossier("A", tenant_id="t1")
    with pytest.raises(ValidationError):
        await _searcher(env).execute(
            SearchDossiersQuery(dossier_ids=(dossier.id,), query="x", top_k=0), alice
        )
