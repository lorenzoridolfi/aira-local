# Tasks — RAG Pipeline Status Callback

## Task 1: Fix Catch ResultPath in prod ASL [R3/R7] ✅

- **What:** Add `"ResultPath": "$.error"` to all Catch blocks that route to `MarkFailed` in `vectorize-asset.asl.json`. This preserves `$.documentId`, `$.tenantId`, etc. when an error occurs.
- **Where:** `infra/stepfunctions/vectorize-asset.asl.json`
- **Depends on:** Nothing
- **Done when:** Each Catch block has `"ResultPath": "$.error"` and `MarkFailed` can still resolve `$.documentId`
- **Gate:** JSON is valid, ASL structure is correct

## Task 2: Fix ChunkText Lambda dependencies [R4] ✅

- **What:** The `rag-chunk-text` Lambda zip is missing `pydantic_core` native binary. Fix the packaging to include all required dependencies for the Python Lambda running on Linux.
- **Where:** `scripts/dev/package-lambdas.mjs`, `apps/rag-pipeline-aws/lambdas/chunk_text/`
- **Depends on:** Nothing
- **Done when:** Lambda can import `langchain_core` without `pydantic_core` errors
- **Gate:** Invoke Lambda locally → no import errors

## Task 3: Create status callback Lambda [R1] ✅

- **What:** Create a Node.js Lambda that receives `{documentId, status}` and calls `PATCH /internal/documents/{documentId}/status` with the internal token. Reads `API_BASE_URL` and `INTERNAL_TOKEN` from environment variables.
- **Where:** `infra/lambdas/rag-status-callback/index.mjs` (new)
- **Depends on:** Nothing
- **Done when:** Lambda makes HTTP PATCH call, handles errors gracefully (logs + returns error object on failure, doesn't throw)
- **Gate:** Unit logic review

## Task 4: Local ASL transformation in provision script [R2] ✅

- **What:** After reading `vectorize-asset.asl.json` and doing substitutions, transform the 3 HTTP invoke states (`MarkProcessing`, `MarkIndexed`, `MarkFailed`) into Lambda invoke states pointing to the `rag-status-callback` Lambda. Pass `documentId` and the appropriate status string.
- **Where:** `scripts/dev/provision-aws.mjs`
- **Depends on:** Task 3 (needs the Lambda function name)
- **Done when:** Local state machine uses Lambda invoke instead of HTTP invoke for status callbacks
- **Gate:** `aws --endpoint-url=... stepfunctions describe-state-machine` shows Lambda invoke states

## Task 5: Token alignment [R5] ✅

- **What:** `provision-aws.mjs` must read `INTERNAL_UPLOAD_TOKEN` from `apps/api-app/.env` (it already loads that file partially) and pass it to the callback Lambda as an env var. Stop using the hardcoded `'dev-internal-token'`.
- **Where:** `scripts/dev/provision-aws.mjs`
- **Depends on:** Task 3
- **Done when:** Callback Lambda's `INTERNAL_TOKEN` env var matches what the API validates against
- **Gate:** Health check step 8 returns 404 (auth OK, document not found)

## Task 6: Add SQS_WEBSOCKET_DISPATCH_URL to .env [R6] ✅

- **What:** Add the WebSocket dispatch queue URL to the API's env so `UpdateDocumentStatusUseCase` publishes real-time notifications.
- **Where:** `apps/api-app/.env`, `.env.example`
- **Depends on:** Nothing
- **Done when:** env var is set, API emits WebSocket events on status change
- **Gate:** Health check passes, variable is present

## Task 7: Package callback Lambda in provision flow [R1/R2] ✅

- **What:** Add `rag-status-callback` to `package-lambdas.mjs` and to the Lambda provisioning section of `provision-aws.mjs`.
- **Where:** `scripts/dev/package-lambdas.mjs`, `scripts/dev/provision-aws.mjs`
- **Depends on:** Task 3
- **Done when:** `provision-aws.mjs` creates/updates the Lambda in Ministack with correct code and env vars
- **Gate:** `aws --endpoint-url=... lambda get-function --function-name aira_rag_status_callback_local` succeeds

## Execution Order

```
[P] Task 1 (ASL fix)
[P] Task 2 (chunk-text deps)
[P] Task 3 (callback Lambda code)
[P] Task 6 (.env config)
    ↓
    Task 4 (ASL transformation) — depends on Task 3
    Task 5 (token alignment) — depends on Task 3
    Task 7 (packaging/provisioning) — depends on Task 3
    ↓
    Verification: reprovision + upload pdf file + observe status transitions
```

## Verification Plan

1. Run `node scripts/dev/provision-aws.mjs` — all resources created/updated
2. Start api-app (`pnpm --filter api-app dev`)
3. Run `node scripts/dev/rag-pipeline-health-check.mjs` — all green
4. Upload a pdf file via frontend
5. Observe: "Aguardando..." → "Indexando..." → checkmark (or "Falhou" → retry)
