# RAG Pipeline Local (Node.js) — Design

> **Fase**: Design | **Feature**: rag-pipeline-local-node  
> **Última atualização**: 2026-06-30

## Decisões de arquitetura

### D1: Mecanismo de dispatch — EventEmitter nativo do Node.js

**Alternativas consideradas:**
1. `@nestjs/event-emitter` (eventemitter2) — adiciona dependência, overkill para fire-and-forget
2. `EventEmitter` nativo do Node.js — zero dependências, já disponível
3. `setImmediate` / `process.nextTick` — muito primitivo, sem semântica de evento

**Decisão:** Usar `EventEmitter` nativo encapsulado em um service NestJS. Motivo: o projeto não usa `@nestjs/event-emitter`, e o padrão é simples o suficiente para não justificar a dependência extra.

### D2: SSE vs WebSocket nativo para notificação

**Alternativas consideradas:**
1. WebSocket nativo (`@nestjs/websockets` + socket.io/ws) — bidirecional, mais complexo
2. SSE (Server-Sent Events) — unidirecional server→client, nativo HTTP, zero dependências
3. Long-polling — ineficiente

**Decisão:** SSE. Motivo:
- Notificação é unidirecional (server → client)
- SSE funciona sobre HTTP simples (sem upgrade de protocolo)
- NestJS suporta nativamente via `@Sse()` decorator + `Observable` (rxjs já é dependência)
- Funciona atrás de proxies/load balancers sem config especial (ao contrário de WebSocket)
- O frontend já tem `rxjs` disponível; `EventSource` é nativo do browser

### D3: Controle de concorrência — Semaphore existente

O projeto já possui um `Semaphore` em `infrastructure/storage/semaphore.ts`. Reutilizá-lo no pipeline dispatcher para limitar documentos processados simultaneamente.

**Config:** `MAX_CONCURRENT_INDEXING = 3` (env var, default 3). Suficiente para não saturar o Bedrock rate limit nem exaurir memória do processo.

### D4: Feature flag — env var simples

Sem framework de feature flags. Uma env var `USE_SERVERLESS_RAG_PIPELINE` (boolean, default `false`) controla qual branch de código é ativo. O `IndexingModule.register()` já usa esse padrão condicional.

---

## Componentes

### 1. `PipelineDispatcherService`

**Responsabilidade:** Recebe pedidos de indexação e os executa em background com controle de concorrência.

```
Localização: src/application/document/pipeline-dispatcher.service.ts
```

**Interface:**

```typescript
@Injectable()
export class PipelineDispatcherService {
  private readonly semaphore: Semaphore;

  constructor(
    private readonly pipeline: ProcessDocumentPipelineUseCase,
    private readonly events: DocumentEventBus,
    private readonly logger: PinoLogger,
  ) {
    this.semaphore = new Semaphore(env.MAX_CONCURRENT_INDEXING);
  }

  dispatch(input: ProcessDocumentPipelineInput): void {
    // fire-and-forget — não retorna Promise ao caller
    this.processAsync(input);
  }

  private async processAsync(input: ProcessDocumentPipelineInput): Promise<void> {
    await this.semaphore.acquire();
    try {
      this.events.emit('status', { documentId: input.documentId, status: 'PROCESSING', workspaceId: input.workspaceId });
      await this.pipeline.execute(input);
      this.events.emit('status', { documentId: input.documentId, status: 'INDEXED', workspaceId: input.workspaceId });
    } catch (error) {
      this.events.emit('status', { documentId: input.documentId, status: 'FAILED', workspaceId: input.workspaceId });
      this.logger.error({ documentId: input.documentId, error }, 'pipeline failed');
    } finally {
      this.semaphore.release();
    }
  }
}
```

**Notas:**
- `dispatch()` retorna `void` (não `Promise<void>`) — o caller não espera
- O `processAsync` é chamado sem `await` — fire-and-forget
- `ProcessDocumentPipelineUseCase` já cuida de `markIndexing()` / `markIndexed()` / `markIndexFailed()` internamente
- Os eventos `emit('status', ...)` alimentam o SSE gateway

### 2. `DocumentEventBus`

**Responsabilidade:** EventEmitter tipado que conecta o pipeline dispatcher ao SSE controller.

```
Localização: src/infrastructure/events/document-event-bus.ts
```

**Interface:**

```typescript
export interface DocumentStatusEvent {
  documentId: string;
  status: 'PROCESSING' | 'INDEXED' | 'FAILED';
  workspaceId: string;
}

@Injectable()
export class DocumentEventBus {
  private readonly emitter = new EventEmitter();

  emit(event: 'status', payload: DocumentStatusEvent): void {
    this.emitter.emit('document:status', payload);
  }

  on(event: 'status', listener: (payload: DocumentStatusEvent) => void): void {
    this.emitter.on('document:status', listener);
  }

  off(event: 'status', listener: (payload: DocumentStatusEvent) => void): void {
    this.emitter.off('document:status', listener);
  }
}
```

**Lifecycle:** Singleton (default NestJS scope) — compartilhado entre dispatcher e SSE controller.

### 3. `DocumentEventsController` (SSE)

**Responsabilidade:** Endpoint SSE que streams eventos de status de documento filtrados por workspace/tenant.

```
Localização: src/presentation/documents/document-events.controller.ts
```

**Endpoint:**

```
GET /documents/events?workspaceId=xxx
```

**Interface:**

```typescript
@Controller('documents')
export class DocumentEventsController {
  constructor(private readonly eventBus: DocumentEventBus) {}

  @Sse('events')
  events(@Query('workspaceId') workspaceId: string): Observable<MessageEvent> {
    return new Observable((subscriber) => {
      const listener = (event: DocumentStatusEvent) => {
        if (event.workspaceId === workspaceId) {
          subscriber.next({
            data: JSON.stringify({
              channel: `workspace:${workspaceId}`,
              event: 'document:status-changed',
              data: { documentId: event.documentId, status: event.status, workspaceId },
            }),
          });
        }
      };

      this.eventBus.on('status', listener);

      // cleanup quando o client desconecta
      return () => this.eventBus.off('status', listener);
    });
  }
}
```

**Notas:**
- Filtra por `workspaceId` — cada aba do frontend abre 1 conexão SSE para o workspace ativo
- Formato do payload compatível com o formato existente do websocket-dispatcher (`{ channel, event, data }`)
- A conexão SSE é stateless do lado do servidor (sem DynamoDB, sem Lambda)
- `@Sse()` + `Observable` são nativos do NestJS/rxjs — sem dependências adicionais

### 4. Modificações em `CompleteUploadUseCase`

**Antes (legacy):**
```typescript
if (env.SQS_AI_QUEUE_URL) {
  await this.queue.send(env.SQS_AI_QUEUE_URL, { ... });
  this.indexingSignal.notifyWork();
}
```

**Depois (nova pipeline):**
```typescript
if (env.USE_SERVERLESS_RAG_PIPELINE) {
  // caminho antigo — SQS + worker
  await this.queue.send(env.SQS_AI_QUEUE_URL!, { ... });
  this.indexingSignal.notifyWork();
} else {
  // caminho novo — dispatch direto
  this.pipelineDispatcher.dispatch({
    tenantId: upload.tenantId,
    workspaceId: upload.workspaceId!,
    documentId,
    s3Bucket: upload.s3Bucket,
    s3Key: upload.s3Key,
  });
}
```

### 5. Modificações em `RetryIndexingUseCase`

Mesma lógica: condicional por `USE_SERVERLESS_RAG_PIPELINE`.

### 6. `IndexingModule` refatorado

```typescript
@Module({})
export class IndexingModule {
  static register(): DynamicModule {
    if (env.USE_SERVERLESS_RAG_PIPELINE) {
      // Legacy: SQS worker + optional Step Functions
      return { /* config atual com DocumentIndexingWorker */ };
    }

    // Nova pipeline: dispatcher local + SSE events
    return {
      module: IndexingModule,
      imports: [TextModule, PersistenceModule, VectorsModule],
      providers: [
        ProcessDocumentPipelineUseCase,
        PipelineDispatcherService,
        DocumentEventBus,
        { provide: INDEXING_SIGNAL_PORT, useClass: NoopIndexingSignal },
      ],
      exports: [INDEXING_SIGNAL_PORT, PipelineDispatcherService, DocumentEventBus],
      global: true,
    };
  }
}
```

---

## Diagrama de sequência (nova pipeline)

```
Frontend              api-app                           S3       pgvector    Bedrock
   │                    │                               │          │          │
   │ POST /uploads/:id/complete                         │          │          │
   │───────────────────▶│                               │          │          │
   │                    │── completeMultipart ──────────▶│          │          │
   │                    │── INSERT document ─────────────│──────────│          │
   │                    │                               │          │          │
   │                    │ dispatcher.dispatch() [fire&forget]       │          │
   │◀───────────────────│ HTTP 200                      │          │          │
   │                    │                               │          │          │
   │ GET /documents/events?workspaceId=X (SSE open)     │          │          │
   │═══════════════════▶│                               │          │          │
   │                    │                               │          │          │
   │              ┌─────┤ [background]                  │          │          │
   │              │     │ semaphore.acquire()            │          │          │
   │              │     │                               │          │          │
   │              │     │ emit(PROCESSING)              │          │          │
   │◀═════════════│═════│ SSE: {status: PROCESSING}     │          │          │
   │              │     │                               │          │          │
   │              │     │── GetObject (PDF) ───────────▶│          │          │
   │              │     │◀── bytes                      │          │          │
   │              │     │                               │          │          │
   │              │     │ pdf-parse → texto              │          │          │
   │              │     │ TextChunker → chunks           │          │          │
   │              │     │                               │          │          │
   │              │     │── InvokeModel (embed) ────────│──────────│─────────▶│
   │              │     │◀── embeddings[]               │          │          │
   │              │     │                               │          │          │
   │              │     │── INSERT vector_store ─────────│──────────▶          │
   │              │     │                               │          │          │
   │              │     │ emit(INDEXED)                 │          │          │
   │◀═════════════│═════│ SSE: {status: INDEXED}        │          │          │
   │              │     │                               │          │          │
   │              │     │ semaphore.release()            │          │          │
   │              └─────┤                               │          │          │
```

---

## Env vars novas

| Var | Tipo | Default | Descrição |
|-----|------|---------|-----------|
| `USE_SERVERLESS_RAG_PIPELINE` | boolean | `false` | `true` = SQS+StepFn; `false` = pipeline local |
| `MAX_CONCURRENT_INDEXING` | number | `3` | Max documentos indexando simultaneamente |
| `TEXTRACT_FALLBACK_LOCAL` | boolean | `true` | Usa pdf-parse local em vez de Textract |
| `BEDROCK_EMBEDDING_MODEL_ID` | string | `cohere.embed-v4:0` | Modelo de embedding no Bedrock |
| `BEDROCK_AWS_PROFILE` | string | `546494700342_AIRA-DEV` | AWS profile para autenticação no Bedrock |
| `EMBEDDING_DIMENSIONS` | number | `1536` | Dimensões do vetor de embedding |

> **Importante:** Todas estas variáveis devem estar definidas no **Secrets Manager** (`local/aira/app`) para que a pipeline de indexação funcione corretamente no ambiente local. O script `provision-aws.mjs` as popula automaticamente com os defaults acima.

---

## Estrutura de arquivos (delta)

```
src/
├── application/
│   └── document/
│       └── pipeline-dispatcher.service.ts    ← NOVO
├── infrastructure/
│   └── events/
│       ├── events.module.ts                  ← NOVO
│       └── document-event-bus.ts             ← NOVO
├── presentation/
│   └── documents/
│       └── document-events.controller.ts     ← NOVO
└── config/
    └── env.ts                                ← MODIFICAR (2 vars)
```

---

## Impacto no frontend

O frontend precisa:
1. Abrir uma conexão `EventSource` para `GET /documents/events?workspaceId=X`
2. Ouvir mensagens e atualizar o status do documento na UI

Formato da mensagem SSE:
```json
{
  "channel": "workspace:uuid",
  "event": "document:status-changed",
  "data": {
    "documentId": "uuid",
    "status": "INDEXED",
    "workspaceId": "uuid"
  }
}
```

Compatível com o contrato existente do WebSocket dispatcher — o frontend pode reusar a mesma lógica de handling.

---

## Rastreabilidade

| Componente | Requisito |
|---|---|
| `PipelineDispatcherService` | RF-02, RF-03, RNF-02 |
| `DocumentEventBus` | RF-04 |
| `DocumentEventsController` (SSE) | RF-04 |
| `CompleteUploadUseCase` changes | RF-02, RF-05 |
| `IndexingModule` changes | RF-05 |
| Env vars | RF-05, RNF-02 |
| Sem mudança em semantic search | RF-06 |
