import hashlib
import json
import os
import uuid

import boto3

from shared.db import get_connection

BEDROCK_MODEL_ID = os.environ.get(
    "BEDROCK_MODEL_ID",
    "arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk",
)
EMBEDDING_DIMENSION = int(os.environ.get("EMBEDDING_DIMENSION", "1024"))
AWS_REGION = os.environ.get("AWS_REGION", "us-east-1")
BATCH_SIZE = 10

# Bedrock always calls real AWS — never routed through the local Ministack endpoint.
# AWS_ENDPOINT_URL (set to http://localhost:4566 in local env) affects all boto3 clients
# unless overridden explicitly. We use a dedicated env var for Bedrock so that S3 keeps
# going to Ministack while Bedrock goes to real AWS.
#
# To override (e.g. point to a mock for testing):
#   BEDROCK_ENDPOINT_URL=http://localhost:4566
#
# Credentials: the local lambda env has fake creds (accessKeyId=test) for Ministack.
# BEDROCK_AWS_ACCESS_KEY_ID / BEDROCK_AWS_SECRET_ACCESS_KEY inject real AWS creds
# exclusively for the Bedrock client, leaving all other SDK clients untouched.
_REAL_BEDROCK_ENDPOINT = f"https://bedrock-runtime.{AWS_REGION}.amazonaws.com"
BEDROCK_ENDPOINT_URL = os.environ.get("BEDROCK_ENDPOINT_URL") or _REAL_BEDROCK_ENDPOINT
BEDROCK_ACCESS_KEY = os.environ.get("BEDROCK_AWS_ACCESS_KEY_ID") or None
BEDROCK_SECRET_KEY = os.environ.get("BEDROCK_AWS_SECRET_ACCESS_KEY") or None

bedrock_runtime = None
s3_client = boto3.client("s3")


def _get_bedrock_client():
    global bedrock_runtime
    if bedrock_runtime is None:
        kwargs = {
            "region_name": AWS_REGION,
            # Explicit endpoint_url overrides AWS_ENDPOINT_URL env var (which points to
            # Ministack). Default: real AWS Bedrock endpoint. Override via BEDROCK_ENDPOINT_URL.
            "endpoint_url": BEDROCK_ENDPOINT_URL,
        }
        # If dedicated Bedrock creds are provided, use them instead of the env-level creds
        # (which are fake Ministack creds in local dev: accessKeyId=test).
        if BEDROCK_ACCESS_KEY and BEDROCK_SECRET_KEY:
            kwargs["aws_access_key_id"] = BEDROCK_ACCESS_KEY
            kwargs["aws_secret_access_key"] = BEDROCK_SECRET_KEY
        bedrock_runtime = boto3.client("bedrock-runtime", **kwargs)
    return bedrock_runtime


def lambda_handler(event, context):
    tenant_id = event.get("tenantId") or event.get("tenant_id", "")
    workspace_id = event.get("workspaceId") or event.get("workspace_id", "")
    asset_id = event.get("assetId") or event.get("asset_id", "")
    document_id = event.get("documentId") or event.get("document_id", "")

    chunks = _load_chunks(event)

    if not chunks:
        return {
            "document_id": document_id,
            "total_chunks_indexed": 0,
            "status": "FAILED",
        }

    conn = get_connection()
    indexed_count = 0
    errors = []

    try:
        _delete_existing_vectors(conn, tenant_id, asset_id)

        for i in range(0, len(chunks), BATCH_SIZE):
            batch = chunks[i : i + BATCH_SIZE]
            texts = [c["text"] for c in batch]

            try:
                embeddings = _embed_bedrock(texts)
                _insert_vectors(
                    conn, tenant_id, workspace_id, asset_id, batch, embeddings, i
                )
                indexed_count += len(batch)
            except Exception as e:
                errors.append(f"Batch {i // BATCH_SIZE}: {e}")

        conn.commit()
    except Exception as e:
        conn.rollback()
        return {
            "document_id": document_id,
            "total_chunks_indexed": 0,
            "status": "FAILED",
            "errors": [str(e)],
        }

    status = "SUCCESS" if not errors else "PARTIAL_SUCCESS"
    result = {
        "document_id": document_id,
        "total_chunks_indexed": indexed_count,
        "status": status,
    }
    if errors:
        result["errors"] = errors[:5]

    return result


def _load_chunks(event: dict) -> list[dict]:
    if "chunks_location" in event:
        loc = event["chunks_location"]
        obj = s3_client.get_object(Bucket=loc["bucket"], Key=loc["key"])
        return json.loads(obj["Body"].read().decode("utf-8"))
    return event.get("chunks", [])


def _delete_existing_vectors(conn, tenant_id: str, asset_id: str):
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM vector_store WHERE tenant_id = %s AND asset_id = %s",
            (tenant_id, asset_id),
        )


def _insert_vectors(
    conn,
    tenant_id: str,
    workspace_id: str,
    asset_id: str,
    chunks: list[dict],
    embeddings: list[list[float]],
    offset: int,
):
    with conn.cursor() as cur:
        for j, (chunk, embedding) in enumerate(zip(chunks, embeddings)):
            chunk_ordinal = offset + j
            content_hash = hashlib.sha256(chunk["text"].encode()).hexdigest()
            vector_id = str(uuid.uuid4())
            metadata = json.dumps(chunk.get("metadata", {}))

            cur.execute(
                """INSERT INTO vector_store
                   (id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)
                   VALUES (%s, %s, %s, %s, %s, %s, %s::vector, %s)
                   ON CONFLICT (tenant_id, asset_id, chunk_ordinal)
                   DO UPDATE SET content_hash = EXCLUDED.content_hash,
                                 embedding = EXCLUDED.embedding,
                                 metadata = EXCLUDED.metadata""",
                (
                    vector_id,
                    tenant_id,
                    workspace_id,
                    asset_id,
                    chunk_ordinal,
                    content_hash,
                    f"[{','.join(str(v) for v in embedding)}]",
                    metadata,
                ),
            )


def _embed_bedrock(texts: list[str]) -> list[list[float]]:
    client = _get_bedrock_client()
    embeddings = []
    for text in texts:
        response = client.invoke_model(
            modelId=BEDROCK_MODEL_ID,
            contentType="application/json",
            accept="application/json",
            body=json.dumps({
                "inputText": text[:8000],
                "dimensions": EMBEDDING_DIMENSION,
                "normalize": True,
            }),
        )
        result = json.loads(response["body"].read())
        embeddings.append(result["embedding"])
    return embeddings
