# Tasks — Health/readiness na raiz + sob o prefixo

- **Spec:** [spec.md](./spec.md) · **Design:** [design.md](./design.md)
- **Commits:** atômico por serviço. MR mira `develop`.

---

## T-01 — api-auth: health na raiz + sob `/auth` ✅ FEITO

- **What:** Servir `/health[/ready]` (mantido) e `/auth/health[/ready]` (adicionado).
- **Where:** `apps/api-auth/src/presentation/health/health.controller.ts`
  - `@Get('health')` → `@Get(['health', 'auth/health'])`
  - `@Get('health/ready')` → `@Get(['health/ready', 'auth/health/ready'])`
- **Done when:** rotas raiz + `/auth` resolvem; app sobe sem colisão. ✅
- **Gate:** `pnpm --filter api-auth build` ✅ · `pnpm --filter api-auth test` → **84/84** ✅

---

## T-02 — api-personas: health sob `/personas` ✅ FEITO

- **What:** Adicionar mount do health router sob `/personas` (raiz mantida).
- **Where:** `apps/api-personas-sinteticas-quali/main.py`
  - `+ app.include_router(health.router, prefix="/personas")`
- **Done when:** `/health`, `/health/ready`, `/personas/health`, `/personas/health/ready`
  todos registrados. ✅
- **Gate:** introspecção de rotas ✅ · `pytest tests/test_health.py` → **5/5** ✅

---

## T-03 — Validação E2E pós-deploy (AIRA-DEV) ⏳ PENDENTE

- **Depends on:** T-01 e T-02 **merged + deployados** (pipeline GitLab→develop→ECS).
- **Done when (critérios de aceite):**
  - CA-01 `…/auth/health/ready` → 200 (`service:api-auth`, `checks.redis:ok`); `…/health/ready` raiz segue 200.
  - CA-02 `…/personas/health/ready` → 200 (`service:api-personas`, `checks.db:ok`).
  - CA-03 `…/api/health/ready` → 200 com `{api-auth:ok, api-app:ok, api-personas:ok}`.
  - CA-05 alvos dos 3 target groups seguem `healthy` (raiz `/health` intacta).
  - CA-06 logs do api-auth sem novo 404 `/auth/health/ready`.
- **Gate:** CA-01..CA-03 verdes no ambiente.

---

## Estado

- T-01, T-02: **implementados e verificados localmente** (não commitados ainda).
- T-03: aguarda deploy via pipeline (sem acesso local) — você dispara o MR; eu fecho a validação.
