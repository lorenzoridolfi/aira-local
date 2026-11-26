"""Attachment adapters (RAG-01): the text decoding and the S3 presign (offline). The parsers
on real files are in ``test_text_extractor.py`` (extraction from a path, ANX-36)."""

from urllib.parse import parse_qs, urlparse

import pytest

from app.modules.dossiers.infrastructure.extraction.text_extractor import decode_text
from app.modules.dossiers.infrastructure.storage.s3 import S3ObjectStorage


def test_text_falls_back_to_cp1252() -> None:
    assert decode_text("ação".encode()) == "ação"
    assert decode_text("ação".encode("cp1252")) == "ação"
    assert decode_text("﻿BOM".encode()) == "BOM"


async def test_presigned_url_downloads_with_the_original_name(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    storage = S3ObjectStorage(bucket="aira-documents-test", region="us-east-1")

    url = await storage.presigned_url(
        "tenants/t1/squad/attachments/d/relatorio.pdf", filename="Relatório.pdf", expires_in=300
    )

    parsed = urlparse(url)
    assert parsed.path.endswith("/tenants/t1/squad/attachments/d/relatorio.pdf")
    query = parse_qs(parsed.query)
    assert query["response-content-disposition"] == [
        "attachment; filename*=UTF-8''Relat%C3%B3rio.pdf"
    ]
