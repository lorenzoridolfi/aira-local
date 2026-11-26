# Health Checks Padronizados — Tasks

**Spec**: `./spec.md` · **Design**: `./design.md`
`[P]` = paralelizável (arquivos independentes). Build em pnpm/turbo, node 24.

---

## T1 — Estender contrato em `@aira/shared-types`
- **What**: Adicionar `readinessStatusSchema` + tipos `ReadinessStatus`/`CheckStatus`; reexportar.
- **Where**: `packages/shared-types/src/schemas/health.ts`, `src/types/index.ts`, `src/index.ts`.
- **Depends on**: —
- **Reuses**: `healthStatusSchema` existente (`.extend({ checks })`).
- **Done when**: `pnpm --filter @aira/shared-types build` ok; `ReadinessStatus` e `CheckStatus` exportados.
- **Tests**: smoke do schema (parse ok/erro) se houver suite no pacote; senão coberto via APIs.
- **Gate**: `cd packages/shared-types && pnpm build`
- **Req**: HLTH-02
- **Status**: Pending

## T2 [P] — api-app: readiness + padronização
- **What**: `@Get('health/ready')` com `SELECT 1` via `PrismaService`, 503 se down; remover `src/common/health.ts` e importar de `@aira/shared-types`.
- **Where**: `apps/api-app/src/app.controller.ts`; del `src/common/health.ts`; ajustar `src/app.controller.spec.ts`.
- **Depends on**: T1
- **Reuses**: `PrismaService`, `@Public()`, shared schema.
- **Done when**: `/health` formato shared; `/health/ready` retorna `checks.db` e 503 quando Prisma falha.
- **Tests**: integração em `test/integration/health/health.spec.ts` (supertest + `app-factory`): liveness 200; readiness 200 (db ok) e 503 (db mockado down).
- **Gate**: `cd apps/api-app && pnpm test:vitest && pnpm test:integration`
- **Req**: HLTH-01, HLTH-03, HLTH-04, HLTH-08, HLTH-11
- **Status**: Pending

## T3 [P] — api-auth: readiness (Redis) + padronização
- **What**: `@Get('health/ready')` com `redis.ping()`, 503 se down; liveness importa `HealthStatus` do shared.
- **Where**: `apps/api-auth/src/presentation/health/health.controller.ts` (+ wiring do redis client no módulo do health, se necessário).
- **Depends on**: T1
- **Reuses**: `redis-token.client`/`redis.module`, shared schema.
- **Done when**: `/health/ready` retorna `checks.redis` e 503 quando ping falha.
- **Tests**: `src/presentation/health/health.controller.spec.ts` (Vitest): liveness ok; readiness ok e down (redis mockado).
- **Gate**: `cd apps/api-auth && pnpm test`
- **Req**: HLTH-01, HLTH-03, HLTH-05, HLTH-08, HLTH-11
- **Status**: Pending

## T4 [P] — api-gateway: liveness puro + readiness agregado
- **What**: `GET /health` = liveness do processo (sem fetch). `GET /health/ready` agrega upstreams auth+app+personas via `checkUpstream`; **os 3 são críticos** → qualquer um down ⇒ `status:"down"` + 503.
- **Where**: `apps/api-gateway/src/app.ts` (ou extrair `src/routes/health.ts`); `src/__tests__/health.spec.ts`.
- **Depends on**: T1
- **Reuses**: `checkUpstream`, `GatewayHealthStatus`, `env.API_*_URL`.
- **Done when**: liveness 200 sempre; readiness agrega 3 upstreams; qualquer upstream down ⇒ 503/down.
- **Tests**: estender `health.spec.ts` (Vitest, `fetch` stubbed): todos ok→200; auth down→503; personas down→503.
- **Gate**: `cd apps/api-gateway && pnpm test`
- **Req**: HLTH-01, HLTH-03, HLTH-07, HLTH-08, HLTH-11
- **Status**: Pending

## T5 [P] — api-personas: liveness/readiness alinhados + alias
- **What**: `HealthStatus`/`ReadinessStatus` Pydantic; `/health` no formato shared; `/health/ready` checa DB (503 se down); `/health/db` vira alias.
- **Where**: `apps/api-personas-sinteticas-quali/routes/health.py`, `schemas.py`.
- **Depends on**: — (Python, independente do T1)
- **Reuses**: `get_session`, `text("SELECT 1")` do `health_db` atual.
- **Done when**: `/health` formato novo; `/health/ready` 200/503; `/health/db` segue respondendo.
- **Tests**: `tests/test_health.py` (pytest + `httpx`/TestClient): liveness; readiness ok; readiness down (sessão mockada raises); alias.
- **Gate**: `cd apps/api-personas-sinteticas-quali && pytest tests/test_health.py tests/test_health_db.py`
- **Req**: HLTH-01, HLTH-06, HLTH-08, HLTH-11, HLTH-12
- **Status**: Pending

## T7 — Gate final do monorepo
- **What**: Verificação completa pós-feature.
- **Where**: raiz.
- **Depends on**: T1–T5
- **Done when**: tudo verde.
- **Gate**: `pnpm test && pnpm typecheck && pnpm lint` + pytest do personas.
- **Req**: todos (exceto HLTH-09/10, fora de escopo)
- **Status**: Pending

> **T6 (probes k8s/ALB) removida** — k8s fora de escopo por decisão do usuário (2026-06-15). HLTH-09/HLTH-10 não serão implementados nesta feature.

---

## Ordem de execução

1. **T1** (desbloqueia TS) — sequencial.
2. **T2, T3, T4, T5** em paralelo `[P]` (sub-agentes, 1 por API).
3. **T7** gate final.

## Traceability (Req → Task)

| Req | Task(s) |
| --- | ------- |
| HLTH-01 | T2,T3,T4,T5 |
| HLTH-02 | T1 |
| HLTH-03 | T2,T3,T4 |
| HLTH-04 | T2 |
| HLTH-05 | T3 |
| HLTH-06 | T5 |
| HLTH-07 | T4 |
| HLTH-08 | T2,T3,T4,T5 |
| HLTH-09 | T6 |
| HLTH-10 | T6 |
| HLTH-11 | T2,T3,T4,T5 |
| HLTH-12 | T5 |

**Coverage:** 12/12 mapeados (HLTH-09/10 fora de escopo).

---

## Execução — Resultados (2026-06-15)

| Task | Status | Gate |
| ---- | ------ | ---- |
| T1 shared-types | ✅ Complete | typecheck verde |
| T2 api-app | ✅ Complete | unit `app.controller.spec` verde; integração `test/integration/health/health.spec.ts` **3/3** verde |
| T3 api-auth | ✅ Complete | `pnpm test` **76/76** verde (inclui 3 de health) |
| T4 api-gateway | ✅ Complete | `pnpm test` **79/79** verde; typecheck verde |
| T5 api-personas | ✅ Complete | `pytest` **7/7** verde (test_health.py + test_health_db.py) |
| T7 gate final | ✅ Complete | typecheck/lint dos arquivos de health limpos; falhas restantes são **pré-existentes** |

**Endpoints entregues (todas as 4 APIs):**
- `GET /health` — liveness puro, sempre 200, `{ service, status:'ok', timestamp }`.
- `GET /health/ready` — readiness com dependências; 503 quando `down`.
  - api-app → Prisma `SELECT 1` (`checks.db`) · api-auth → Redis `PING` (`checks.redis`) · api-personas → DB `SELECT 1` (`checks.db`, + alias `/health/db`) · api-gateway → agrega auth+app+personas (os 3 críticos, `checks` por serviço).

**Contrato em `@aira/shared-types`:** `readinessStatusSchema` / `ReadinessStatus` / `CheckStatus`. Duplicata `apps/api-app/src/common/health.ts` removida.

**Notas / desvios:**
- T2 adicionou `@aira/shared-types` (workspace:*) às deps do api-app (não estava declarada) — exigiu `pnpm install` na raiz.
- T5: `/health/db` passou a seguir o contrato padronizado (corpo `ReadinessStatus` em vez de `{detail}`); `test_health_db.py` atualizado para o novo shape.
- T6 (probes k8s/ALB) **removida** — fora de escopo por decisão do usuário.
- Falhas pré-existentes (NÃO relacionadas, confirmadas via `git stash`): teste flaky `complete-upload.usecase.spec.ts` (api-app), integração `pgvector`/`vector_store` (DB de teste sem migração), erros `vi` namespace em specs legados (api-app), lint do api-app/api-auth (config quebrada no projeto).
