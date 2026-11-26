"""``StreamAttachment`` (design §3.2, ANX-21 a 24): the upload streamed to the object storage in
parts, over the in-memory storage and store and an async iterator of blocks."""

import hashlib
from collections.abc import AsyncIterator, Iterable
from dataclasses import replace

import pytest

from app.modules.dossiers.application.ports.providers import MultipartWriter, StorageError
from app.modules.dossiers.application.ports.repositories import DossierUnitOfWork
from app.modules.dossiers.application.use_cases.attachments import (
    AttachmentStreamMeta,
    StreamAttachment,
    sniff,
)
from app.modules.dossiers.domain.document import (
    AttachmentStage,
    Document,
    DocumentKind,
    DocumentStatus,
)
from app.modules.dossiers.domain.knowledge import AttachmentType, attachment_keys
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import (
    BadRequestError,
    PayloadTooLargeError,
    ServiceUnavailableError,
    UnsupportedMediaTypeError,
    UpstreamError,
    ValidationError,
)
from tests.fakes.dossiers_providers import InMemoryObjectStorage
from tests.fakes.dossiers_store import InMemoryDossierStore, InMemoryDossierUnitOfWork
from tests.unit.dossiers.conftest import Env

KIB = 1024
MIB = 1024 * KIB
PDF = b"%PDF-1.7\n"


async def _blocks(data: bytes, size: int = 64 * KIB) -> AsyncIterator[bytes]:
    for start in range(0, len(data), size):
        yield data[start : start + size]


async def _of(blocks: Iterable[bytes]) -> AsyncIterator[bytes]:
    for block in blocks:
        yield block


class ClientDisconnectError(Exception):
    """Stands for Starlette's ``ClientDisconnect`` (the use case never imports it)."""


async def _disconnecting(head: bytes) -> AsyncIterator[bytes]:
    yield head
    raise ClientDisconnectError


def _meta(name: str = "a.pdf", media_type: str | None = None) -> AttachmentStreamMeta:
    return AttachmentStreamMeta(filename=name, media_type=media_type, content_length=None)


def _use_case(
    env: Env,
    storage: InMemoryObjectStorage | None,
    *,
    max_bytes: int = 50 * MIB,
    uow: UnitOfWorkFactory[DossierUnitOfWork] | None = None,
) -> StreamAttachment:
    return StreamAttachment(
        uow_factory=uow or env.store.uow,
        ids=env.ids,
        clock=env.clock,
        scheduler=env.scheduler,
        storage=storage,
        settings=replace(env.settings, attachment_max_bytes=max_bytes),
    )


@pytest.fixture
def storage() -> InMemoryObjectStorage:
    return InMemoryObjectStorage()


async def test_20_mib_in_64_kib_blocks_goes_in_3_parts_of_at_most_one_part_each(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    data = PDF + bytes(range(256)) * (20 * MIB // 256 - 1) + b"x" * (256 - len(PDF))
    assert len(data) == 20 * MIB

    document = await _use_case(env, storage).execute(_meta(), _blocks(data), alice)

    [writer] = storage.writers
    part = env.settings.attachment_part_bytes
    assert part == 8 * MIB
    assert [len(p) for p in writer.parts] == [part, part, 4 * MIB]
    assert max(len(p) for p in writer.parts) <= part  # no buffer above one part (ANX-21)
    assert writer.completed and not writer.aborted
    key = attachment_keys("t1", document.id, "a.pdf").original
    assert storage.objects[key] == (data, AttachmentType.PDF.value)

    assert document.status is DocumentStatus.PENDING
    assert document.stage is AttachmentStage.STORED
    assert document.kind is DocumentKind.ATTACHMENT
    assert document.content == ""
    assert document.checksum == hashlib.sha256(data).hexdigest()
    assert document.size_bytes == len(data)
    assert document.storage_key == key
    assert document.source_type == AttachmentType.PDF.value
    assert env.store.state.documents[document.id].stage is AttachmentStage.STORED
    assert env.scheduler.scheduled == [document.id]


async def test_a_small_head_split_in_tiny_blocks_is_still_sniffed_and_stored(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    document = await _use_case(env, storage).execute(
        _meta("notas.md"), _of([b"#", b" T", "\nolá".encode()]), alice
    )
    [writer] = storage.writers
    assert writer.parts == ["# T\nolá".encode()]
    assert document.size_bytes == len("# T\nolá".encode())


async def test_a_pdf_that_starts_with_pk_is_415_before_opening_the_multipart(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    with pytest.raises(UnsupportedMediaTypeError):
        await _use_case(env, storage).execute(_meta(), _blocks(b"PK\x03\x04rest"), alice)
    assert storage.writers == [] and env.store.state.documents == {}


async def test_an_unknown_type_is_415(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    with pytest.raises(UnsupportedMediaTypeError):
        await _use_case(env, storage).execute(
            _meta("p.xlsx", "application/vnd.ms-excel"), _blocks(b"x"), alice
        )
    assert storage.writers == []


@pytest.mark.parametrize(
    ("attachment_type", "head", "ok"),
    [
        (AttachmentType.PDF, b"%PDF-1.4", True),
        (AttachmentType.PDF, b"PK\x03\x04", False),
        (AttachmentType.DOCX, b"PK\x03\x04word", True),
        (AttachmentType.DOCX, b"%PDF-", False),
        (AttachmentType.MARKDOWN, "# título".encode(), True),
        (AttachmentType.PLAIN, b"abc\x00def", False),
        (AttachmentType.PLAIN, b"a" * 4096 + b"\x00", True),  # only the first 4 KiB count
    ],
)
def test_sniff(attachment_type: AttachmentType, head: bytes, ok: bool) -> None:
    if ok:
        sniff(attachment_type, head)
    else:
        with pytest.raises(UnsupportedMediaTypeError):
            sniff(attachment_type, head)


async def test_crossing_the_limit_midway_is_413_with_abort_and_no_insert(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    data = PDF + b"x" * (9 * MIB)
    with pytest.raises(PayloadTooLargeError):
        await _use_case(env, storage, max_bytes=8 * MIB + 10).execute(_meta(), _blocks(data), alice)
    [writer] = storage.writers
    assert writer.aborted and not writer.completed
    assert env.store.state.documents == {} and env.scheduler.scheduled == []


async def test_a_declared_length_above_the_limit_is_413_before_reading(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    meta = replace(_meta(), content_length=101)
    with pytest.raises(PayloadTooLargeError):
        await _use_case(env, storage, max_bytes=100).execute(meta, _blocks(PDF), alice)
    assert storage.writers == []


async def test_a_client_disconnect_aborts_and_is_raised_again(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    with pytest.raises(ClientDisconnectError):
        await _use_case(env, storage).execute(_meta(), _disconnecting(PDF + b"x" * 5000), alice)
    [writer] = storage.writers
    assert writer.aborted and env.store.state.documents == {}


async def test_a_failing_abort_does_not_hide_the_original_error(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    original_open = storage.open_multipart

    async def open_multipart(key: str, *, content_type: str) -> MultipartWriter:
        writer = await original_open(key, content_type=content_type)

        async def abort() -> None:
            raise StorageError("abort failed")

        writer.abort = abort  # type: ignore[method-assign]
        return writer

    storage.open_multipart = open_multipart  # type: ignore[method-assign,assignment]
    with pytest.raises(ClientDisconnectError):
        await _use_case(env, storage).execute(_meta(), _disconnecting(PDF + b"x" * 5000), alice)


async def test_zero_bytes_is_422(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    with pytest.raises(ValidationError):
        await _use_case(env, storage).execute(_meta("a.txt"), _of([]), alice)
    with pytest.raises(ValidationError):
        await _use_case(env, storage).execute(_meta("a.txt"), _of([b"", b""]), alice)
    assert storage.writers == [] and env.store.state.documents == {}  # nothing to abort


async def test_unscoped_is_400_and_no_storage_is_503(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    unscoped = replace(alice, unscoped=True, roles=frozenset({"mjv-admin"}))
    with pytest.raises(BadRequestError):
        await _use_case(env, storage).execute(_meta(), _blocks(PDF), unscoped)
    with pytest.raises(ServiceUnavailableError):
        await _use_case(env, None).execute(_meta(), _blocks(PDF), alice)


async def test_a_storage_failure_is_502_with_abort(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    storage.fail_put = True
    with pytest.raises(UpstreamError):
        await _use_case(env, storage).execute(_meta(), _blocks(PDF), alice)
    [writer] = storage.writers
    assert writer.aborted and env.store.state.documents == {}


async def test_a_failing_insert_removes_the_object(
    env: Env, alice: Principal, storage: InMemoryObjectStorage
) -> None:
    with pytest.raises(_BoomError):
        await _use_case(env, storage, uow=_FailingAddUow(env.store)).execute(  # type: ignore[arg-type]
            _meta(), _blocks(PDF + b"x"), alice
        )
    assert storage.objects == {} and len(storage.deleted) == 1
    assert env.scheduler.scheduled == []


class _BoomError(Exception):
    pass


class _FailingAddUow:
    """A unit of work whose document insert fails (the database refused the row)."""

    def __init__(self, store: InMemoryDossierStore) -> None:
        self._store = store

    def __call__(self) -> "_FailingAddUow":
        self._uow = self._store.uow()
        return self

    async def __aenter__(self) -> InMemoryDossierUnitOfWork:
        uow = await self._uow.__aenter__()

        async def add(document: Document) -> None:
            raise _BoomError

        uow.documents.add = add  # type: ignore[method-assign]
        return uow

    async def __aexit__(self, *exc: object) -> None:
        return None
