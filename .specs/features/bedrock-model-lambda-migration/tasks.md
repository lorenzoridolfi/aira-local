# Bedrock Model Lambda Migration — Tasks

**Feature:** `.specs/features/bedrock-model-lambda-migration/spec.md`
**Scope:** Large — multi-file restructure + config change + test/doc updates
**Status legend:** ⬜ Pending · 🔄 In Progress · ✅ Done · ❌ Blocked

**Completed:** 2026-06-05 — all 8 tasks ✅

---

## Execution Order

```
T1 → T2 → T3 (P1 file moves, sequential — each depends on previous being safe)
           ↓
          T4 (CDK + packaging script update — depends on T1-T3 complete)
           ↓
          T5 (model env var fix — depends on T4)
           ↓
          T6 (tests — depends on T1-T3)
           ↓
          T7 (docs — can run after T4)
```

Parallel opportunities: **T6 and T7 can run in parallel after T4 is done.**

---

## Tasks

---

### T1 — Move `extract_text` lambda ✅

**Reqs:** BLM-01
**What:** Copy `apps/rag-pipeline-aws/lambdas/extract_text/` to `infra/lambdas/rag-pipeline-01-extract-text/`. Do not delete source yet (delete after T6 tests pass).
**Where:**
- Source: `apps/rag-pipeline-aws/lambdas/extract_text/handler.py` + `requirements.txt`
- Dest: `infra/lambdas/rag-pipeline-01-extract-text/handler.py` + `requirements.txt`

**Depends on:** nothing

**Done when:**
- `infra/lambdas/rag-pipeline-01-extract-text/handler.py` exists and is byte-identical to source
- `infra/lambdas/rag-pipeline-01-extract-text/requirements.txt` exists and is byte-identical to source
- Handler imports no `shared.*` module (confirmed: `extract_text` has no shared dependency)

**Tests:** none required for this task alone — verified by T6
**Gate:** `Test-Path infra/lambdas/rag-pipeline-01-extract-text/handler.py` → True

---

### T2 — Move `chunk_text` lambda ✅

**Reqs:** BLM-02
**What:** Copy `apps/rag-pipeline-aws/lambdas/chunk_text/` to `infra/lambdas/rag-pipeline-02-chunk-text/`. Do not delete source yet.
**Where:**
- Source: `apps/rag-pipeline-aws/lambdas/chunk_text/handler.py` + `requirements.txt`
- Dest: `infra/lambdas/rag-pipeline-02-chunk-text/handler.py` + `requirements.txt`

**Depends on:** nothing (independent of T1)

**Done when:**
- `infra/lambdas/rag-pipeline-02-chunk-text/handler.py` exists and is byte-identical to source
- `infra/lambdas/rag-pipeline-02-chunk-text/requirements.txt` exists and is byte-identical to source
- Handler imports no `shared.*` module (confirmed: `chunk_text` has no shared dependency)

**Tests:** none required for this task alone — verified by T6
**Gate:** `Test-Path infra/lambdas/rag-pipeline-02-chunk-text/handler.py` → True

---

### T3 — Move `embed_and_store` lambda + `shared/` ✅

**Reqs:** BLM-03, BLM-04, BLM-05
**What:**
1. Copy `apps/rag-pipeline-aws/shared/` → `infra/lambdas/rag-pipeline-shared/`
2. Copy `apps/rag-pipeline-aws/lambdas/embed_and_store/` → `infra/lambdas/rag-pipeline-03-embed-and-store/`
3. Fix `sys.path.insert` in the moved `handler.py` so `from shared.db import get_connection` resolves

**Current `sys.path` in `embed_and_store/handler.py:9`:**
```python
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
# Resolves to: apps/rag-pipeline-aws/  (then imports shared.db from there)
```

**New `sys.path` after move (handler at `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py`):**
```python
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
# Resolves to: infra/lambdas/  (then imports shared.db from rag-pipeline-shared/)
```

Wait — the `shared` module is at `infra/lambdas/rag-pipeline-shared/`. The import is
`from shared.db import get_connection`. For this to work, `infra/lambdas/` must be on the path AND
there must be a directory named `shared` inside it... but the directory is named `rag-pipeline-shared`.

**Resolution:** rename the import or use a `shared/` symlink. The cleanest approach:
- In `packagePythonLambda`, the `extras` array copies `rag-pipeline-shared/` into the ZIP as `shared/`
  (already how it worked before). At **runtime in Lambda**, `shared/` is at root of the deployment ZIP.
- For **local dev/test** (running pytest directly), tests already mock `get_connection` — no real path
  resolution needed.
- The `sys.path.insert` in handler.py is only exercised locally; in Lambda the ZIP layout puts `shared/`
  at the same level as `handler.py`.

**Decision for `sys.path`:** Keep the `sys.path.insert` pointing to `..` from the handler file (for
potential local invocation) but also add `shared/` as a directory directly inside
`rag-pipeline-03-embed-and-store/` via a packaging extra. The `sys.path` line becomes:
```python
sys.path.insert(0, os.path.dirname(__file__))  # for local execution, shared/ sibling dir
```
Actually the simplest and most robust approach is: **remove the sys.path hack from the handler** and
rely solely on the packaging script's `extras` mechanism, which already places `shared/` at the ZIP root
alongside `handler.py`. The tests mock `get_connection` so they bypass this path entirely.

**Concrete change to `handler.py` lines 9-10:**
```python
# REMOVE these two lines:
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
from shared.db import get_connection  # noqa: E402

# REPLACE with (simple top-level import — works in packaged Lambda where shared/ is at zip root):
from shared.db import get_connection
```

**Depends on:** nothing (independent of T1/T2)

**Done when:**
- `infra/lambdas/rag-pipeline-shared/__init__.py` and `db.py` exist
- `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py` and `requirements.txt` exist
- `handler.py` contains `from shared.db import get_connection` at top level (no sys.path hack)
- `handler.py` `BEDROCK_MODEL_ID` default is still `amazon.titan-embed-text-v2:0` (ARN change is T5)

**Tests:** verified by T6
**Gate:** `Test-Path infra/lambdas/rag-pipeline-shared/db.py` → True

---

### T4 — Update `package-lambdas.mjs` and CDK `rag-lambdas-construct.ts` ✅

**Reqs:** BLM-06, BLM-07 (partial — path fix only; env var name fix is T5)
**What:**

**A. `scripts/dev/package-lambdas.mjs`** (lines 136–155 + comment lines 6-7):

Replace:
```js
const ragRoot = join(ROOT, 'apps', 'rag-pipeline-aws', 'lambdas');
const sharedDir = join(ROOT, 'apps', 'rag-pipeline-aws', 'shared');

results['rag-extract-text'] = await packagePythonLambda(
  'rag-extract-text', join(ragRoot, 'extract_text'),
  [{ name: 'shared', path: sharedDir }]
);
results['rag-chunk-text'] = await packagePythonLambda(
  'rag-chunk-text', join(ragRoot, 'chunk_text'),
  [{ name: 'shared', path: sharedDir }]
);
results['rag-embed-and-store'] = await packagePythonLambda(
  'rag-embed-and-store', join(ragRoot, 'embed_and_store'),
  [{ name: 'shared', path: sharedDir }]
);
```

With:
```js
const ragLambdasRoot = join(ROOT, 'infra', 'lambdas');
const ragSharedDir = join(ragLambdasRoot, 'rag-pipeline-shared');

results['rag-extract-text'] = await packagePythonLambda(
  'rag-extract-text',
  join(ragLambdasRoot, 'rag-pipeline-01-extract-text')
  // no shared needed
);
results['rag-chunk-text'] = await packagePythonLambda(
  'rag-chunk-text',
  join(ragLambdasRoot, 'rag-pipeline-02-chunk-text')
  // no shared needed
);
results['rag-embed-and-store'] = await packagePythonLambda(
  'rag-embed-and-store',
  join(ragLambdasRoot, 'rag-pipeline-03-embed-and-store'),
  [{ name: 'shared', path: ragSharedDir }]  // shared only for embed-and-store
);
```

Also update the top-of-file comment (line 6):
```js
// - Python lambdas (infra/lambdas/rag-pipeline-0N-*/): zip com `pip install -t`
//   das dependências + código + rag-pipeline-shared/ (somente embed-and-store).
```

**B. `infra/cdk/lib/rag-lambdas-construct.ts`** (line 22 — fixes P-01):

Replace:
```typescript
const lambdasRoot = path.join(__dirname, '..', '..', '..', 'apps', 'rag_pipeline_aws', 'lambdas');
```

With:
```typescript
const lambdasRoot = path.join(__dirname, '..', '..', '..', 'infra', 'lambdas');
```

Then update each `lambda.Code.fromAsset()` call (lines 29, 40, 51):
```typescript
// extractText (line 29):
code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-01-extract-text')),

// chunkText (line 40):
code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-02-chunk-text')),

// embedAndStore (line 51):
code: lambda.Code.fromAsset(path.join(lambdasRoot, 'rag-pipeline-03-embed-and-store')),
```

**Note:** The CDK construct does NOT bundle the Python dependencies — it uses `Code.fromAsset` pointing
to the raw source directory (the ZIP is built by `package-lambdas.mjs` for Ministack). For CDK this is
intentional — the Lambda code is the source directory. After the move, the CDK will correctly reference
the new directories.

**Depends on:** T1, T2, T3 (directories must exist before CDK references them)

**Done when:**
- `node scripts/dev/package-lambdas.mjs` completes with no errors
- `.lambdas-dist/rag-extract-text.zip`, `rag-chunk-text.zip`, `rag-embed-and-store.zip` all exist
- CDK path in `rag-lambdas-construct.ts:22` no longer references `rag_pipeline_aws`

**Gate:** `node scripts/dev/package-lambdas.mjs` exits 0; confirm 3 ZIPs exist in `.lambdas-dist/`

---

### T5 — Switch embedding model to Application Inference Profile ARN ✅

**Reqs:** BLM-07 (env var name), BLM-08, BLM-09

**Inference Profile ARN:**
```
arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk
```

**A. `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py` (line 12):**
```python
# Before:
BEDROCK_MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "amazon.titan-embed-text-v2:0")

# After:
BEDROCK_MODEL_ID = os.environ.get(
    "BEDROCK_MODEL_ID",
    "arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk",
)
```

**B. `infra/cdk/lib/rag-lambdas-construct.ts` (line 57 — fixes P-02):**
```typescript
// Before:
EMBEDDING_MODEL_ID: props.embeddingModelId,

// After:
BEDROCK_MODEL_ID: props.embeddingModelId,
```

**C. `infra/cdk/lib/aira-platform-stack.ts` — update default (fixes P-03):**

Find the line that sets `embeddingModelId` default (`cohere.embed-multilingual-v3`) and replace with:
```typescript
embeddingModelId: props.embeddingModelId ?? 'arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk',
```

**D. `scripts/dev/provision-aws.mjs` — update default:**

Find the line:
```js
BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? 'amazon.titan-embed-text-v2:0',
```
Replace with:
```js
BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID ?? 'arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/x3yz1z2sgvkk',
```

**Depends on:** T3 (handler.py must be in new location), T4 (CDK must reference correct paths)

**Done when:**
- `handler.py` default `BEDROCK_MODEL_ID` is the ARN
- CDK construct injects `BEDROCK_MODEL_ID` (not `EMBEDDING_MODEL_ID`)
- CDK stack defaults to ARN (not Cohere model)
- `provision-aws.mjs` defaults to ARN
- `cdk synth` output confirms `BEDROCK_MODEL_ID` = ARN in `EmbedAndStore` Lambda environment block

**Gate:** `grep -r "EMBEDDING_MODEL_ID" infra/cdk/` returns 0 results; `grep -r "cohere" infra/cdk/` returns 0 results (embedding-related usage)

---

### T6 — Update and run Python tests ✅

**Reqs:** BLM-10

**What:** The test files at `apps/rag-pipeline-aws/tests/` import handlers via `sys.path` manipulation.
After the move, the paths must be updated. Additionally, since we removed the `sys.path.insert` from
`embed_and_store/handler.py`, the test mock target for `get_connection` may change.

**File-by-file changes:**

**`tests/test_extract_text.py`** — find the `sys.path.insert` that adds `lambdas/extract_text/` and
update to `infra/lambdas/rag-pipeline-01-extract-text/`. Use `ROOT` relative paths.

**`tests/test_chunk_text.py`** — same pattern, update to `infra/lambdas/rag-pipeline-02-chunk-text/`.

**`tests/test_embed_and_store.py`** — update to `infra/lambdas/rag-pipeline-03-embed-and-store/`.
Since the handler no longer does `sys.path.insert` and relies on packaging, the test needs to manually
add `infra/lambdas/` (for `shared/`) and `infra/lambdas/rag-pipeline-03-embed-and-store/` (for handler)
to `sys.path`. The mock target `shared.db.get_connection` stays the same module path.

**Exact approach for test imports (template):**
```python
import sys, os
REPO_ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..')  # up to repo root
sys.path.insert(0, os.path.join(REPO_ROOT, 'infra', 'lambdas'))                            # for shared/
sys.path.insert(0, os.path.join(REPO_ROOT, 'infra', 'lambdas', 'rag-pipeline-03-embed-and-store'))  # for handler
import handler  # or from handler import lambda_handler
```

**Depends on:** T1, T2, T3

**Done when:**
- `pytest apps/rag-pipeline-aws/tests/ -v` exits 0 from repo root
- All 3 test files import handlers from new `infra/lambdas/` paths
- No `ModuleNotFoundError` for `shared.db`
- No `ModuleNotFoundError` for handler modules

**Gate:** `python -m pytest apps/rag-pipeline-aws/tests/ -v` — all tests pass

---

### T7 — Update documentation ✅

**Reqs:** BLM-11, BLM-12, BLM-13, BLM-14, BLM-15, BLM-16

**What:** Update all documentation files. Can run in parallel with T6.

**Files and changes:**

| File | Change |
|---|---|
| `apps/rag-pipeline-aws/CLAUDE.md` | Rewrite entirely — replace S3 Vectors architecture with current pgvector pipeline; update lambda paths to `infra/lambdas/rag-pipeline-0N-*`; remove SAM build instructions (not used); describe pgvector schema briefly |
| `apps/rag-pipeline-aws/README.md` | Find all occurrences of `apps/rag-pipeline-aws/lambdas/` and replace with `infra/lambdas/rag-pipeline-0N-*` equivalents |
| `scripts/dev/package-lambdas.mjs` lines 6-7 | Update comment (done in T4 already) |
| `.specs/codebase/STRUCTURE.md` | Update `apps/rag-pipeline-aws/` section: note lambdas have moved to `infra/lambdas/`; keep `tests/`, `docs/`, `shared/` (original source) as historical |
| `.specs/codebase/STACK.md` | Row for `rag-pipeline-aws`: update source path column |
| `docs/flows/upload_and_indexing_documents.md` | Update `apps/rag-pipeline-aws/lambdas/*/handler.py` references to new paths |

**Depends on:** T4 (to confirm new paths are correct)

**Done when:**
- `grep -r "apps/rag-pipeline-aws/lambdas" docs/ .specs/ apps/rag-pipeline-aws/README.md apps/rag-pipeline-aws/CLAUDE.md` returns 0 results
- `apps/rag-pipeline-aws/CLAUDE.md` describes pgvector, not S3 Vectors

**Gate:** `grep -rn "apps/rag-pipeline-aws/lambdas" docs/ .specs/ apps/rag-pipeline-aws/` → no results

---

### T8 — Delete original source directories ✅

**Reqs:** Cleanup after all tasks pass
**What:** Remove the original lambda directories from `apps/rag-pipeline-aws/`:
- `apps/rag-pipeline-aws/lambdas/extract_text/`
- `apps/rag-pipeline-aws/lambdas/chunk_text/`
- `apps/rag-pipeline-aws/lambdas/embed_and_store/`
- `apps/rag-pipeline-aws/shared/`
- `apps/rag-pipeline-aws/lambdas/` (now empty)

**Keep** (not deleted by this feature):
- `apps/rag-pipeline-aws/tests/` (tests reference new paths in infra/)
- `apps/rag-pipeline-aws/handler.py` (old S3 Vectors standalone — can be cleaned in a separate pass)
- `apps/rag-pipeline-aws/template.yaml` (SAM stub — unused but not harmful)
- `apps/rag-pipeline-aws/docs/`
- `apps/rag-pipeline-aws/CLAUDE.md`, `README.md` (updated in T7)

**Depends on:** T4 ✅, T6 ✅, T7 ✅ (all must pass before deleting originals)

**Done when:**
- `apps/rag-pipeline-aws/lambdas/` directory does not exist
- `apps/rag-pipeline-aws/shared/` directory does not exist
- `node scripts/dev/package-lambdas.mjs` still succeeds after deletion
- `pytest apps/rag-pipeline-aws/tests/ -v` still passes after deletion

**Gate:** `Test-Path apps/rag-pipeline-aws/lambdas` → False; packaging and tests still green

---

## Traceability Update

| Req ID | Task | Status |
|---|---|---|
| BLM-01 | T1 | ✅ Verified |
| BLM-02 | T2 | ✅ Verified |
| BLM-03 | T3 | ✅ Verified |
| BLM-04 | T3 | ✅ Verified (renamed to `shared/`) |
| BLM-05 | T3 | ✅ Verified |
| BLM-06 | T4 | ✅ Verified |
| BLM-07 (path + env var) | T4 + T5 | ✅ Verified |
| BLM-08 | T5 | ✅ Verified |
| BLM-09 | T5 | ✅ Verified |
| BLM-10 | T6 | ✅ 11/11 tests pass |
| BLM-11 | T7 | ✅ Verified |
| BLM-12 | T7 | ✅ Verified |
| BLM-13 | T4 | ✅ Verified |
| BLM-14 | T7 | ✅ Verified |
| BLM-15 | T7 | ✅ Verified |
| BLM-16 | T7 | ✅ Verified |
