# Diagramas de Sequência — Plataforma AIRA

## Visão Geral

Este documento descreve os fluxos completos de:
1. **Upload de arquivo e indexação vetorial** — desde a requisição HTTP até a persistência dos embeddings no pgvector
2. **Pipeline RAG (Retrieval-Augmented Generation)** — desde a pergunta do usuário até a resposta streamed do LLM

---

## Participantes

| Participante | Descrição |
|---|---|
| **Client** | Frontend / aplicação que inicia o upload |
| **UploadsController** | `apps/api-app/src/presentation/uploads/uploads.controller.ts` |
| **InitiateUploadUseCase** | `apps/api-app/src/application/upload/initiate-upload.usecase.ts` |
| **UploadPartUseCase** | `apps/api-app/src/application/upload/upload-part.usecase.ts` |
| **CompleteUploadUseCase** | `apps/api-app/src/application/upload/complete-upload.usecase.ts` |
| **CreateDocumentUseCase** | `apps/api-app/src/application/document/create-document.usecase.ts` |
| **Upload (Entity)** | `apps/api-app/src/domain/upload/upload.entity.ts` |
| **Document (Entity)** | `apps/api-app/src/domain/document/document.entity.ts` |
| **S3UploadService** | `apps/api-app/src/infrastructure/storage/s3-upload.service.ts` |
| **S3StorageAdapter** | `apps/api-app/src/infrastructure/storage/s3-storage.adapter.ts` |
| **UploadRepository** | Prisma repository para modelo Upload |
| **DocumentRepository** | Prisma repository para modelo Document |
| **SqsAdapter** | `apps/api-app/src/infrastructure/queue/sqs.adapter.ts` |
| **DocumentIndexingWorker** | `apps/api-app/src/infrastructure/queue/document-indexing.worker.ts` |
| **SfnAdapter** | AWS Step Functions adapter |
| **StepFunctions** | `infra/stepfunctions/vectorize-asset.asl.json` |
| **Lambda ExtractText** | `infra/lambdas/rag-pipeline-01-extract-text/handler.py` |
| **Lambda ChunkText** | `infra/lambdas/rag-pipeline-02-chunk-text/handler.py` |
| **Lambda EmbedAndStore** | `infra/lambdas/rag-pipeline-03-embed-and-store/handler.py` |
| **ProcessDocumentPipelineUseCase** | `apps/api-app/src/application/document/process-document-pipeline.usecase.ts` |
| **TextExtractorPort** | Textract ou pdf-parse adapter |
| **TextChunker** | `apps/api-app/src/infrastructure/text/text-chunker.ts` |
| **IndexDocumentUseCase** | `apps/api-app/src/application/document/index-document.usecase.ts` |
| **EmbeddingPort** | Bedrock / OpenAI / Azure adapter |
| **PgVectorRepository** | `apps/api-app/src/infrastructure/vectors/pgvector.repository.ts` |
| **PostgreSQL + pgvector** | Banco vetorial (tabela `vector_store`) |
| **Amazon S3** | Object storage |
| **Amazon SQS** | Fila de mensagens |

---

## Diagrama de Sequência Completo

```mermaid
sequenceDiagram
    autonumber
    participant Client
    participant UploadsCtrl as UploadsController
    participant InitiateUC as InitiateUploadUseCase
    participant UploadEntity as Upload (Entity)
    participant S3Upload as S3UploadService
    participant UploadRepo as UploadRepository
    participant S3 as Amazon S3
    participant DB as PostgreSQL (Prisma)

    %% ===== FASE 1: INICIAR UPLOAD MULTIPART =====
    rect rgb(230, 245, 255)
    Note over Client,DB: FASE 1 — Iniciar Upload Multipart (POST /uploads)
    
    Client->>+UploadsCtrl: POST /uploads {fileName, contentType, fileSize, workspaceId}
    UploadsCtrl->>+InitiateUC: execute(dto)
    InitiateUC->>+UploadEntity: Upload.create({fileName, contentType, fileSize, tenantId, workspaceId})
    UploadEntity-->>-InitiateUC: upload (status: INITIATED)
    InitiateUC->>+S3Upload: createMultipartUpload(bucket, key, contentType)
    S3Upload->>+S3: CreateMultipartUploadCommand
    S3-->>-S3Upload: {uploadId}
    S3Upload-->>-InitiateUC: {uploadId, key}
    InitiateUC->>+UploadRepo: create(upload)
    UploadRepo->>+DB: INSERT INTO uploads
    DB-->>-UploadRepo: ok
    UploadRepo-->>-InitiateUC: persisted
    InitiateUC-->>-UploadsCtrl: {uploadId, s3Key, parts[]}
    UploadsCtrl-->>-Client: 201 {uploadId, presignedUrls...}
    end

    %% ===== FASE 2: UPLOAD DE PARTES =====
    rect rgb(255, 248, 230)
    Note over Client,DB: FASE 2 — Upload de Partes (PUT /uploads/:id/parts/:n) [repetido N vezes]

    participant PartUC as UploadPartUseCase

    Client->>+UploadsCtrl: PUT /uploads/:uploadId/parts/:partNumber (binary body)
    UploadsCtrl->>+PartUC: execute({uploadId, partNumber, body, contentLength})
    PartUC->>+UploadRepo: findById(uploadId)
    UploadRepo->>+DB: SELECT FROM uploads
    DB-->>-UploadRepo: upload record
    UploadRepo-->>-PartUC: upload entity
    PartUC->>+UploadEntity: validatePartUpload(partNumber, contentLength)
    Note right of UploadEntity: Verifica status, range,<br/>tamanho mínimo (5MB)
    UploadEntity-->>-PartUC: valid
    PartUC->>+S3Upload: uploadSinglePart(bucket, key, uploadId, partNumber, body)
    S3Upload->>+S3: UploadPartCommand
    S3-->>-S3Upload: {ETag}
    S3Upload-->>-PartUC: {etag}
    PartUC->>+UploadEntity: registerPart(partNumber, etag, size)
    UploadEntity-->>-PartUC: updated (status: IN_PROGRESS)
    PartUC->>+UploadRepo: addPart(part) + update(upload)
    UploadRepo->>+DB: INSERT INTO upload_parts + UPDATE uploads
    DB-->>-UploadRepo: ok
    UploadRepo-->>-PartUC: persisted
    PartUC-->>-UploadsCtrl: {etag, partNumber}
    UploadsCtrl-->>-Client: 200 {etag, partNumber}
    end

    %% ===== FASE 3: COMPLETAR UPLOAD =====
    rect rgb(230, 255, 230)
    Note over Client,DB: FASE 3 — Completar Upload (POST /uploads/:id/complete)

    participant CompleteUC as CompleteUploadUseCase
    participant CreateDocUC as CreateDocumentUseCase
    participant DocEntity as Document (Entity)
    participant DocRepo as DocumentRepository
    participant SQS as Amazon SQS
    participant SqsAdapt as SqsAdapter
    participant Signal as IndexingSignalPort

    Client->>+UploadsCtrl: POST /uploads/:uploadId/complete {parts: [{partNumber, etag}]}
    UploadsCtrl->>+CompleteUC: execute({uploadId, parts})
    CompleteUC->>+UploadRepo: findById(uploadId)
    UploadRepo-->>-CompleteUC: upload entity
    CompleteUC->>+UploadEntity: validateComplete(parts)
    Note right of UploadEntity: Verifica todas as partes<br/>presentes + etags batem
    UploadEntity-->>-CompleteUC: valid
    CompleteUC->>+S3Upload: completeMultipartUpload(bucket, key, uploadId, parts)
    S3Upload->>+S3: CompleteMultipartUploadCommand
    S3-->>-S3Upload: {location, etag}
    S3Upload-->>-CompleteUC: completed
    CompleteUC->>+UploadEntity: markCompleted()
    UploadEntity-->>-CompleteUC: status: COMPLETED
    CompleteUC->>+UploadRepo: update(upload)
    UploadRepo->>DB: UPDATE uploads SET status='COMPLETED'
    UploadRepo-->>-CompleteUC: ok

    %% Criar documento
    CompleteUC->>+CreateDocUC: execute({fileName, s3Bucket, s3Key, tenantId, workspaceId})
    CreateDocUC->>+DocEntity: Document.create({...})
    DocEntity-->>-CreateDocUC: document (status: PENDING)
    CreateDocUC->>+DocRepo: create(document)
    DocRepo->>+DB: INSERT INTO documents (status='PENDING')
    DB-->>-DocRepo: ok
    DocRepo-->>-CreateDocUC: persisted
    CreateDocUC-->>-CompleteUC: document

    %% Enviar para fila SQS
    CompleteUC->>+SqsAdapt: send(SQS_AI_QUEUE_URL, {type: "DOCUMENT_UPLOADED", documentId, tenantId, ...})
    SqsAdapt->>+SQS: SendMessageCommand
    SQS-->>-SqsAdapt: messageId
    SqsAdapt-->>-CompleteUC: sent

    %% Notificar worker
    CompleteUC->>+Signal: notifyWork()
    Signal-->>-CompleteUC: worker woken up

    CompleteUC-->>-UploadsCtrl: {documentId, status}
    UploadsCtrl-->>-Client: 201 {documentId, status: "PENDING"}
    end

    %% ===== FASE 4: PROCESSAMENTO ASSÍNCRONO (WORKER) =====
    rect rgb(255, 240, 245)
    Note over Client,DB: FASE 4 — Worker Consome Fila SQS

    participant Worker as DocumentIndexingWorker
    participant SFN as AWS Step Functions
    participant SfnAdapt as SfnAdapter

    SQS->>+Worker: ReceiveMessage (long-poll 10s, batch 5)
    Note right of Worker: Mensagem: {type: "DOCUMENT_UPLOADED",<br/>documentId, tenantId, s3Bucket, s3Key}
    
    alt STEP_FUNCTION_VECTORIZE_ARN configurado (Produção)
        Worker->>+SfnAdapt: startExecution({documentId, tenantId, s3Bucket, s3Key, workspaceId})
        SfnAdapt->>+SFN: StartExecutionCommand(stateMachineArn, input)
        SFN-->>-SfnAdapt: {executionArn}
        SfnAdapt-->>-Worker: started
    else Fallback local (dev)
        participant PipelineUC as ProcessDocumentPipelineUseCase
        Worker->>+PipelineUC: execute({documentId, tenantId, s3Bucket, s3Key})
        Note right of PipelineUC: Ver Fase 5B (fluxo local)
        PipelineUC-->>-Worker: completed
    end
    Worker->>SQS: DeleteMessage
    end

    %% ===== FASE 5A: STEP FUNCTIONS PIPELINE (PRODUÇÃO) =====
    rect rgb(245, 235, 255)
    Note over Client,DB: FASE 5A — Step Functions Pipeline (Produção)

    participant LExtract as Lambda: ExtractText
    participant LChunk as Lambda: ChunkText
    participant LEmbed as Lambda: EmbedAndStore
    participant Bedrock as AWS Bedrock
    participant PgVector as PostgreSQL + pgvector
    participant APIInternal as API (Internal Endpoint)

    %% Mark Processing
    SFN->>+APIInternal: PATCH /internal/documents/:id/status {status: "PROCESSING"}
    APIInternal->>+DocRepo: updateStatus(documentId, PROCESSING)
    DocRepo->>DB: UPDATE documents SET status='PROCESSING'
    DocRepo-->>-APIInternal: ok
    APIInternal-->>-SFN: 200

    %% Extract Text
    SFN->>+LExtract: invoke({s3Bucket, s3Key, documentId})
    LExtract->>+S3: GetObject(bucket, key)
    S3-->>-LExtract: file bytes (PDF)
    Note right of LExtract: pypdf.PdfReader<br/>extrai texto página a página
    alt Texto > 200KB
        LExtract->>S3: PutObject(intermediate bucket, text)
        LExtract-->>SFN: {textS3Key, pageCount}
    else Texto ≤ 200KB
        LExtract-->>-SFN: {text, pageCount}
    end

    %% Chunk Text
    SFN->>+LChunk: invoke({text/textS3Key, documentId})
    alt textS3Key presente
        LChunk->>+S3: GetObject(intermediate bucket, textS3Key)
        S3-->>-LChunk: full text
    end
    Note right of LChunk: RecursiveCharacterTextSplitter<br/>chunk_size=1000, overlap=200<br/>separators: ["\n\n", "\n", ". ", " ", ""]
    LChunk-->>-SFN: {chunks[], chunkCount}

    %% Check Chunk Count
    alt chunkCount == 0
        SFN->>APIInternal: PATCH /internal/documents/:id/status {status: "FAILED"}
        Note right of SFN: Fim do fluxo (falha)
    end

    %% Embed and Store
    SFN->>+LEmbed: invoke({chunks[], documentId, tenantId, workspaceId})
    
    loop Para cada batch de 10 chunks
        LEmbed->>+Bedrock: InvokeModel (Titan Embeddings v2)
        Note right of Bedrock: Gera embeddings<br/>dimensão: 1024
        Bedrock-->>-LEmbed: embeddings[]
    end

    LEmbed->>+PgVector: DELETE FROM vector_store WHERE asset_id = documentId
    PgVector-->>-LEmbed: deleted

    loop Para cada chunk com embedding
        LEmbed->>+PgVector: INSERT INTO vector_store (id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)
        PgVector-->>-LEmbed: inserted
    end
    LEmbed-->>-SFN: {status: "SUCCESS", vectorCount}

    %% Mark Indexed
    SFN->>+APIInternal: PATCH /internal/documents/:id/status {status: "INDEXED"}
    APIInternal->>+DocRepo: updateStatus(documentId, INDEXED)
    DocRepo->>DB: UPDATE documents SET status='INDEXED'
    DocRepo-->>-APIInternal: ok
    APIInternal-->>-SFN: 200

    Note over SFN: Step Function finalizada com sucesso
    end

    %% ===== FASE 5B: PIPELINE LOCAL (DEV) =====
    rect rgb(255, 255, 230)
    Note over Client,DB: FASE 5B — Pipeline Local (Dev/Fallback)

    participant TextExtract as TextExtractorPort
    participant Chunker as TextChunker
    participant IndexUC as IndexDocumentUseCase
    participant EmbedPort as EmbeddingPort (Bedrock/OpenAI/Azure)

    PipelineUC->>+DocRepo: findById(documentId)
    DocRepo-->>-PipelineUC: document
    PipelineUC->>+DocEntity: markIndexing()
    DocEntity-->>-PipelineUC: status: PROCESSING
    PipelineUC->>+DocRepo: update(document)
    DocRepo->>DB: UPDATE documents SET status='PROCESSING'
    DocRepo-->>-PipelineUC: ok

    %% Text Extraction
    PipelineUC->>+TextExtract: extract(s3Bucket, s3Key)
    alt TEXTRACT_FALLBACK_LOCAL=true
        TextExtract->>+S3: GetObject(bucket, key)
        S3-->>-TextExtract: PDF bytes
        Note right of TextExtract: pdf-parse library<br/>(extração local)
    else Textract (padrão)
        TextExtract->>+S3: referência ao objeto
        Note right of TextExtract: StartDocumentTextDetectionCommand<br/>+ polling GetDocumentTextDetectionCommand
        S3-->>-TextExtract: texto extraído
    end
    TextExtract-->>-PipelineUC: extractedText

    %% Chunking
    PipelineUC->>+Chunker: chunk(extractedText)
    Note right of Chunker: RecursiveCharacterTextSplitter<br/>chunkSize=1000, overlap=200
    Chunker-->>-PipelineUC: chunks[]

    %% Indexação
    PipelineUC->>+IndexUC: execute({documentId, tenantId, workspaceId, chunks})
    
    IndexUC->>+PgVector: deleteByAsset(tenantId, documentId)
    PgVector->>+DB: DELETE FROM vector_store WHERE asset_id=$1 AND tenant_id=$2
    DB-->>-PgVector: deleted
    PgVector-->>-IndexUC: ok

    loop Para cada batch de chunks (Bedrock=96, OpenAI/Azure=2048)
        IndexUC->>+EmbedPort: embed(chunkTexts[])
        EmbedPort->>+Bedrock: InvokeModel (cohere.embed-multilingual-v3)
        Note right of Bedrock: Gera embeddings<br/>dimensão: 1024
        Bedrock-->>-EmbedPort: embeddings[]
        EmbedPort-->>-IndexUC: embeddings[]
    end

    IndexUC->>+PgVector: upsert(records[])
    loop Para cada record
        PgVector->>+DB: INSERT INTO vector_store (...) ON CONFLICT DO UPDATE
        DB-->>-PgVector: ok
    end
    PgVector-->>-IndexUC: indexed

    IndexUC-->>-PipelineUC: success

    %% Marcar como indexado
    PipelineUC->>+DocEntity: markIndexed()
    DocEntity-->>-PipelineUC: status: INDEXED
    PipelineUC->>+DocRepo: update(document)
    DocRepo->>DB: UPDATE documents SET status='INDEXED'
    DocRepo-->>-PipelineUC: ok
    end
```

---

## Esquema da Tabela `vector_store`

```sql
CREATE TABLE vector_store (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    chunk_ordinal INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    embedding vector(1024) NOT NULL,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (tenant_id, asset_id, chunk_ordinal)
);
```

---

## Modelos Prisma Envolvidos

### Upload
```prisma
model Upload {
  id          String       @id
  tenantId    String
  workspaceId String
  fileName    String
  contentType String
  fileSize    BigInt
  s3Bucket    String
  s3Key       String
  s3UploadId  String
  status      UploadStatus // INITIATED -> IN_PROGRESS -> COMPLETED
  parts       UploadPart[]
  createdAt   DateTime
  updatedAt   DateTime
}
```

### Document
```prisma
model Document {
  id          String                @id
  tenantId    String
  workspaceId String
  fileName    String
  s3Bucket    String
  s3Key       String
  status      DocumentIndexingStatus // PENDING -> PROCESSING -> INDEXED | FAILED
  createdAt   DateTime
  updatedAt   DateTime
}
```

---

## Fluxo Resumido de Status

```
Upload:   INITIATED → IN_PROGRESS → COMPLETED
Document: PENDING → PROCESSING → INDEXED | FAILED
```

---

## Serviços Externos

| Serviço | Finalidade |
|---|---|
| **Amazon S3** | Armazenamento de arquivos (multipart upload) |
| **Amazon SQS** | Fila de eventos (`DOCUMENT_UPLOADED`) |
| **AWS Step Functions** | Orquestração do pipeline de indexação (produção) |
| **AWS Textract** | Extração de texto de PDFs (OCR) |
| **AWS Bedrock** | Geração de embeddings (Cohere/Titan) |
| **PostgreSQL + pgvector** | Armazenamento vetorial para busca semântica |
| **AWS Secrets Manager** | Credenciais do banco nas Lambdas |

---

## Configurações Relevantes

| Variável de Ambiente | Descrição |
|---|---|
| `S3_DOCUMENTS_BUCKET` | Bucket S3 para documentos |
| `SQS_AI_QUEUE_URL` | URL da fila SQS para eventos de documento |
| `STEP_FUNCTION_VECTORIZE_ARN` | ARN da state machine (se ausente, usa pipeline local) |
| `TEXTRACT_FALLBACK_LOCAL` | Se `true`, usa pdf-parse ao invés de Textract |
| `EMBEDDING_PROVIDER` | Provider de embeddings: `bedrock` (padrão), `openai`, `azure` |
| `ENABLE_INDEXING_WORKER` | Habilita o worker de indexação |

---

## Tipos de Arquivo Suportados

- `image/png`
- `image/jpeg`
- `application/pdf`
- `.docx` (Microsoft Word)
- `.pptx` (Microsoft PowerPoint)
- `.xlsx` (Microsoft Excel)

**Tamanho máximo:** 500 MB