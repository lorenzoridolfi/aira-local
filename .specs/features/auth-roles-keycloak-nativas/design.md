# Roles Nativas do Keycloak (resource_access) — Design

**Spec**: `.specs/features/auth-roles-keycloak-nativas/spec.md`
**Context**: `.specs/features/auth-roles-keycloak-nativas/context.md` (C-01…C-04)
**Status**: Draft

---

## Decisões de design (fecham gray areas remanescentes)

| # | Decisão | Escolha | Racional |
| - | ------- | ------- | -------- |
| D-1 | Client de onde ler `resource_access.<client>.roles` | **`nest-app`**, exposto via env **`KEYCLOAK_CLIENT_ID`** compartilhado nos 3 serviços. Adicionar um client equivalente `nest-app` ao `docker/keycloak/realm-aira.json` para paridade dev. | Alinha com os _independent tests_ da spec (`resource_access.nest-app.roles`) e com o Keycloak externo MJV (realm `MJV-Aira-dev`, client `nest-app`, [[external_keycloak]]). Env-configurável evita hardcode entre dev (`aira`) e MJV. |
| D-2 | Validação de JWT no `api-app` (hoje **zero** infra) | **`jose`** (`createRemoteJWKSet` + `jwtVerify`) num **guard custom** `JwtAuthGuard`, sem passport. | Mesma família de JWKS do gateway (`get-jwks` usa `jose` por baixo), mínimo de dependências, controle fino sobre 401 vs 403 e match OR. |
| D-3 | `api-auth` cria a client role se ela não existir? | **Ensure-create aditivo**: garante a existência da client role no client `nest-app` (cria se ausente) e a atribui ao usuário. **Não** apaga realm role nem o atributo `app_role`. | Keycloak MJV é compartilhado — só aditivo ([[feedback_keycloak_no_delete]]). Idempotência evita erro em re-login. |
| D-4 | Home do enum único de roles (KCR-10) | **`@aira/shared-types`** (novo `src/roles.ts`). `api-auth` passa a depender de `@aira/shared-types` (hoje não depende). | gateway e api-app **já** dependem; centraliza os 4 nomes e mata `ROLES.ADMIN='admin'`. |
| D-5 | `aud` vs `azp` no Keycloak | Aceitar como válido se **`azp === KEYCLOAK_CLIENT_ID`** OU **`aud` contém `KEYCLOAK_CLIENT_ID`**. Recomendar (aditivo) um _audience mapper_ no client `nest-app` para popular `aud`. | Access tokens do Keycloak frequentemente **não** trazem o próprio client em `aud` (só em `azp`). Validar só `aud` rejeitaria tokens legítimos; validar `azp` cobre o caso real. |
| D-6 | `api-app` lê roles do token ou do header? | **Do token validado** (`resource_access[client].roles`). O `x-app-roles` do gateway segue sendo propagado (compat / `x-tenant-id`), mas **não** é base de autorização. | C-04: token é a fonte autoritativa. Fecha o bypass mesmo se o api-app for alcançado direto. |

---

## Architecture Overview

A correção troca a **fonte de roles** (atributo `app_role` → lista nativa `resource_access.<client>.roles`) e fecha o
escalonamento de privilégio em **duas camadas independentes**: o gateway higieniza/propaga e endurece a verificação;
o `api-app` valida o JWT por conta própria e autoriza pelo token (não confia no header).

```mermaid
sequenceDiagram
    participant C as Cliente (SPA)
    participant GW as api-gateway (Fastify)
    participant APP as api-app (NestJS)
    participant KC as Keycloak (JWKS)

    C->>GW: request + Authorization: Bearer JWT<br/>(+ x-app-roles forjado?)
    Note over GW: 1. DELETA x-app-role/x-app-roles/<br/>x-tenant-id/x-internal-token (KCR-03)
    GW->>KC: getPublicKey(kid)
    Note over GW: 2. jwtVerify RS256 + iss + aud/azp (KCR-04/05/06)<br/>alg≠RS256 / iss errado / aud errado → 401
    Note over GW: 3. roles = resource_access[CLIENT].roles<br/>seta x-app-roles CSV (KCR-01/02)
    GW->>APP: proxy + Authorization (repassado) + x-app-roles + x-tenant-id
    Note over APP: 4. JwtAuthGuard: jose jwtVerify(JWKS)<br/>sem/inválido → 401 (KCR-07)
    Note over APP: 5. AdminRoleGuard: roles do TOKEN ∩ @Roles (OR)<br/>vazio → 403 (KCR-08/09)
    APP-->>C: 200 / 401 / 403

    Note over C,APP: Direto no api-app (sem gateway) com x-app-roles forjado e sem JWT → 401 (KCR-07)
```

**Provisionamento (api-auth, P2):**

```mermaid
graph LR
    A[ensureUserRole user, role] --> B[ensureClientRoleExists<br/>client nest-app — cria se ausente]
    B --> C[assign client role<br/>role-mappings/clients/&#123;id&#125;]
    A -.aditivo, mantém.-> D[realm role + atributo app_role]
    C --> E[token de novo login traz<br/>resource_access.nest-app.roles]
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| `authPlugin` (`@fastify/jwt` + `get-jwks`) | `apps/api-gateway/src/plugins/auth.ts:37-67` | **Estender** o `register(jwt, …)` com opções `verify` (RS256/iss/aud) e validar `azp` no hook. |
| `tenantContextPlugin` (onRequest hook) | `apps/api-gateway/src/plugins/tenant-context.ts:12-22` | **Reescrever**: deletar headers de entrada + ler `resource_access[client].roles` + setar `x-app-roles` CSV. |
| `AuthenticatedClaims` interface | `apps/api-gateway/src/plugins/auth.ts:12-19` | **Estender** com `resource_access?: Record<string,{roles:string[]}>`, `iss`, `aud`, `azp`. |
| `AdminRoleGuard` + `@Roles()` | `apps/api-app/.../admin/guards/admin-role.guard.ts:1-26` | **Modificar**: ler roles de `req.user` (token) em vez de `x-app-role`; match OR; 403 ao falhar. Remover default permissivo? → **fora de escopo** (spec), mantém `['mjv-admin']`. |
| `ensureUserRole` | `apps/api-auth/.../keycloak/keycloak-admin.client.ts:147-208` | **Estender**: após realm role + atributo, garantir+atribuir **client role** no client `nest-app`. |
| `ROLES` const | `apps/api-auth/src/config/constants.ts:1-5` | **Substituir** por re-export do enum de `@aira/shared-types`; eliminar `ADMIN:'admin'`. |
| `@aira/shared-types` | `packages/shared-types/src/index.ts` | **Novo** `roles.ts` exportado pelo barrel; consumido pelos 3 serviços. |
| `env.ts` (zod) dos 3 serviços | `apps/*/src/config/env.ts` | **Adicionar** `KEYCLOAK_CLIENT_ID` (+ `KEYCLOAK_ISSUER` derivável de base+realm). |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| Keycloak JWKS | gateway já usa `get-jwks`; api-app passa a usar `jose` `createRemoteJWKSet` no mesmo endpoint `…/realms/{realm}/protocol/openid-connect/certs`. |
| Proxy gateway→api-app | `@fastify/http-proxy` (`apps/api-gateway/src/app.ts:108-116`) **sem** `rewriteRequestHeaders` → repassa `Authorization` por padrão; api-app revalida o **mesmo** token. |
| Keycloak Admin API | `api-auth` já fala Admin REST via `fetch` (service account `aira-auth`); adicionar endpoints de client role. |
| `docker/keycloak/realm-aira.json` | Adicionar client `nest-app` + suas client roles + (opcional) audience mapper, para paridade dev. |

### Concerns / Pontos frágeis a tratar no design

- **Repasse do `Authorization` ao api-app** é o que viabiliza a validação independente. Se algum dia o gateway passar a
  filtrar headers via `rewriteRequestHeaders`, **não** remover `authorization`. → documentar na task.
- **`fast-jwt` (sob o `@fastify/jwt`)**: confirmar os nomes exatos das opções de `verify` (`allowedIss`, `allowedAud`,
  `algorithms`) **contra a versão instalada** (`@fastify/jwt` ^9) antes de implementar — _flag de incerteza, validar na task, não assumir_.
- **`azp`** não é validado nativamente por `fast-jwt`/`jose` → checagem manual no hook/guard.
- Rotas `api-app` hoje **sem guard** (workspaces/uploads/email-templates) permanecem **fora de escopo** (spec Out of Scope); o design não as altera.

---

## Components

### 1. `@aira/shared-types` — enum de roles (KCR-10) · P2

- **Purpose**: Única fonte dos nomes de role; elimina literais divergentes e a constante morta `'admin'`.
- **Location**: `packages/shared-types/src/roles.ts` (export via `src/index.ts`).
- **Interfaces**:
  - `const APP_ROLES = ['mjv-admin','customer-admin','mjv-member','customer-member'] as const`
  - `type AppRole = (typeof APP_ROLES)[number]`
  - `function isAppRole(v: unknown): v is AppRole`
- **Dependencies**: nenhuma.
- **Reuses**: barrel existente `src/index.ts`.

### 2. Gateway · `authPlugin` endurecido (KCR-04/05/06) · P1

- **Purpose**: Tornar a verificação de JWT confiável antes de extrair roles.
- **Location**: `apps/api-gateway/src/plugins/auth.ts`.
- **Interfaces** (config `register(jwt, …)`):
  - `verify: { algorithms: ['RS256'], allowedIss: ISSUER, allowedAud: KEYCLOAK_CLIENT_ID, maxAge?, requiredClaims?: ['exp'] }`
  - hook pós-verify: `assertAzpOrAud(claims, KEYCLOAK_CLIENT_ID)` → `401` se falhar.
  - `ISSUER = ${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}`.
- **Dependencies**: `env.KEYCLOAK_CLIENT_ID` (novo), `KEYCLOAK_BASE_URL`, `KEYCLOAK_REALM`.
- **Reuses**: `buildGetJwks`/`secret` já existentes; só adiciona opções `verify` + checagem `azp`.

### 3. Gateway · `tenantContextPlugin` reescrito (KCR-01/02/03) · P1

- **Purpose**: Higienizar headers de entrada e propagar a lista nativa de roles.
- **Location**: `apps/api-gateway/src/plugins/tenant-context.ts`.
- **Interfaces** (hook `onRequest`, após auth):
  1. `for (h of ['x-app-role','x-app-roles','x-tenant-id','x-internal-token']) delete request.headers[h]` (incondicional).
  2. `roles = claims.resource_access?.[CLIENT]?.roles ?? []`
  3. `if (roles.length) request.headers['x-app-roles'] = roles.join(',')` (senão, ausente).
  4. `request.headers['x-tenant-id'] = claims.tenant_id ?? DEFAULT_DEV_TENANT_ID` (bypass multi-tenant mantido).
- **Dependencies**: `env.KEYCLOAK_CLIENT_ID`, `AuthenticatedClaims` estendido.
- **Reuses**: estrutura do hook atual; remove o set de `x-app-role` (singular).

### 4. api-app · `JwtAuthGuard` (NOVO, KCR-07) · P1

- **Purpose**: Validar o JWT por conta própria e anexar claims/roles ao request.
- **Location**: `apps/api-app/src/presentation/admin/guards/jwt-auth.guard.ts` (+ provider em `app.module.ts`).
- **Interfaces**:
  - `canActivate(ctx): Promise<boolean>` → `jose.jwtVerify(token, JWKS, { issuer, audience? })`; valida `azp`/`aud`.
  - Sem `Authorization`/inválido/`iss`/`aud` errado → `throw new UnauthorizedException()` (**401**).
  - Sucesso → `req.user = { sub, roles: resource_access[CLIENT].roles ?? [], … }`.
  - JWKS via singleton `createRemoteJWKSet(new URL(certsUrl))` (cache interno do `jose`).
- **Dependencies**: `jose`, `env.KEYCLOAK_URL`/`KEYCLOAK_REALM`/`KEYCLOAK_CLIENT_ID` (hoje dead-code, passam a ser usados).
- **Reuses**: padrão de guard NestJS; roda **antes** do `AdminRoleGuard` (ordem em `@UseGuards(JwtAuthGuard, AdminRoleGuard)`).

### 5. api-app · `AdminRoleGuard` modificado (KCR-08/09) · P1

- **Purpose**: Autorizar pela lista de roles do **token**, em modo OR.
- **Location**: `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts`.
- **Interfaces**:
  - `requiredRoles = reflector.getAllAndOverride(ROLES_KEY) ?? ['mjv-admin']` (default mantido — fora de escopo).
  - `userRoles = req.user?.roles ?? []` (do token; **não** mais `req.headers['x-app-role']`).
  - `if (requiredRoles.some(r => userRoles.includes(r))) return true; else throw ForbiddenException` (**403**).
- **Dependencies**: `req.user` populado pelo `JwtAuthGuard`; `AppRole` do shared-types.
- **Reuses**: o próprio guard atual (troca fonte + lógica de match para OR).

### 6. api-auth · `ensureUserRole` + client roles (KCR-12) · P2

- **Purpose**: Atribuir a **client role** do `nest-app` ao garantir o perfil, para o token novo trazer `resource_access`.
- **Location**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts`.
- **Interfaces** (novos helpers privados + extensão):
  - `getClientUuid(clientId): Promise<string>` → `GET /clients?clientId={CLIENT}` (cacheável).
  - `ensureClientRoleExists(clientUuid, roleName): Promise<RoleRepresentation>` → `GET …/clients/{id}/roles/{name}`; se 404 → `POST …/clients/{id}/roles` (aditivo).
  - `assignClientRole(userId, clientUuid, role)` → idempotente via `GET …/users/{id}/role-mappings/clients/{id}`; senão `POST` a role.
  - `ensureUserRole(userId, roleName)` passa a chamar os 3 acima **além** do que já faz (realm role + atributo `app_role` mantidos — D-3).
- **Dependencies**: `env.KEYCLOAK_CLIENT_ID`, service account `aira-auth` com `realm-management` (já presente).
- **Reuses**: `getAdminToken`, `adminBase`, padrão `fetch` + idempotência já usados no método atual.

### 7. Config — `KEYCLOAK_CLIENT_ID` nos 3 serviços (D-1)

- **Location**: `apps/api-gateway/src/config/env.ts`, `apps/api-app/src/config/env.ts`, `apps/api-auth/src/config/env.ts`.
- **Interfaces**: `KEYCLOAK_CLIENT_ID: z.string().default('nest-app')`. (api-app reaproveita `KEYCLOAK_URL`/`KEYCLOAK_REALM` já declarados.)
- **Reuses**: schemas zod existentes; `.env.example` e `docker/keycloak/realm-aira.json` (add client `nest-app`).

---

## Data Models

### Claims do token (forma esperada após D-1)

```typescript
interface AuthenticatedClaims {
  sub: string;
  email?: string;
  tenant_id?: string;
  iss: string;                 // {BASE_URL}/realms/{realm}
  aud: string | string[];      // deve conter KEYCLOAK_CLIENT_ID (ou azp)
  azp?: string;                // authorized party = client
  resource_access?: Record<string, { roles: string[] }>; // fonte de verdade
  app_role?: string;           // legado — NÃO usado para authz (mantido por compat)
  exp: number;
  iat: number;
}
```

**Relationships**: `roles = resource_access[KEYCLOAK_CLIENT_ID].roles`; cada item ∈ `AppRole` (`@aira/shared-types`).

### Header de propagação

`x-app-roles: "mjv-admin,mjv-member"` (CSV, sem espaços; ausente quando não há roles para o client).

---

## Error Handling Strategy

| Cenário | Onde | Handling | Resposta |
| ------- | ---- | -------- | -------- |
| `alg ≠ RS256` | gateway / api-app | allowlist `algorithms:['RS256']` | **401** (KCR-04) |
| `iss` ≠ esperado | gateway / api-app | `allowedIss` / `jose issuer` | **401** (KCR-05) |
| `aud`/`azp` ≠ client | gateway / api-app | `allowedAud` + checagem `azp` | **401** (KCR-06) |
| Sem `Authorization` / expirado / assinatura inválida | api-app `JwtAuthGuard` | `UnauthorizedException` | **401** (KCR-07) |
| Token válido, `resource_access[client].roles` ∩ `@Roles` = ∅ | api-app `AdminRoleGuard` | `ForbiddenException` | **403** (KCR-08/09) |
| `resource_access` ausente/vazio em token válido | api-app | autenticado, sem roles → match falha | **403** (edge case) |
| `x-app-roles` forjado, sem token (api-app direto) | api-app `JwtAuthGuard` | header ignorado; sem token | **401** (KCR-07) |
| `x-app-roles` forjado, token sem roles (via gateway) | gateway | deletado no passo 1; não re-setado | header não chega (KCR-03) |
| Roles de **outro** client (`resource_access.<outro>`) | gateway / api-app | só lê `[KEYCLOAK_CLIENT_ID]` | ignoradas (edge) |
| CSV com espaços/vazios em `x-app-roles` | api-app | `trim()` + descarta vazios (defesa) | — (token é autoritativo) |
| `/internal/*` | api-app | `InternalAuthMiddleware` (`x-internal-token`) — inalterado | `x-app-roles` não concede admin (KCR-07) |

---

## Requirement Traceability (design → componentes)

| Req | Componente(s) | Story | Phase |
| --- | ------------- | ----- | ----- |
| KCR-01 | #3 tenantContext | P1 | In Design |
| KCR-02 | #3 tenantContext | P1 | In Design |
| KCR-03 | #3 tenantContext (delete incondicional) | P1 | In Design |
| KCR-04 | #2 authPlugin | P1 | In Design |
| KCR-05 | #2 authPlugin | P1 | In Design |
| KCR-06 | #2 authPlugin (+ azp manual) | P1 | In Design |
| KCR-07 | #4 JwtAuthGuard | P1 | In Design |
| KCR-08 | #4+#5 guards (token authoritative) | P1 | In Design |
| KCR-09 | #5 AdminRoleGuard (match OR) | P1 | In Design |
| KCR-10 | #1 shared-types + #6 constants | P2 | In Design |
| KCR-12 | #6 ensureUserRole client roles | P2 | In Design |

**Cobertura:** 11/11 requisitos mapeados a componentes. (Próxima fase: Tasks.)

---

## Tech Decisions (não-óbvias)

| Decisão | Escolha | Racional |
| ------- | ------- | -------- |
| Validar `azp` além de `aud` | Aceitar `azp===client` OU `aud∋client` | Keycloak não põe o próprio client em `aud` por padrão (D-5). |
| api-app valida token (não só gateway) | Defesa em profundidade | Fecha bypass se api-app for alcançado direto (KCR-07/C-04). |
| Manter `app_role` (atributo+mapper+escrita) | Não remover, só parar de **ler** p/ authz | Keycloak compartilhado, só aditivo ([[feedback_keycloak_no_delete]]); back-compat. |
| `jose` no api-app (não passport) | Guard custom leve | Menos deps; paridade com JWKS do gateway; controle 401/403. |
| `nest-app` env-configurável | `KEYCLOAK_CLIENT_ID` | Dev (`aira`) e MJV (`MJV-Aira-dev`) com mesmo código. |

---

## Notas de incerteza (validar na fase Tasks, não assumir)

1. **`@fastify/jwt` ^9 / `fast-jwt`**: confirmar nomes exatos das opções `verify` (`allowedIss`, `allowedAud`, `algorithms`) na versão instalada antes de codar. Se a API diferir, ajustar para checagem manual no hook.
2. **`resource_access` no token**: depende de o client `nest-app` ter client roles atribuídas e de a SPA/escopo incluí-las no token. A task P2 (api-auth) provê isso; validar com introspecção real de um token pós-mudança.
3. **Audience mapper no `nest-app`**: se a estratégia final exigir `aud∋nest-app`, adicionar mapper aditivo no Keycloak (dev: `realm-aira.json`; MJV: provisionamento aditivo).
