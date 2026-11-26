# RAG Pipeline Local (Node.js) — Tasks

> **Fase**: Tasks | **Feature**: rag-pipeline-local-node  
> **Última atualização**: 2026-06-30

## Resumo

8 tasks, 3 parallelizáveis. Caminho crítico: T1 → T2 → T3 → T4 → T5 → T7 → T8.

```
T1 (env vars) ──┐
                 ├──▶ T3 (dispatcher) ──▶ T5 (rewire upload) ──┐
T2 (event bus) ─┘                                              ├──▶ T7 (module) ──▶ T8 (tests)
                       T4 (SSE controller) ────────────────────┘
                       T6 (retry rewire) ──────────────────────┘
```

---

## T1: Adicionar env vars ao schema

| Campo | Valor |
|-------|-------|
| **O que** | Adicionar `USE_SERVERLESS_RAG_PIPELINE` (boolean, default `false`) e `MAX_CONCURRENT_INDEXING` (number, default `3`) ao `EnvSchema` em `env.ts` |
| **Onde** | `apps/api-app/src/config/env.ts` |
| **Depende de** | — |
| **Req** | RF-05, RNF-02 |
| **Done when** | As vars são parsed pelo Zod schema; app inicia sem erro com e sem elas definidas |
| **Tests** | Typecheck passa (`pnpm --filter api-app typecheck`) |
| **Gate** | `pnpm --filter api-app typecheck` |
| **Status** | `[x]` |

---

## T2: Criar `DocumentEventBus`

| Campo | Valor |
|-------|-------|
| **O que** | Criar service singleton com EventEmitter tipado (`emit`, `on`, `off`) para eventos `DocumentStatusEvent`. Criar `EventsModule` que exporta o bus globalmente. |
| **Onde** | `apps/api-app/src/infrastructure/events/document-event-bus.ts`, `apps/api-app/src/infrastructure/events/events.module.ts` |
| **Depende de** | — |
| **Req** | RF-04 |
| **Done when** | Module exporta `DocumentEventBus`; tipagem correta para `DocumentStatusEvent` |
| **Tests** | Unit test: `emit('status', payload)` → listener recebe payload; `off` remove listener |
| **Gate** | `pnpm --filter api-app test -- document-event-bus` |
| **Status** | `[x]` |

---

## T3: Criar `PipelineDispatcherService`

| Campo | Valor |
|-------|-------|
| **O que** | Service que recebe `ProcessDocumentPipelineInput`, executa pipeline em background via `Semaphore(MAX_CONCURRENT_INDEXING)`, emite eventos de status via `DocumentEventBus` |
| **Onde** | `apps/api-app/src/application/document/pipeline-dispatcher.service.ts` |
| **Depende de** | T1, T2 |
| **Reusa** | `Semaphore` de `infrastructure/storage/semaphore.ts`; `ProcessDocumentPipelineUseCase` existente |
| **Req** | RF-02, RF-03, RNF-01, RNF-02 |
| **Done when** | `dispatch()` retorna `void` (fire-and-forget); pipeline executa em background; emite PROCESSING/INDEXED/FAILED; respeita concurrency limit |
| **Tests** | Unit test com pipeline mockada: (1) dispatch não bloqueia, (2) emite PROCESSING → INDEXED em sucesso, (3) emite PROCESSING → FAILED em erro, (4) respeita semáforo (4° dispatch espera se MAX=3) |
| **Gate** | `pnpm --filter api-app test -- pipeline-dispatcher` |
| **Status** | `[x]` |

---

## T4: Criar `DocumentEventsController` (SSE) [P]

| Campo | Valor |
|-------|-------|
| **O que** | Controller com endpoint `GET /documents/events?workspaceId=X` usando `@Sse()` que filtra eventos do `DocumentEventBus` por workspaceId e retorna `Observable<MessageEvent>` |
| **Onde** | `apps/api-app/src/presentation/documents/document-events.controller.ts` |
| **Depende de** | T2 |
| **Req** | RF-04, RNF-03 |
| **Done when** | Endpoint retorna stream SSE; filtra por workspaceId; formato do payload compatível com websocket dispatcher; cleanup no disconnect |
| **Tests** | Integration test: (1) conecta SSE, emite evento no bus, recebe no stream; (2) filtra workspaceId diferente; (3) formato do payload correto |
| **Gate** | `pnpm --filter api-app test -- document-events.controller` |
| **Status** | `[x]` |

---

## T5: Rewire `CompleteUploadUseCase`

| Campo | Valor |
|-------|-------|
| **O que** | Modificar para usar condicional `USE_SERVERLESS_RAG_PIPELINE`: se `true` → SQS (código atual); se `false` → `PipelineDispatcherService.dispatch()`. Injetar `PipelineDispatcherService` como dependência opcional. |
| **Onde** | `apps/api-app/src/application/upload/complete-upload.usecase.ts` |
| **Depende de** | T3 |
| **Req** | RF-02, RF-03, RF-05 |
| **Done when** | (1) Com flag `false`: não envia SQS, chama dispatcher; (2) Com flag `true`: comportamento idêntico ao atual; (3) HTTP 200 retorna antes da pipeline completar |
| **Tests** | Atualizar spec existente (`complete-upload.usecase.spec.ts`): adicionar cenários para ambos os branches da flag |
| **Gate** | `pnpm --filter api-app test -- complete-upload.usecase` |
| **Status** | `[x]` |

---

## T6: Rewire `RetryIndexingUseCase` [P]

| Campo | Valor |
|-------|-------|
| **O que** | Mesma lógica condicional de T5: se `USE_SERVERLESS_RAG_PIPELINE=false` → dispatch direto em vez de SQS |
| **Onde** | `apps/api-app/src/application/document/retry-indexing.usecase.ts` |
| **Depende de** | T3 |
| **Req** | RF-02, RF-05 |
| **Done when** | Condicional funciona; testes cobrem ambos os branches |
| **Tests** | Atualizar `retry-indexing.usecase.spec.ts` |
| **Gate** | `pnpm --filter api-app test -- retry-indexing.usecase` |
| **Status** | `[x]` |

---

## T7: Refatorar `IndexingModule`

| Campo | Valor |
|-------|-------|
| **O que** | Modificar `IndexingModule.register()` para retornar configuração baseada na flag: (1) Legacy → imports QueueModule + DocumentIndexingWorker (atual); (2) Local → imports TextModule + PersistenceModule + VectorsModule + EventsModule + providers locais. Ambos exportam `INDEXING_SIGNAL_PORT`. |
| **Onde** | `apps/api-app/src/infrastructure/queue/indexing.module.ts` |
| **Depende de** | T3, T4, T5, T6 |
| **Req** | RF-05 |
| **Done when** | (1) Com flag `true`: module registra worker SQS como antes; (2) Com flag `false`: module registra dispatcher + event bus + SSE controller; (3) App inicia sem erro em ambos os modos |
| **Tests** | Test que verifica providers registrados em cada modo |
| **Gate** | `pnpm --filter api-app typecheck && pnpm --filter api-app test -- indexing.module` |
| **Status** | `[x]` |

---

## T8: Smoke test end-to-end (manual/integration)

| Campo | Valor |
|-------|-------|
| **O que** | Validar o fluxo completo localmente: upload PDF → pipeline executa → SSE notifica INDEXED → semantic search retorna chunks |
| **Onde** | Local dev environment |
| **Depende de** | T7 |
| **Req** | RF-01, RF-04, RF-06 |
| **Done when** | (1) Upload completa com 200; (2) SSE stream recebe PROCESSING e INDEXED; (3) `POST /vectors/search` com query retorna resultados do documento indexado |
| **Tests** | Manual ou e2e test se setup disponível |
| **Gate** | `pnpm --filter api-app typecheck && pnpm --filter api-app test` (full suite) |
| **Status** | `[x]` |

---

## Ordem de execução sugerida

```
Fase 1 (paralelo):  T1 + T2           ← sem dependências, criam a base
Fase 2 (sequencial): T3               ← depende de T1+T2
Fase 3 (paralelo):  T4 + T5 + T6     ← T4 depende só de T2; T5/T6 dependem de T3
Fase 4 (sequencial): T7               ← junta tudo no module
Fase 5 (sequencial): T8               ← validação final
```

**Estimativa:** ~4-5h de implementação efetiva (excluindo T8 que depende de infra local rodando).
