# Tasks — api-auth: check de Redis no `/health` + logs de init do Redis

Runner de testes: **Vitest** (`pnpm --filter api-auth test`). Imports de `vitest` (`describe/it/expect/vi`).

---

> **Status:** ✅ T1 e T2 concluídas. Gate verde: 14 test files / 84 tests passando; type-check sem erros nos arquivos da feature.

## T1 — `GET /health` passa a verificar o Redis (FR-01) ✅

- **What:** Alterar `HealthController.health()` para fazer `redis.ping()` e devolver `ReadinessStatus` com `checks.redis`; lançar `ServiceUnavailableException` (503) quando down. Reusar exatamente a lógica já existente em `ready()`.
- **Where:** `apps/api-auth/src/presentation/health/health.controller.ts`
- **Reuses:** padrão do método `ready()` (linhas 29-51); tipos `ReadinessStatus`/`CheckStatus` de `@aira/shared-types`.
- **Depends on:** —
- **Done when:**
  - `health()` é `async`, pinga o Redis e retorna `ReadinessStatus` com `checks.redis: 'ok'` (200) quando ok.
  - Redis down ⇒ `503` com `status: 'down'` e `checks.redis: 'down'`.
  - `ready()` permanece inalterado.
- **Tests:** atualizar `health.controller.spec.ts`:
  - liveness ok agora **chama** `redis.ping` e retorna `checks.redis: 'ok'`.
  - liveness com `ping` rejeitando lança `ServiceUnavailableException` (503) com `checks.redis: 'down'`.
  - (manter os testes de `ready()`).
- **Gate:** `pnpm --filter api-auth test` verde; sem erro de tipo (TS).

---

## T2 — Listeners de evento + logs de init do Redis (FR-02, FR-03, NFR-*) ✅

- **What:** No `useFactory` do provider `'REDIS_CLIENT'`, criar uma instância pino de bootstrap (mesma config do `secret-loader.ts`) e registrar:
  - `client.on('ready', …)` ⇒ `logger.info({ event: 'redis_connected' }, 'Redis connection ready')`.
  - `client.on('error', err …)` ⇒ `logger.error({ event: 'redis_error', err: err.message }, 'Redis connection error')`.
  - Nunca logar `REDIS_URL` (NFR-01). Retornar o mesmo `client`.
- **Where:** `apps/api-auth/src/infrastructure/redis/redis.module.ts`
- **Reuses:** config pino de `apps/api-auth/src/config/secret-loader.ts` (level/base/formatters/timestamp). Considerar extrair p/ helper `config/bootstrap-logger.ts` se ficar duplicado — **decisão na execução** (default: helper compartilhado para não duplicar).
- **Depends on:** —
- **Done when:**
  - Factory anexa os dois listeners antes de retornar o client.
  - Log de sucesso é `info`; log de erro é `error`; ambos JSON estruturado com `service` e `event`.
  - Erro no Redis não derruba o boot.
- **Tests:** novo `redis.module.spec.ts` (ou `redis-init-logging.spec.ts`) — testar a função factory isolada:
  - mockar um client fake com `.on(event, cb)` capturando callbacks; mockar/spy do logger; disparar `ready` ⇒ `logger.info` chamado com `event: 'redis_connected'`; disparar `error` ⇒ `logger.error` chamado com `event: 'redis_error'` e a mensagem; assert que `REDIS_URL` não aparece no payload.
  - Para testar isolado, extrair a lógica de attach dos listeners numa função pura `attachRedisLogging(client, logger)` exportada do módulo (recomendado).
- **Gate:** `pnpm --filter api-auth test` verde; sem erro de tipo (TS).

---

## Ordem / paralelismo

- T1 e T2 são **independentes** (`[P]`) — arquivos disjuntos. Podem ir em paralelo.
- Commits atômicos: 1 commit por task.

## Gate final

- `pnpm --filter api-auth test` (todos os specs) verde.
- Type-check / build do api-auth sem erros.
