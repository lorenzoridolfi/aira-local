# Fix Workspace Cascade Delete — Tasks

**Design**: `.specs/features/fix-workspace-cascade-delete/design.md`
**Status**: Draft

---

## Execution Plan

### Phase 1: Port Extensions (Parallel OK)

Extend interfaces and implementations needed by the use case.

```
┌→ T1 [P]
┼→ T2 [P]
```

### Phase 2: Use Case Rewrite (Sequential)

Enhance the use case with the new cleanup logic.

```
T1, T2 → T3
```

### Phase 3: Integration Test (Sequential)

Verify the full flow end-to-end.

```
T3 → T4
```

---

## Task Breakdown

### T1: Add `deleteByWorkspace` to VectorsPort + PgVectorRepository [P]

**What**: Add method to delete all vector embeddings for a workspace in a single query
**Where**: `apps/api-app/src/application/ports/vectors.port.ts` + `apps/api-app/src/infrastructure/vectors/pgvector.repository.ts`
**Depends on**: None
**Reuses**: `deleteByAsset` pattern in `PgVectorRepository` (transaction + RLS set_config)
**Requirement**: WSDEL-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `VectorsPort` interface has `deleteByWorkspace(tenantId: string, workspaceId: string): Promise<number>`
- [ ] `PgVectorRepository` implements with `DELETE FROM vector_store WHERE tenant_id = $1 AND workspace_id = $2`
- [ ] RLS set_config applied before delete (same pattern as `deleteByAsset`)
- [ ] Unit test covers: returns count, uses transaction, calls ROLLBACK on error
- [ ] Gate check passes: `npx jest --testPathPattern=pgvector`

**Tests**: unit
**Gate**: quick

---

### T2: Add `findAllByWorkspace` to DocumentRepository [P]

**What**: Add unpaginated method that returns lightweight storage info (id, s3Bucket, s3Key) for all documents in a workspace
**Where**: `apps/api-app/src/domain/document/document.repository.ts` + `apps/api-app/src/infrastructure/persistence/prisma-document.repository.ts`
**Depends on**: None
**Reuses**: `findByWorkspace` pattern in `PrismaDocumentRepository`
**Requirement**: WSDEL-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `DocumentStorageInfo` type defined: `{ id: string; s3Bucket: string; s3Key: string | null }`
- [ ] `DocumentRepository` interface has `findAllByWorkspace(workspaceId: string, tenantId: string): Promise<DocumentStorageInfo[]>`
- [ ] Prisma implementation uses `findMany` with `select: { id, s3Bucket, s3Key }` (no pagination)
- [ ] Unit test covers: returns docs, handles empty workspace
- [ ] Gate check passes: `npx jest --testPathPattern=prisma-document`

**Tests**: unit
**Gate**: quick

---

### T3: Rewrite DeleteWorkspaceUseCase with full cleanup

**What**: Expand the use case to orchestrate: fetch docs → delete vectors → delete S3 (best-effort) → delete sessions → delete workspace
**Where**: `apps/api-app/src/application/workspace/delete-workspace.usecase.ts`
**Depends on**: T1, T2
**Reuses**: Cleanup order from `DeleteDocumentUseCase`, DI from `WorkspacesModule` (already imports all needed modules)
**Requirement**: WSDEL-01, WSDEL-02, WSDEL-03, WSDEL-05, WSDEL-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Constructor injects: `WorkspaceRepository`, `DocumentRepository`, `VectorsPort`, `StoragePort`, `PrismaService`
- [ ] Execute flow: verify workspace exists → findAllByWorkspace → deleteByWorkspace (vectors) → loop deleteObject S3 (try/catch per object, log error, continue) → prisma.chatSession.deleteMany({ where: { workspaceId, tenantId }}) → repo.delete(workspace)
- [ ] S3 delete skips documents with `s3Key === null`
- [ ] S3 failures are logged but don't abort the operation
- [ ] Unit test covers: happy path, workspace not found, S3 partial failure continues, empty docs/sessions
- [ ] Gate check passes: `npx jest --testPathPattern=delete-workspace`

**Tests**: unit
**Gate**: quick

---

### T4: Integration test — full cascade deletion

**What**: Integration test proving workspace + sessions + messages + S3 + vectors are all cleaned up
**Where**: `apps/api-app/test/integration/workspace/delete-workspace-cascade.spec.ts`
**Depends on**: T3
**Reuses**: Test patterns from existing integration tests (e.g., `tenant-tools-cascade.spec.ts`)
**Requirement**: WSDEL-01, WSDEL-02, WSDEL-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Test creates: workspace + 2 documents + 2 chat sessions (with messages each)
- [ ] Test mocks S3 (StoragePort) and vectors (VectorsPort)
- [ ] After delete: workspace, documents, chat_sessions, chat_messages all gone from DB
- [ ] Verifies `deleteByWorkspace` called with correct tenantId + workspaceId
- [ ] Verifies `deleteObject` called for each document's S3 info
- [ ] Verifies `chatSession.deleteMany` executed before workspace delete
- [ ] Gate check passes: `npx jest --testPathPattern=delete-workspace-cascade`

**Tests**: integration
**Gate**: full

---

## Parallel Execution Map

```
Phase 1 (Parallel):
  ├── T1 [P] (VectorsPort extension)
  └── T2 [P] (DocumentRepository extension)

Phase 2 (Sequential):
  T1, T2 complete → T3 (UseCase rewrite)

Phase 3 (Sequential):
  T3 complete → T4 (Integration test)
```

---

## Validation Tables

### Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
|------|------------------------|---------------|--------|
| T1 | None | No incoming arrows | ✅ Match |
| T2 | None | No incoming arrows | ✅ Match |
| T3 | T1, T2 | T1, T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |

### Task Granularity Check

| Task | Scope | Status |
|------|-------|--------|
| T1: VectorsPort + PgVectorRepository | 1 interface method + 1 implementation (same concern) | ✅ Granular |
| T2: DocumentRepository + Prisma impl | 1 interface method + 1 implementation (same concern) | ✅ Granular |
| T3: DeleteWorkspaceUseCase rewrite | 1 use case (orchestration logic) | ✅ Granular |
| T4: Integration test | 1 test file | ✅ Granular |

### Test Co-location Validation

| Task | Code Layer | Requires | Task Says | Status |
|------|-----------|----------|-----------|--------|
| T1 | Infrastructure (repository) | unit | unit | ✅ OK |
| T2 | Infrastructure (repository) | unit | unit | ✅ OK |
| T3 | Application (use case) | unit | unit | ✅ OK |
| T4 | Test only | integration | integration | ✅ OK |
