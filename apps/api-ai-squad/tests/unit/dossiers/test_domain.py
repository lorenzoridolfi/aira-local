from datetime import UTC, datetime
from uuid import UUID

import pytest

from app.modules.dossiers.domain.document import (
    AttachmentStage,
    ContentType,
    Document,
    DocumentStatus,
    FailureCode,
    SummaryStatus,
    compute_checksum,
)
from app.modules.dossiers.domain.dossier import (
    Dossier,
    IngestionStatus,
    aggregate_status,
    require_dossier_ids,
    slugify,
)
from app.modules.dossiers.domain.knowledge import KnowledgeScope
from app.shared.domain.errors import (
    InvalidTransitionError,
    PayloadTooLargeError,
    ValidationError,
)

NOW = datetime(2026, 10, 5, tzinfo=UTC)


def _dossier(tenant_id: str | None = "t1", total_bytes: int = 0) -> Dossier:
    return Dossier(
        id=1,
        key="d",
        name="D",
        description=None,
        tenant_id=tenant_id,
        created_by="u",
        ingestion_status=IngestionStatus.READY,
        total_bytes=total_bytes,
    )


def test_visibility_follows_shared_or_same_tenant() -> None:
    assert _dossier(tenant_id=None).is_visible_to("t1")
    assert _dossier(tenant_id="t1").is_visible_to("t1")
    assert not _dossier(tenant_id="t2").is_visible_to("t1")


def test_only_the_owner_tenant_can_write() -> None:
    assert _dossier(tenant_id="t1").is_owned_by("t1")
    assert not _dossier(tenant_id=None).is_owned_by("t1")


def test_reserve_bytes_respects_the_limit() -> None:
    dossier = _dossier(total_bytes=90)
    dossier.reserve_bytes(10, max_bytes=100)
    assert dossier.total_bytes == 100
    with pytest.raises(PayloadTooLargeError):
        dossier.reserve_bytes(1, max_bytes=100)
    assert dossier.total_bytes == 100


def test_reserve_bytes_rejects_non_positive() -> None:
    with pytest.raises(ValidationError):
        _dossier().reserve_bytes(0, max_bytes=100)


@pytest.mark.parametrize(
    ("statuses", "expected"),
    [
        ([], IngestionStatus.READY),
        ([DocumentStatus.READY], IngestionStatus.READY),
        ([DocumentStatus.READY, DocumentStatus.PENDING], IngestionStatus.INGESTING),
        ([DocumentStatus.FAILED, DocumentStatus.PENDING], IngestionStatus.INGESTING),
        ([DocumentStatus.FAILED, DocumentStatus.READY], IngestionStatus.FAILED),
    ],
)
def test_aggregate_status(statuses: list[DocumentStatus], expected: IngestionStatus) -> None:
    assert aggregate_status(statuses) is expected


def test_require_dossier_ids_rejects_empty_and_dedupes() -> None:
    with pytest.raises(ValidationError):
        require_dossier_ids([])
    assert require_dossier_ids([3, 1, 3]) == (3, 1)


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Setor Financeiro", "setor-financeiro"),
        ("  Câmbio & Crédito PJ!  ", "cambio-credito-pj"),
        ("***", "dossie"),
    ],
)
def test_slugify(name: str, expected: str) -> None:
    assert slugify(name) == expected


def test_checksum_is_sha256_of_utf8() -> None:
    assert compute_checksum("abc") == (
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    )


def _document() -> Document:
    return Document(
        id=UUID(int=1),
        dossier_id=1,
        title="t",
        content_type=ContentType.MARKDOWN,
        checksum="c",
        size_bytes=3,
        content="abc",
        status=DocumentStatus.PENDING,
        error=None,
        created_at=NOW,
    )


def test_document_mark_failed_keeps_the_reason() -> None:
    doc = _document()
    doc.mark_failed("EmbeddingError")
    assert doc.status is DocumentStatus.FAILED
    assert doc.error == "EmbeddingError"


def test_document_mark_ready_clears_the_error() -> None:
    doc = _document()
    doc.error = "EmbeddingError"
    doc.mark_ready()
    assert doc.status is DocumentStatus.READY
    assert doc.error is None


def test_document_mark_pending_requeues_and_clears_the_error() -> None:
    doc = _document()
    doc.mark_failed("EmbeddingError")
    doc.mark_pending()
    assert doc.status is DocumentStatus.PENDING
    assert doc.error is None


def test_document_advance_moves_the_stage_while_pending() -> None:
    doc = _document()
    doc.advance(AttachmentStage.EXTRACTING)
    doc.advance(AttachmentStage.INDEXING)
    assert doc.stage is AttachmentStage.INDEXING
    assert doc.status is DocumentStatus.PENDING


@pytest.mark.parametrize("status", [DocumentStatus.READY, DocumentStatus.FAILED])
def test_document_advance_is_refused_outside_pending(status: DocumentStatus) -> None:
    doc = _document()
    doc.status = status
    with pytest.raises(InvalidTransitionError):
        doc.advance(AttachmentStage.EXTRACTING)
    assert doc.stage is None


def test_document_extracted_stores_the_text_with_its_checksum_and_size() -> None:
    doc = _document()
    doc.content = ""
    doc.extracted("texto extraído", compute_checksum("texto extraído"), 15)
    assert (doc.content, doc.checksum, doc.size_bytes) == (
        "texto extraído",
        compute_checksum("texto extraído"),
        15,
    )


def test_document_mark_summary_ready_or_failed() -> None:
    doc = _document()
    doc.mark_summary("resumo")
    assert (doc.summary, doc.summary_status) == ("resumo", SummaryStatus.READY)
    doc.mark_summary(None)
    assert (doc.summary, doc.summary_status) == (None, SummaryStatus.FAILED)


def test_document_mark_failed_records_the_code_and_leaves_the_stage() -> None:
    doc = _document()
    doc.advance(AttachmentStage.EXTRACTING)
    doc.mark_failed("ExtractionError", FailureCode.NO_TEXT)
    assert doc.status is DocumentStatus.FAILED
    assert (doc.error, doc.failure_code, doc.stage) == (
        "ExtractionError",
        FailureCode.NO_TEXT,
        None,
    )


def test_document_mark_ready_leaves_the_stage() -> None:
    doc = _document()
    doc.advance(AttachmentStage.SUMMARIZING)
    doc.mark_ready()
    assert doc.stage is None


def test_document_mark_pending_clears_the_failure_code() -> None:
    doc = _document()
    doc.mark_failed("StorageError", FailureCode.STORAGE)
    doc.mark_pending()
    assert doc.failure_code is None


def test_scope_only_documents_dedupes_and_defaults_to_empty() -> None:
    a, b = UUID(int=1), UUID(int=2)
    assert KnowledgeScope.of("t1").only_documents == ()
    assert KnowledgeScope.of("t1", only_documents=[a, a, b]).only_documents == (a, b)


def test_content_type_parse() -> None:
    assert ContentType.parse("text/markdown") is ContentType.MARKDOWN
    assert ContentType.parse("text/plain; charset=utf-8") is ContentType.PLAIN
    with pytest.raises(ValidationError):
        ContentType.parse("application/pdf")
