import json
import os
import tempfile

import boto3
from pypdf import PdfReader

s3_client = boto3.client("s3")

MAX_PAYLOAD_SIZE = 200_000
INTERMEDIATE_BUCKET = os.environ.get("INTERMEDIATE_BUCKET", "")


def lambda_handler(event, context):
    bucket = event["bucket"]
    key = event["key"]
    document_id = event.get("document_id", key.replace("/", "_").replace(".pdf", ""))
    tenant_id = event.get("tenant_id", "")
    workspace_id = event.get("workspace_id", "")
    asset_id = event.get("asset_id", "")

    tmp_path = tempfile.mktemp(suffix=".pdf")
    s3_client.download_file(bucket, key, tmp_path)

    try:
        reader = PdfReader(tmp_path)
        pages = []

        for i, page in enumerate(reader.pages):
            text = page.extract_text() or ""
            if text.strip():
                pages.append({"page_number": i + 1, "text": text.strip()})

        if not pages:
            raise ValueError(f"Nenhum texto extraído do PDF: {key}")

        full_text = "\n\n".join(p["text"] for p in pages)

        result = {
            "document_id": document_id,
            "tenant_id": tenant_id,
            "workspace_id": workspace_id,
            "asset_id": asset_id,
            "source_bucket": bucket,
            "source_key": key,
            "total_pages": len(reader.pages),
            "extracted_pages": len(pages),
            "metadata": {
                "filename": os.path.basename(key),
                "pdf_info": _safe_metadata(reader.metadata),
            },
        }

        if len(full_text.encode("utf-8")) > MAX_PAYLOAD_SIZE:
            intermediate_key = f"intermediate/{document_id}/extracted_text.json"
            s3_client.put_object(
                Bucket=INTERMEDIATE_BUCKET,
                Key=intermediate_key,
                Body=json.dumps({"text": full_text, "pages": pages}, ensure_ascii=False),
                ContentType="application/json",
            )
            result["text_location"] = {"bucket": INTERMEDIATE_BUCKET, "key": intermediate_key}
        else:
            result["text"] = full_text
            result["pages"] = pages

        return result

    finally:
        os.unlink(tmp_path)


def _safe_metadata(meta):
    if not meta:
        return {}
    safe = {}
    for field in ["title", "author", "subject", "creator"]:
        val = getattr(meta, field, None)
        if val:
            safe[field] = str(val)
    return safe
