# RAG Pipeline Status Callback — Hybrid Local/Prod

## Problem Statement

When a document is uploaded to a workspace, the frontend shows "Aguardando..." indefinitely. The indexing pipeline (Step Functions) runs but never reports status back to the API because:

1. **Ministack mocks `arn:aws:states:::http:invoke`** — returns success without making the actual HTTP call
2. **ChunkText Lambda crashes** — missing `pydantic_core` dependency in the packaged zip
3. **Catch clauses lose `$.documentId`** — no `ResultPath` on Catch means error replaces entire state
4. **Token mismatch** — provision script uses `'dev-internal-token'`, API expects `INTERNAL_UPLOAD_TOKEN` from .env
5. **`SQS_WEBSOCKET_DISPATCH_URL` not configured** — WebSocket notifications skipped

## Solution: Hybrid Approach

Keep `infra/stepfunctions/vectorize-asset.asl.json` unchanged (HTTP invoke for prod). In the local provisioning script, substitute HTTP invoke states with Lambda invoke states that actually call the API.

## Requirements

### R1: Status Callback Lambda
- Create a lightweight Node.js Lambda (`rag-status-callback`) that receives `{documentId, status, apiBaseUrl, internalToken}` and PATCHes `/internal/documents/{documentId}/status`
- Must handle connection errors gracefully (API not running → log warning, don't crash the pipeline)

### R2: Local ASL Transformation
- `provision-aws.mjs` reads `infra/stepfunctions/vectorize-asset.asl.json`
- Before registering with Ministack, replace the 3 HTTP invoke states (`MarkProcessing`, `MarkIndexed`, `MarkFailed`) with Lambda invoke states pointing to the callback Lambda
- Prod ASL remains untouched

### R3: Fix Catch ResultPath
- All `Catch` clauses in the ASL must preserve `$.documentId` so `MarkFailed` can reference it
- Add `"ResultPath": "$.error"` to every Catch block that routes to `MarkFailed`

### R4: Fix ChunkText Lambda Dependencies
- The `rag-chunk-text` Lambda package must include `pydantic_core` binary
- Root cause: the packaging script either excludes it or the venv doesn't have the platform-specific binary for Linux arm64

### R5: Token Alignment
- `provision-aws.mjs` must read `INTERNAL_UPLOAD_TOKEN` from the API's `.env` (or use a shared constant)
- The Step Function's callback Lambda receives this token as an environment variable

### R6: WebSocket Dispatch Configuration
- Add `SQS_WEBSOCKET_DISPATCH_URL=http://localhost:4566/000000000000/sqs-websocket-dispatch-local` to `apps/api-app/.env`
- The queue already exists (provisioned by `provision-aws.mjs`)

### R7: MarkFailed ASL Fix (documentId propagation)
- `MarkFailed` state must reference `$.documentId` — but when Catch triggers without `ResultPath`, the state input is the error object
- Fix: add `"ResultPath": "$.error"` to all Catch blocks routing to `MarkFailed` in the prod ASL

## Acceptance Criteria

1. Upload a pdf to a workspace
2. Frontend shows "Indexando..." within 5 seconds (PROCESSING status)
3. Pipeline either completes (shows green checkmark) or fails (shows "Falhou" with retry button)
4. Status never stays stuck on "Aguardando..." indefinitely
5. `infra/stepfunctions/vectorize-asset.asl.json` still uses HTTP invoke (prod-ready)
6. Health check (`rag-pipeline-health-check.mjs`) passes all checks

## Scope Boundaries

- **In scope:** Local pipeline fix, callback Lambda, ASL error handling, dependency fix, env config
- **Out of scope:** WebSocket dispatcher Lambda (already exists), frontend changes (already handles all states), prod deployment, polling fallback changes

## Files Affected

| File | Change |
|------|--------|
| `infra/stepfunctions/vectorize-asset.asl.json` | Fix Catch ResultPath (R3/R7) |
| `scripts/dev/provision-aws.mjs` | ASL transformation + callback Lambda provisioning (R2/R5) |
| `scripts/dev/package-lambdas.mjs` | Add `rag-status-callback` Lambda packaging (R1) |
| `infra/lambdas/rag-status-callback/index.mjs` | New callback Lambda (R1) |
| `apps/api-app/.env` | Add `SQS_WEBSOCKET_DISPATCH_URL` (R6), fix token (R5) |
| `apps/rag-pipeline-aws/lambdas/chunk_text/` | Fix dependencies (R4) |

## Evidence (from investigation)

**Step Function execution history** (2026-05-29T15:17):
- `MarkProcessing` → TaskSucceeded but output is just the request params (mock)
- `ExtractText` → succeeded, 72 pages extracted from milho.pdf
- `ChunkText` → FAILED: `No module named 'pydantic_core._pydantic_core'`
- `MarkFailed` → called with `documentId: None` (state context lost)

**DB state:** 1 document stuck in PENDING for 120+ min
