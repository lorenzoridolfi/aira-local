# Tasks: Polling Sob Demanda do IndexingModule

## Grafo de Dependencias

```
T1 (env) ──────┐
T2 (port) ─────┼──▶ T4 (worker) ──▶ T5 (indexing module) ──▶ T7 (app.module)
T3 (noop) ─────┘          │
                           ▼
                    T6 (use cases) ──▶ T8 (testes use cases)
                           │
                           ▼
                    T9 (.env local)
                           │
                           ▼
                    T10 (validacao)
```

**Parallelizaveis:** T1, T2, T3 podem rodar em paralelo (sem dependencia entre si).

---

## T1: Adicionar ENABLE_INDEXING_WORKER ao schema de env

**O que:** Adicionar variavel `ENABLE_INDEXING_WORKER` ao schema Zod em `env.ts`
**Onde:** `apps/api-app/src/config/env.ts`
**Depende de:** —
**REQ:** REQ-4

**Implementacao:**
- Adicionar `ENABLE_INDEXING_WORKER: z.coerce.boolean().default(false)` no `EnvSchema`
- Posicionar logo apos `SQS_AI_QUEUE_URL` (agrupamento logico)

**Done when:**
- Schema valida com e sem a variavel definida
- Default e `false`
- `env.ENABLE_INDEXING_WORKER` tipado como `boolean`

**Gate:** `npx vitest run apps/api-app/src/config --passWithNoTests`

**Status:** [x]

---

## T2: Criar IndexingSignalPort

**O que:** Criar interface `IndexingSignalPort` e token de injecao na camada de application ports
**Onde:** `apps/api-app/src/application/ports/indexing-signal.port.ts`
**Depende de:** —
**REQ:** REQ-2, REQ-3

**Implementacao:**
```typescript
export interface IndexingSignalPort {
  notifyWork(): void;
}

export const INDEXING_SIGNAL_PORT = Symbol('IndexingSignalPort');
```

**Done when:**
- Arquivo existe com interface e symbol exportados
- Nenhum import circular introduzido

**Gate:** `npx tsc --noEmit -p apps/api-app/tsconfig.json`

**Status:** [x]

---

## T3: Criar NoopIndexingSignal

**O que:** Criar implementacao vazia do `IndexingSignalPort` para quando worker esta desabilitado
**Onde:** `apps/api-app/src/infrastructure/queue/noop-indexing-signal.ts`
**Depende de:** T2
**REQ:** REQ-1, REQ-4

**Implementacao:**
```typescript
import { Injectable } from '@nestjs/common';
import type { IndexingSignalPort } from '../../application/ports/indexing-signal.port';

@Injectable()
export class NoopIndexingSignal implements IndexingSignalPort {
  notifyWork(): void {}
}
```

**Done when:**
- Classe existe, implementa a interface, decorada com `@Injectable()`
- Metodo `notifyWork()` nao faz nada

**Gate:** `npx tsc --noEmit -p apps/api-app/tsconfig.json`

**Status:** [x]

---

## T4: Refatorar DocumentIndexingWorker para on-demand

**O que:** Remover auto-start no `onModuleInit`, implementar `IndexingSignalPort`, adicionar logica de idle auto-stop
**Onde:** `apps/api-app/src/infrastructure/queue/document-indexing.worker.ts`
**Depende de:** T2
**REQ:** REQ-1, REQ-2, REQ-6

**Implementacao:**
1. Remover `implements OnModuleInit` (manter `OnModuleDestroy`)
2. Adicionar `implements IndexingSignalPort`
3. Remover corpo do `onModuleInit` (remover metodo inteiro)
4. Adicionar `private idleCount = 0` e `private readonly IDLE_THRESHOLD = 3`
5. Adicionar metodo publico `notifyWork()`:
   - Se `polling = true`, retorna (ja ativo)
   - Se `!env.SQS_AI_QUEUE_URL`, loga warn e retorna
   - Seta `idleCount = 0`, `polling = true`, chama `this.poll()`
6. Em `processMessages()`, apos verificar `!response.Messages?.length`:
   - Incrementa `idleCount`
   - Se `idleCount >= IDLE_THRESHOLD`, seta `polling = false`, loga info, retorna
   - Senao, continua poll normalmente
7. Quando ha mensagens: resetar `idleCount = 0`

**Done when:**
- Worker NAO inicia polling no boot
- `notifyWork()` inicia polling
- Polling para apos 3 respostas vazias consecutivas
- `notifyWork()` durante polling ativo = noop
- `onModuleDestroy` ainda para o polling gracefully

**Gate:** `npx vitest run apps/api-app/src/infrastructure/queue`

**Status:** [x]

---

## T5: Converter IndexingModule para modulo dinamico

**O que:** Transformar `IndexingModule` em modulo dinamico com `register()` que usa `ENABLE_INDEXING_WORKER` para decidir providers
**Onde:** `apps/api-app/src/infrastructure/queue/indexing.module.ts`
**Depende de:** T1, T3, T4
**REQ:** REQ-1, REQ-4

**Implementacao:**
1. Importar `env`, `INDEXING_SIGNAL_PORT`, `NoopIndexingSignal`, `DocumentIndexingWorker`, etc.
2. Adicionar metodo estatico `register()` que retorna `DynamicModule`
3. Quando `!env.ENABLE_INDEXING_WORKER || !env.SQS_AI_QUEUE_URL`:
   - Retorna modulo com `NoopIndexingSignal` como provider de `INDEXING_SIGNAL_PORT`
   - `global: true`, exporta `INDEXING_SIGNAL_PORT`
4. Quando habilitado:
   - Retorna modulo completo com imports (QueueModule, TextModule, etc.)
   - Worker como provider + `{ provide: INDEXING_SIGNAL_PORT, useExisting: DocumentIndexingWorker }`
   - `global: true`, exporta `INDEXING_SIGNAL_PORT`

**Done when:**
- `IndexingModule.register()` retorna DynamicModule
- Com flag=false: apenas NoopIndexingSignal instanciado
- Com flag=true + SQS_AI_QUEUE_URL: worker completo instanciado
- Modulo e global (disponivel em toda app sem import explicito)

**Gate:** `npx tsc --noEmit -p apps/api-app/tsconfig.json`

**Status:** [x]

---

## T6: Integrar notifyWork() nos use cases produtores

**O que:** Injetar `INDEXING_SIGNAL_PORT` em `CompleteUploadUseCase` e `RetryIndexingUseCase`, chamar `notifyWork()` apos publicar na fila
**Onde:**
- `apps/api-app/src/application/upload/complete-upload.usecase.ts`
- `apps/api-app/src/application/document/retry-indexing.usecase.ts`
**Depende de:** T2, T5
**REQ:** REQ-2

**Implementacao:**
1. Em ambos os use cases:
   - Adicionar `@Inject(INDEXING_SIGNAL_PORT) private readonly indexingSignal: IndexingSignalPort` no constructor
   - Apos `await this.queue.send(...)`, chamar `this.indexingSignal.notifyWork()`
2. Manter o guard `if (env.SQS_AI_QUEUE_URL)` existente — `notifyWork()` fica dentro do if

**Done when:**
- Ambos use cases injetam e chamam `notifyWork()` apos publish
- Logica de publish nao foi alterada
- Sem `notifyWork()` fora do guard de `SQS_AI_QUEUE_URL`

**Gate:** `npx tsc --noEmit -p apps/api-app/tsconfig.json`

**Status:** [x]

---

## T7: Atualizar AppModule

**O que:** Substituir `IndexingModule` estatico por `IndexingModule.register()` no AppModule
**Onde:** `apps/api-app/src/app.module.ts`
**Depende de:** T5
**REQ:** REQ-1

**Implementacao:**
- Trocar `IndexingModule` por `IndexingModule.register()` no array `imports`

**Done when:**
- AppModule usa `IndexingModule.register()`
- App compila sem erros

**Gate:** `npx tsc --noEmit -p apps/api-app/tsconfig.json`

**Status:** [x]

---

## T8: Atualizar testes dos use cases

**O que:** Adicionar mock de `INDEXING_SIGNAL_PORT` nos testes de `CompleteUploadUseCase` e `RetryIndexingUseCase`
**Onde:**
- `apps/api-app/src/application/upload/__tests__/complete-upload.usecase.spec.ts`
- `apps/api-app/src/application/document/__tests__/retry-indexing.usecase.spec.ts`
**Depende de:** T6
**REQ:** REQ-5

**Implementacao:**
1. Criar mock: `const mockIndexingSignal = { notifyWork: vi.fn() }`
2. Registrar no setup do teste com token `INDEXING_SIGNAL_PORT`
3. Adicionar assertion: `expect(mockIndexingSignal.notifyWork).toHaveBeenCalled()` nos cenarios que publicam na fila
4. Adicionar assertion negativa nos cenarios onde SQS_AI_QUEUE_URL nao esta definida

**Done when:**
- Testes existentes continuam passando
- Novos assertions verificam chamada a `notifyWork()`
- Mock adequado previne erros de injecao

**Gate:** `npx vitest run apps/api-app/src/application/upload/__tests__ apps/api-app/src/application/document/__tests__`

**Status:** [x]

---

## T9: Atualizar .env local

**O que:** Adicionar `ENABLE_INDEXING_WORKER=false` ao `.env` do api-app e atualizar `bootstrap-local.mjs`
**Onde:**
- `apps/api-app/.env`
- `scripts/dev/bootstrap-local.mjs`
**Depende de:** T1
**REQ:** REQ-4

**Implementacao:**
1. Em `.env`: adicionar `ENABLE_INDEXING_WORKER=false` (comentario explicativo opcional)
2. Em `bootstrap-local.mjs`: adicionar `ENABLE_INDEXING_WORKER: existingEnv.ENABLE_INDEXING_WORKER ?? 'true'` no bloco que gera env para quando provisiona AWS local (quem provisiona a fila provavelmente quer o worker)

**Done when:**
- `.env` tem a variavel com valor `false`
- `bootstrap-local.mjs` seta `true` quando provisionando recursos AWS

**Gate:** Manual — verificar que app inicia sem erros SQS

**Status:** [x]

---

## T10: Validacao end-to-end

**O que:** Validar que toda a suite de testes passa e que o app inicia sem erros SQS
**Onde:** Raiz do projeto
**Depende de:** T7, T8, T9
**REQ:** REQ-5, REQ-6

**Verificacoes:**
1. `npx vitest run --project api-app` — todos os testes passam
2. `npx tsc --noEmit -p apps/api-app/tsconfig.json` — zero erros de tipo
3. Iniciar `api-app` sem `ENABLE_INDEXING_WORKER` → zero logs de erro SQS
4. Iniciar `api-app` com `ENABLE_INDEXING_WORKER=true` sem fila existente → worker registrado mas nao faz polling (aguarda `notifyWork()`)

**Done when:**
- Zero erros de compilacao
- Zero testes falhando
- Zero erros SQS no boot do app
- Comportamento on-demand confirmado

**Gate:** Full test suite + manual boot verification

**Status:** [x]

---

## Resumo

| Task | Descricao | Deps | Parallelizavel |
|------|-----------|------|----------------|
| T1 | Env var ENABLE_INDEXING_WORKER | — | [P] com T2, T3 |
| T2 | Port IndexingSignalPort | — | [P] com T1, T3 |
| T3 | NoopIndexingSignal | T2 | — |
| T4 | Refatorar worker on-demand | T2 | — |
| T5 | IndexingModule dinamico | T1, T3, T4 | — |
| T6 | Integrar notifyWork() nos use cases | T2, T5 | — |
| T7 | Atualizar AppModule | T5 | [P] com T6 |
| T8 | Atualizar testes use cases | T6 | — |
| T9 | Atualizar .env + bootstrap | T1 | [P] com T4-T8 |
| T10 | Validacao e2e | T7, T8, T9 | — |
