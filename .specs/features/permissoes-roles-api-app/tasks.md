# Permissões por role no `api-app` (RBAC end-to-end) Tasks

**Design**: `.specs/features/permissoes-roles-api-app/design.md`
**Spec**: `.specs/features/permissoes-roles-api-app/spec.md`
**Status**: Done

> **Convenções de teste** (não há `TESTING.md`; derivado do código):
> - **unit** (co-located em `__tests__/*.spec.ts`) → gate **quick**: `pnpm --filter api-app test && pnpm --filter api-app typecheck`
> - **e2e** (`test/e2e/*.e2e.spec.ts`, vitest) → gate **full**: `pnpm --filter api-app test && pnpm --filter api-app test:e2e && pnpm --filter api-app typecheck && pnpm --filter api-app lint`
> - **gateway** → `pnpm --filter api-gateway test && pnpm --filter api-gateway typecheck`
> - Baseline atual (STATE): api-app ~365 unit + 8 e2e; gateway ~53. "Sem deleções silenciosas" = contagem ≥ baseline (menos os specs intencionalmente removidos: `jwt-auth.guard.spec.ts`).

---

## Execution Plan

### Phase 1: Fundação — troca do modelo de confiança (sequencial)

```
T1 ─┐
    ├─→ T3
T2 ─┘
```

### Phase 2: Aplicar roles por controller (paralelo após T3)

```
        ┌→ T4  (admin: divergências)
        ├→ T5  (workspaces)
T3 ─────┼→ T6  (workspace-members)
        ├→ T7  (workspace-documents)
        └→ T8  (uploads)

T9  (gateway block-internal) ── independente, [P] desde o início
```

### Phase 3: Limpeza final (sequencial)

```
T5,T6,T7 ─→ T10  (remover DEFAULT_DEV_TENANT_ID + gate full)
```

---

## Task Breakdown

### T1: Renomear `AdminRoleGuard` → `RolesGuard` e mover para `common/guards/` [P]

**What**: Mover a lógica de OR-match de roles (sem alterar comportamento) para um guard app-wide.
**Where**: `apps/api-app/src/common/guards/roles.guard.ts` (move de `presentation/admin/guards/admin-role.guard.ts`); atualizar imports nos 5 controllers admin (`email-templates`, `customers`, `plans`, `customer-members`, `mjv-assignments`); mover spec → `common/guards/__tests__/roles.guard.spec.ts`.
**Depends on**: None
**Reuses**: `admin-role.guard.ts` (lógica 1:1), `Roles`/`ROLES_KEY`/`DEFAULT_REQUIRED_ROLES`.
**Requirement**: ARP-03 (habilitador)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `RolesGuard`, `Roles`, `ROLES_KEY`, `DEFAULT_REQUIRED_ROLES` exportados de `common/guards/roles.guard.ts`
- [ ] 5 controllers admin importam de `common/guards/roles.guard` (sem referência ao path antigo)
- [ ] `admin-role.guard.ts` removido; spec movido e verde
- [ ] Gate quick passa: `pnpm --filter api-app test && pnpm --filter api-app typecheck`
- [ ] Test count: ≥ baseline (specs do guard preservados)

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-app): renomeia AdminRoleGuard→RolesGuard e move para common/guards (ARP-03)`

---

### T2: Criar `GatewayContextGuard` + util `parseRolesHeader` [P]

**What**: Guard global que confia no contexto do gateway: exige `x-tenant-id`, popula `req.user.roles` de `x-app-roles` (CSV), sem `jwtVerify`.
**Where**: `apps/api-app/src/common/guards/gateway-context.guard.ts` (novo) + `apps/api-app/src/common/guards/parse-roles-header.ts` (novo, ou reusar `parseAllowlist`) + specs em `common/guards/__tests__/`.
**Depends on**: None
**Reuses**: `IS_PUBLIC_KEY` (`common/public.decorator.ts`), `parseAllowlist` (split/trim/filter de `claims.helpers.ts`).
**Requirement**: ARP-01, ARP-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Rota `@Public` → `canActivate` retorna `true` sem checar tenant/roles
- [ ] Rota protegida sem `x-tenant-id` → `UnauthorizedException` (401)
- [ ] `req.user = { roles, tenantId }`; `roles` = CSV split/trim/dedupe; `[]` se header ausente
- [ ] NÃO importa `jose`/JWKS
- [ ] Unit cobre: CSV (normal, vazio, espaços, duplicadas), tenant ausente→401, público→skip, roles→populadas
- [ ] Gate quick passa
- [ ] Test count: > baseline (novos specs)

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): GatewayContextGuard — roles via x-app-roles, exige x-tenant-id (ARP-01,02)`

---

### T3: Ativar o novo guard global e remover a validação de JWT

**What**: Trocar `APP_GUARD` para `GatewayContextGuard`, deletar `JwtAuthGuard`/helpers de JWT órfãos e env `KEYCLOAK_*`, e **reescrever o e2e** `admin-guards` para usar headers (sem mock de `jose`).
**Where**: `app.module.ts`; deletar `presentation/admin/guards/jwt-auth.guard.ts` + `__tests__/jwt-auth.guard.spec.ts`; podar de `claims.helpers.ts` os helpers só-JWT órfãos (`azpAllowed`, `resolveIssuer`, `extractNativeRoles` se sem uso) + spec; `config/env.ts` + `.env.example` (remover `KEYCLOAK_URL/PUBLIC_URL/REALM/AZP_ALLOWLIST/CLIENT_ID`); reescrever `test/e2e/admin-guards.e2e.spec.ts`.
**Depends on**: T1, T2
**Reuses**: e2e existente (estrutura supertest) — trocar `Bearer tok-*` por `x-app-roles`/`x-tenant-id`.
**Requirement**: ARP-01, ARP-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `app.module.ts`: `{ provide: APP_GUARD, useClass: GatewayContextGuard }`
- [ ] `jwt-auth.guard.ts` + spec removidos; nenhum import de `jose` no caminho de request (`grep -r "from 'jose'" src` vazio)
- [ ] `KEYCLOAK_*` removidos de `env.ts` e `.env.example` (api-app); helpers órfãos podados
- [ ] e2e `admin-guards`: `/health` 200 sem header; admin com `x-app-roles: mjv-admin`+tenant → 200; sem tenant → 401; role insuficiente → 403
- [ ] Gate full passa
- [ ] Test count: ≥ baseline − (specs de jwt-guard/claims removidos), e2e verde

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app)!: api-app confia no gateway e valida só roles (remove JwtAuthGuard) (ARP-01)`

---

### T4: Alinhar `@Roles` admin às divergências da matriz [P]

**What**: Ajustar os `@Roles` dos endpoints admin que mudam e cobrir em e2e.
**Where**: `presentation/admin/customers/customers.controller.ts` (GET → `mjv-admin,mjv-member`), `plans/plans.controller.ts` (GET → só `mjv-admin`), `mjv-assignments/mjv-assignments.controller.ts` (GET `/admin/mjv-members` → só `mjv-admin`), `customer-members/customer-members.controller.ts` (classe → `mjv-admin,mjv-member,customer-admin`; remover override de `disable`/`enable`); casos em `test/e2e/admin-guards.e2e.spec.ts`.
**Depends on**: T3
**Reuses**: `RolesGuard`/`Roles` (T1); regra `primaryAdminRole`/`callerRole` **preservada**.
**Requirement**: ARP-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `GET /admin/customers` por `mjv-member` → 200; `GET /admin/plans` e `GET /admin/mjv-members` por `mjv-member` → 403
- [ ] `customer-members` (list/invite/role/remove/disable/enable) por `customer-admin` e `mjv-member` → permitido (2xx)
- [ ] `customer-admin` em `PATCH .../role` com papel > `mjv-member` → ainda 403 (anti-escalonamento intacto)
- [ ] mutações de `/admin/customers` por não-`mjv-admin` → 403
- [ ] Gate full passa · Test count: > baseline (novos casos e2e)

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): alinha roles admin à matriz de permissões (ARP-03)`

---

### T5: Fechar `workspaces.controller` (@Public → roles) [P]

**What**: Remover `@Public`, aplicar `RolesGuard` + `@Roles(4 roles)`, remover `resolveTenantId`.
**Where**: `presentation/workspaces/workspaces.controller.ts`; novo `test/e2e/workspaces-guards.e2e.spec.ts`.
**Depends on**: T3
**Reuses**: `RolesGuard`/`Roles` (T1); guard global garante `x-tenant-id`.
**Requirement**: ARP-04, ARP-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Classe sem `@Public`; `@UseGuards(RolesGuard)` + `@Roles('mjv-admin','mjv-member','customer-admin','customer-member')`
- [ ] `resolveTenantId` e import `DEFAULT_DEV_TENANT_ID` removidos; lê `x-tenant-id` direto
- [ ] e2e: sem header → 401; com `customer-member`+tenant → 200; sem `x-app-roles` → 403
- [ ] Gate full passa · Test count: > baseline

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): protege /workspaces por role e exige x-tenant-id (ARP-04)`

---

### T6: Fechar `workspace-members.controller` (@Public → roles) [P]

**What**: Remover `@Public`, aplicar `@Roles('mjv-admin','mjv-member')`, remover `resolveTenantId`.
**Where**: `presentation/workspaces/workspace-members.controller.ts`; novo `test/e2e/workspace-members-guards.e2e.spec.ts`.
**Depends on**: T3
**Reuses**: `RolesGuard`/`Roles` (T1).
**Requirement**: ARP-04, ARP-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Roles('mjv-admin','mjv-member')`; `customer-admin`/`customer-member` → 403
- [ ] `resolveTenantId`/import removidos; sem `x-tenant-id` → 401
- [ ] e2e cobre permitido (mjv-member) x negado (customer-admin) x sem tenant
- [ ] Gate full passa · Test count: > baseline

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): protege /workspaces/:id/members (mjv-admin,mjv-member) (ARP-04)`

---

### T7: Fechar `workspace-documents.controller` (@Public → roles) [P]

**What**: Remover `@Public`, aplicar `@Roles(4 roles)`, remover `resolveTenantId`.
**Where**: `presentation/workspaces/workspace-documents.controller.ts`; novo `test/e2e/workspace-documents-guards.e2e.spec.ts`.
**Depends on**: T3
**Reuses**: `RolesGuard`/`Roles` (T1).
**Requirement**: ARP-04, ARP-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Roles(4 roles)`; sem `x-app-roles` → 403; sem tenant → 401
- [ ] `resolveTenantId`/import removidos
- [ ] e2e cobre permitido (customer-member) x sem-contexto
- [ ] Gate full passa · Test count: > baseline

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): protege /workspaces/:id/documents por role (ARP-04)`

---

### T8: Fechar `uploads.controller` (@Public → roles) [P]

**What**: Remover `@Public`, aplicar `@Roles(4 roles)`; manter `requireTenantId` (já lança) ou delegar ao guard.
**Where**: `presentation/uploads/uploads.controller.ts`; novo `test/e2e/uploads-guards.e2e.spec.ts`.
**Depends on**: T3
**Reuses**: `RolesGuard`/`Roles` (T1); `requireTenantId` existente.
**Requirement**: ARP-04, ARP-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@Roles(4 roles)`; sem `x-app-roles` → 403; sem tenant → 401
- [ ] e2e cobre permitido x sem-contexto (sem subir storage real — só a barreira do guard)
- [ ] Gate full passa · Test count: > baseline

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): protege /uploads por role (ARP-04)`

---

### T9: Gateway — bloquear `/app/internal/*` externamente + atualizar comentário [P]

**What**: Plugin `onRequest` que retorna 404 para `/app/internal/*`; corrigir o comentário de `deriveAuthHeaders` (x-app-roles agora É fonte de authz).
**Where**: `apps/api-gateway/src/plugins/block-internal.ts` (novo) + registro em `app.ts` (antes do proxy `/app`); `plugins/auth.helpers.ts` (comentário); spec em `apps/api-gateway/src/__tests__/`.
**Depends on**: None (pacote independente)
**Reuses**: padrão de `fp`/hook de `tenant-context.ts`; `httpProxy /app` em `app.ts`.
**Requirement**: ARP-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `GET /app/internal/users/provision` via gateway → 404 `{ code: 'NOT_FOUND' }`
- [ ] `/app/admin/*` e demais rotas seguem proxied normalmente
- [ ] Comentário de `deriveAuthHeaders` reflete que o api-app autoriza por `x-app-roles`
- [ ] Gate passa: `pnpm --filter api-gateway test && pnpm --filter api-gateway typecheck`
- [ ] Test count: > baseline gateway

**Tests**: unit · **Gate**: quick (gateway)
**Commit**: `feat(api-gateway): bloqueia /app/internal/* na superfície externa (ARP-05)`

---

### T10: Limpeza final — remover `DEFAULT_DEV_TENANT_ID` (api-app) + gate full

**What**: Remover a constante de dev agora sem importadores e rodar o gate completo de regressão da matriz.
**Where**: `apps/api-app/src/config/constants.ts` (remover `DEFAULT_DEV_TENANT_ID` + comentário TODO).
**Depends on**: T5, T6, T7 (importadores removidos)
**Reuses**: —
**Requirement**: ARP-02, ARP-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `grep -r "DEFAULT_DEV_TENANT_ID" apps/api-app/src` vazio
- [ ] Gate full passa (unit + e2e + typecheck + lint)
- [ ] e2e cobre ao menos 1 permitido + 1 negado (403) por grupo de roles e 401 por tenant ausente (ARP-07)
- [ ] Test count: ≥ baseline ajustado

**Tests**: e2e · **Gate**: full
**Commit**: `chore(api-app): remove DEFAULT_DEV_TENANT_ID e fecha cobertura RBAC (ARP-02,07)`

---

## Pré-aprovação — Validações obrigatórias

### Check 1 — Granularidade

| Task | Escopo | Status |
| ---- | ------ | ------ |
| T1 | 1 refactor (rename/move guard + imports) | ✅ |
| T2 | 1 guard + 1 util | ✅ (coeso) |
| T3 | 1 troca de wiring + remoção do guard JWT + e2e do mesmo eixo | ✅ (1 conceito: swap do modelo de auth) |
| T4 | `@Roles` admin (4 controllers, mesma natureza) | ✅ (1 conceito: divergências da matriz) |
| T5 | 1 controller | ✅ |
| T6 | 1 controller | ✅ |
| T7 | 1 controller | ✅ |
| T8 | 1 controller | ✅ |
| T9 | 1 plugin gateway + 1 comentário | ✅ |
| T10 | 1 remoção + gate | ✅ |

### Check 2 — Diagrama × Definição (cross-check)

| Task | Depends on (corpo) | Diagrama mostra | Status |
| ---- | ------------------ | --------------- | ------ |
| T1 | None | (raiz, [P] c/ T2) | ✅ |
| T2 | None | (raiz, [P] c/ T1) | ✅ |
| T3 | T1, T2 | T1→T3, T2→T3 | ✅ |
| T4 | T3 | T3→T4 | ✅ |
| T5 | T3 | T3→T5 | ✅ |
| T6 | T3 | T3→T6 | ✅ |
| T7 | T3 | T3→T7 | ✅ |
| T8 | T3 | T3→T8 | ✅ |
| T9 | None | independente [P] | ✅ |
| T10 | T5, T6, T7 | T5,T6,T7→T10 | ✅ |

> `[P]` em T4–T8: arquivos de controller e specs e2e **distintos**; `constants.ts` compartilhado é tocado só em T10 (deferido) → sem estado mutável compartilhado entre os `[P]`.

### Check 3 — Co-localização de testes (sem TESTING.md → convenção do código)

| Task | Camada criada/modificada | Convenção exige | Task diz | Status |
| ---- | ------------------------ | --------------- | -------- | ------ |
| T1 | guard (refactor) | unit | unit | ✅ |
| T2 | guard (novo) | unit | unit | ✅ |
| T3 | wiring global + guard chain | e2e | e2e | ✅ |
| T4 | controllers admin (authz) | e2e | e2e | ✅ |
| T5 | controller (authz) | e2e | e2e | ✅ |
| T6 | controller (authz) | e2e | e2e | ✅ |
| T7 | controller (authz) | e2e | e2e | ✅ |
| T8 | controller (authz) | e2e | e2e | ✅ |
| T9 | plugin gateway (routing/authz) | unit | unit | ✅ |
| T10 | config + regressão | e2e | e2e | ✅ |

Todos ✅ — pronto para aprovação.

---

## Parallel Execution Map

```
Phase 1 (sequencial):
  [T1] [T2]  (paralelos) ──→ T3

Phase 2 (após T3, paralelos):
  ├── T4 [P]  (admin)
  ├── T5 [P]  (workspaces)
  ├── T6 [P]  (workspace-members)
  ├── T7 [P]  (workspace-documents)
  └── T8 [P]  (uploads)
  T9 [P] ── independente (gateway), pode rodar desde o início

Phase 3 (sequencial):
  T5,T6,T7 completos ──→ T10
```
