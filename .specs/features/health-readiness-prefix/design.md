# Design — Health/readiness na raiz + sob o prefixo (api-auth + api-personas)

- **Spec:** [spec.md](./spec.md)
- **Status:** Implementado (T-01, T-02) — pendente deploy + validação E2E (T-03)

## 1. Visão geral

O readiness agregado do gateway (`apps/api-gateway/src/app.ts:24,111-119`) sonda
`${API_<SVC>_URL}/health/ready` com `API_<SVC>_URL = https://gateway/<prefixo>`. Como o
**ALB roteia `/auth/*` e `/personas/*` direto ao serviço com o prefixo intacto** (spec §2),
cada serviço precisa servir health **na raiz** (target-group health-check `GET /health`) **e**
sob o seu prefixo (probe do agregado). Correção **aditiva**, sem tocar gateway/secret/ALB.

## 2. Componente A — api-auth (NestJS)

`apps/api-auth/src/presentation/health/health.controller.ts` — manter `@Controller()` (raiz)
e usar paths em array:

```diff
- @Get('health')
+ @Get(['health', 'auth/health'])
  async health(): Promise<ReadinessStatus> { return this.checkRedis(); }

- @Get('health/ready')
+ @Get(['health/ready', 'auth/health/ready'])
  async ready(): Promise<ReadinessStatus> { return this.checkRedis(); }
```

- Rotas resultantes: `/health`, `/auth/health`, `/health/ready`, `/auth/health/ready`.
- Corpo (`ReadinessStatus` + `checks.redis`, 503 via `ServiceUnavailableException`) inalterado.
- Sem colisão com `AuthController` (`@Controller('auth')`): paths distintos.
- Raiz preservada → target-group `AiraPl-AuthT` (health-check `GET /health`) segue verde.
- Testes (`health.controller.spec.ts`) chamam os métodos direto → seguem válidos.

## 3. Componente B — api-personas (FastAPI)

**Diretório real:** `apps/api-personas-sinteticas-quali` (build do `.gitlab-ci.yml:37`).
O `routes/health.py` **já tem** `/health`, `/health/ready` (check de DB `SELECT 1`) e
`/health/db`. Só falta montar sob `/personas`:

```diff
  # main.py
  app.include_router(health.router)                     # raiz: /health[/ready] (target group)
+ app.include_router(health.router, prefix="/personas") # /personas/health[/ready] (agregado via ALB)
```

- Rotas resultantes incluem `/health`, `/health/ready`, `/personas/health`,
  `/personas/health/ready` (+ aliases `/health/db`, `/personas/health/db`).
- `ReadinessStatus` (`service/status/timestamp/checks.db`) satisfaz o agregador
  (`body.status === 'ok'`).

## 4. Verificação (executada localmente)

- **api-auth:** `pnpm --filter api-auth build` ✅; `pnpm --filter api-auth test` → 84/84 ✅.
- **api-personas:** introspecção das rotas (raiz + `/personas`) ✅;
  `pytest tests/test_health.py` → 5/5 ✅.

## 5. Riscos

- **Baixo.** Mudanças isoladas e aditivas; raiz `/health` preservada (target group).
- Deploy depende do pipeline GitLab→develop→ECS; a validação E2E (T-03) só fecha após o
  rollout das imagens `api-auth` e `api-personas`.
- Dívida registrada (spec §7.3): a assimetria de roteamento do ALB permanece.

## 6. Rastreabilidade

| Req    | Mudança                                    | Verificação |
| ------ | ------------------------------------------ | ----------- |
| RF-01  | A — `@Get([raiz, 'auth/...'])`             | CA-01       |
| RF-02  | B — `include_router(prefix="/personas")`   | CA-02       |
| RF-03  | A+B (agregado verde)                       | CA-03       |
| RF-04  | A (redis), B (DB `SELECT 1`)               | CA-04       |
| RNF-01 | raiz `/health` mantida nos dois            | CA-05       |
