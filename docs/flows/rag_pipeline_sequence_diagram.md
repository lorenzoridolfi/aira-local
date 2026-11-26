# Diagrama de Sequência — Pipeline de Ingestão Vetorial

## Visão Geral

Este documento detalha **tudo que acontece após o upload bem-sucedido para o S3**, desde o `CompleteUploadUseCase` disparando o `PipelineDispatcherService` até a persistência final dos embeddings na tabela `vector_store` (pgvector).

---

## Ponto de Entrada

O pipeline é acionado em `apps/api-app/src/application/upload/complete-upload.usecase.ts` (linha 84-92):

```typescript
// Novo pipeline (USE_SERVERLESS_RAG_PIPELINE = false)
this.pipelineDispatcher.dispatch({
  tenantId, workspaceId, documentId, s3Bucket, s3Key,
});
```

---

## Participantes

| Participante | Arquivo | Responsabilidade |
|---|---|---|
| **CompleteUploadUseCase** | `src/application/upload/complete-upload.usecase.ts` | Orquestra finalização do upload e dispara pipeline |
| **CreateDocumentUseCase** | `src/application/document/create-document.usecase.ts` | Cria entidade Document com status PENDING |
| **Document (Entity)** | `src/domain/document/document.entity.ts` | Máquina de estados do documento |
| **DocumentRepository** | Prisma repository | Persiste Document no PostgreSQL |
| **PipelineDispatcherService** | `src/application/document/pipeline-dispatcher.service.ts` | Controla concorrência e emite eventos de status |
| **Semaphore** | `src/infrastructure/storage/semaphore.ts` | Limita execuções paralelas (padrão: 3) |
| **DocumentEventBus** | `src/infrastructure/events/document-event-bus.ts` | EventEmitter para status em tempo real |
| **DocumentEventsController** | `src/presentation/documents/document-events.controller.ts` | SSE endpoint para frontend (`GET /documents/events`) |
| **ProcessDocumentPipelineUseCase** | `src/application/document/process-document-pipeline.usecase.ts` | Pipeline principal: extract → chunk → index |
| **TextExtractorPort** | `src/application/ports/text-extractor.port.ts` | Interface de extração de texto |
| **TextractAdapter** | `src/infrastructure/text/textract.adapter.ts` | Extração via AWS Textract (produção) |
| **PdfParseAdapter** | `src/infrastructure/text/pdf-parse.adapter.ts` | Extração local via pdf-parse (dev) |
| **TextChunker** | `src/infrastructure/text/text-chunker.ts` | Recursive character text splitting |
| **IndexDocumentUseCase** | `src/application/vectors/index-document.usecase.ts` | Gera embeddings e persiste no pgvector |
| **EmbeddingPort** | `src/application/ports/embedding.port.ts` | Interface de geração de embeddings |
| **BedrockEmbeddingAdapter** | `src/infrastructure/vectors/bedrock-embedding.adapter.ts` | Cohere embed-multilingual-v3 via Bedrock |
| **VectorsPort** | `src/application/ports/vectors.port.ts` | Interface de persistência vetorial |
| **PgVectorRepository** | `src/infrastructure/vectors/pgvector.repository.ts` | INSERT/UPSERT no pgvector |
| **PostgreSQL + pgvector** | Banco de dados | Tabela `vector_store` com extensão pgvector |
| **Amazon S3** | Object storage | Fonte do arquivo PDF/DOCX |
| **AWS Textract** | OCR service | Extração assíncrona de texto |
| **AWS Bedrock** | ML service | Geração de embeddings (Cohere) |

---

## Diagrama de Sequência Completo

```mermaid
sequenceDiagram
    autonumber
    participant CompleteUC as CompleteUploadUseCase
    participant CreateDocUC as CreateDocumentUseCase
    participant DocEntity as Document (Entity)
    participant DocRepo as DocumentRepository
    participant DB as PostgreSQL (documents)
    participant Dispatcher as PipelineDispatcherService
    participant Semaphore as Semaphore (max=3)
    participant EventBus as DocumentEventBus
    participant SSE as DocumentEventsController<br/>(GET /documents/events)
    participant Frontend as Frontend (React)
    participant Pipeline as ProcessDocumentPipelineUseCase
    participant Extractor as TextExtractorPort
    participant S3 as Amazon S3
    participant Textract as AWS Textract
    participant Chunker as TextChunker
    participant IndexUC as IndexDocumentUseCase
    participant EmbedPort as EmbeddingPort
    participant Bedrock as AWS Bedrock (Cohere)
    participant VectorsPort as VectorsPort
    participant PgVector as PgVectorRepository
    participant VectorDB as PostgreSQL (vector_store)

    %% ===== FASE 1: CRIAÇÃO DO DOCUMENTO =====
    rect rgb(230, 245, 255)
    Note over CompleteUC,DB: FASE 1 — Criação do Documento (status: PENDING)

    CompleteUC->>CompleteUC: Upload completado no S3 com sucesso ✓
    
    CompleteUC->>+CreateDocUC: execute({tenantId, workspaceId, uploadId, title, fileName, mimeType, fileSize, s3Bucket, s3Key, s3Etag})
    CreateDocUC->>+DocEntity: Document.create({id: uuid(), ...})
    Note right of DocEntity: indexingStatus = PENDING<br/>createdAt = now()<br/>updatedAt = now()
    DocEntity-->>-CreateDocUC: document
    CreateDocUC->>+DocRepo: create(document)
    DocRepo->>+DB: INSERT INTO documents (id, tenant_id, workspace_id, file_name, s3_bucket, s3_key, indexing_status='PENDING', ...)
    DB-->>-DocRepo: ok
    DocRepo-->>-CreateDocUC: persisted
    CreateDocUC-->>-CompleteUC: {documentId}
    end

    %% ===== FASE 2: DISPATCH DO PIPELINE =====
    rect rgb(255, 248, 230)
    Note over CompleteUC,Frontend: FASE 2 — Dispatch com Controle de Concorrência

    CompleteUC->>+Dispatcher: dispatch({tenantId, workspaceId, documentId, s3Bucket, s3Key})
    Note right of Dispatcher: env.USE_SERVERLESS_RAG_PIPELINE = false<br/>Pipeline é executado in-process (não SQS)

    Dispatcher->>Dispatcher: logger.info('pipeline dispatch started')

    %% Semáforo
    Dispatcher->>+Semaphore: acquire()
    Note right of Semaphore: MAX_CONCURRENT_INDEXING = 3 (env)<br/>Se já há 3 pipelines rodando,<br/>aguarda na fila até um liberar
    alt Há permits disponíveis
        Semaphore-->>Dispatcher: acquired (imediato)
    else Fila cheia (3 em execução)
        Semaphore-->>Dispatcher: aguardando... (Promise pendente)
        Note right of Semaphore: O waiter fica na fila FIFO<br/>Será resolvido quando<br/>outro pipeline chamar release()
        Semaphore-->>Dispatcher: acquired (quando liberado)
    end
    deactivate Semaphore

    %% Emite evento PROCESSING
    Dispatcher->>+EventBus: emit('status', {documentId, status: 'PROCESSING', workspaceId})
    EventBus->>EventBus: emitter.emit('document:status', payload)
    
    Note over EventBus,Frontend: Notificação em tempo real via SSE
    EventBus-->>SSE: listener recebe evento
    SSE-->>Frontend: SSE event: {channel: "workspace:ws123", event: "document:status-changed", data: {documentId, status: "PROCESSING"}}
    deactivate EventBus
    end

    %% ===== FASE 3: PIPELINE DE PROCESSAMENTO =====
    rect rgb(230, 255, 230)
    Note over Dispatcher,VectorDB: FASE 3 — Pipeline Principal (extract → chunk → index)

    Dispatcher->>+Pipeline: execute({tenantId, workspaceId, documentId, s3Bucket, s3Key})

    %% 3.1 Buscar documento e marcar PROCESSING
    Pipeline->>+DocRepo: findByIdAndTenant(documentId, tenantId)
    DocRepo->>+DB: SELECT FROM documents WHERE id=$1 AND tenant_id=$2
    DB-->>-DocRepo: row
    DocRepo-->>-Pipeline: document entity

    Pipeline->>+DocEntity: markIndexing()
    Note right of DocEntity: indexingStatus = PROCESSING<br/>updatedAt = now()
    DocEntity-->>-Pipeline: ok

    Pipeline->>+DocRepo: update(document)
    DocRepo->>+DB: UPDATE documents SET indexing_status='PROCESSING', updated_at=now() WHERE id=$1
    DB-->>-DocRepo: ok
    DocRepo-->>-Pipeline: ok
    Pipeline->>Pipeline: logger.info('pipeline step: markIndexing')
    end

    %% ===== FASE 4: EXTRAÇÃO DE TEXTO =====
    rect rgb(245, 235, 255)
    Note over Pipeline,Textract: FASE 4 — Extração de Texto do Arquivo

    Pipeline->>Pipeline: logger.info('pipeline step: extracting text')
    Pipeline->>+Extractor: extract(s3Bucket, s3Key)

    alt TextractAdapter (produção: TEXTRACT_FALLBACK_LOCAL=false)
        Extractor->>+Textract: StartDocumentTextDetectionCommand({S3Object: {Bucket, Name}})
        Textract-->>-Extractor: {JobId: "job-123"}

        loop Polling até JobStatus != IN_PROGRESS
            Note right of Extractor: sleep(1000ms) entre cada poll
            Extractor->>+Textract: GetDocumentTextDetectionCommand({JobId})
            
            alt JobStatus = IN_PROGRESS
                Textract-->>Extractor: {JobStatus: "IN_PROGRESS"}
            else JobStatus = SUCCEEDED
                Textract-->>-Extractor: {JobStatus: "SUCCEEDED", Blocks: [{BlockType: "LINE", Text: "..."}]}
                Note right of Extractor: Extrai apenas blocos tipo LINE<br/>Concatena com "\n"
            else JobStatus = FAILED
                Textract-->>Extractor: {JobStatus: "FAILED"}
                Note right of Extractor: throw Error('Textract job failed')
            end
        end
        Note right of Extractor: Se NextToken presente,<br/>continua paginando

    else PdfParseAdapter (dev: TEXTRACT_FALLBACK_LOCAL=true)
        Extractor->>+S3: GetObjectCommand({Bucket, Key})
        S3-->>-Extractor: response.Body (stream)
        Extractor->>Extractor: Body.transformToByteArray()
        Extractor->>Extractor: new PDFParse({data: bytes})
        Extractor->>Extractor: parser.getText()
        Note right of Extractor: Extrai texto puro do PDF<br/>usando biblioteca pdf-parse
        Extractor->>Extractor: parser.destroy()
    end

    Extractor-->>-Pipeline: extractedText (string)
    Pipeline->>Pipeline: logger.info('pipeline step: text extracted', {textLength})
    end

    %% ===== FASE 5: CHUNKING =====
    rect rgb(255, 240, 245)
    Note over Pipeline,Chunker: FASE 5 — Text Chunking (Divisão em Pedaços)

    Pipeline->>+Chunker: chunk(extractedText)
    Note right of Chunker: Algoritmo: Recursive Character Text Splitter<br/><br/>Configuração padrão:<br/>• chunkSize = 1000 caracteres<br/>• chunkOverlap = 200 caracteres<br/>• separators = ["\n\n", "\n", ". ", " ", ""]

    Chunker->>Chunker: findBestSeparator(text, separators)
    Note right of Chunker: Itera separadores em ordem de prioridade<br/>Usa o primeiro que existe no texto

    Chunker->>Chunker: splitRecursive(text, separators, chunkSize, overlap)
    Note right of Chunker: 1. Split pelo melhor separador<br/>2. Acumula splits até chunkSize<br/>3. Quando excede, emite chunk<br/>4. Mantém overlap do chunk anterior<br/>5. Filtra chunks vazios

    Chunker-->>-Pipeline: chunks[] (string[])

    Pipeline->>Pipeline: chunks = chunks.filter(c => c.trim().length > 0)
    Pipeline->>Pipeline: logger.info('pipeline step: chunking complete', {chunks: N})

    alt chunks.length === 0
        Pipeline->>+DocEntity: markIndexFailed()
        DocEntity-->>-Pipeline: status = FAILED
        Pipeline->>+DocRepo: update(document)
        DocRepo->>DB: UPDATE documents SET indexing_status='FAILED'
        DocRepo-->>-Pipeline: ok
        Pipeline->>Pipeline: logger.warn('no text extracted from document')
        Note right of Pipeline: RETORNA AQUI — pipeline encerra sem erro
    end
    end

    %% ===== FASE 6: INDEXAÇÃO VETORIAL =====
    rect rgb(230, 255, 245)
    Note over Pipeline,VectorDB: FASE 6 — Geração de Embeddings e Persistência no pgvector

    Pipeline->>Pipeline: logger.info('pipeline step: indexing vectors')
    Pipeline->>+IndexUC: execute({tenantId, workspaceId, assetId: documentId, chunks})

    %% 6.1 Validação
    IndexUC->>IndexUC: if (!tenantId) throw MissingTenantError()

    %% 6.2 Limpar vetores antigos do mesmo documento
    IndexUC->>+VectorsPort: deleteByAsset(tenantId, assetId)
    VectorsPort->>+PgVector: deleteByAsset(tenantId, assetId)
    PgVector->>+VectorDB: BEGIN
    VectorDB-->>-PgVector: ok
    PgVector->>+VectorDB: SELECT set_config('app.current_tenant_id', $1, true)
    Note right of VectorDB: Row-Level Security (RLS)<br/>garante isolamento multi-tenant
    VectorDB-->>-PgVector: ok
    PgVector->>+VectorDB: DELETE FROM vector_store WHERE tenant_id=$1 AND asset_id=$2
    VectorDB-->>-PgVector: {rowCount: N}
    PgVector->>+VectorDB: COMMIT
    VectorDB-->>-PgVector: ok
    PgVector-->>-VectorsPort: deletedCount
    VectorsPort-->>-IndexUC: deletedCount

    %% 6.3 Preparar hash de cada chunk
    IndexUC->>IndexUC: hashMap = chunks.map((chunk, i) => ({chunk, ordinal: i, hash: sha256(chunk)}))
    Note right of IndexUC: SHA-256 de cada chunk<br/>para content_hash (dedup)

    %% 6.4 Gerar embeddings em batches
    IndexUC->>IndexUC: embedInBatches(toEmbed)
    
    loop Para cada batch (maxBatchSize = 96 para Bedrock)
        IndexUC->>+EmbedPort: embed(batch[], 'search_document')
        EmbedPort->>EmbedPort: Monta payload Cohere
        Note right of EmbedPort: {texts: [...], input_type: "search_document", truncate: "END"}
        
        EmbedPort->>+Bedrock: InvokeModelCommand({modelId: "cohere.embed-multilingual-v3", body})
        Note right of Bedrock: Modelo: Cohere Embed Multilingual v3<br/>Dimensões: 1024<br/>Batch size: até 96 textos
        Bedrock-->>-EmbedPort: response.body (JSON)
        
        EmbedPort->>EmbedPort: Parse response
        Note right of EmbedPort: V3: response.embeddings (number[][])<br/>V4: response.embeddings.float (number[][])
        EmbedPort-->>-IndexUC: embeddings[] (number[][])
    end

    %% 6.5 Montar records
    IndexUC->>IndexUC: Montar VectorRecord[] para cada chunk
    Note right of IndexUC: Para cada chunk:<br/>• vectorId = uuid()<br/>• tenantId, workspaceId, assetId<br/>• chunkOrdinal = index<br/>• contentHash = sha256(chunk)<br/>• embedding = embeddings[i]<br/>• metadata = {}

    IndexUC->>IndexUC: Validar dimensões
    Note right of IndexUC: if (emb.length !== 1024)<br/>throw EmbeddingDimensionMismatchError

    %% 6.6 Persistir no pgvector
    IndexUC->>+VectorsPort: upsert(records[])
    VectorsPort->>+PgVector: upsert(records[])
    
    PgVector->>+VectorDB: BEGIN
    VectorDB-->>-PgVector: ok

    loop Para cada record no batch
        PgVector->>+VectorDB: INSERT INTO vector_store<br/>(id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)<br/>VALUES ($1, $2, $3, $4, $5, $6, $7, $8)<br/>ON CONFLICT (tenant_id, asset_id, chunk_ordinal)<br/>DO UPDATE SET content_hash=EXCLUDED.content_hash,<br/>embedding=EXCLUDED.embedding, metadata=EXCLUDED.metadata
        Note right of VectorDB: embedding armazenado como vector(1024)<br/>usando pgvector toSql() helper<br/><br/>UNIQUE constraint:<br/>(tenant_id, asset_id, chunk_ordinal)
        VectorDB-->>-PgVector: ok
    end

    PgVector->>+VectorDB: COMMIT
    VectorDB-->>-PgVector: ok
    PgVector-->>-VectorsPort: ok
    VectorsPort-->>-IndexUC: ok

    IndexUC-->>-Pipeline: {indexed: N, skipped: 0}
    end

    %% ===== FASE 7: FINALIZAÇÃO =====
    rect rgb(255, 255, 230)
    Note over Pipeline,Frontend: FASE 7 — Marcar Documento como Indexado + Notificar Frontend

    %% Marcar como INDEXED
    Pipeline->>+DocEntity: markIndexed()
    Note right of DocEntity: indexingStatus = INDEXED<br/>updatedAt = now()
    DocEntity-->>-Pipeline: ok

    Pipeline->>+DocRepo: update(document)
    DocRepo->>+DB: UPDATE documents SET indexing_status='INDEXED', updated_at=now() WHERE id=$1
    DB-->>-DocRepo: ok
    DocRepo-->>-Pipeline: ok

    Pipeline->>Pipeline: logger.info('pipeline step: COMPLETE — document indexed successfully')
    Pipeline-->>-Dispatcher: void (sucesso)

    %% Dispatcher emite evento INDEXED
    Dispatcher->>+EventBus: emit('status', {documentId, status: 'INDEXED', workspaceId})
    EventBus-->>SSE: listener recebe evento
    SSE-->>Frontend: SSE event: {event: "document:status-changed", data: {documentId, status: "INDEXED"}}
    deactivate EventBus

    %% Libera semáforo
    Dispatcher->>+Semaphore: release()
    Note right of Semaphore: Libera permit para<br/>o próximo waiter na fila FIFO
    Semaphore-->>-Dispatcher: released
    end

    %% ===== FLUXO DE ERRO =====
    rect rgb(255, 230, 230)
    Note over Pipeline,Frontend: FLUXO ALTERNATIVO — Falha no Pipeline

    Note right of Pipeline: Se qualquer etapa lançar exceção:

    Pipeline->>+DocEntity: markIndexFailed()
    Note right of DocEntity: indexingStatus = FAILED
    DocEntity-->>-Pipeline: ok
    Pipeline->>+DocRepo: update(document)
    DocRepo->>DB: UPDATE documents SET indexing_status='FAILED'
    DocRepo-->>-Pipeline: ok
    Pipeline->>Pipeline: logger.error('document indexing failed', {error})
    Pipeline-->>Dispatcher: throw error

    Dispatcher->>+EventBus: emit('status', {documentId, status: 'FAILED', workspaceId})
    EventBus-->>SSE: listener recebe evento
    SSE-->>Frontend: SSE event: {event: "document:status-changed", data: {documentId, status: "FAILED"}}
    deactivate EventBus

    Dispatcher->>Dispatcher: logger.error('pipeline failed', {error})
    Dispatcher->>+Semaphore: release() [no finally]
    Semaphore-->>-Dispatcher: released
    end
```

---

## Máquina de Estados do Documento

```
                  ┌─────────────────────────────────────────────────────┐
                  │                                                     │
                  ▼                                                     │
┌─────────┐   ┌────────────┐   ┌─────────┐                    ┌────────┐
│ PENDING │──▶│ PROCESSING │──▶│ INDEXED │                    │ FAILED │
└─────────┘   └────────────┘   └─────────┘                    └────────┘
  create()      markIndexing()   markIndexed()                   markIndexFailed()
                       │                                              ▲
                       │         (chunks.length === 0)                 │
                       ├──────────────────────────────────────────────▶│
                       │         (qualquer exceção)                    │
                       └──────────────────────────────────────────────▶│
```

**Transições:**
| De | Para | Trigger | Arquivo:Linha |
|---|---|---|---|
| (novo) | PENDING | `Document.create()` | `document.entity.ts:52` |
| PENDING | PROCESSING | `document.markIndexing()` | `document.entity.ts:93` |
| PROCESSING | INDEXED | `document.markIndexed()` | `document.entity.ts:98` |
| PROCESSING | FAILED | `document.markIndexFailed()` | `document.entity.ts:103` |
| PENDING | PENDING | `document.markPending()` (retry) | `document.entity.ts:88` |

---

## Controle de Concorrência (Semaphore)

```
┌──────────────────────────────────────────────────────────────────┐
│ PipelineDispatcherService                                        │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Semaphore(MAX_CONCURRENT_INDEXING = 3)                          │
│                                                                  │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌ ─ ─ ─ ─ ─ ─ ─ ─ ┐  │
│  │ Doc #1  │  │ Doc #2  │  │ Doc #3  │    Doc #4 (waiting)     │
│  │RUNNING  │  │RUNNING  │  │RUNNING  │  │ (na fila FIFO)    │  │
│  └─────────┘  └─────────┘  └─────────┘  └ ─ ─ ─ ─ ─ ─ ─ ─ ┘  │
│                                                                  │
│  Quando Doc #1 termina → release() → Doc #4 adquire permit      │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

**Configuração:** `MAX_CONCURRENT_INDEXING` (env, default: 3, range: 1-20)

**Comportamento:**
- `acquire()`: Se há permits, retorna imediato. Senão, enfileira o caller.
- `release()`: Se há waiters na fila, resolve o próximo (FIFO). Senão, devolve o permit.
- Garante que no máximo N documentos são processados simultaneamente.
- Executado no `finally` — semáforo é sempre liberado, mesmo em caso de erro.

---

## Notificação em Tempo Real (SSE)

```
┌───────────────────────────────────────────────────────────────────┐
│ Fluxo de Eventos de Status                                        │
├───────────────────────────────────────────────────────────────────┤
│                                                                   │
│  PipelineDispatcher                                               │
│       │                                                           │
│       ▼                                                           │
│  DocumentEventBus.emit('status', payload)                         │
│       │                                                           │
│       ▼                                                           │
│  EventEmitter.emit('document:status', payload)                    │
│       │                                                           │
│       ▼                                                           │
│  DocumentEventsController (SSE endpoint)                          │
│  GET /documents/events?workspaceId=xxx                            │
│       │                                                           │
│       │  Filtra por workspaceId                                   │
│       ▼                                                           │
│  Frontend recebe SSE:                                             │
│  {                                                                │
│    "channel": "workspace:{workspaceId}",                          │
│    "event": "document:status-changed",                            │
│    "data": {                                                      │
│      "documentId": "uuid",                                        │
│      "status": "PROCESSING" | "INDEXED" | "FAILED",              │
│      "workspaceId": "uuid"                                        │
│    }                                                              │
│  }                                                                │
│                                                                   │
│  Heartbeat: evento vazio a cada 15s (keepalive)                   │
│                                                                   │
└───────────────────────────────────────────────────────────────────┘
```

---

## Algoritmo de Chunking Detalhado

```
Input: "Lorem ipsum dolor sit amet...\n\nSegundo parágrafo..." (texto extraído)

┌─────────────────────────────────────────────────────────────────┐
│ TextChunker.chunk(text, {chunkSize: 1000, overlap: 200})        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ 1. Se texto ≤ 1000 chars → retorna [texto] (caso base)         │
│                                                                 │
│ 2. findBestSeparator(text, separators):                         │
│    Tenta em ordem: "\n\n" → "\n" → ". " → " " → ""            │
│    Usa o PRIMEIRO que existe no texto                           │
│                                                                 │
│ 3. Split pelo separador escolhido                               │
│                                                                 │
│ 4. Acumula splits em chunks:                                    │
│    ┌──────────────────────────────────────┐                     │
│    │ candidate = current + sep + split    │                     │
│    │                                      │                     │
│    │ if candidate.length > chunkSize:     │                     │
│    │   emit(current)                      │                     │
│    │   current = last 200 chars + split   │ ← OVERLAP           │
│    │ else:                                │                     │
│    │   current = candidate                │                     │
│    └──────────────────────────────────────┘                     │
│                                                                 │
│ 5. Emit último chunk + filter(c => c.length > 0)               │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

Resultado: ["chunk1 (≤1000 chars)", "chunk2 (≤1000 chars, com 200 chars overlap)", ...]
```

---

## Formato do VectorRecord Persistido

```typescript
{
  vectorId: "550e8400-e29b-41d4-a716-446655440000",  // UUID gerado
  tenantId: "tenant-uuid",                            // Isolamento multi-tenant
  workspaceId: "workspace-uuid",                      // Escopo do workspace
  assetId: "document-uuid",                           // Referência ao documento
  chunkOrdinal: 0,                                    // Posição do chunk (0-indexed)
  contentHash: "a1b2c3...sha256...",                  // SHA-256 do texto do chunk
  embedding: [0.123, -0.456, ...],                    // Float32[1024] (Cohere v3)
  metadata: {}                                        // JSONB extensível (vazio por padrão)
}
```

**SQL de inserção:**
```sql
INSERT INTO vector_store (id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (tenant_id, asset_id, chunk_ordinal)
DO UPDATE SET content_hash = EXCLUDED.content_hash,
              embedding = EXCLUDED.embedding,
              metadata = EXCLUDED.metadata
```

---

## Configurações do Pipeline

| Variável | Tipo | Default | Descrição |
|---|---|---|---|
| `USE_SERVERLESS_RAG_PIPELINE` | boolean | `false` | Se `true`, usa SQS + Step Functions. Se `false`, usa `PipelineDispatcherService` in-process |
| `MAX_CONCURRENT_INDEXING` | number | `3` | Máximo de pipelines executando simultaneamente (1-20) |
| `TEXTRACT_FALLBACK_LOCAL` | boolean | - | Se `true`, usa pdf-parse local ao invés de AWS Textract |
| `BEDROCK_EMBEDDING_MODEL_ID` | string | `cohere.embed-multilingual-v3` | Model ID para embeddings |
| `EMBEDDING_DIMENSIONS` | number | `1024` | Dimensões do vetor |
| `AWS_REGION` | string | - | Região AWS para Bedrock e Textract |
| `BEDROCK_AWS_PROFILE` | string | - | Profile AWS (opcional, para dev local) |
| `DATABASE_VECTORS_URL` | string | - | Connection string do PostgreSQL com pgvector |

---

## Cadeia de Chamadas (Call Stack Resumido)

```
CompleteUploadUseCase.execute()
 ├── CreateDocumentUseCase.execute()
 │    └── DocumentRepository.create() → INSERT documents (PENDING)
 │
 └── PipelineDispatcherService.dispatch()
      ├── Semaphore.acquire()
      ├── DocumentEventBus.emit('status', PROCESSING)
      │
      ├── ProcessDocumentPipelineUseCase.execute()
      │    ├── DocumentRepository.findByIdAndTenant()
      │    ├── Document.markIndexing() → UPDATE documents (PROCESSING)
      │    │
      │    ├── TextExtractorPort.extract(bucket, key)
      │    │    ├── [Textract] StartDocumentTextDetection → poll → lines.join('\n')
      │    │    └── [PdfParse] S3.GetObject → PDFParse.getText()
      │    │
      │    ├── TextChunker.chunk(text)
      │    │    └── splitRecursive(text, separators, 1000, 200) → string[]
      │    │
      │    ├── IndexDocumentUseCase.execute()
      │    │    ├── VectorsPort.deleteByAsset() → DELETE FROM vector_store
      │    │    ├── chunks.map(sha256) → hashMap
      │    │    ├── EmbeddingPort.embed(batch, 'search_document') [loop batches of 96]
      │    │    │    └── Bedrock.InvokeModel(cohere.embed-multilingual-v3)
      │    │    ├── validate dimensions === 1024
      │    │    └── VectorsPort.upsert(records[]) → INSERT INTO vector_store ON CONFLICT
      │    │
      │    └── Document.markIndexed() → UPDATE documents (INDEXED)
      │
      ├── DocumentEventBus.emit('status', INDEXED)
      └── Semaphore.release()
```

---

## Diferença: Pipeline Novo vs. Legado

| Aspecto | Novo (`PipelineDispatcherService`) | Legado (`USE_SERVERLESS_RAG_PIPELINE=true`) |
|---|---|---|
| **Trigger** | Chamada direta in-process | SQS message + Worker polling |
| **Orquestração** | NestJS use case | AWS Step Functions |
| **Text extraction** | Textract ou pdf-parse | Lambda com pypdf |
| **Chunking** | TypeScript `TextChunker` | Lambda Python |
| **Embeddings** | Cohere v3 via Bedrock (batch 96) | Titan v2 via Bedrock (batch 10) |
| **Vector store** | PostgreSQL + pgvector | PostgreSQL + pgvector |
| **Concorrência** | Semaphore (MAX_CONCURRENT_INDEXING) | Step Functions parallelism |
| **Notificação** | DocumentEventBus + SSE | HTTP callbacks para API interna |
| **Fallback** | Configurável por env | Não aplicável |
