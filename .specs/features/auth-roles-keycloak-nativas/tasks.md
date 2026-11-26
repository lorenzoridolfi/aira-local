# Roles Nativas do Keycloak (resource_access) — Tasks

**Design**: `.specs/features/auth-roles-keycloak-nativas/design.md`
**Spec**: `.specs/features/auth-roles-keycloak-nativas/spec.md`
**Status**: Done — T1–T10 ✅ (commits 77ba86d, 7f48ad7, 77d7be3, b892a1e, 1a8a8a5, 30f4025, c3a00aa, 20c3ea3, 12496b0, cb2a81e)

> **Decisões de execução (2026-06-01):** fluxo de implementação = skill `tlc-spec-driven` (execute) ·
> MCP `context7` em T4/T6/T9 (confirmar APIs externas antes de codar) · Fase 2 via sub-agents em
> paralelo por stream (Gateway / api-app / api-auth), respeitando as dependências.

---

## Test Coverage Matrix (derivada do codebase — não existe `.specs/codebase/TESTING.md`)

| Code layer | Test type | Framework | Parallel-safe | Gate |
| ---------- | --------- | --------- | ------------- | ---- |
| `@aira/shared-types` (const/types puros — sem runtime, sem test runner no pacote) | none | — | Yes | build |
| Gateway Fastify plugins (`auth`, `tenant-context`) | unit | vitest (`app.inject` / helpers puros) | Yes | quick |
| api-app NestJS guards (lógica isolada) | unit | vitest | Yes | quick |
| api-app guards no fluxo HTTP (401/403 atravessando o stack) | integration/e2e | jest + supertest (`test:integration`) | **No** (boota app, porta/DB) | full |
| api-auth Keycloak admin client (`fetch` mockado) | unit | vitest | Yes | quick |
| Config (`env.ts`, `.env.example`, `realm-aira.json`) | none | — | Yes | build |

**Gate Check Commands**
| Gate | Comando |
| ---- | ------- |
| quick (svc) | `pnpm --filter <svc> typecheck && pnpm --filter <svc> lint && pnpm --filter <svc> test` |
| quick (**api-app**) | `pnpm --filter api-app lint && pnpm --filter api-app test` — **`typecheck` é red no baseline** (~75 erros `Cannot find namespace 'vi'` em `__tests__/*.spec.ts`, anteriores a esta feature; provado via stash). Não bloquear por ele; gate efetivo = lint + test (319 testes no baseline). |
| node | Todos os comandos exigem **node 24 via nvm** (`nvm use 24`); o default v16 quebra o pnpm ([[project_node_pnpm_workflow]]). |
| full (api-app) | `pnpm --filter api-app test:integration` |
| build (config) | `pnpm --filter <svc> typecheck` (env) · `node -e "JSON.parse(require('fs').readFileSync('docker/keycloak/realm-aira.json','utf8'))"` (realm json) |

`<svc>` ∈ `{ api-gateway, api-app, api-auth, @aira/shared-types }` (nomes de pacote confirmados).

---

## Execution Plan

### Phase 1 — Foundation (paralela: arquivos disjuntos)

```
T1 [P]  shared-types: enum AppRole
T2 [P]  env KEYCLOAK_CLIENT_ID (3 svcs + .env.example)
T3 [P]  realm-aira.json: client nest-app (dev parity)
```

### Phase 2 — Core (3 streams paralelas; sequencial dentro de cada stream)

```
Gateway:   T4 ──→ T5
api-app:   T6 ──→ T7
api-auth:  T8 [P]   T9        (T8 e T9 paralelos entre si)
```

### Phase 3 — Integration (api-app, sequencial)

```
T6, T7 ──→ T10  (wiring dos guards + e2e 401/403)
```

### Parallel Execution Map

```
Phase 1 (todas [P]):  T1   T2   T3
                        │    │
        ┌───────────────┘    └───────────────┐
        ▼ (Gateway)          ▼ (api-app)      ▼ (api-auth)
Phase 2: T4 ─→ T5      T6 ─→ T7          T8 [P]   T9
                              │
Phase 3:                      └────────→ T10  (precisa T6 + T7)
```

Dependências cruzadas de fase: T4←T2 · T6←{T1,T2} · T8←T1 · T9←{T1,T2}. T3 é dev-infra independente.

---

## Task Breakdown

### T1: Enum único de roles no `@aira/shared-types` [P]

**What**: Criar a fonte única dos 4 nomes de role (const + type). Sem runtime/guard (YAGNI; pacote é declaração-pura, sem test runner).
**Where**: `packages/shared-types/src/roles.ts` (novo) + export em `packages/shared-types/src/index.ts`.
**Depends on**: None
**Reuses**: barrel `src/index.ts` existente (convenção de import ESM com sufixo `.js`).
**Requirement**: KCR-10

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] `export const APP_ROLES = ['mjv-admin','customer-admin','mjv-member','customer-member'] as const`.
- [ ] `export type AppRole = (typeof APP_ROLES)[number]`.
- [ ] `export * from './roles.js'` adicionado a `src/index.ts`.
- [ ] Gate passa: `pnpm --filter @aira/shared-types typecheck && pnpm --filter @aira/shared-types lint`.

**Tests**: none (pacote declaração-pura; o enum é exercido pelos testes dos serviços consumidores em T4/T5/T7/T9) · **Gate**: build
**Verify**: `pnpm --filter @aira/shared-types typecheck` sem erro; `node -e "import('@aira/shared-types').then(m=>console.log(m.APP_ROLES))"` lista os 4 papéis (via consumidor) — ou inspeção do export.
**Commit**: `feat(shared-types): adiciona enum AppRole compartilhado (KCR-10)`

---

### T2: Env `KEYCLOAK_CLIENT_ID` nos 3 serviços [P]

**What**: Adicionar `KEYCLOAK_CLIENT_ID` (default `nest-app`) aos schemas zod e ao `.env.example`.
**Where**: `apps/api-gateway/src/config/env.ts`, `apps/api-app/src/config/env.ts`, `apps/api-auth/src/config/env.ts`, `.env.example` (+ `apps/*/.env` se versionados localmente).
**Depends on**: None
**Reuses**: schemas zod existentes em cada `env.ts`.
**Requirement**: KCR-01/06/07/12 (config habilitadora) · D-1

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] `KEYCLOAK_CLIENT_ID: z.string().default('nest-app')` presente nos 3 schemas.
- [ ] `.env.example` documenta a var.
- [ ] Gate passa: `pnpm --filter api-gateway typecheck && pnpm --filter api-app typecheck && pnpm --filter api-auth typecheck`.

**Tests**: none (config) · **Gate**: build
**Verify**: `pnpm -r typecheck` (3 svcs) sem erro; `grep KEYCLOAK_CLIENT_ID apps/*/src/config/env.ts` → 3 ocorrências.
**Commit**: `chore(config): adiciona KEYCLOAK_CLIENT_ID aos 3 servicos (D-1)`

---

### T3: Client `nest-app` no realm dev (paridade) [P]

**What**: Adicionar o client `nest-app` ao realm local com suas client roles (`mjv-admin`/`customer-admin`/`mjv-member`/`customer-member`) e um audience mapper aditivo.
**Where**: `docker/keycloak/realm-aira.json`.
**Depends on**: None
**Reuses**: estrutura dos clients `aira-*` já presentes no realm.
**Requirement**: KCR-01/06/12 (paridade dev) · D-1/D-5

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Client `nest-app` adicionado com `clientRoles` para os 4 papéis.
- [ ] Audience mapper aditivo populando `aud` com `nest-app` (D-5).
- [ ] **Nenhum** client/mapper existente removido ou renomeado (aditivo — [[feedback_keycloak_no_delete]]).
- [ ] JSON válido: `node -e "JSON.parse(require('fs').readFileSync('docker/keycloak/realm-aira.json','utf8'))"`.

**Tests**: none (config) · **Gate**: build
**Verify**: subir Keycloak local (`pnpm infra:up`) e confirmar import do realm sem erro; client `nest-app` visível no admin console.
**Commit**: `chore(keycloak): adiciona client nest-app + client roles no realm dev (D-1)`

---

### T4: Endurecer `jwtVerify` do gateway + estender claims (Gateway stream)

**What**: Configurar `verify: { algorithms: ['RS256'], allowedIss, allowedAud }`, checar `azp`/`aud` manualmente, e estender `AuthenticatedClaims` com `resource_access`/`iss`/`aud`/`azp`.
**Where**: `apps/api-gateway/src/plugins/auth.ts` (+ helper puro `assertAzpOrAud` em arquivo co-localizado, ex. `auth.helpers.ts`).
**Depends on**: T2
**Reuses**: `buildGetJwks`/`secret` já existentes (`auth.ts:37-67`).
**Requirement**: KCR-04, KCR-05, KCR-06

**Tools**: MCP: `context7` (confirmar opções `verify` do `@fastify/jwt` ^9 / `fast-jwt` — nota de incerteza #1 do design) · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `ISSUER = ${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}`; `verify` com RS256 + iss + aud.
- [ ] `assertAzpOrAud(claims, clientId)` puro e testado: aceita `azp===client` OU `aud∋client`, senão sinaliza 401.
- [ ] `AuthenticatedClaims` estendido (`resource_access?`, `iss`, `aud`, `azp`).
- [ ] Unit (vitest): HS256→401, `iss` errado→401, `aud`/`azp` de outro client→401, token legítimo→passa.
- [ ] Gate passa: `pnpm --filter api-gateway typecheck && pnpm --filter api-gateway lint && pnpm --filter api-gateway test`.
- [ ] Test count: ≥4 novos casos passam.

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-gateway test` cobrindo os 4 cenários do _independent test_ da story "Endurecer JWT".
**Commit**: `feat(api-gateway): endurece jwtVerify (RS256+iss+aud/azp) e estende claims (KCR-04/05/06)`

---

### T5: Higienizar headers + propagar `x-app-roles` CSV (Gateway stream)

**What**: Reescrever o hook para deletar headers de entrada e setar `x-app-roles` a partir de `resource_access[client].roles`.
**Where**: `apps/api-gateway/src/plugins/tenant-context.ts` (+ helper puro `deriveAuthHeaders(claims, clientId)`).
**Depends on**: T4
**Reuses**: estrutura do hook `onRequest` atual (`tenant-context.ts:12-22`).
**Requirement**: KCR-01, KCR-02, KCR-03

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] Deleta **incondicionalmente** `x-app-role`, `x-app-roles`, `x-tenant-id`, `x-internal-token` antes de derivar.
- [ ] `roles=resource_access[clientId].roles`; se houver → `x-app-roles=roles.join(',')`; senão header ausente.
- [ ] `x-tenant-id` setado de `claims.tenant_id ?? DEFAULT_DEV_TENANT_ID` (bypass mantido); remove o set de `x-app-role` singular.
- [ ] Unit (vitest, `app.inject`): JWT com `resource_access.nest-app.roles=['mjv-admin']`→upstream recebe `x-app-roles: mjv-admin`; `x-app-roles` forjado + token sem roles→header ausente upstream; roles de outro client→ignoradas.
- [ ] Gate passa: `pnpm --filter api-gateway typecheck && pnpm --filter api-gateway lint && pnpm --filter api-gateway test`.
- [ ] Test count: ≥3 novos casos passam.

**Tests**: unit · **Gate**: quick
**Verify**: cenários do _independent test_ da story "Gateway lê/propaga lista nativa".
**Commit**: `feat(api-gateway): higieniza headers e propaga x-app-roles nativas (KCR-01/02/03)`

---

### T6: `JwtAuthGuard` (jose) no api-app (api-app stream)

**What**: Adicionar `jose` e criar guard que valida o JWT (JWKS própria) e anexa `req.user` (sub + roles do token).
**Where**: `apps/api-app/package.json` (add `jose`), `apps/api-app/src/presentation/admin/guards/jwt-auth.guard.ts` (novo).
**Depends on**: T1, T2
**Reuses**: padrão de guard NestJS; `env.KEYCLOAK_URL`/`KEYCLOAK_REALM`/`KEYCLOAK_CLIENT_ID` (hoje dead-code).
**Requirement**: KCR-07

**Tools**: MCP: `context7` (API `jose` `createRemoteJWKSet`/`jwtVerify`) · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `jose` adicionado ao `package.json` e instalado (`pnpm install`).
- [ ] `JwtAuthGuard.canActivate` valida assinatura/iss/aud + `azp`; singleton JWKS via `createRemoteJWKSet`.
- [ ] Sem token / inválido / iss|aud errados → `UnauthorizedException` (401).
- [ ] Sucesso → `req.user={ sub, roles: resource_access[clientId].roles ?? [] }`.
- [ ] Unit (vitest): sem `Authorization`→401; token inválido→401; token válido→`req.user.roles` populado. (JWKS/`jwtVerify` mockados.)
- [ ] Gate passa: `pnpm --filter api-app typecheck && pnpm --filter api-app lint && pnpm --filter api-app test`.
- [ ] Test count: ≥3 novos casos passam.

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-app test` cobrindo ausência/invalidez de token.
**Commit**: `feat(api-app): adiciona JwtAuthGuard com validacao jose/JWKS (KCR-07)`

---

### T7: `AdminRoleGuard` → roles do token + match OR (api-app stream)

**What**: Trocar a fonte de roles (`x-app-role` header → `req.user.roles`) e a lógica para match OR.
**Where**: `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts` (+ specs de controllers afetados em `presentation/admin/**/__tests__`).
**Depends on**: T6, T1
**Reuses**: o próprio `AdminRoleGuard` (`:1-26`); `AppRole` de `@aira/shared-types`.
**Requirement**: KCR-08, KCR-09

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] Lê `req.user?.roles ?? []` (não mais `req.headers['x-app-role']`).
- [ ] `requiredRoles.some(r => userRoles.includes(r))` → autoriza; senão `ForbiddenException` (403). Default `['mjv-admin']` mantido (fora de escopo).
- [ ] Defesa: `trim()` + descarta vazios ao normalizar roles.
- [ ] Unit (vitest): role suficiente→true; role insuficiente→403; múltiplas roles (OR) com uma válida→true; roles vazias→403.
- [ ] Specs de controllers admin que dependiam de `x-app-role` atualizados (sem deleção de casos — re-expressos via `req.user`).
- [ ] Gate passa: `pnpm --filter api-app typecheck && pnpm --filter api-app lint && pnpm --filter api-app test`.
- [ ] Test count: contagem ≥ baseline atual de specs admin (sem deleções silenciosas).

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-app test` verde com novos casos OR/403.
**Commit**: `feat(api-app): autoriza pela lista nativa de roles em modo OR (KCR-08/09)`

---

### T8: `api-auth` constants → enum compartilhado, remove `'admin'` [P] (api-auth stream)

**What**: Substituir `ROLES` local pelo enum de `@aira/shared-types`, eliminando `ADMIN:'admin'`.
**Where**: `apps/api-auth/package.json` (add dep `@aira/shared-types`), `apps/api-auth/src/config/constants.ts`, usos (`use-cases/google-sso-callback`, `google-verify`, `email-password-login`).
**Depends on**: T1
**Reuses**: enum de T1.
**Requirement**: KCR-10

**Tools**: MCP: NONE · Skill: `dev-guided`

**Done when**:
- [ ] `@aira/shared-types` adicionado ao `package.json` do api-auth.
- [ ] `ROLES.ADMIN='admin'` removido/realinhado; nomes de role referenciam `AppRole`.
- [ ] Use-cases compilam usando o enum (sem literais soltos divergentes).
- [ ] Gate passa: `pnpm --filter api-auth typecheck && pnpm --filter api-auth lint && pnpm --filter api-auth test`.
- [ ] Test count: specs existentes do api-auth continuam passando.

**Tests**: unit · **Gate**: quick
**Verify**: `grep -rn "'admin'" apps/api-auth/src` → nenhuma role morta; build verde.
**Commit**: `refactor(api-auth): usa enum AppRole compartilhado e remove role morta (KCR-10)`

---

### T9: `ensureUserRole` atribui client role no `nest-app` (api-auth stream)

**What**: Estender `ensureUserRole` para garantir+atribuir a **client role** correspondente (aditivo; mantém realm role e atributo `app_role`).
**Where**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` (+ atualizar `keycloak-admin.client.spec.ts`).
**Depends on**: T1, T2
**Reuses**: `getAdminToken`/`adminBase`/padrão `fetch`+idempotência do método atual (`:147-208`).
**Requirement**: KCR-12

**Tools**: MCP: `context7` (endpoints Admin REST de client roles) · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `getClientUuid(clientId)` via `GET /clients?clientId=`.
- [ ] `ensureClientRoleExists(uuid, role)`: `GET` da role; se 404 → `POST /clients/{uuid}/roles` (aditivo).
- [ ] `assignClientRole(userId, uuid, role)` idempotente via `role-mappings/clients/{uuid}`.
- [ ] `ensureUserRole` chama os 3 **além** do fluxo atual; realm role + atributo `app_role` **mantidos** (D-3).
- [ ] Unit (vitest, `fetch` mockado): cria role se ausente; atribui; idempotente em re-chamada; não emite DELETE.
- [ ] Gate passa: `pnpm --filter api-auth typecheck && pnpm --filter api-auth lint && pnpm --filter api-auth test`.
- [ ] Test count: ≥3 novos casos passam.

**Tests**: unit · **Gate**: quick
**Verify**: introspecção manual de um token pós-login (staging) mostra `resource_access.nest-app.roles` (nota de incerteza #2 do design).
**Commit**: `feat(api-auth): atribui client roles do nest-app no provisionamento (KCR-12)`

---

### T10: Wiring dos guards + e2e 401/403 (Integration)

**What**: Encadear `@UseGuards(JwtAuthGuard, AdminRoleGuard)` nos controllers admin e cobrir o fluxo HTTP ponta-a-ponta.
**Where**: `apps/api-app/src/presentation/admin/**/*.controller.ts` (4 controllers: customers, plans, customer-members, mjv-assignments) + `apps/api-app/test/integration` (ou `e2e`).
**Depends on**: T6, T7
**Reuses**: `test:integration` (jest+supertest) já configurado; controllers admin existentes.
**Requirement**: KCR-07, KCR-08, KCR-09 (verificação de aceite)

**Tools**: MCP: NONE · Skill: `dev-guided`, `security-best-practices`

**Done when**:
- [ ] `JwtAuthGuard` adicionado **antes** de `AdminRoleGuard` nos 4 controllers admin (escopo restrito — **não** global, não toca `/internal/*` nem rotas sem guard).
- [ ] e2e (jest+supertest): sem `Authorization`→401; token válido + role insuficiente→403; token válido + role suficiente (OR)→200; `x-app-roles` forjado **sem** token (api-app direto)→401.
- [ ] Gate passa: `pnpm --filter api-app test:integration`.
- [ ] Test count: ≥4 novos casos e2e passam.

**Tests**: integration · **Gate**: full
**Verify**: `pnpm --filter api-app test:integration` verde com a matriz 401/403/200.
**Commit**: `feat(api-app): encadeia JwtAuthGuard nos controllers admin + e2e 401/403 (KCR-07/08/09)`

---

## Pre-Approval Validation

### Check 1 — Task Granularity

| Task | Escopo | Status |
| ---- | ------ | ------ |
| T1 | 1 módulo de tipos | ✅ Granular |
| T2 | 1 var em 3 schemas (coeso) | ✅ Granular |
| T3 | 1 client no realm json | ✅ Granular |
| T4 | 1 plugin (verify+claims) | ✅ Granular |
| T5 | 1 plugin (hook) | ✅ Granular |
| T6 | 1 guard novo (+dep) | ✅ Granular |
| T7 | 1 guard (modifica) | ✅ Granular |
| T8 | 1 constants + usos do enum | ✅ Granular |
| T9 | 1 método (3 helpers coesos) | ✅ Granular |
| T10 | wiring + e2e (1 cross-cut coeso) | ✅ Granular |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (body) | Diagram (setas) | Status |
| ---- | ----------------- | --------------- | ------ |
| T1 | None | — | ✅ |
| T2 | None | — | ✅ |
| T3 | None | — | ✅ |
| T4 | T2 | T2→T4 | ✅ |
| T5 | T4 | T4→T5 | ✅ |
| T6 | T1, T2 | T1→T6, T2→T6 | ✅ |
| T7 | T6, T1 | T6→T7, T1→T7 | ✅ |
| T8 | T1 | T1→T8 | ✅ |
| T9 | T1, T2 | T1→T9, T2→T9 | ✅ |
| T10 | T6, T7 | T6→T10, T7→T10 | ✅ |

`[P]` entre si sem dependência mútua: (T1,T2,T3) ✅ · (T8,T9) editam arquivos disjuntos do mesmo pacote, sem estado mutável compartilhado ✅.

### Check 3 — Test Co-location Validation

| Task | Layer criada/modificada | Matrix exige | Task diz | Status |
| ---- | ----------------------- | ------------ | -------- | ------ |
| T1 | shared-types (declaração-pura, sem runtime/runner) | none | none | ✅ |
| T2 | config env | none | none | ✅ |
| T3 | config realm json | none | none | ✅ |
| T4 | gateway plugin | unit | unit | ✅ |
| T5 | gateway plugin | unit | unit | ✅ |
| T6 | api-app guard | unit | unit | ✅ |
| T7 | api-app guard | unit | unit | ✅ |
| T8 | api-auth constants/client | unit | unit | ✅ |
| T9 | api-auth admin client | unit | unit | ✅ |
| T10 | api-app guards no fluxo HTTP | integration | integration | ✅ |

Todos ✅ — nenhum `Tests: none` indevido; nenhum diferimento de teste.

---

## Requirement Traceability (task → requisito)

| Req | Task(s) | Status |
| --- | ------- | ------ |
| KCR-01 | T5 (+T2/T3) | In Tasks |
| KCR-02 | T5 | In Tasks |
| KCR-03 | T5 | In Tasks |
| KCR-04 | T4 | In Tasks |
| KCR-05 | T4 | In Tasks |
| KCR-06 | T4 (+T3 audience) | In Tasks |
| KCR-07 | T6, T10 | In Tasks |
| KCR-08 | T7, T10 | In Tasks |
| KCR-09 | T7, T10 | In Tasks |
| KCR-10 | T1, T8 | In Tasks |
| KCR-12 | T9 (+T2/T3) | In Tasks |

11/11 requisitos cobertos por tarefas.
