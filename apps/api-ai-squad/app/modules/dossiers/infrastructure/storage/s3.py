"""Originals of the attachments in S3 (decision D-3), with boto3 off the event loop.

Keys come from ``attachment_storage_key`` (``tenants/<tenant>/squad/attachments/…``), so an
IAM policy can bound the service to ``tenants/*/squad/*``. Only the error type is logged.
"""

import asyncio
import logging
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final
from urllib.parse import quote

from app.modules.dossiers.application.ports.providers import StorageError

if TYPE_CHECKING:
    from mypy_boto3_s3 import S3Client
    from mypy_boto3_s3.type_defs import CompletedPartTypeDef

logger = logging.getLogger(__name__)

_SSE: Final = "AES256"
_MARKDOWN = "text/markdown; charset=utf-8"


class S3ObjectStorage:
    def __init__(
        self,
        *,
        bucket: str,
        region: str | None,
        endpoint_url: str | None = None,
        client: Any = None,
    ) -> None:
        """``client`` replaces the boto3 client (tests); by default it is created lazily."""
        self._bucket = bucket
        self._region = region
        self._endpoint_url = endpoint_url
        self._client: Any = client

    def _s3(self) -> "S3Client":
        if self._client is None:
            import boto3  # noqa: PLC0415 - only needed when attachments are enabled

            self._client = boto3.client(
                "s3", region_name=self._region, endpoint_url=self._endpoint_url
            )
        client: S3Client = self._client
        return client

    async def put(self, key: str, data: bytes, *, content_type: str) -> None:
        await self._call(
            "put",
            lambda: self._s3().put_object(
                Bucket=self._bucket,
                Key=key,
                Body=data,
                ContentType=content_type,
                ServerSideEncryption=_SSE,
            ),
        )

    async def put_text(self, key: str, text: str) -> None:
        await self.put(key, text.encode("utf-8"), content_type=_MARKDOWN)

    async def open_multipart(self, key: str, *, content_type: str) -> "S3MultipartWriter":
        response = await self._call(
            "multipart_open",
            lambda: self._s3().create_multipart_upload(
                Bucket=self._bucket,
                Key=key,
                ContentType=content_type,
                ServerSideEncryption=_SSE,
            ),
        )
        return S3MultipartWriter(self, key, response["UploadId"])

    async def download_to(self, key: str, path: Path) -> None:
        def download() -> None:
            with path.open("wb") as target:
                self._s3().download_fileobj(self._bucket, key, target)

        await self._call("download", download)

    async def delete(self, key: str) -> None:
        await self._call("delete", lambda: self._s3().delete_object(Bucket=self._bucket, Key=key))

    async def presigned_url(self, key: str, *, filename: str, expires_in: int) -> str:
        disposition = f"attachment; filename*=UTF-8''{quote(filename)}"
        url: str = await self._call(
            "presign",
            lambda: self._s3().generate_presigned_url(
                "get_object",
                Params={
                    "Bucket": self._bucket,
                    "Key": key,
                    "ResponseContentDisposition": disposition,
                },
                ExpiresIn=expires_in,
            ),
        )
        return url

    async def _call(self, operation: str, fn: Any) -> Any:
        try:
            return await asyncio.to_thread(fn)
        except Exception as error:  # botocore errors, network
            logger.warning(
                "object_storage_failed",
                extra={"operation": operation, "error_type": type(error).__name__},
            )
            raise StorageError(f"object storage {operation} failed") from error


class S3MultipartWriter:
    """One multipart upload: keeps the ETag of each part for ``complete``."""

    def __init__(self, storage: S3ObjectStorage, key: str, upload_id: str) -> None:
        self._storage = storage
        self._key = key
        self._upload_id = upload_id
        self._parts: list[CompletedPartTypeDef] = []
        self._closed = False

    async def write_part(self, data: bytes) -> None:
        number = len(self._parts) + 1
        response = await self._storage._call(
            "multipart_part",
            lambda: self._storage._s3().upload_part(
                Bucket=self._storage._bucket,
                Key=self._key,
                UploadId=self._upload_id,
                PartNumber=number,
                Body=data,
            ),
        )
        self._parts.append({"PartNumber": number, "ETag": response["ETag"]})

    async def complete(self) -> None:
        if not self._parts:  # an empty file: S3 needs at least one (last) part
            await self.write_part(b"")
        await self._storage._call(
            "multipart_complete",
            lambda: self._storage._s3().complete_multipart_upload(
                Bucket=self._storage._bucket,
                Key=self._key,
                UploadId=self._upload_id,
                MultipartUpload={"Parts": self._parts},
            ),
        )
        self._closed = True

    async def abort(self) -> None:
        if self._closed:
            return
        self._closed = True
        await self._storage._call(
            "multipart_abort",
            lambda: self._storage._s3().abort_multipart_upload(
                Bucket=self._storage._bucket, Key=self._key, UploadId=self._upload_id
            ),
        )
