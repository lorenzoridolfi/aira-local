# EmbedAndStore Lambda — Spec

## Problem Statement

The `EmbedAndStore` Lambda generates vector embeddings from document chunks and stores them in pgvector for RAG retrieval.

## Decision

| Environment | DB Driver | Embedding Provider | Model | Dimensions |
|---|---|---|---|---|
| **Production** | psycopg v3 (`psycopg[binary]`) | AWS Bedrock | `cohere.embed-v4:0` | 1536 |
| **Local** | psycopg v3 (`psycopg[binary]`) | AWS Bedrock (via profile `546494700342_AIRA-DEV`) | `cohere.embed-v4:0` | 1536 |

Single provider, single code path. Local uses AWS profile for real Bedrock access.

---

## Requirements

| ID | Requirement |
|----|------------|
| R1 | EmbedAndStore uses Bedrock Cohere Embed v4 for embedding generation |
| R2 | DB driver is psycopg v3 (works on both Amazon Linux and Alpine) |
| R3 | Full pipeline reaches INDEXED status end-to-end |
| R4 | provision-aws.mjs sets correct env vars for local Lambda |
| R5 | Secret Manager must contain: `TEXTRACT_FALLBACK_LOCAL`, `MAX_CONCURRENT_INDEXING`, `BEDROCK_EMBEDDING_MODEL_ID`, `BEDROCK_AWS_PROFILE`, `EMBEDDING_DIMENSIONS` |

---

## Architecture

### Embedding Call

```python
BEDROCK_MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "cohere.embed-v4:0")
EMBEDDING_DIMENSION = int(os.environ.get("EMBEDDING_DIMENSION", "1536"))
```

Single handler, single provider — Bedrock `invoke_model` with Cohere Embed v4.

### DB Driver

| Before | After |
|--------|-------|
| `psycopg2-binary>=2.9,<3.0` | `psycopg[binary]>=3.1,<4.0` |
| `import psycopg2` | `import psycopg` |
| `psycopg2.connect(...)` | `psycopg.connect(...)` |

psycopg v3's binary package ships platform-native libpq — works on both glibc and musl.

---

## Cost Analysis (Production — Cohere Embed v4)

- **Pricing:** ~$0.0001 per 1,000 input tokens
- **72-page PDF (milho.pdf):** ~154 chunks × ~250 tokens = ~38,500 tokens → **~$0.004/document**
- **1,000 documents/month:** ~$4/month

---

## Files

| File | Purpose |
|------|---------|
| `apps/rag-pipeline-aws/lambdas/embed_and_store/handler.py` | Lambda handler — Bedrock embedding + pgvector insert |
| `apps/rag-pipeline-aws/lambdas/embed_and_store/requirements.txt` | `psycopg[binary]`, `pgvector`, `boto3` |
| `apps/rag-pipeline-aws/shared/db.py` | DB connection helper (psycopg v3) |
| `scripts/dev/provision-aws.mjs` | Local Lambda provisioning with env vars |
| `scripts/dev/package-lambdas.mjs` | Lambda packaging (cross-platform pip install) |
| `infra/stepfunctions/vectorize-asset.asl.json` | Step Functions ASL with assetId passthrough |
