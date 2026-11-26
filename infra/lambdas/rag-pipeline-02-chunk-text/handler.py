import hashlib
import json
import os

import boto3

s3_client = boto3.client("s3")

CHUNK_SIZE = int(os.environ.get("CHUNK_SIZE", "1000"))
CHUNK_OVERLAP = int(os.environ.get("CHUNK_OVERLAP", "200"))
INTERMEDIATE_BUCKET = os.environ.get("INTERMEDIATE_BUCKET", "")

SEPARATORS = ["\n\n", "\n", ". ", " ", ""]


def _split_text_recursive(text, chunk_size, chunk_overlap, separators):
    """Pure-Python recursive character text splitter (same logic as LangChain)."""
    final_chunks = []
    separator = separators[-1]

    for sep in separators:
        if sep == "":
            separator = sep
            break
        if sep in text:
            separator = sep
            break

    splits = text.split(separator) if separator else list(text)

    good_splits = []
    for s in splits:
        if len(s) < chunk_size:
            good_splits.append(s)
        else:
            if good_splits:
                merged = _merge_splits(good_splits, separator, chunk_size, chunk_overlap)
                final_chunks.extend(merged)
                good_splits = []
            if not separators:
                final_chunks.append(s)
            else:
                remaining_seps = separators[separators.index(separator) + 1:]
                if remaining_seps:
                    sub_chunks = _split_text_recursive(s, chunk_size, chunk_overlap, remaining_seps)
                    final_chunks.extend(sub_chunks)
                else:
                    final_chunks.append(s)

    if good_splits:
        merged = _merge_splits(good_splits, separator, chunk_size, chunk_overlap)
        final_chunks.extend(merged)

    return final_chunks


def _merge_splits(splits, separator, chunk_size, chunk_overlap):
    """Merge small splits into chunks respecting size and overlap."""
    chunks = []
    current = []
    current_len = 0

    for s in splits:
        s_len = len(s)
        sep_len = len(separator)
        total = current_len + s_len + (sep_len if current else 0)

        if total > chunk_size and current:
            chunk = separator.join(current)
            if chunk.strip():
                chunks.append(chunk)
            # Keep overlap
            while current and current_len > chunk_overlap:
                removed = current.pop(0)
                current_len -= len(removed) + (sep_len if current else 0)
            current_len = sum(len(c) for c in current) + sep_len * max(0, len(current) - 1)

        current.append(s)
        current_len += s_len + (sep_len if current_len > 0 else 0)

    if current:
        chunk = separator.join(current)
        if chunk.strip():
            chunks.append(chunk)

    return chunks


def lambda_handler(event, context):
    document_id = event.get("documentId") or event.get("document_id", "")
    tenant_id = event.get("tenantId") or event.get("tenant_id", "")
    workspace_id = event.get("workspaceId") or event.get("workspace_id", "")
    asset_id = event.get("assetId") or event.get("asset_id", "")
    metadata = event.get("metadata", {})

    if "text_location" in event:
        loc = event["text_location"]
        obj = s3_client.get_object(Bucket=loc["bucket"], Key=loc["key"])
        data = json.loads(obj["Body"].read().decode("utf-8"))
        full_text = data["text"]
    else:
        full_text = event["text"]

    chunks = _split_text_recursive(full_text, CHUNK_SIZE, CHUNK_OVERLAP, SEPARATORS)

    chunk_records = []
    for i, chunk_text in enumerate(chunks):
        chunk_id = _generate_chunk_id(document_id, i)
        chunk_records.append({
            "chunk_id": chunk_id,
            "document_id": document_id,
            "chunk_index": i,
            "text": chunk_text,
            "char_count": len(chunk_text),
            "metadata": {**metadata, "chunk_index": i, "total_chunks": len(chunks)},
        })

    result = {
        "document_id": document_id,
        "tenant_id": tenant_id,
        "workspace_id": workspace_id,
        "asset_id": asset_id,
        "total_chunks": len(chunks),
        "source_bucket": event.get("source_bucket"),
        "source_key": event.get("source_key"),
        "metadata": metadata,
    }

    chunks_json = json.dumps(chunk_records, ensure_ascii=False)
    if len(chunks_json.encode("utf-8")) > 200_000:
        intermediate_key = f"intermediate/{document_id}/chunks.json"
        s3_client.put_object(
            Bucket=INTERMEDIATE_BUCKET,
            Key=intermediate_key,
            Body=chunks_json,
            ContentType="application/json",
        )
        result["chunks_location"] = {"bucket": INTERMEDIATE_BUCKET, "key": intermediate_key}
    else:
        result["chunks"] = chunk_records

    return result


def _generate_chunk_id(document_id: str, chunk_index: int) -> str:
    raw = f"{document_id}::{chunk_index}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]
