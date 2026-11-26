# Correções de Auth/Roles Keycloak — Tasks

**Design**: `.specs/features/auth-roles-keycloak-fixes/design.md`
**Spec**: `.specs/features/auth-roles-keycloak-fixes/spec.md`
**Context**: `.specs/features/auth-roles-keycloak-fixes/context.md`
**Status**: Done (T1–T10, T12) ✅ · **T11 pendente (manual/VPN)** ⚠️ — commits 51d204c, 1af2a79, a91d661, f40cf33, 04aaa3f, 9142b90, b5b9bbe, 74c9b40, 5732d58, 9c0a2e4, 4a2e553, 70d6c28.

> **T11 (KCF-09) — só você consegue rodar:** introspeccionar um token real do `MJV-Aira-dev` (VPN ativa, via `! <comando>` ou staging), registrar `iss/azp/aud/realm_access.roles/resource_access`, e confirmar/ajustar `KEYCLOAK_AZP_ALLOWLIST`/realm/issuer. Até lá os defaults (`aira-auth,nest-app`) são provisórios.

---

## Test Coverage Matrix (derivada do codebase — sem `.specs/codebase/TESTING.md`)

| Code layer | Test type | Framework | Parallel-safe | Gate |
| ---------- | --------- | --------- | ------------- | ---- |
| Helpers puros (gateway/api-app) | unit | vitest | Yes | quick |
| Gateway Fastify plugin (`auth.ts`) | unit | vitest (`app.inject`/helpers) | Yes | quick |
| api-app guards / decorators (lógica isolada) | unit | vitest | Yes | quick |
| api-app guard topology no fluxo HTTP (global guard, @Public, 401/403) | e2e | vitest (`test:e2e`, supertest, jose mockado) | **No** (boota app+DB) | full |
| api-auth Keycloak admin client | unit | vitest (`fetch` mockado) | Yes | quick |
| Config (`env.ts`, `.env.example`, `realm-aira.json`) | none | — | Yes | build |
| Verificação token real (KCF-09) | manual | introspecção (VPN) | — | manual |

**Gate Check Commands**
| Gate | Comando |
| ---- | ------- |
| quick (gateway/shared) | `pnpm --filter <svc> typecheck && pnpm --filter <svc> lint && pnpm --filter <svc> test` |
| quick (**api-app**) | `pnpm --filter api-app lint && pnpm --filter api-app test` — `typecheck` red no baseline (`vi` namespace em specs); gate efetivo = lint+test |
| quick (**api-auth**) | `pnpm --filter api-auth typecheck && pnpm --filter api-auth test` — **sem** `eslint.config` (lint quebra); gate = typecheck+test |
| full (api-app e2e) | `pnpm --filter api-app test:e2e` (vitest `vitest.e2e.config.ts`, requer Postgres `aira-postgres` up) |
| build (config) | `pnpm --filter <svc> typecheck` (env) · `node -e "JSON.parse(require('fs').readFileSync('docker/keycloak/realm-aira.json','utf8'))"` (realm) |
| node | **node 24 via nvm** (`. ~/.nvm/nvm.sh; nvm use 24`) em todo comando pnpm ([[project_node_pnpm_workflow]]). |

---

## Execution Plan

### Phase 1 — Foundation (paralela: arquivos disjuntos)

```
T1 [P]  env: KEYCLOAK_PUBLIC_URL + KEYCLOAK_AZP_ALLOWLIST + .env.example
T2 [P]  realm-aira.json: hardening do client nest-app
T3 [P]  gateway auth.helpers.ts (extractNativeRoles/azpAllowed/resolveIssuer/parseAllowlist + deriveAuthHeaders união)
T4 [P]  api-app claims.helpers.ts (idem + primaryAdminRole)
T5 [P]  api-auth ensureUserRole (não-fatal + memoiza UUID + sem re-read)
T8 [P]  api-app AdminRoleGuard default nomeado (+ remove trim/filter)
```

### Phase 2 — Wiring (streams paralelas)

```
Gateway:  T6  auth.ts (issuer público + azpAllowed)            ← T1,T3
api-app:  T7  JwtAuthGuard upgrade + @Public decorator         ← T1,T4
api-app:  T9  customer-members callerRole = primaryAdminRole   ← T4
```

### Phase 3 — Guard topology + e2e (api-app, sequencial)

```
T10  APP_GUARD global + @Public(7 controllers) + email protegido + remove JwtAuthGuard dos 4 admin + e2e   ← T7,T8
```

### Phase 4 — Verificação + limpeza

```
T11  KCF-09 introspecção de token real (manual/VPN)   ← T6,T10
T12  KCF-12 limpezas (dedupe e2e, literais→enum, x-app-roles)  ← T6,T10
```

### Parallel Execution Map

```
Phase 1 [P]: T1  T2  T3  T4  T5  T8
                  │   │   │       │
Phase 2:   T6(T1,T3)   T7(T1,T4)  T9(T4)
                          │   └────────┐
Phase 3:                  T10(T7,T8)
Phase 4:        T11(T6,T10)   T12(T6,T10)
```

---

## Task Breakdown

### T1: Env — issuer público + allowlist de azp [P]

**What**: Adicionar `KEYCLOAK_PUBLIC_URL` (optional) e `KEYCLOAK_AZP_ALLOWLIST` (default `'aira-auth,nest-app'`) aos schemas do gateway e api-app; documentar `KEYCLOAK_NEST_APP_CLIENT_SECRET` e o realm `MJV-Aira-dev` no `.env.example`.
**Where**: `apps/api-gateway/src/config/env.ts`, `apps/api-app/src/config/env.ts`, `.env.example`.
**Depends on**: None
**Reuses**: schemas zod existentes; `KEYCLOAK_PUBLIC_URL` já existe no api-auth (espelhar).
**Requirement**: KCF-03, KCF-04, KCF-08 (parcial)

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] `KEYCLOAK_PUBLIC_URL: z.string().url().optional()` e `KEYCLOAK_AZP_ALLOWLIST: z.string().default('aira-auth,nest-app')` nos 2 schemas.
- [ ] `.env.example` documenta `KEYCLOAK_NEST_APP_CLIENT_SECRET` e nota sobre apontar `KEYCLOAK_REALM`/`KEYCLOAK_PUBLIC_URL` ao `MJV-Aira-dev` em prod.
- [ ] Gate: `pnpm --filter api-gateway typecheck && pnpm --filter api-app typecheck`.

**Tests**: none (config) · **Gate**: build
**Verify**: `grep -E "KEYCLOAK_PUBLIC_URL|KEYCLOAK_AZP_ALLOWLIST" apps/api-gateway/src/config/env.ts apps/api-app/src/config/env.ts` → presentes.
**Commit**: `chore(config): adiciona KEYCLOAK_PUBLIC_URL e KEYCLOAK_AZP_ALLOWLIST (KCF-03/04)`

---

### T2: Hardening do client `nest-app` no realm dev [P]

**What**: Tornar o `nest-app` um resource-server/audience seguro: remover `serviceAccountsEnabled`/`directAccessGrantsEnabled`/`standardFlowEnabled` desnecessários (ou `bearerOnly: true`), secret só via env.
**Where**: `docker/keycloak/realm-aira.json` (bloco `nest-app`).
**Depends on**: None
**Reuses**: estrutura do client atual.
**Requirement**: KCF-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Client `nest-app` sem service account/direct grants (salvo uso comprovado pelos testes locais — ver nota de incerteza #3 do design).
- [ ] Secret apenas via `${KEYCLOAK_NEST_APP_CLIENT_SECRET}` (sem default inseguro no JSON, se viável no formato de import).
- [ ] JSON válido; **nenhum** outro client/mapper alterado (aditivo/cirúrgico).

**Tests**: none (config) · **Gate**: build
**Verify**: `node -e "JSON.parse(require('fs').readFileSync('docker/keycloak/realm-aira.json','utf8'))"`; subir `pnpm infra:up` e confirmar import sem erro + emissão de `resource_access`/audience nos testes locais.
**Commit**: `chore(keycloak): endurece client nest-app dev (sem service account, secret via env) (KCF-08)`

---

### T3: Gateway helpers — união de roles + allowlist + issuer [P]

**What**: Em `auth.helpers.ts`: adicionar `extractNativeRoles`, `azpAllowed`, `resolveIssuer`, `parseAllowlist`; estender `ClientClaims` com `realm_access`; `deriveAuthHeaders` passa a usar `extractNativeRoles`.
**Where**: `apps/api-gateway/src/plugins/auth.helpers.ts` (+ `__tests__/auth.helpers.spec.ts`).
**Depends on**: None
**Reuses**: helpers atuais (`assertAzpOrAud`→`azpAllowed`; `deriveAuthHeaders`).
**Requirement**: KCF-02, KCF-03, KCF-04

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `extractNativeRoles(claims, clientId)` = `unique(realm_access.roles ∪ resource_access[clientId].roles)`.
- [ ] `azpAllowed(claims, allowlist)` = `azp ∈ allowlist || aud ∩ allowlist ≠ ∅`.
- [ ] `resolveIssuer(publicUrl, baseUrl, realm)` normaliza barra final.
- [ ] `parseAllowlist(csv)` trim + drop vazios.
- [ ] `ClientClaims` com `realm_access?: { roles: string[] }`; `deriveAuthHeaders` usa a união.
- [ ] Unit (vitest): tabela-verdade de cada helper (incl. roles só em realm_access; azp via allowlist; aud array; issuer com/sem barra).
- [ ] Gate: `pnpm --filter api-gateway typecheck && lint && test`.
- [ ] Test count ≥ atual + novos casos.

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-gateway): une roles nativas, allowlist de azp e issuer publico nos helpers (KCF-02/03/04)`

---

### T4: api-app `claims.helpers.ts` (espelho) + `primaryAdminRole` [P]

**What**: Novo módulo de helpers puros do api-app: `extractNativeRoles`, `azpAllowed`, `resolveIssuer`, `parseAllowlist`, `primaryAdminRole`.
**Where**: `apps/api-app/src/presentation/admin/guards/claims.helpers.ts` (+ `__tests__/claims.helpers.spec.ts`).
**Depends on**: None
**Reuses**: enum `AppRole` de `@aira/shared-types`. (Espelho estrutural do T3 — manter idênticos; consolidação shared é dívida registrada.)
**Requirement**: KCF-01, KCF-02, KCF-03, KCF-04

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `extractNativeRoles`/`azpAllowed`/`resolveIssuer`/`parseAllowlist` idênticos ao T3.
- [ ] `primaryAdminRole(roles)` = `'mjv-admin'` se presente, senão `'customer-admin'` se presente, senão `''`.
- [ ] Unit (vitest): tabela-verdade + `primaryAdminRole` (mjv>customer>vazio).
- [ ] Gate: `pnpm --filter api-app lint && pnpm --filter api-app test` (typecheck red no baseline — não bloquear).
- [ ] Test count ≥ 329 (baseline) + novos.

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): helpers de claims (uniao de roles, allowlist, primaryAdminRole) (KCF-01/02/03/04)`

---

### T5: `ensureUserRole` resiliente + sem round-trips redundantes [P]

**What**: Tornar o bloco de **client role** não-fatal (try/catch + `Logger.warn`); memoizar o UUID do client; remover o 3º GET de releitura.
**Where**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` (+ `keycloak-admin.client.spec.ts`).
**Depends on**: None
**Reuses**: `cachedAdminToken` (padrão de memoização); estrutura atual de `ensureUserRole` (`:153-280`).
**Requirement**: KCF-06, KCF-11

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] Bloco `getClientUuid→ensureClientRoleExists→assignClientRole` em `try/catch` → `warn` + **não relança** (login segue). Realm role + atributo permanecem fatais (como hoje).
- [ ] `getClientUuid` memoiza em `this.cachedClientUuid`.
- [ ] `ensureClientRoleExists` retorna `{ name }` após criar (sem o GET de releitura).
- [ ] Unit (vitest, `fetch` mockado): falha na client role → `ensureUserRole` **resolve** (login ok) + warn; UUID resolvido 1× em chamadas repetidas; sem GET pós-create; realm role/atributo ainda exercitados; sem DELETE.
- [ ] Gate: `pnpm --filter api-auth typecheck && test`.
- [ ] Test count ≥ 42 (baseline) + novos.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-auth): provisionamento de client role nao-fatal + sem round-trips redundantes (KCF-06/11)`

---

### T6: Gateway `auth.ts` — issuer público + allowlist (Gateway stream)

**What**: Usar `resolveIssuer(KEYCLOAK_PUBLIC_URL, KEYCLOAK_BASE_URL, realm)` em `allowedIss` e no domínio do JWKS; trocar `assertAzpOrAud(_, clientId)` por `azpAllowed(_, parseAllowlist(env.KEYCLOAK_AZP_ALLOWLIST))`. (`algorithms:['RS256']` já presente.)
**Where**: `apps/api-gateway/src/plugins/auth.ts` (+ specs `auth-verify.spec.ts`).
**Depends on**: T1, T3
**Reuses**: T3 helpers; estrutura `verify`/`secret` atual.
**Requirement**: KCF-03, KCF-04

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `allowedIss` e JWKS `domain` = issuer público (fallback base URL).
- [ ] Hook pós-verify usa `azpAllowed` com a allowlist; `azp=aira-auth` na allowlist → aceito; `azp` fora → 401.
- [ ] Unit (vitest): issuer público válido → ok; issuer errado → 401; azp na allowlist → ok; azp fora → 401; HS256 → 401.
- [ ] Gate: `pnpm --filter api-gateway typecheck && lint && test`.

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-gateway): valida issuer publico e azp por allowlist (KCF-03/04)`

---

### T7: `JwtAuthGuard` upgrade + decorator `@Public` (api-app stream)

**What**: No `JwtAuthGuard`: issuer público; `algorithms:['RS256']`; `azpAllowed`; `req.user.roles = extractNativeRoles(payload, clientId)`; pular quando `@Public`. Remover fallback morto `req.headers['Authorization']`. Criar `@Public()`.
**Where**: `apps/api-app/src/presentation/admin/guards/jwt-auth.guard.ts`, `apps/api-app/src/common/public.decorator.ts` (novo), specs do guard.
**Depends on**: T1, T4
**Reuses**: guard atual; `claims.helpers` (T4); `Reflector`.
**Requirement**: KCF-02, KCF-03, KCF-04, KCF-05, KCF-07 (skip @Public)

**Tools**: MCP: `context7` (jose `jwtVerify` `algorithms`/`issuer`) · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `jwtVerify(token, JWKS, { issuer: resolveIssuer(...), algorithms: ['RS256'] })`; JWKS do issuer público.
- [ ] `azpAllowed` com a allowlist; `req.user.roles` = união (realm_access ∪ resource_access).
- [ ] `@Public()` (`SetMetadata('isPublic', true)`) e o guard retorna `true` cedo quando presente.
- [ ] Removido o `?? req.headers['Authorization']`.
- [ ] Unit (vitest, `jose` mockado): sem token → 401; HS256/alg≠RS256 → 401; issuer errado → 401; azp fora da allowlist → 401; token válido (azp=aira-auth, `realm_access.roles`) → `req.user.roles` populado; rota `@Public` → passa sem token.
- [ ] Gate: `pnpm --filter api-app lint && test`.

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): JwtAuthGuard com issuer publico, RS256, allowlist, uniao de roles e @Public (KCF-02..05/07)`

---

### T8: `AdminRoleGuard` default nomeado [P]

**What**: Trocar `DEFAULT_REQUIRED_ROLES = [APP_ROLES[0]]` por literal nomeado `['mjv-admin']`; remover o `trim()/filter()` defensivo sobre roles do token.
**Where**: `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts` (+ spec).
**Depends on**: None
**Reuses**: `AppRole` de `@aira/shared-types`.
**Requirement**: KCF-10, KCF-12 (parcial)

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] Default = `['mjv-admin']` (nomeado, não índice de array).
- [ ] `userRoles = req.user?.roles ?? []` (sem trim/filter).
- [ ] Unit: teste que reordena/mocka `APP_ROLES` e confirma default segue `mjv-admin`; OR-match e 403 mantidos.
- [ ] Gate: `pnpm --filter api-app lint && test`.

**Tests**: unit · **Gate**: quick
**Commit**: `refactor(api-app): default de role nomeado e remove normalizacao redundante (KCF-10)`

---

### T9: `customer-members` — callerRole do token (api-app stream)

**What**: Derivar `callerRole = primaryAdminRole(req.user?.roles ?? [])` em `invite()` e `updateMemberRole()`, em vez de `req.headers['x-app-role']`.
**Where**: `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts:43,58` (+ `__tests__/customer-members.controller.spec.ts`).
**Depends on**: T4
**Reuses**: `primaryAdminRole` (T4).
**Requirement**: KCF-01

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `callerRole` vem de `req.user.roles` via `primaryAdminRole`, não do header.
- [ ] Specs atualizados: populam `req.user.roles` em vez de header `x-app-role`; cobrem **escalonamento bloqueado** (customer-admin não promove além de mjv-member) e mjv-admin permitido.
- [ ] Gate: `pnpm --filter api-app lint && test`.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-app): callerRole derivado do token validado, fecha escalonamento (KCF-01)`

---

### T10: Topologia de guards — authn global + @Public + email protegido + e2e (Integration)

**What**: Registrar `JwtAuthGuard` como `APP_GUARD` global; aplicar `@Public()` nos 7 controllers hoje abertos; proteger os 2 controllers admin de email; remover `JwtAuthGuard` do `@UseGuards` dos 4 controllers admin (mantendo `AdminRoleGuard`); cobrir o fluxo HTTP.
**Where**: `apps/api-app/src/app.module.ts` (APP_GUARD); `@Public` em `app.controller.ts`, `uploads`, `workspaces`, `workspace-members`, `workspace-documents`, `users` (internal), `documents` (internal); `email-templates.controller.ts` (+`@UseGuards(AdminRoleGuard)`+`@Roles('mjv-admin')`); remover `JwtAuthGuard` de `customers/plans/customer-members/mjv-assignments.controller.ts`; `apps/api-app/test/e2e/admin-guards.e2e.spec.ts` (atualizar/estender).
**Depends on**: T7, T8
**Reuses**: `vitest.e2e.config.ts` (jose mockado); e2e existente.
**Requirement**: KCF-07 (+ regressão de KCF-01/05)

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `APP_GUARD: JwtAuthGuard` global; os 4 admin controllers só com `AdminRoleGuard` no `@UseGuards`.
- [ ] `@Public()` nos 7 controllers abertos (health/uploads/workspaces×3/internal×2) — comportamento atual preservado.
- [ ] `admin/email-scenarios` e `admin/email-messages` com `AdminRoleGuard` + `@Roles('mjv-admin')`.
- [ ] e2e (vitest, jose mock com `azp='aira-auth'` + `realm_access.roles`): rota `@Public` (ex.: `GET /health`) sem token → 200; `GET /admin/plans` sem token → 401; role insuficiente → 403; OR-match → 200; `GET /admin/email-scenarios` sem token → 401; com `mjv-admin` → 200.
- [ ] Unit suite intacta: `pnpm --filter api-app test` → ≥329 verde.
- [ ] Gate: `pnpm --filter api-app test:e2e` (+ unit verde).

**Tests**: e2e · **Gate**: full
**Commit**: `feat(api-app): authn global com @Public e protege controllers admin de email (KCF-07)`

---

### T11: Verificação com token real do `MJV-Aira-dev` (manual/gate)

**What**: Obter e introspeccionar um access token real do realm `MJV-Aira-dev`; registrar `iss/azp/aud/realm_access.roles/resource_access`; **ajustar** `KEYCLOAK_AZP_ALLOWLIST`/realm/issuer conforme o real.
**Where**: `.specs/features/auth-roles-keycloak-fixes/context.md` (registro) + eventuais ajustes em `apps/*/src/config/env.ts` / `.env`.
**Depends on**: T6, T10
**Reuses**: —
**Requirement**: KCF-09

**Tools**: MCP: NONE · Skill: NONE (operacional)

**Done when**:
- [ ] Token real decodificado (via `! <comando>` com VPN, ou staging) e claims registrados em `context.md`/STATE.
- [ ] Defaults de allowlist/realm/issuer **confirmados ou corrigidos** com base no token real.
- [ ] Um login real → request admin autorizado conforme as roles (end-to-end real, não mock).

**Tests**: manual · **Gate**: manual
**Verify**: registro do `jwt decode` + um request admin real retornando 200/403 coerente.
**Commit**: `docs(spec): registra introspeccao de token real do MJV-Aira-dev e ajusta defaults (KCF-09)`

> **Bloqueio:** este ambiente não alcança `key-cloak-dev.mjvmobile.com.br` (VPN-only). Executar na sessão via `! …` (VPN ativa) ou em staging.

---

### T12: Limpezas remanescentes [P]

**What**: De-duplicar `global-setup`/`load-env`/app-factory do e2e vs `test/integration` (helper único / `dotenv`); `@Roles(...)` e mocks de teste referenciam `AppRole`/`KEYCLOAK_CLIENT_ID`; reavaliar a propagação de `x-app-roles` no gateway (remover se sem consumidor, ou documentar).
**Where**: `apps/api-app/test/e2e/*` + `test/integration/*`; `apps/api-app/src/presentation/admin/**/*.controller.ts` (`@Roles`); `apps/api-gateway/src/plugins/tenant-context.ts`.
**Depends on**: T6, T10
**Reuses**: helpers existentes.
**Requirement**: KCF-12

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] e2e/integration sem parser de env duplicado (helper único ou `dotenv`).
- [ ] `@Roles` e mocks usam o enum (sem literais soltos novos).
- [ ] Decisão sobre `x-app-roles` aplicada (removido ou comentado o motivo).
- [ ] Gates: `pnpm --filter api-app lint && test && test:e2e`; `pnpm --filter api-gateway typecheck && lint && test`.

**Tests**: unit (+e2e tocado) · **Gate**: quick (+full se e2e mudar)
**Commit**: `refactor: limpezas pos-review (dedupe e2e, literais de role, x-app-roles) (KCF-12)`

---

## Pre-Approval Validation

### Check 1 — Task Granularity

| Task | Escopo | Status |
| ---- | ------ | ------ |
| T1 | 1 var ×2 schemas + doc | ✅ |
| T2 | 1 client no realm | ✅ |
| T3 | helpers de 1 arquivo (coeso) | ✅ |
| T4 | helpers de 1 arquivo (coeso) | ✅ |
| T5 | 1 método + 2 helpers (coeso) | ✅ |
| T6 | 1 plugin (wiring) | ✅ |
| T7 | 1 guard + 1 decorator | ✅ |
| T8 | 1 guard (default) | ✅ |
| T9 | 1 controller (2 handlers) | ✅ |
| T10 | topologia de guards (1 deliverable cross-cut coeso) | ✅ |
| T11 | verificação manual | ✅ |
| T12 | limpezas agrupadas | ✅ |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (body) | Diagram | Status |
| ---- | ----------------- | ------- | ------ |
| T1–T5, T8 | None | sem setas (Phase 1 [P]) | ✅ |
| T6 | T1, T3 | T1→T6, T3→T6 | ✅ |
| T7 | T1, T4 | T1→T7, T4→T7 | ✅ |
| T9 | T4 | T4→T9 | ✅ |
| T10 | T7, T8 | T7→T10, T8→T10 | ✅ |
| T11 | T6, T10 | T6→T11, T10→T11 | ✅ |
| T12 | T6, T10 | T6→T12, T10→T12 | ✅ |

`[P]` sem dependência mútua: (T1,T2,T3,T4,T5,T8) arquivos disjuntos ✅.

### Check 3 — Test Co-location Validation

| Task | Layer | Matrix exige | Task diz | Status |
| ---- | ----- | ------------ | -------- | ------ |
| T1 | config env | none | none | ✅ |
| T2 | config realm | none | none | ✅ |
| T3 | gateway helpers | unit | unit | ✅ |
| T4 | api-app helpers | unit | unit | ✅ |
| T5 | api-auth client | unit | unit | ✅ |
| T6 | gateway plugin | unit | unit | ✅ |
| T7 | api-app guard | unit | unit | ✅ |
| T8 | api-app guard | unit | unit | ✅ |
| T9 | api-app controller | unit | unit | ✅ |
| T10 | guard topology HTTP | e2e | e2e | ✅ |
| T11 | verificação real | manual | manual | ✅ |
| T12 | limpezas (touched) | unit/e2e | unit(+e2e) | ✅ |

Todos ✅ — nenhum diferimento de teste; a verificação ponta-a-ponta real está explícita (T11), não embutida em mock.

---

## Requirement Traceability (task → requisito)

| Req | Task(s) | Status |
| --- | ------- | ------ |
| KCF-01 | T4, T9 | In Tasks |
| KCF-02 | T3, T4, T6, T7 | In Tasks |
| KCF-03 | T1, T3, T4, T6, T7 | In Tasks |
| KCF-04 | T1, T3, T4, T6, T7 | In Tasks |
| KCF-05 | T7 | In Tasks |
| KCF-06 | T5 | In Tasks |
| KCF-07 | T7, T10 | In Tasks |
| KCF-08 | T1, T2 | In Tasks |
| KCF-09 | T11 | In Tasks |
| KCF-10 | T8 | In Tasks |
| KCF-11 | T5 | In Tasks |
| KCF-12 | T8, T12 | In Tasks |

12/12 requisitos cobertos por tarefas.
