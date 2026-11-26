# Bedrock Model Lambda Migration — Specification

## Problem Statement

As Python RAG lambdas grew out of the initial prototype in `apps/rag-pipeline-aws/`, their location became
inconsistent with the rest of the infrastructure lambdas living in `infra/lambdas/`. Additionally, the CDK
construct that deploys these lambdas contains a pre-existing path bug (underscore vs hyphen) that prevents
production deployments, and the embedding model is configured via an inconsistently named environment
variable. This spec covers: (1) safely migrating the Python lambdas to `infra/lambdas/` with a standardised
naming pattern, and (2) switching the embedding model to the dedicated AWS Bedrock Application Inference
Profile ARN.

## Goals

- [ ] Move the 3 RAG pipeline Python lambdas to `infra/lambdas/` under a `rag-pipeline-NN-<name>` naming scheme
- [ ] Move the shared DB helper alongside the lambdas that depend on it
- [ ] Fix the pre-existing CDK path bug (`rag_pipeline_aws` → correct path)
- [ ] Align the CDK-injected env var name with what the lambda code actually reads (`EMBEDDING_MODEL_ID` → `BEDROCK_MODEL_ID`)
- [ ] Switch the embedding model to the Application Inference Profile ARN `arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk`
- [ ] Ensure all existing Python tests pass with the new file layout
- [ ] Update all referencing scripts, CDK constructs, and documentation

## Out of Scope

| Feature | Reason |
|---|---|
| Migrating Node.js lambdas in `infra/lambdas/` | Already in correct location; no change needed |
| Adding a CI pipeline for Python tests | Valuable but separate concern; flagged as tech debt |
| Changing `api-app` embedding (Cohere) | Query-side embedding is a separate system with different requirements |
| Modifying Step Functions ASL | Lambda ARNs are injected via CDK substitution; no ASL change needed |
| Altering pgvector schema | Titan v2 with the inference profile produces the same 1024-dimension vectors |
| Removing `apps/rag-pipeline-aws/` entirely | `tests/`, `docs/`, and old `handler.py` stay or are cleaned in a separate pass |

---

## Pre-existing Issues Found During Analysis

> These bugs are fixed as part of this feature because they block correct deployments.

| # | Location | Issue |
|---|---|---|
| P-01 | `infra/cdk/lib/rag-lambdas-construct.ts:22` | Path uses `rag_pipeline_aws` (underscore) — directory is `rag-pipeline-aws` (hyphen). CDK `synth` resolves to a non-existent path → Lambda asset missing in production |
| P-02 | `infra/cdk/lib/rag-lambdas-construct.ts:57` | CDK injects `EMBEDDING_MODEL_ID` but lambda reads `BEDROCK_MODEL_ID` → model defaults to hardcoded fallback, ignoring CDK config |
| P-03 | `infra/cdk/lib/aira-platform-stack.ts` | `embeddingModelId` defaults to `cohere.embed-multilingual-v3` (Cohere) but the pipeline lambda expects a Titan/Bedrock endpoint — wrong model silently sent |
| P-04 | `apps/rag-pipeline-aws/CLAUDE.md` | Describes obsolete S3 Vectors architecture; misleads agents reading it |

---

## User Stories

### P1: Move lambdas to `infra/lambdas/` without breaking the pipeline ⭐ MVP

**User Story**: As a developer, I want the Python RAG lambdas to live in `infra/lambdas/` alongside the
other lambdas, so that all Lambda code is in a single, consistent location.

**Why P1**: Structural consistency is a prerequisite for all subsequent tasks; the CDK path bug (P-01)
also makes this a correctness fix, not just cosmetic.

**Target directory layout after migration:**

```
infra/lambdas/
├── rag-pipeline-01-extract-text/
│   ├── handler.py
│   └── requirements.txt
├── rag-pipeline-02-chunk-text/
│   ├── handler.py
│   └── requirements.txt
├── rag-pipeline-03-embed-and-store/
│   ├── handler.py
│   └── requirements.txt
├── rag-pipeline-shared/          ← shared DB helper (used only by embed-and-store)
│   ├── __init__.py
│   └── db.py
├── ai-document/                  ← unchanged
├── rag-status-callback/          ← unchanged
└── websocket-dispatcher/         ← unchanged
```

**Acceptance Criteria:**

1. WHEN the Python lambda directories are moved THEN `infra/lambdas/rag-pipeline-01-extract-text/`,
   `infra/lambdas/rag-pipeline-02-chunk-text/`, `infra/lambdas/rag-pipeline-03-embed-and-store/`, and
   `infra/lambdas/rag-pipeline-shared/` SHALL exist with identical handler code and requirements.
2. WHEN `embed_and_store/handler.py` is moved THEN its `sys.path.insert` SHALL point to the correct
   relative path so that `from shared.db import get_connection` resolves correctly at runtime.
3. WHEN `scripts/dev/package-lambdas.mjs` is executed THEN it SHALL package all three lambdas from
   their new paths in `infra/lambdas/` and produce the same ZIP output structure.
4. WHEN `infra/cdk/lib/rag-lambdas-construct.ts` is updated THEN `lambdasRoot` SHALL correctly resolve
   to the new paths in `infra/lambdas/` (also fixes P-01).
5. WHEN `cdk synth` is run THEN it SHALL succeed with zero asset resolution errors.

**Independent Test**: Run `node scripts/dev/package-lambdas.mjs` and confirm all 3 RAG ZIPs are produced
in `.lambdas-dist/` without errors. Then run `cdk synth` and confirm no "path does not exist" errors.

---

### P1: Fix embedding model env var mismatch and switch to Application Inference Profile ⭐ MVP

**User Story**: As a platform engineer, I want the pipeline to use the designated Application Inference
Profile ARN for Titan v2 embeddings, so that routing, cost tracking, and quota controls are correctly
applied through the inference profile.

**Why P1**: The current CDK-to-lambda env var mismatch (P-02, P-03) means the model is not configurable
via CDK at all; the lambda silently falls back to the hardcoded default. This must be fixed atomically
with the model ARN change.

**Application Inference Profile ARN (production):**
```
arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk
```

**Acceptance Criteria:**

1. WHEN `infra/cdk/lib/rag-lambdas-construct.ts` is updated THEN the `embedAndStore` Lambda SHALL
   receive `BEDROCK_MODEL_ID` (not `EMBEDDING_MODEL_ID`) in its environment.
2. WHEN `infra/cdk/lib/aira-platform-stack.ts` is updated THEN `embeddingModelId` SHALL default to
   the Application Inference Profile ARN above.
3. WHEN `scripts/dev/provision-aws.mjs` is updated THEN `BEDROCK_MODEL_ID` SHALL default to the same
   ARN for the local ministack environment.
4. WHEN the embed-and-store lambda is invoked THEN it SHALL call
   `bedrock_runtime.invoke_model(modelId=<ARN>, ...)` and the Bedrock API SHALL accept the ARN as a
   valid model identifier (Application Inference Profiles are accepted in the `modelId` field).
5. WHEN `embed_and_store/handler.py` default fallback is updated THEN `BEDROCK_MODEL_ID` SHALL default
   to the ARN instead of `amazon.titan-embed-text-v2:0`.

**Independent Test**: Inspect `.lambdas-dist/rag-embed-and-store.zip` — extract and grep handler.py for
the ARN. Inspect CDK synth output — `Environment` block of `EmbedAndStore` function SHALL contain
`BEDROCK_MODEL_ID` with the ARN value.

---

### P1: Tests pass with new layout ⭐ MVP

**User Story**: As a developer, I want the existing Python test suite to continue passing after the
lambda files are moved, so that we have confidence nothing regressed.

**Why P1**: Tests are the only automated safety net for the Python lambda code.

**Test files to update (paths are relative to `apps/rag-pipeline-aws/tests/`):**

| Test file | Imports that change |
|---|---|
| `test_extract_text.py` | `sys.path` insert to resolve `extract_text/handler.py` from new location |
| `test_chunk_text.py` | `sys.path` insert to resolve `chunk_text/handler.py` from new location |
| `test_embed_and_store.py` | `sys.path` insert to resolve `embed_and_store/handler.py` + `shared/db.py` from new location |

**Acceptance Criteria:**

1. WHEN `pytest apps/rag-pipeline-aws/tests/` is run from the repo root THEN all tests SHALL pass
   after updating path references.
2. WHEN `test_embed_and_store.py` mocks `shared.db.get_connection` THEN the mock target path SHALL
   match the module path resolved from the new location.
3. WHEN any test imports a handler module THEN the import SHALL succeed without `ModuleNotFoundError`.

**Independent Test**: `cd apps/rag-pipeline-aws && python -m pytest tests/ -v` — all tests green.

---

### P2: Documentation updated to reflect new layout

**User Story**: As a developer on-boarding to the RAG pipeline, I want all documentation to describe
the current file layout, so that I'm not misled by stale paths.

**Why P2**: Stale docs cause wasted debugging time. Doesn't block the pipeline but must be done before
closing the feature.

**Files to update:**

| File | What to change |
|---|---|
| `apps/rag-pipeline-aws/CLAUDE.md` | Replace S3 Vectors architecture with pgvector reality; update lambda paths |
| `apps/rag-pipeline-aws/README.md` | Update `apps/rag-pipeline-aws/lambdas/` references to `infra/lambdas/rag-pipeline-0N-*` |
| `scripts/dev/package-lambdas.mjs` | Update top-of-file comment (lines 6–7) that describes Python lambda location |
| `.specs/codebase/STRUCTURE.md` | Update `apps/rag-pipeline-aws/` section to reflect new lambda locations |
| `.specs/codebase/STACK.md` | Update lambda source path for `rag-pipeline-aws` row |
| `docs/flows/upload_and_indexing_documents.md` | Update all `apps/rag-pipeline-aws/lambdas/*/handler.py` references |

**Acceptance Criteria:**

1. WHEN any of the listed files is opened THEN it SHALL reference `infra/lambdas/rag-pipeline-0N-*`
   for lambda source paths, not `apps/rag-pipeline-aws/lambdas/`.
2. WHEN `apps/rag-pipeline-aws/CLAUDE.md` is read THEN it SHALL describe the current pgvector
   architecture (not S3 Vectors) and the correct model ARN.

---

## Edge Cases

- WHEN `embed_and_store/handler.py` runs and `BEDROCK_MODEL_ID` contains the full ARN THEN `invoke_model` SHALL accept it (Application Inference Profiles are supported as `modelId` values in the Bedrock Runtime API — same parameter, different value format).
- WHEN the local ministack does not support the inference profile ARN (LocalStack Bedrock mock may not resolve it) THEN the lambda SHOULD log a clear error; local dev can override `BEDROCK_MODEL_ID` to `amazon.titan-embed-text-v2:0` via env for testing without the profile.
- WHEN `cdk synth` runs the CDK construct THEN `lambda.Code.fromAsset()` verifies the directory exists at synth time — if any path is wrong, synth fails loudly (desired behaviour, replaces silent P-01 bug).
- WHEN `extract_text` or `chunk_text` lambdas are packaged THEN they SHALL NOT include `rag-pipeline-shared/` (only `embed_and_store` needs it — the other two have no `shared` imports).

---

## Files Touched Summary

| File | Change type | Reason |
|---|---|---|
| `apps/rag-pipeline-aws/lambdas/extract_text/` | **Move** → `infra/lambdas/rag-pipeline-01-extract-text/` | BLM-01 |
| `apps/rag-pipeline-aws/lambdas/chunk_text/` | **Move** → `infra/lambdas/rag-pipeline-02-chunk-text/` | BLM-02 |
| `apps/rag-pipeline-aws/lambdas/embed_and_store/` | **Move** → `infra/lambdas/rag-pipeline-03-embed-and-store/` | BLM-03 |
| `apps/rag-pipeline-aws/shared/` | **Move** → `infra/lambdas/rag-pipeline-shared/` | BLM-04 |
| `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py` | **Edit** — fix `sys.path` + update `BEDROCK_MODEL_ID` default to ARN | BLM-05 |
| `scripts/dev/package-lambdas.mjs` | **Edit** — update `ragRoot`, `sharedDir` paths; remove `shared` extra from lambdas 01/02 | BLM-06 |
| `infra/cdk/lib/rag-lambdas-construct.ts` | **Edit** — fix `lambdasRoot` path; fix env var name `EMBEDDING_MODEL_ID` → `BEDROCK_MODEL_ID` | BLM-07 (fixes P-01, P-02) |
| `infra/cdk/lib/aira-platform-stack.ts` | **Edit** — update `embeddingModelId` default to ARN | BLM-08 (fixes P-03) |
| `scripts/dev/provision-aws.mjs` | **Edit** — update `BEDROCK_MODEL_ID` default to ARN | BLM-09 |
| `apps/rag-pipeline-aws/tests/test_*.py` | **Edit** — update `sys.path` inserts to new file locations | BLM-10 |
| `apps/rag-pipeline-aws/CLAUDE.md` | **Edit** — replace stale S3 Vectors content | BLM-11 (fixes P-04) |
| `apps/rag-pipeline-aws/README.md` | **Edit** — update lambda paths | BLM-12 |
| `scripts/dev/package-lambdas.mjs` | **Edit** — update top-of-file comment | BLM-13 |
| `.specs/codebase/STRUCTURE.md` | **Edit** — update RAG lambda section | BLM-14 |
| `.specs/codebase/STACK.md` | **Edit** — update lambda source path | BLM-15 |
| `docs/flows/upload_and_indexing_documents.md` | **Edit** — update handler path references | BLM-16 |

---

## Requirement Traceability

| Requirement ID | Story | Description | Status |
|---|---|---|---|
| BLM-01 | P1: Move | Move `extract_text/` → `rag-pipeline-01-extract-text/` | Pending |
| BLM-02 | P1: Move | Move `chunk_text/` → `rag-pipeline-02-chunk-text/` | Pending |
| BLM-03 | P1: Move | Move `embed_and_store/` → `rag-pipeline-03-embed-and-store/` | Pending |
| BLM-04 | P1: Move | Move `shared/` → `rag-pipeline-shared/` | Pending |
| BLM-05 | P1: Move | Fix `sys.path` in `embed_and_store/handler.py` after move | Pending |
| BLM-06 | P1: Move | Update `package-lambdas.mjs` paths and extras | Pending |
| BLM-07 | P1: Move + P1: Model | Fix CDK `lambdasRoot` path + env var name mismatch | Pending |
| BLM-08 | P1: Model | Update CDK default `embeddingModelId` to inference profile ARN | Pending |
| BLM-09 | P1: Model | Update `provision-aws.mjs` `BEDROCK_MODEL_ID` default to ARN | Pending |
| BLM-10 | P1: Tests | Update test `sys.path` inserts to resolve handlers from new locations | Pending |
| BLM-11 | P2: Docs | Rewrite `CLAUDE.md` to reflect current architecture | Pending |
| BLM-12 | P2: Docs | Update `README.md` lambda path references | Pending |
| BLM-13 | P2: Docs | Update `package-lambdas.mjs` top-of-file comment | Pending |
| BLM-14 | P2: Docs | Update `.specs/codebase/STRUCTURE.md` | Pending |
| BLM-15 | P2: Docs | Update `.specs/codebase/STACK.md` | Pending |
| BLM-16 | P2: Docs | Update `docs/flows/upload_and_indexing_documents.md` | Pending |

**Coverage:** 16 total, 0 mapped to tasks, 16 unmapped ⚠️ _(tasks.md pending)_

---

## Success Criteria

- [ ] `node scripts/dev/package-lambdas.mjs` completes successfully, producing 3 RAG ZIPs from `infra/lambdas/`
- [ ] `cdk synth` completes without asset resolution errors
- [ ] CDK synth output shows `BEDROCK_MODEL_ID` = Application Inference Profile ARN in `EmbedAndStore` Lambda environment
- [ ] `pytest apps/rag-pipeline-aws/tests/ -v` — all tests green (no `ModuleNotFoundError`, no mock path mismatches)
- [ ] `grep -r "apps/rag-pipeline-aws/lambdas" infra/ scripts/` returns zero results
- [ ] `apps/rag-pipeline-aws/CLAUDE.md` describes pgvector architecture (not S3 Vectors)
