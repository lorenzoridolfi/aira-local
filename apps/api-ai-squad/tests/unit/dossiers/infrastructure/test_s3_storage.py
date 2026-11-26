"""S3 object storage (ANX-21, 23, 31, 34): multipart, download and text writes against a fake
boto3 client injected in the adapter (offline), and the three keys of one attachment."""

import io
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest

from app.modules.dossiers.application.ports.providers import StorageError
from app.modules.dossiers.domain.knowledge import attachment_keys
from app.modules.dossiers.infrastructure.storage.s3 import S3ObjectStorage
from app.shared.domain.errors import ValidationError

BUCKET = "aira-documents-test"
KEY = "tenants/t1/squad/attachments/d/relatorio.pdf"


class FakeS3Client:
    """Records every call; ``fail_on`` names the operation that raises."""

    def __init__(self, *, objects: dict[str, bytes] | None = None) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.objects = objects or {}
        self.fail_on: str | None = None

    def _record(self, name: str, kwargs: dict[str, Any]) -> None:
        self.calls.append((name, kwargs))
        if self.fail_on == name:
            raise RuntimeError(f"{name} failed")

    def names(self) -> list[str]:
        return [name for name, _ in self.calls]

    def put_object(self, **kwargs: Any) -> dict[str, Any]:
        self._record("put_object", kwargs)
        return {}

    def create_multipart_upload(self, **kwargs: Any) -> dict[str, Any]:
        self._record("create_multipart_upload", kwargs)
        return {"UploadId": "up-1"}

    def upload_part(self, **kwargs: Any) -> dict[str, Any]:
        self._record("upload_part", kwargs)
        return {"ETag": f'"etag-{kwargs["PartNumber"]}"'}

    def complete_multipart_upload(self, **kwargs: Any) -> dict[str, Any]:
        self._record("complete_multipart_upload", kwargs)
        return {}

    def abort_multipart_upload(self, **kwargs: Any) -> dict[str, Any]:
        self._record("abort_multipart_upload", kwargs)
        return {}

    def download_fileobj(self, bucket: str, key: str, fileobj: io.BufferedWriter) -> None:
        self._record("download_fileobj", {"Bucket": bucket, "Key": key})
        fileobj.write(self.objects[key])


def _storage(client: FakeS3Client) -> S3ObjectStorage:
    return S3ObjectStorage(bucket=BUCKET, region="us-east-1", client=client)


async def test_multipart_sends_the_parts_in_order_and_completes_with_their_etags() -> None:
    client = FakeS3Client()
    writer = await _storage(client).open_multipart(KEY, content_type="application/pdf")

    await writer.write_part(b"a" * 10)
    await writer.write_part(b"b" * 5)
    await writer.complete()

    assert client.names() == [
        "create_multipart_upload",
        "upload_part",
        "upload_part",
        "complete_multipart_upload",
    ]
    create = client.calls[0][1]
    assert create["Bucket"] == BUCKET
    assert create["Key"] == KEY
    assert create["ContentType"] == "application/pdf"
    parts = [kwargs for name, kwargs in client.calls if name == "upload_part"]
    assert [(p["PartNumber"], p["Body"], p["UploadId"]) for p in parts] == [
        (1, b"a" * 10, "up-1"),
        (2, b"b" * 5, "up-1"),
    ]
    complete = client.calls[-1][1]
    assert complete["UploadId"] == "up-1"
    assert complete["MultipartUpload"] == {
        "Parts": [{"PartNumber": 1, "ETag": '"etag-1"'}, {"PartNumber": 2, "ETag": '"etag-2"'}]
    }


async def test_an_empty_upload_completes_with_one_empty_part() -> None:
    client = FakeS3Client()
    writer = await _storage(client).open_multipart(KEY, content_type="text/plain")

    await writer.complete()

    assert client.names() == [
        "create_multipart_upload",
        "upload_part",
        "complete_multipart_upload",
    ]
    assert client.calls[1][1]["Body"] == b""


async def test_a_failed_part_is_a_storage_error_and_abort_cancels_the_upload() -> None:
    client = FakeS3Client()
    writer = await _storage(client).open_multipart(KEY, content_type="application/pdf")
    client.fail_on = "upload_part"

    with pytest.raises(StorageError):
        await writer.write_part(b"x")
    client.fail_on = None
    await writer.abort()

    assert client.names()[-1] == "abort_multipart_upload"
    assert client.calls[-1][1] == {"Bucket": BUCKET, "Key": KEY, "UploadId": "up-1"}


async def test_abort_is_idempotent() -> None:
    client = FakeS3Client()
    writer = await _storage(client).open_multipart(KEY, content_type="application/pdf")

    await writer.abort()
    await writer.abort()

    assert client.names().count("abort_multipart_upload") == 1


async def test_abort_after_complete_does_nothing() -> None:
    client = FakeS3Client()
    writer = await _storage(client).open_multipart(KEY, content_type="application/pdf")
    await writer.write_part(b"x")
    await writer.complete()

    await writer.abort()

    assert "abort_multipart_upload" not in client.names()


async def test_put_text_writes_utf8_markdown() -> None:
    client = FakeS3Client()

    await _storage(client).put_text("tenants/t1/squad/attachments/d/summary.md", "Resumo ç")

    name, kwargs = client.calls[0]
    assert name == "put_object"
    assert kwargs["Body"] == "Resumo ç".encode()
    assert kwargs["ContentType"] == "text/markdown; charset=utf-8"


async def test_every_write_is_server_side_encrypted() -> None:
    client = FakeS3Client()
    storage = _storage(client)

    await storage.put(KEY, b"x", content_type="application/pdf")
    await storage.put_text("tenants/t1/squad/attachments/d/extracted.md", "x")
    writer = await storage.open_multipart(KEY, content_type="application/pdf")
    await writer.write_part(b"x")
    await writer.complete()

    writes = [k for n, k in client.calls if n in {"put_object", "create_multipart_upload"}]
    assert len(writes) == 3
    assert all(k["ServerSideEncryption"] == "AES256" for k in writes)


async def test_download_to_streams_the_object_to_the_path(tmp_path: Path) -> None:
    client = FakeS3Client(objects={KEY: b"%PDF-1.4 content"})
    target = tmp_path / "original.pdf"

    await _storage(client).download_to(KEY, target)

    assert target.read_bytes() == b"%PDF-1.4 content"
    assert client.calls == [("download_fileobj", {"Bucket": BUCKET, "Key": KEY})]


async def test_a_failed_download_is_a_storage_error(tmp_path: Path) -> None:
    client = FakeS3Client()
    client.fail_on = "download_fileobj"

    with pytest.raises(StorageError):
        await _storage(client).download_to(KEY, tmp_path / "original.pdf")


def test_attachment_keys_share_the_document_prefix() -> None:
    document_id = uuid4()

    keys = attachment_keys("t1", document_id, "../Relatório Final.pdf")

    prefix = f"tenants/t1/squad/attachments/{document_id}/"
    assert keys.original == f"{prefix}Relatorio-Final.pdf"
    assert keys.extracted == f"{prefix}extracted.md"
    assert keys.summary == f"{prefix}summary.md"


@pytest.mark.parametrize("tenant", ["", "  ", "t1/../t2"])
def test_attachment_keys_refuse_an_invalid_tenant(tenant: str) -> None:
    with pytest.raises(ValidationError):
        attachment_keys(tenant, uuid4(), "a.pdf")
