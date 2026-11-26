# Spec — api-auth: check de Redis no `/health` + logs de init do Redis

**Status:** aguardando aprovação
**Escopo:** Medium (api-auth; ~2 arquivos de código + ~2 de teste)
**App:** `apps/api-auth`

## Contexto

Hoje na api-auth:

- `GET /health` é **liveness puro**: retorna sempre `200` com `{ service, status, timestamp }`, sem nenhum I/O (não toca o Redis). Tipo de retorno: `HealthStatus` (`@aira/shared-types`).
- `GET /health/ready` é **readiness**: já faz `redis.ping()` e retorna `503` (`ServiceUnavailableException`) com `checks.redis: 'down'` quando o Redis está indisponível. Tipo: `ReadinessStatus`.
- O cliente Redis (`ioredis`) é instanciado em `RedisModule` via `useFactory: () => new Redis(env.REDIS_URL)` — **sem nenhum listener de evento** (`connect`/`ready`/`error`).
- Logging: Pino (`nestjs-pino`) → JSON em **stdout** → **Fluent Bit → CloudWatch**. Não há SDK do CloudWatch no código. `secret-loader.ts` já estabelece o precedente de instância **pino de bootstrap** (antes do Nest/LoggerModule estar disponível).

## Decisões do usuário (gray areas resolvidas)

- **D1 — Onde verificar o Redis:** adicionar `checks.redis` ao próprio `GET /health` (não apenas no `/health/ready`). Aceito o trade-off de que liveness passa a depender do Redis.
- **D2 — Logs no CloudWatch:** via **listeners de evento + Pino** (`stdout → Fluent Bit`). Sem SDK/transport explícito, sem nova dependência.

## Requisitos

### FR-01 — `GET /health` verifica o Redis
- `GET /health` passa a executar `redis.ping()` e a incluir `checks.redis: 'ok' | 'down'` no body.
- Redis ok ⇒ `200` com `status: 'ok'` e `checks.redis: 'ok'`.
- Redis down ⇒ `503` (`ServiceUnavailableException`) com `status: 'down'` e `checks.redis: 'down'`, no mesmo formato `ReadinessStatus`.
- O contrato de `GET /health/ready` **não muda**.

### FR-02 — Log estruturado de sucesso na conexão do Redis
- Quando a conexão do Redis fica pronta (evento `ready`), registrar um log **nível info** em JSON estruturado, incluindo `service: 'api-auth'` e um identificador do evento (ex.: `event: 'redis_connected'`).
- Deve sair em stdout no mesmo formato dos demais logs (capturável pelo Fluent Bit → CloudWatch).

### FR-03 — Log estruturado de erro na conexão do Redis
- Quando ocorre erro de conexão do Redis (evento `error`), registrar um log **nível error** em JSON estruturado, incluindo `service`, `event: 'redis_error'` e a mensagem/erro do ioredis.
- O log de erro **não pode derrubar o boot** (ioredis reconecta sozinho; apenas registramos).

### NFR-01 — Sem PII, sem segredos
- Nunca logar `REDIS_URL` completa (pode conter credenciais) nem qualquer PII. Apenas metadados do evento e mensagem de erro.

### NFR-02 — Sem nova dependência
- Reusar `pino` (já presente) e `ioredis` (já presente). Nenhuma lib nova.

### NFR-03 — Consistência de formato de log
- A instância de log deve usar a mesma config base do `app.module`/`secret-loader` (`base: { service }`, `formatters.level`, `timestamp` ISO).

## Fora de escopo

- Métricas/latência do Redis, health-check de outras dependências, e transport direto de CloudWatch (SDK).
- Mudanças no `/health/ready`.

## Nota de design (a confirmar na execução)

Com FR-01, `GET /health` e `GET /health/ready` passam a ter comportamento quase idêntico (ambos pingam o Redis e devolvem `ReadinessStatus`/503). Isso é redundante mas atende ao pedido literal (D1). A diferença de intenção (liveness vs readiness) deixa de existir para o Redis. Mantido por decisão explícita do usuário.

## Traceabilidade

| Req    | Arquivo(s) alvo |
|--------|-----------------|
| FR-01  | `apps/api-auth/src/presentation/health/health.controller.ts` (+ `.spec.ts`) |
| FR-02/03 | `apps/api-auth/src/infrastructure/redis/redis.module.ts` (+ novo `.spec.ts`) |
| NFR-*  | ambos |
