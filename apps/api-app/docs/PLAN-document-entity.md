# PLAN — Document Entity (Opção A: Entidade separada)

## Contexto

A tabela `Uploads` gerencia o processo técnico de upload chunkeado (partes, ETags, S3 multipart ID).
A nova tabela `Documents` representará o artefato de negócio — metadados, caminho S3, vínculo com Workspace.

**Regra fundamental:** Upload = processo técnico. Document = artefato de negócio.

---

## Arquitetura

```
┌──────────────────────────┐
│     Upload (processo)    │
│ ─────────────────────────│
│ id, tenantId, status     │     Ao COMPLETAR, cria Document
│ s3UploadId, totalParts   │─────────────────────────────────┐
│ parts[] (1:N)            │                                 │
│ completedAt              │                                 ▼
└──────────────────────────┘              ┌──────────────────────────────┐
                                          │     Document (resultado)     │
                                          │ ─────────────────────────────│
                                          │ id, tenantId, workspaceId    │
                                          │ title, fileName, mimeType    │
                                          │ fileSize, s3Bucket, s3Key    │
                                          │ s3Etag, indexingStatus       │
                                          │ metadata (JSON)              │
                                          │ deletedAt (soft delete)      │
                                          └──────────────────────────────┘
```

---

## 1. Prisma Schema — Model Document

```prisma
model Document {
  id              String    @id @default(uuid()) @db.Uuid
  tenantId        String    @map("tenant_id") @db.Uuid
  workspaceId     String    @map("workspace_id") @db.Uuid
  uploadId        String?   @unique @map("upload_id") @db.Uuid
  title           String
  fileName        String    @map("file_name")
  mimeType        String    @map("mime_type")
  fileSize        BigInt    @map("file_size")
  s3Bucket        String    @map("s3_bucket")
  s3Key           String    @map("s3_key")
  s3Etag          String?   @map("s3_etag")
  indexingStatus  String    @default("PENDING") @map("indexing_status")
  metadata        Json?
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")
  deletedAt       DateTime? @map("deleted_at")

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@index([tenantId, workspaceId])
  @@index([tenantId, indexingStatus])
  @@map("documents")
}
```

**Decisoes de design:**

- `uploadId` e `@unique` e nullable — permite vincular ao upload de origem mas nao obriga (documentos podem vir de outras fontes no futuro)
- `title` e separado de `fileName` — o usuario pode renomear o documento sem alterar o nome do arquivo no S3
- `indexingStatus` — prepara para pipeline de indexacao/RAG futura (PENDING -> PROCESSING -> INDEXED -> FAILED)
- `metadata` (Json) — extensivel sem migrations: paginas de PDF, dimensoes de imagem, idioma detectado
- `deletedAt` — soft delete para nao perder referencias em historico/auditoria
- `onDelete: Cascade` no workspace — se o workspace for deletado, os documentos vao junto

**Ajuste no model Workspace:**

```prisma
model Workspace {
  // ... campos existentes ...
  documents Document[]  // adicionar relacao
}
```

---

## 2. Domain Layer — Document Entity

### Estrutura de pastas

```
src/domain/document/
├── document.entity.ts
├── document.repository.ts
├── document-indexing-status.enum.ts
├── index.ts
└── errors/
    └── document-errors.ts
```

### Entity

```typescript
// document-indexing-status.enum.ts
export enum DocumentIndexingStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  INDEXED = 'INDEXED',
  FAILED = 'FAILED',
}
```

```typescript
// document.entity.ts
export interface DocumentProps {
  id: string;
  tenantId: string;
  workspaceId: string;
  uploadId?: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  s3Bucket: string;
  s3Key: string;
  s3Etag?: string;
  indexingStatus: DocumentIndexingStatus;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
}

export class Document {
  private constructor(private props: DocumentProps) {}

  static create(input: {
    id: string;
    tenantId: string;
    workspaceId: string;
    uploadId?: string;
    title: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    s3Bucket: string;
    s3Key: string;
    s3Etag?: string;
    metadata?: Record<string, unknown>;
  }): Document {
    return new Document({
      ...input,
      indexingStatus: DocumentIndexingStatus.PENDING,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  static reconstitute(props: DocumentProps): Document {
    return new Document(props);
  }

  get id() { return this.props.id; }
  get tenantId() { return this.props.tenantId; }
  get workspaceId() { return this.props.workspaceId; }
  get title() { return this.props.title; }
  get fileName() { return this.props.fileName; }
  get mimeType() { return this.props.mimeType; }
  get fileSize() { return this.props.fileSize; }
  get s3Bucket() { return this.props.s3Bucket; }
  get s3Key() { return this.props.s3Key; }
  get s3Etag() { return this.props.s3Etag; }
  get indexingStatus() { return this.props.indexingStatus; }
  get metadata() { return this.props.metadata; }
  get deletedAt() { return this.props.deletedAt; }

  rename(title: string): void {
    this.props.title = title;
    this.props.updatedAt = new Date();
  }

  markIndexing(): void {
    this.props.indexingStatus = DocumentIndexingStatus.PROCESSING;
    this.props.updatedAt = new Date();
  }

  markIndexed(): void {
    this.props.indexingStatus = DocumentIndexingStatus.INDEXED;
    this.props.updatedAt = new Date();
  }

  markIndexFailed(): void {
    this.props.indexingStatus = DocumentIndexingStatus.FAILED;
    this.props.updatedAt = new Date();
  }

  softDelete(): void {
    this.props.deletedAt = new Date();
    this.props.updatedAt = new Date();
  }
}
```

### Repository Interface

```typescript
export const DOCUMENT_REPOSITORY = Symbol('DOCUMENT_REPOSITORY');

export interface DocumentRepository {
  create(document: Document): Promise<void>;
  findByIdAndTenant(id: string, tenantId: string): Promise<Document | null>;
  findByWorkspace(workspaceId: string, tenantId: string): Promise<Document[]>;
  update(document: Document): Promise<void>;
}
```

### Erros tipados

```typescript
export class DocumentNotFoundError extends DomainError {
  constructor(msg: string) {
    super(msg, 'DOCUMENT_NOT_FOUND', 404);
  }
}

export class DocumentAlreadyExistsError extends DomainError {
  constructor(msg: string) {
    super(msg, 'DOCUMENT_ALREADY_EXISTS', 409);
  }
}
```

---

## 3. Application Layer — Use Cases

### Estrutura de pastas

```
src/application/document/
├── create-document.usecase.ts
├── list-documents.usecase.ts
├── get-document.usecase.ts
├── rename-document.usecase.ts
├── delete-document.usecase.ts
└── index.ts
```

### CreateDocumentUseCase (chamado internamente pelo CompleteUpload)

```typescript
export interface CreateDocumentInput {
  tenantId: string;
  workspaceId: string;
  uploadId: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  s3Bucket: string;
  s3Key: string;
  s3Etag?: string;
}

export interface CreateDocumentOutput {
  documentId: string;
}

@Injectable()
export class CreateDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository
  ) {}

  async execute(input: CreateDocumentInput): Promise<CreateDocumentOutput> {
    const document = Document.create({
      id: randomUUID(),
      ...input,
    });

    await this.repo.create(document);

    return { documentId: document.id };
  }
}
```

---

## 4. Integracao com o Upload — Ponto-chave

O `workspaceId` e informado na iniciacao do upload e armazenado no registro Upload.
Ao completar, o CompleteUploadUseCase le esse dado e cria o Document.

### Alteracao no InitiateUploadInput

```typescript
export interface InitiateUploadInput {
  tenantId: string;
  workspaceId: string;  // NOVO
  fileName: string;
  mimeType: string;
  fileSize: number;
}
```

### Alteracao no CompleteUploadUseCase

```typescript
@Injectable()
export class CompleteUploadUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly uploadRepo: UploadRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly createDocument: CreateDocumentUseCase  // NOVO
  ) {}

  async execute(input: CompleteUploadInput): Promise<CompleteUploadOutput> {
    const upload = await this.uploadRepo.findByIdAndTenant(input.uploadId, input.tenantId);
    if (!upload) throw new UploadNotFoundError('upload nao encontrado');

    upload.validateComplete(input.parts);

    const etag = await this.storage.completeMultipartUpload({
      bucket: upload.s3Bucket,
      key: upload.s3Key,
      uploadId: upload.s3UploadId,
      parts: input.parts.map((p) => ({ ETag: p.etag, PartNumber: p.partNumber })),
    });

    upload.markCompleted();
    await this.uploadRepo.update(upload);

    const { documentId } = await this.createDocument.execute({
      tenantId: upload.tenantId,
      workspaceId: upload.workspaceId,
      uploadId: upload.id,
      title: upload.fileName,
      fileName: upload.fileName,
      mimeType: upload.mimeType,
      fileSize: upload.fileSize,
      s3Bucket: upload.s3Bucket,
      s3Key: upload.s3Key,
      s3Etag: etag,
    });

    return {
      uploadId: upload.id,
      documentId,
      key: upload.s3Key,
      bucket: upload.s3Bucket,
      etag,
      size: upload.fileSize,
    };
  }
}
```

---

## 5. Alteracao no Schema do Upload

```prisma
model Upload {
  // ... campos existentes ...
  workspaceId String?   @map("workspace_id") @db.Uuid  // nullable para retrocompatibilidade
}
```

---

## 6. Presentation Layer — Documents API

### Estrutura de pastas

```
src/presentation/documents/
├── documents.controller.ts
├── documents.module.ts
└── schemas/
    └── document.schemas.ts
```

### Endpoints

| Metodo | Rota                                    | Descricao                        |
|--------|-----------------------------------------|----------------------------------|
| GET    | `/workspaces/:workspaceId/documents`    | Listar documentos de um workspace |
| GET    | `/workspaces/:workspaceId/documents/:id`| Detalhe de um documento          |
| PATCH  | `/workspaces/:workspaceId/documents/:id`| Renomear documento               |
| DELETE | `/workspaces/:workspaceId/documents/:id`| Soft delete                      |

O POST (criacao) nao e exposto diretamente — ele ocorre automaticamente ao completar o upload.
A rota de upload existente (`POST /uploads`) passa a aceitar `workspaceId` no body.

---

## 7. Migration

```sql
CREATE TABLE documents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  upload_id       UUID UNIQUE,
  title           VARCHAR NOT NULL,
  file_name       VARCHAR NOT NULL,
  mime_type        VARCHAR NOT NULL,
  file_size       BIGINT NOT NULL,
  s3_bucket       VARCHAR NOT NULL,
  s3_key          VARCHAR NOT NULL,
  s3_etag         VARCHAR,
  indexing_status  VARCHAR NOT NULL DEFAULT 'PENDING',
  metadata        JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_documents_tenant_workspace ON documents(tenant_id, workspace_id);
CREATE INDEX idx_documents_tenant_indexing ON documents(tenant_id, indexing_status);

-- RLS
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY documents_tenant_isolation ON documents
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- Adicionar workspaceId ao uploads (nullable para retrocompatibilidade)
ALTER TABLE uploads ADD COLUMN workspace_id UUID REFERENCES workspaces(id);
```

---

## 8. Impacto no codigo existente

| Modulo                  | Alteracao                                                       | Breaking? |
|-------------------------|-----------------------------------------------------------------|-----------|
| `InitiateUploadInput`   | Adicionar `workspaceId` (obrigatorio)                           | Sim (frontend) |
| `Upload.create()`       | Aceitar `workspaceId`                                           | Nao       |
| `Upload entity`         | Novo campo `workspaceId`                                        | Nao       |
| `CompleteUploadUseCase` | Injetar `CreateDocumentUseCase`, chamar apos completar          | Nao       |
| `CompleteUploadOutput`  | Adicionar `documentId`                                          | Nao (aditivo) |
| `UploadsController`     | Body do initiate aceita `workspaceId`                           | Sim (frontend) |
| Upload chunkeado        | **ZERO alteracoes** no fluxo de partes, retry, S3               | Nao       |

---

## 9. Sequencia de implementacao (PRs sugeridos)

1. **PR 1 — Domain + Migration:** Model Document no Prisma, migration, entity, repository interface, erros tipados
2. **PR 2 — Application + Infrastructure:** CreateDocumentUseCase, PrismaDocumentRepository, testes unitarios
3. **PR 3 — Integracao Upload -> Document:** Ajustar InitiateUpload/CompleteUpload para criar Document, adicionar workspaceId ao Upload
4. **PR 4 — Documents API:** Controller CRUD, ListDocuments, GetDocument, RenameDocument, DeleteDocument
