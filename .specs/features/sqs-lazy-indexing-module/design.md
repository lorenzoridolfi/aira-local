# Design: Polling Sob Demanda do IndexingModule

## Visao Geral

O worker de indexacao deve transicionar de "polling infinito desde o boot" para "polling on-demand com auto-stop". O desafio principal e que os produtores (CompleteUploadUseCase, RetryIndexingUseCase) vivem em modulos diferentes do consumidor (DocumentIndexingWorker), entao precisamos de uma abstracao para fazer o `wakeUp()` sem dependencia circular.

## Mapa de Dependencias Atual

```
AppModule
├── UploadsModule        → QueueModule (publish: CompleteUploadUseCase)
├── WorkspacesModule     → QueueModule (publish: RetryIndexingUseCase, DeleteDocumentUseCase)
├── DocumentsModule      → QueueModule (publish: UpdateDocumentStatusUseCase)
├── IndexingModule       → QueueModule, TextModule, PersistenceModule, VectorsModule
│     └── DocumentIndexingWorker (consumer: polls SQS)
└── ... outros modulos
```

**Problema:** UploadsModule e WorkspacesModule precisam chamar `wakeUp()` no worker, mas nao importam `IndexingModule`. Injetar o worker diretamente criaria dependencia circular.

## Decisao de Design: Port IndexingSignal

Criar um port (interface) na camada `application/ports` que abstrai o sinal de "ha trabalho pendente". O worker implementa esse port; os use cases dependem apenas da interface.

### Componentes

```
application/ports/
  └── indexing-signal.port.ts    ← NOVO: interface + token

infrastructure/queue/
  ├── indexing.module.ts         ← ALTERADO: modulo dinamico com register()
  ├── document-indexing.worker.ts ← ALTERADO: implements IndexingSignalPort, remove onModuleInit auto-start
  └── noop-indexing-signal.ts    ← NOVO: implementacao vazia para quando worker esta desabilitado

app.module.ts                    ← ALTERADO: IndexingModule.register()
config/env.ts                    ← ALTERADO: +ENABLE_INDEXING_WORKER
```

### Diagrama de Fluxo

```
┌─────────────────┐     ┌──────────────────────┐     ┌──────────────────────┐
│ CompleteUpload   │     │  IndexingSignalPort   │     │ DocumentIndexingWorker│
│ UseCase          │────▶│  (interface)          │◀────│ (implementacao)       │
│                  │     │  .notifyWork()        │     │ .notifyWork() → poll  │
└─────────────────┘     └──────────────────────┘     └──────────────────────┘
                                  ▲
┌─────────────────┐              │
│ RetryIndexing   │──────────────┘
│ UseCase          │
└─────────────────┘

Quando ENABLE_INDEXING_WORKER=false:
┌──────────────────────┐
│ NoopIndexingSignal    │  ← .notifyWork() = no-op
│ (implementacao vazia) │
└──────────────────────┘
```

## Detalhamento dos Componentes

### 1. IndexingSignalPort (novo)

```typescript
// apps/api-app/src/application/ports/indexing-signal.port.ts

export interface IndexingSignalPort {
  notifyWork(): void;
}

export const INDEXING_SIGNAL_PORT = Symbol('IndexingSignalPort');
```

Metodo `notifyWork()` e fire-and-forget (void, nao async). O producer nao precisa esperar o worker iniciar.

### 2. DocumentIndexingWorker (alterado)

```typescript
// Mudancas:
// - Remove auto-start no onModuleInit
// - Implementa IndexingSignalPort
// - Adiciona logica de idle auto-stop

@Injectable()
export class DocumentIndexingWorker implements OnModuleDestroy, IndexingSignalPort {
  private polling = false;
  private idleCount = 0;
  private readonly IDLE_THRESHOLD = 3;

  // Chamado pelos producers via port
  notifyWork(): void {
    if (this.polling) return;
    this.idleCount = 0;
    this.polling = true;
    this.logger.info('waking up — starting SQS polling');
    this.poll();
  }

  // Logica de auto-stop dentro de processMessages()
  private async processMessages(): Promise<void> {
    const response = await this.sqs.send(...);

    if (!response.Messages?.length) {
      this.idleCount++;
      if (this.idleCount >= this.IDLE_THRESHOLD) {
        this.polling = false;
        this.logger.info('queue drained after %d empty polls — stopping', this.IDLE_THRESHOLD);
        return;
      }
    } else {
      this.idleCount = 0;
      // processar mensagens normalmente...
    }
  }
}
```

**Idle threshold:** 3 polls vazios * WaitTimeSeconds(10s) = ~30s sem mensagens antes de parar. Isso garante que nao para prematuramente durante batch processing (Step Functions pode levar minutos, mas mensagens novas entram antes do threshold).

### 3. NoopIndexingSignal (novo)

```typescript
// apps/api-app/src/infrastructure/queue/noop-indexing-signal.ts

@Injectable()
export class NoopIndexingSignal implements IndexingSignalPort {
  notifyWork(): void {
    // Worker desabilitado — ignora sinal
  }
}
```

### 4. IndexingModule (alterado para dinamico)

```typescript
@Module({})
export class IndexingModule {
  static register(): DynamicModule {
    if (!env.ENABLE_INDEXING_WORKER || !env.SQS_AI_QUEUE_URL) {
      // Worker desabilitado: exporta apenas o NoopIndexingSignal
      return {
        module: IndexingModule,
        providers: [
          { provide: INDEXING_SIGNAL_PORT, useClass: NoopIndexingSignal },
        ],
        exports: [INDEXING_SIGNAL_PORT],
        global: true,
      };
    }

    // Worker habilitado: registra worker completo como implementacao do port
    return {
      module: IndexingModule,
      imports: [QueueModule, TextModule, PersistenceModule, VectorsModule],
      providers: [
        DocumentIndexingWorker,
        ProcessDocumentPipelineUseCase,
        { provide: INDEXING_SIGNAL_PORT, useExisting: DocumentIndexingWorker },
      ],
      exports: [INDEXING_SIGNAL_PORT],
      global: true,
    };
  }
}
```

**`global: true`**: O port fica disponivel em todos os modulos sem precisar importar `IndexingModule` explicitamente em `UploadsModule` e `WorkspacesModule`. Isso evita dependencias circulares e nao polui os imports dos modulos consumidores.

### 5. Use Cases Produtores (alterados)

```typescript
// complete-upload.usecase.ts — exemplo
@Injectable()
export class CompleteUploadUseCase {
  constructor(
    // ... deps existentes
    @Inject(INDEXING_SIGNAL_PORT) private readonly indexingSignal: IndexingSignalPort,
  ) {}

  async execute(input: CompleteUploadInput): Promise<CompleteUploadOutput> {
    // ... logica existente ...
    if (env.SQS_AI_QUEUE_URL) {
      await this.queue.send(env.SQS_AI_QUEUE_URL, { ... });
      this.indexingSignal.notifyWork();
    }
    // ...
  }
}
```

Mesmo padrao para `RetryIndexingUseCase`.

### 6. env.ts (alterado)

```typescript
ENABLE_INDEXING_WORKER: z.coerce.boolean().default(false),
```

Default `false` — em dev local o worker nao inicia a menos que explicitamente habilitado.

## Decisoes de Design

| Decisao | Alternativa Rejeitada | Justificativa |
|---------|----------------------|---------------|
| Port + global module | Injetar worker diretamente nos use cases | Evita dependencia circular entre modulos |
| `global: true` no IndexingModule | Importar IndexingModule em UploadsModule/WorkspacesModule | Menos invasivo — nao altera imports de 3 modulos |
| Noop como implementacao default | Optional injection (`@Optional()`) | Mais seguro — nunca ha null; comportamento explicito |
| `notifyWork()` void (fire-and-forget) | Async + await no use case | Producer nao deve bloquear esperando consumer; SQS ja garante entrega |
| Idle threshold = 3 polls | Timer fixo / evento de callback | Simples, deterministico, usa o proprio WaitTimeSeconds do SQS como backoff natural |
| `ENABLE_INDEXING_WORKER` default false | Default true com guard de env | Fail-safe: nao consome se nao explicitamente habilitado |

## Impacto em Testes

| Teste | Impacto |
|-------|---------|
| `complete-upload.usecase.spec.ts` | Adicionar mock de `INDEXING_SIGNAL_PORT` |
| `retry-indexing.usecase.spec.ts` | Adicionar mock de `INDEXING_SIGNAL_PORT` |
| `document-indexing.worker.ts` (novo teste) | Testar: notifyWork() inicia polling; idle auto-stop; notifyWork() durante polling = noop |
| E2E | Nenhum impacto (worker habilitado normalmente em E2E) |

## Diagrama de Sequencia: Ciclo Completo

```
Usuario          CompleteUpload       SQS Queue       Worker           StepFunctions
  │                    │                  │              │                    │
  │── upload done ────▶│                  │              │                    │
  │                    │── send msg ─────▶│              │                    │
  │                    │── notifyWork() ─────────────────▶│ (inicia polling)  │
  │                    │                  │              │                    │
  │                    │                  │◀── poll ─────│                    │
  │                    │                  │── msg ──────▶│                    │
  │                    │                  │              │── startExec ──────▶│
  │                    │                  │              │                    │
  │                    │                  │              │  ... RAG pipeline ...
  │                    │                  │              │                    │
  │                    │                  │◀── poll ─────│ (idle 1)           │
  │                    │                  │── empty ────▶│                    │
  │                    │                  │◀── poll ─────│ (idle 2)           │
  │                    │                  │── empty ────▶│                    │
  │                    │                  │◀── poll ─────│ (idle 3 = STOP)    │
  │                    │                  │── empty ────▶│── para polling     │
  │                    │                  │              │                    │
```

## Checklist Pre-Implementacao

- [x] Nenhuma dependencia circular introduzida (port na camada application)
- [x] QueueModule continua disponivel para publish (nao alterado)
- [x] Worker desabilitado = zero instanciacao de deps pesadas
- [x] Comportamento identico ao atual quando worker esta habilitado E ha mensagens
- [x] Testes existentes precisam apenas de mock adicional (nao reescrita)
