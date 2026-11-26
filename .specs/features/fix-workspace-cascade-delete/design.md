# Fix Workspace Cascade Delete — Design

**Spec**: `.specs/features/fix-workspace-cascade-delete/spec.md`
**Status**: Draft

---

## Architecture Overview

O `DeleteWorkspaceUseCase` será expandido para orquestrar a limpeza completa antes de deletar o workspace. A abordagem é **application-level cleanup** (não depende apenas de CASCADE no banco).

```mermaid
sequenceDiagram
    participant C as Controller
    participant UC as DeleteWorkspaceUseCase
    participant DR as DocumentRepository
    participant VP as VectorsPort
    participant SP as StoragePort
    participant P as PrismaClient
    participant DB as PostgreSQL

    C->>UC: execute({ workspaceId, tenantId })
    UC->>DR: findByIdAndTenant(workspaceId) → verify exists
    UC->>DR: findAllByWorkspace(workspaceId, tenantId) → docs[]
    UC->>VP: deleteByWorkspace(tenantId, workspaceId)
    loop each doc with s3Key
        UC->>SP: deleteObject({ bucket, key }) [best-effort]
    end
    UC->>P: chatSession.deleteMany({ workspaceId, tenantId })
    Note right of P: messages cascade via DB FK
    UC->>P: upload.deleteMany({ workspaceId, tenantId })
    Note right of P: upload_parts cascade via DB FK
    UC->>P: workspace.deleteMany({ id, tenantId })
    Note right of P: documents cascade via DB FK
```

**Ordem de execução importa:**
1. Fetch documents (antes de deletar workspace, senão perde referência S3)
2. Delete vectors (single query, sem dependência de documents table)
3. Delete S3 objects (precisa dos dados do step 1)
4. Delete chat sessions (libera FK constraint)
5. Delete uploads (upload_parts cascadeiam via FK no banco)
6. Delete workspace (documents cascade via DB)

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|-----------|----------|------------|
| `VectorsPort` + `PgVectorRepository` | `src/application/ports/vectors.port.ts` + `src/infrastructure/vectors/pgvector.repository.ts` | Extend interface com `deleteByWorkspace` |
| `StoragePort` | `src/application/upload/ports/storage.port.ts` | Reusar `deleteObject` em loop |
| `DocumentRepository` | `src/domain/document/document.repository.ts` | Extend com `findAllByWorkspace` |
| `DeleteDocumentUseCase` pattern | `src/application/document/delete-document.usecase.ts` | Referência de ordem (vectors → S3 → DB) |
| `PrismaClient` | Via `PersistenceModule` | Direct `deleteMany` para chat sessions |

### Integration Points

| System | Integration Method |
|--------|-------------------|
| vector_store (pgvector) | Nova query `DELETE ... WHERE workspace_id = $1 AND tenant_id = $2` |
| S3 | Loop de `deleteObject` existente (best-effort) |
| chat_sessions / chat_messages | Prisma `deleteMany` (messages cascade via `onDelete: Cascade` existente) |
| WorkspacesModule DI | Já importa `StorageModule`, `VectorsModule`, `PersistenceModule` — sem mudança |

---

## Components

### DeleteWorkspaceUseCase (enhanced)

- **Purpose**: Orquestra exclusão completa do workspace e todos os recursos associados
- **Location**: `apps/api-app/src/application/workspace/delete-workspace.usecase.ts`
- **Interfaces**:
  - `execute(input: DeleteWorkspaceInput): Promise<void>` — mesma interface pública, comportamento expandido
- **Dependencies**: `WorkspaceRepository`, `DocumentRepository`, `VectorsPort`, `StoragePort`, `PrismaClient`
- **Reuses**: Pattern de cleanup sequencial do `DeleteDocumentUseCase`

### VectorsPort.deleteByWorkspace (new method)

- **Purpose**: Deleta todos os embeddings de um workspace em single query
- **Location**: `apps/api-app/src/application/ports/vectors.port.ts`
- **Interface**:
  - `deleteByWorkspace(tenantId: string, workspaceId: string): Promise<number>`
- **Implementation**: `PgVectorRepository` — mesma pattern de `deleteByAsset` (transaction + RLS)
- **SQL**: `DELETE FROM vector_store WHERE tenant_id = $1 AND workspace_id = $2`

### DocumentRepository.findAllByWorkspace (new method)

- **Purpose**: Retorna todos documentos de um workspace (projeção leve: id, s3Bucket, s3Key)
- **Location**: `apps/api-app/src/domain/document/document.repository.ts`
- **Interface**:
  - `findAllByWorkspace(workspaceId: string, tenantId: string): Promise<DocumentStorageInfo[]>`
- **Dependencies**: PrismaClient
- **Reuses**: Pattern da `PrismaDocumentRepository`

---

## Data Models

### DocumentStorageInfo (new lightweight type)

```typescript
interface DocumentStorageInfo {
  id: string;
  s3Bucket: string;
  s3Key: string | null;
}
```

Projeção mínima — não carrega metadados desnecessários para a operação de limpeza.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
|----------------|----------|-------------|
| Workspace não encontrado | Throw `WorkspaceNotFoundError` (404) | Mensagem "workspace não encontrado" |
| Falha ao deletar vectors | Throw (aborta operação) | Erro 500 — nenhum dado perdido |
| Falha ao deletar 1 objeto S3 | Log warning, continue loop | Nenhum — objeto fica órfão (aceitável) |
| Falha ao deletar chat sessions | Throw (aborta operação) | Erro 500 — vectors/S3 possivelmente já limpos |
| Falha ao deletar workspace (DB) | Throw | Erro 500 — estado parcialmente limpo |

**Trade-off**: Sem rollback de S3/vectors em caso de falha posterior. Aceita-se inconsistência temporária (objetos S3 sem referência) porque: (a) não gera custo significativo em volume normal, (b) implementar saga/compensação é complexidade desproporcional, (c) pode ser limpo via job batch futuro se necessário.

---

## Tech Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Chat sessions: app-level delete vs migration CASCADE | App-level `deleteMany` | Sem risco de migration, explícito e testável, não muda comportamento de outros fluxos |
| Vectors: iterate por doc vs query por workspace | Single query por workspace | `vector_store` tem coluna `workspace_id` — 1 query vs N queries |
| S3: batch API vs loop unitário | Loop com `deleteObject` | `StoragePort` só tem `deleteObject`; adicionar `deleteObjects` é scope creep |
| Novo index em vector_store? | Não (por enquanto) | Volume esperado é baixo; index `(tenant_id)` já ajuda; adicionar se perf degradar |
| Onde colocar `DocumentStorageInfo`? | Na interface `DocumentRepository` | Mantém coesão — tipo auxiliar do domínio document |
| PrismaClient direto no use case? | Sim, inject `PrismaService` | Pattern já usado em `ChatService`; criar um `ChatSessionRepository` inteiro seria over-engineering |

---

## Files Affected (summary)

| File | Change |
|------|--------|
| `src/application/workspace/delete-workspace.usecase.ts` | Expand: add DI deps + cleanup logic |
| `src/application/ports/vectors.port.ts` | Add `deleteByWorkspace` method |
| `src/infrastructure/vectors/pgvector.repository.ts` | Implement `deleteByWorkspace` |
| `src/domain/document/document.repository.ts` | Add `findAllByWorkspace` + `DocumentStorageInfo` type |
| `src/infrastructure/persistence/prisma-document.repository.ts` | Implement `findAllByWorkspace` |
| Test files | Unit test para o use case expandido |
