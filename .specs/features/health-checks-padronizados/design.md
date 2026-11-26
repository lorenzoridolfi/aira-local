# Health Checks Padronizados — Design

**Spec**: `.specs/features/health-checks-padronizados/spec.md`
**Status**: Draft

---

## Architecture Overview

Contrato único em duas rotas por API:

- `GET /health` → **liveness**: processo vivo. Sempre `200`, payload `{ service, status:"ok", timestamp }`. Sem I/O de dependência.
- `GET /health/ready` → **readiness**: dependências críticas. `200` (`ok`/`degraded`) ou `503` (`down`). Payload `{ service, status, timestamp, checks: {...} }`.

```mermaid
graph TD
    LB[ALB / k8s probes] -->|liveness| H1[/health]
    LB -->|readiness| H2[/health/ready]
    subgraph api-gateway
      H2 --> GW[checkUpstream x3]
    end
    GW -->|/health/ready| AUTH[api-auth]
    GW -->|/health/ready| APP[api-app]
    GW -->|/health/ready| PERS[api-personas]
    AUTH --> R[(Redis)]
    APP --> DB[(Prisma/Postgres)]
    PERS --> DBP[(Postgres)]
```

O contrato de dados vive em `@aira/shared-types` (`healthStatusSchema`), reusado pelas 3 APIs TS; o api-personas espelha a forma em Pydantic (não há import cross-language).

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| `healthStatusSchema` / `HealthStatus` | `packages/shared-types/src/schemas/health.ts` | Fonte da verdade do payload; **remover** o duplicado `apps/api-app/src/common/health.ts` e importar do pacote |
| `AppController` (`@Get('health')`, `@Public`) | `apps/api-app/src/app.controller.ts` | Estender com `health/ready`; já é `@Public()` |
| `PrismaService` | `apps/api-app/src/infrastructure/prisma/prisma.service.ts` | `SELECT 1` para readiness do api-app |
| `HealthController` | `apps/api-auth/src/presentation/health/health.controller.ts` | Estender com `health/ready` |
| `redis-token.client` / `redis.module` | `apps/api-auth/src/infrastructure/redis/` | `PING` para readiness do api-auth |
| `checkUpstream` + `GatewayHealthStatus` | `apps/api-gateway/src/app.ts` | Estender para agregar app+personas (já há `API_APP_URL`, `API_PERSONAS_URL` em `config/env.ts`) |
| `health_db` + `get_session` | `apps/api-personas-sinteticas-quali/routes/health.py` | Base do readiness; renomear semântica para `/health/ready`, manter `/health/db` como alias |
| `health.spec.ts` (gateway) | `apps/api-gateway/src/__tests__/health.spec.ts` | Padrão de teste a espelhar |
| `app-factory.ts` (NestJS test) | `apps/api-app/test/integration/helpers/app-factory.ts` | Factory para testes de integração api-app |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| Postgres (api-app) | `prisma.$queryRaw\`SELECT 1\`` com timeout |
| Redis (api-auth) | `redis.ping()` via client existente |
| Postgres (personas) | `session.execute(text("SELECT 1"))` (já existe) |
| Upstreams (gateway) | `fetch(url + '/health/ready')` com `AbortSignal.timeout(3000)` |
| k8s/ALB | `infra/k8s/*.yaml` httpGet probes + `10-ingress.yaml` healthcheck-path |

---

## Components

### `@aira/shared-types` — schema de readiness (extensão)
- **Purpose**: Estender o contrato com a forma de readiness (checks).
- **Location**: `packages/shared-types/src/schemas/health.ts`
- **Interfaces**:
  - `healthStatusSchema` (mantido) — liveness `{ service, status, timestamp }`.
  - `readinessStatusSchema` (novo) — `healthStatusSchema.extend({ checks: z.record(z.enum(['ok','down'])) })`.
  - `CheckStatus = 'ok' | 'down'`.
- **Dependencies**: zod (já presente).
- **Reuses**: `healthStatusSchema` existente.

### api-app — readiness controller
- **Purpose**: liveness (já existe) + readiness com Prisma.
- **Location**: `apps/api-app/src/app.controller.ts` (+ `health/ready`); remover `src/common/health.ts`.
- **Interfaces**: `@Get('health/ready') ready(): Promise<ReadinessStatus>` — injeta `PrismaService`, roda `SELECT 1`, monta `checks.db`, lança `ServiceUnavailableException` (503) se down.
- **Dependencies**: `PrismaService`, `@aira/shared-types`.
- **Reuses**: `@Public()`, `PrismaService`.

### api-auth — readiness controller
- **Purpose**: liveness (já existe) + readiness com Redis.
- **Location**: `apps/api-auth/src/presentation/health/health.controller.ts`.
- **Interfaces**: `@Get('health/ready') ready()` — `redis.ping()`, monta `checks.redis`, 503 se down. Padronizar liveness para importar `HealthStatus` do shared.
- **Dependencies**: redis client (via `redis.module`), `@aira/shared-types`.
- **Reuses**: `HealthController` existente, redis client.

### api-gateway — readiness agregado
- **Purpose**: liveness do processo + readiness agregando 3 upstreams.
- **Location**: `apps/api-gateway/src/app.ts` (ou extrair p/ `src/routes/health.ts`).
- **Interfaces**: `GET /health` (liveness do gateway, sem fetch) e `GET /health/ready` (fetch nos 3 upstreams). `status`: `ok` se todos ok; `down`+503 se **qualquer** upstream falha (os 3 são críticos).
- **Dependencies**: `env.API_AUTH_URL/API_APP_URL/API_PERSONAS_URL`, `checkUpstream`.
- **Reuses**: `checkUpstream`, `GatewayHealthStatus`.
- **Decisão (confirmada 2026-06-15)**: os 3 upstreams (auth, app, personas) são críticos — qualquer um down ⇒ 503.

### api-personas — liveness/readiness alinhados
- **Purpose**: alinhar forma ao contrato; readiness checa DB.
- **Location**: `apps/api-personas-sinteticas-quali/routes/health.py` + `schemas.py`.
- **Interfaces**:
  - `GET /health` → `{ service:"api-personas", status:"ok", timestamp }` (novo modelo Pydantic `HealthStatus`).
  - `GET /health/ready` → `{ service, status, timestamp, checks:{db} }`, 503 se down.
  - `GET /health/db` → alias mantido (reusa lógica de ready).
- **Dependencies**: `get_session`, sqlalchemy `text`.
- **Reuses**: `health_db` atual.

### infra/k8s — probes HTTP
- **Purpose**: ativar detecção HTTP.
- **Location**: `infra/k8s/{api-app,api-auth,api-gateway,api-personas}.yaml`, `infra/k8s/10-ingress.yaml`.
- **Interfaces**: `livenessProbe.httpGet{path:/health,port}`, `readinessProbe.httpGet{path:/health/ready,port}`; ingress `healthcheck-path: /health`.
- **Reuses**: blocos de probe existentes (substituir `tcpSocket`).

---

## Data Models

```typescript
// @aira/shared-types
type CheckStatus = 'ok' | 'down';

interface HealthStatus {            // liveness (existente)
  service: string;
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;                // ISO-8601
}

interface ReadinessStatus extends HealthStatus {
  checks: Record<string, CheckStatus>;   // ex.: { db: 'ok' } | { redis: 'down' } | { 'api-auth': 'ok', ... }
}
```

```python
# api-personas (Pydantic, espelho)
class HealthStatus(BaseModel):
    service: str
    status: Literal["ok", "degraded", "down"]
    timestamp: str

class ReadinessStatus(HealthStatus):
    checks: dict[str, Literal["ok", "down"]]
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Dependência crítica down (DB/Redis) | check = `down`, status `down`, HTTP `503` | k8s tira pod do balanceamento |
| Timeout do check (>3s) | trata como `down` (não pendura request) | readiness falha rápido |
| Upstream não-crítico do gateway down | `degraded`, HTTP `200` | pod segue servindo |
| Exceção inesperada no check | captura, marca `down`, nunca `500` | resposta estruturada |

---

## Tech Decisions

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Separar liveness × readiness | Duas rotas (`/health`, `/health/ready`) | Padrão k8s; liveness não pode depender de DB (senão reinicia pod por falha externa) |
| Fonte do contrato | `@aira/shared-types` (TS) + espelho Pydantic | Evita drift entre as 3 APIs TS; Python não importa TS |
| `/health` permanece "sempre ok" | Mantido (compat retroativa) | Não quebra gateway/ingress atuais; readiness assume a checagem |
| Criticidade no gateway | os 3 upstreams críticos | decisão do usuário (2026-06-15): qualquer upstream down ⇒ readiness 503 |
| k8s/ALB probes | fora de escopo | decisão do usuário (2026-06-15): sem alterações em infra/k8s nesta feature |
| `/health/db` no personas | Mantido como alias | Compat com checagens existentes |

---

## Tips / Notas de risco

- `src/common/health.ts` (api-app) é duplicata do shared — removê-lo é parte da padronização (ajustar import em `app.controller.ts` e `app.controller.spec.ts`).
- api-auth não tem `APP_GUARD` global; `HealthController` já é acessível sem token — só padronizar o payload.
- Confirmar com o usuário: (1) criticidade dos upstreams no gateway; (2) se `/health` deve permanecer liveness puro (recomendado) ou passar a checar deps.
