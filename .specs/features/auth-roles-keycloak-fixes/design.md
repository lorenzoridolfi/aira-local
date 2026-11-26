# Correções de Auth/Roles Keycloak — Design

**Spec**: `.specs/features/auth-roles-keycloak-fixes/spec.md`
**Context**: `.specs/features/auth-roles-keycloak-fixes/context.md` (C-FIX-01…07)
**Status**: Draft

---

## Decisões de design

| # | Decisão | Escolha | Racional |
| - | ------- | ------- | -------- |
| DD-1 | Onde mora a extração de roles + checagem de azp | **Helpers puros duplicados** por serviço: gateway `auth.helpers.ts` (já existe) e api-app `guards/claims.helpers.ts` (novo), **estruturalmente idênticos**, cada um com seus unit tests. | Pacote `@aira/auth` compartilhado segue **out-of-scope** (spec). `@aira/shared-types` é declaração-pura (sem test runner) — não bolar runtime+vitest nele agora. Divergência mitigada por tabela-verdade testada em ambos. Consolidação fica como dívida registrada. |
| DD-2 | Fonte de roles | `extractNativeRoles(claims, clientId)` = **dedup(`realm_access.roles` ∪ `resource_access[clientId].roles`)**. | C-FIX-02 — robusto ao que o `MJV-Aira-dev` emite; resolve #6 (tokens atuais têm `realm_access`). |
| DD-3 | Binding de client | `azpAllowed(claims, allowlist)` = `azp ∈ allowlist` **OU** `aud ∩ allowlist ≠ ∅`. Allowlist via env CSV. Substitui `assertAzpOrAud(_, clientId)`. | C-FIX-03 — aceita `azp=aira-auth` (real) sem perder o endurecimento. |
| DD-4 | Issuer/JWKS | `resolveIssuer()` = `(KEYCLOAK_PUBLIC_URL ?? base).replace(/\/$/,'') + '/realms/' + realm`. Usado para `allowedIss` **e** domínio do JWKS, no gateway e no api-app. | C-FIX-04/#3 — `iss` do token é o host público (realm `MJV-Aira-dev`). |
| DD-5 | Authn vs Authz | **Authn global**: `JwtAuthGuard` como `APP_GUARD` + decorator `@Public()` (opt-out). **Authz explícito**: `AdminRoleGuard` + `@Roles` permanecem por-controller admin. | C-FIX-06/#7 — novos controllers admin nascem autenticados; roles continuam explícitas por rota. Menor blast-radius que tornar authz global. |
| DD-6 | Rotas hoje abertas | Marcar `@Public()` em: `health`, `/internal/*` (usam `x-internal-token`), `uploads*`, `workspaces*`. **Email admin** NÃO é público → ganha `AdminRoleGuard`. | Preserva comportamento das rotas **fora de escopo** (não passam a exigir JWT) ao adotar o guard global; fecha só as admin (#7). |
| DD-7 | callerRole | `primaryAdminRole(roles)` = `'mjv-admin'` se presente, senão `'customer-admin'` se presente, senão `''`. Controller passa isso (de `req.user.roles`) ao use-case. | #1 — preserva a regra do use-case (`callerRole === 'customer-admin'`) sem alterá-lo. |
| DD-8 | Provisionamento no login | Bloco de **client role** (linhas 215-219) embrulhado em try/catch → `logger.warn` + segue. Realm role permanece como está (fatal). | C-FIX-05/#5 — a parte nova/arriscada vira best-effort; o núcleo (realm role, que alimenta `realm_access`) mantém a garantia atual. |

---

## Architecture Overview

O fluxo de auth é corrigido para casar com o **token real** (emitido por `aira-auth`, roles em `realm_access`,
`iss` público) e mirar o realm **`MJV-Aira-dev`** via env. A extração de roles passa a unir as duas fontes nativas.

```mermaid
sequenceDiagram
    participant C as Cliente (SPA)
    participant GW as api-gateway
    participant APP as api-app (NestJS)
    participant KC as Keycloak MJV-Aira-dev (JWKS público)

    Note over C: login Google → api-auth emite token (azp=aira-auth,<br/>iss=público, realm_access.roles=[...])
    C->>GW: Bearer JWT
    Note over GW: jwtVerify RS256 + allowedIss(público) (DD-4)<br/>azpAllowed(claims, ALLOWLIST) (DD-3) → 401 se fora
    Note over GW: x-app-roles = extractNativeRoles(claims, client) (DD-2)<br/>(deleta headers forjados — invariante KCR-03)
    GW->>APP: proxy + Authorization repassado
    Note over APP: APP_GUARD JwtAuthGuard (global, @Public opt-out) (DD-5)<br/>jwtVerify RS256+issuer+azpAllowed → 401
    Note over APP: req.user.roles = extractNativeRoles(claims, client) (DD-2)
    Note over APP: AdminRoleGuard (authz, OR-match) → 403
    Note over APP: customer-members: callerRole = primaryAdminRole(req.user.roles) (DD-7)
    APP-->>C: 200 / 401 / 403
```

Provisionamento (api-auth) vira best-effort na parte de client role:

```mermaid
graph LR
    A[ensureUserRole] --> B[realm role + app_role attr<br/>fatal, como hoje]
    B --> C{try: client role nest-app}
    C -- ok --> D[atribuída]
    C -- erro --> E[logger.warn + segue<br/>login NÃO falha DD-8]
```

---

## Code Reuse Analysis

### Existing Components to Leverage / Modify

| Componente | Location | Mudança |
| ---------- | -------- | ------- |
| `assertAzpOrAud`, `deriveAuthHeaders`, `ClientClaims` | `apps/api-gateway/src/plugins/auth.helpers.ts` | Substituir `assertAzpOrAud`→`azpAllowed(allowlist)`; `deriveAuthHeaders` usa `extractNativeRoles`; estender `ClientClaims` com `realm_access`. |
| `authPlugin` (`verify`/`secret`) | `apps/api-gateway/src/plugins/auth.ts:52-90` | `issuer` via `resolveIssuer()` (público); manter `algorithms:['RS256']`; trocar a checagem para `azpAllowed`. |
| `JwtAuthGuard` | `apps/api-app/src/presentation/admin/guards/jwt-auth.guard.ts` | issuer público; **`algorithms:['RS256']`** (#4); `azpAllowed`; `req.user.roles = extractNativeRoles(...)`; ler `@Public` (skip). |
| `AdminRoleGuard` | `.../guards/admin-role.guard.ts:8` | default `['mjv-admin']` **nomeado** (#9); remover `trim/filter` defensivo (P3). |
| `customer-members.controller` | `.../admin/customer-members/customer-members.controller.ts:43,58` | `callerRole = primaryAdminRole(req.user.roles)` (#1). |
| `email-templates.controller` | `.../email-templates/email-templates.controller.ts:28,70` | `@UseGuards(AdminRoleGuard)` + `@Roles(...)` (#7). |
| `ensureUserRole` + helpers | `apps/api-auth/.../keycloak-admin.client.ts:153-280` | client-role block não-fatal (#5); memoizar UUID + remover re-read GET (#10). |
| `env.ts` (3 serviços) | `apps/*/src/config/env.ts` | `KEYCLOAK_PUBLIC_URL` (gateway/api-app — api-auth já tem); `KEYCLOAK_AZP_ALLOWLIST`. |
| realm dev | `docker/keycloak/realm-aira.json` (client `nest-app`) | secret via env documentado; remover service account/direct grants (#8). |
| e2e helpers | `apps/api-app/test/e2e/*` vs `test/integration/*` | de-duplicar (P3). |

### Integration Points

| Sistema | Método |
| ------- | ------ |
| Keycloak `MJV-Aira-dev` | env: `KEYCLOAK_PUBLIC_URL`, `KEYCLOAK_REALM=MJV-Aira-dev`, `KEYCLOAK_AZP_ALLOWLIST`. JWKS e `iss` via issuer público. |
| Proxy gateway→api-app | inalterado (repassa `Authorization`); `JwtAuthGuard` global revalida. |
| `@aira/shared-types` | continua fonte do enum `AppRole`; `@Roles`/mocks passam a referenciá-lo (P3). |

### Concerns

- **Token real (KCF-09):** o shape do `MJV-Aira-dev` **não é verificável deste ambiente** (VPN-only). `extractNativeRoles` (união) e `azpAllowed` (allowlist) tornam o código **robusto** a realm-roles ou client-roles; os **defaults** (`KEYCLOAK_AZP_ALLOWLIST`, realm, issuer) só são confirmados após introspecção real → gate KCF-09.
- **Guard global + rotas abertas (DD-6):** se uma rota hoje aberta não receber `@Public`, passa a exigir JWT (fail-closed). A lista de rotas a anotar é enumerável (ver Components); cobrir todas evita 401 inesperado em rota fora de escopo.

---

## Components

### 1. `claims.helpers` — extração unificada + allowlist (DD-1/2/3)

- **Purpose**: funções puras de extração de roles e validação de client, testáveis sem framework.
- **Location**: `apps/api-gateway/src/plugins/auth.helpers.ts` (estende) + `apps/api-app/src/presentation/admin/guards/claims.helpers.ts` (novo, espelho).
- **Interfaces**:
  - `extractNativeRoles(claims, clientId): string[]` — `[...new Set([...(realm_access?.roles ?? []), ...(resource_access?.[clientId]?.roles ?? [])])]`.
  - `azpAllowed(claims, allowlist: string[]): boolean` — `azp ∈ allowlist || aud ∩ allowlist ≠ ∅`.
  - `resolveIssuer(publicUrl|undefined, baseUrl, realm): string` — normaliza barra final.
  - `parseAllowlist(csv: string): string[]` — trim + drop vazios.
- **Dependencies**: nenhuma (puras).
- **Reuses**: estrutura de `auth.helpers.ts` atual.

### 2. Gateway `authPlugin` (KCF-03/04) 

- **Location**: `apps/api-gateway/src/plugins/auth.ts`.
- **Interfaces**: `verify: { algorithms:['RS256'], allowedIss: resolveIssuer(...) }`; JWKS `domain: resolveIssuer(...)`; hook pós-verify usa `azpAllowed(request.user, allowlist)` → 401.
- **Dependencies**: `env.KEYCLOAK_PUBLIC_URL`, `KEYCLOAK_AZP_ALLOWLIST`, `KEYCLOAK_BASE_URL`, `KEYCLOAK_REALM`.

### 3. Gateway `deriveAuthHeaders` (KCF-02)

- **Location**: `apps/api-gateway/src/plugins/auth.helpers.ts`.
- **Interfaces**: `x-app-roles = extractNativeRoles(claims, clientId).join(',')` (omitido se vazio); `x-tenant-id` inalterado.

### 4. `JwtAuthGuard` global + `@Public` (KCF-02/03/04/05/07 authn)

- **Location**: `apps/api-app/.../guards/jwt-auth.guard.ts` + novo `common/public.decorator.ts` + registro `APP_GUARD` em `app.module.ts`.
- **Interfaces**:
  - `@Public()` = `SetMetadata('isPublic', true)`; o guard pula quando presente.
  - `jwtVerify(token, JWKS, { issuer: resolveIssuer(...), algorithms: ['RS256'] })`; `azpAllowed`; sucesso → `req.user = { sub, roles: extractNativeRoles(payload, clientId) }`.
  - JWKS singleton com URL do issuer público.
- **Dependencies**: `env.KEYCLOAK_PUBLIC_URL`/`KEYCLOAK_URL`/`KEYCLOAK_REALM`/`KEYCLOAK_CLIENT_ID`/`KEYCLOAK_AZP_ALLOWLIST`, `Reflector`.
- **Reuses**: guard atual; `claims.helpers`.

### 5. `@Public()` nas rotas fora de escopo (DD-6)

- **Location**: controllers `uploads`, `workspaces`, `workspace-members`, `workspace-documents`, `users` (`/internal/users/provision`), `documents` (`/internal/documents/upload`), e o `GET /health` se existir no api-app.
- **Interfaces**: decorator `@Public()` em classe/rota; preserva comportamento atual (sem JWT).

### 6. `AdminRoleGuard` (KCF-10) + email controllers (KCF-07 authz)

- **Location**: `.../guards/admin-role.guard.ts`; `.../email-templates/email-templates.controller.ts`.
- **Interfaces**: `DEFAULT_REQUIRED_ROLES = ['mjv-admin']` (literal nomeado); email controllers ganham `@UseGuards(AdminRoleGuard)` + `@Roles('mjv-admin')` (perfil a confirmar com produto; default mjv-admin).

### 7. `customer-members.controller` (KCF-01)

- **Location**: `.../admin/customer-members/customer-members.controller.ts:43,58`.
- **Interfaces**: `const callerRole = primaryAdminRole(req.user?.roles ?? [])` (helper em `claims.helpers`/guard), passado ao use-case. Specs do controller atualizados para popular `req.user.roles`.

### 8. `ensureUserRole` resiliente + eficiente (KCF-06/11)

- **Location**: `apps/api-auth/.../keycloak-admin.client.ts`.
- **Interfaces**:
  - Client-role block (`getClientUuid`→`ensureClientRoleExists`→`assignClientRole`) dentro de `try { } catch (e) { this.logger?.warn(...) }` — não relança.
  - `getClientUuid`: memoiza em `this.cachedClientUuid` (como `cachedAdminToken`).
  - `ensureClientRoleExists`: após `POST` de criação, retornar `{ name: roleName }` (sem o 3º GET de releitura).
- **Dependencies**: logger (Nest `Logger`), `env.KEYCLOAK_CLIENT_ID`.

### 9. Config — env + realm (KCF-04/03/08)

- **Location**: `apps/api-gateway/src/config/env.ts`, `apps/api-app/src/config/env.ts`, `.env.example`, `docker/keycloak/realm-aira.json`.
- **Interfaces**:
  - `KEYCLOAK_PUBLIC_URL: z.string().url().optional()` (gateway/api-app).
  - `KEYCLOAK_AZP_ALLOWLIST: z.string().default('aira-auth,nest-app')` (gateway/api-app). *(default confirmado por KCF-09)*
  - `.env.example`: documentar `KEYCLOAK_NEST_APP_CLIENT_SECRET` e o uso do realm `MJV-Aira-dev` (issuer público).
  - `nest-app` dev: `bearerOnly: true` (ou sem `serviceAccountsEnabled`/`directAccessGrantsEnabled`/`standardFlowEnabled`); secret só via env.

### 10. Verificação com token real (KCF-09) — não-código

- **Procedimento**: obter um access token real do `MJV-Aira-dev` (login via app/staging com VPN), decodificar (`jwt` decode / `! node -e`), registrar `iss/azp/aud/realm_access.roles/resource_access` em `context.md`/STATE, e **ajustar** `KEYCLOAK_AZP_ALLOWLIST`/realm/issuer conforme o real.

---

## Data Models

### Claims (estendido)

```typescript
interface AuthenticatedClaims {
  sub: string;
  iss: string;                 // issuer PÚBLICO ({KEYCLOAK_PUBLIC_URL}/realms/{realm})
  azp?: string;                // ex.: 'aira-auth'
  aud?: string | string[];
  realm_access?: { roles: string[] };                 // fonte nativa (atual nos tokens)
  resource_access?: Record<string, { roles: string[] }>; // fonte nativa (client roles)
  tenant_id?: string;
  exp: number; iat: number;
}
```

`roles = unique(realm_access.roles ∪ resource_access[KEYCLOAK_CLIENT_ID].roles)` — cada item idealmente ∈ `AppRole`.

### Env novas

| Var | Serviços | Default | Uso |
| --- | -------- | ------- | --- |
| `KEYCLOAK_PUBLIC_URL` | gateway, api-app | (optional) | issuer + JWKS (público). |
| `KEYCLOAK_AZP_ALLOWLIST` | gateway, api-app | `aira-auth,nest-app` | clients aceitos (azp/aud). |
| `KEYCLOAK_NEST_APP_CLIENT_SECRET` | (realm import dev) | — (doc) | secret do client `nest-app` dev. |

---

## Error Handling Strategy

| Cenário | Onde | Handling | Resposta |
| ------- | ---- | -------- | -------- |
| `alg ≠ RS256` | gateway + **api-app** | allowlist `['RS256']` (api-app passa a ter) | **401** (KCF-05) |
| `iss` ≠ issuer público | gateway + api-app | `allowedIss`/`issuer` público | **401** (KCF-04) |
| `azp`/`aud` fora da allowlist | gateway + api-app | `azpAllowed` | **401** (KCF-03) |
| Sem/inválido token, rota não-`@Public` | api-app `JwtAuthGuard` global | `UnauthorizedException` | **401** (KCF-07) |
| Token válido, roles ∩ `@Roles` = ∅ | api-app `AdminRoleGuard` | `ForbiddenException` | **403** |
| Token válido com role em `realm_access` **ou** `resource_access` | api-app | união autoriza (OR) | **200** (KCF-02) |
| `customer-admin` tenta papel ≠ `mjv-member` | use-case (callerRole real) | `MemberRoleForbiddenError` | **403** (KCF-01) |
| Falha ao atribuir **client role** no login | api-auth | `logger.warn` + segue | login **200** (KCF-06) |
| Rota `@Public` (internal/uploads/workspaces/health) | api-app | guard global pula | comportamento atual (KCF-07/DD-6) |

---

## Requirement Traceability (design → componentes)

| Req | Componente(s) | Status |
| --- | ------------- | ------ |
| KCF-01 | #7 customer-members + #1 `primaryAdminRole` | In Design |
| KCF-02 | #1 `extractNativeRoles` (gw #3, api-app #4) | In Design |
| KCF-03 | #1 `azpAllowed` + #2 gateway + #4 api-app | In Design |
| KCF-04 | #1 `resolveIssuer` + #2 + #4 + #9 env | In Design |
| KCF-05 | #4 JwtAuthGuard (RS256) | In Design |
| KCF-06 | #8 ensureUserRole (try/catch) | In Design |
| KCF-07 | #4 global authn + #5 `@Public` + #6 email controllers | In Design |
| KCF-08 | #9 realm + .env.example | In Design |
| KCF-10 | #6 AdminRoleGuard default nomeado | In Design |
| KCF-11 | #8 memoiza UUID + remove re-read | In Design |
| KCF-09 | #10 verificação token real (gate) | In Design |
| KCF-12 | limpezas (vários) | In Design |

12/12 mapeados.

---

## Tech Decisions (não-óbvias)

| Decisão | Escolha | Racional |
| ------- | ------- | -------- |
| União de fontes de role | `realm_access ∪ resource_access` | robusto ao realm real + resolve #6 sem re-login. |
| Authn global, authz explícito | `APP_GUARD` só p/ `JwtAuthGuard` | novos controllers admin autenticados por default; roles seguem explícitas. |
| Rotas abertas marcadas `@Public` | preserva fora-de-escopo | adota guard global sem securizar rotas não-admin (decisão de produto pendente). |
| Helpers duplicados (não shared package) | gateway + api-app | `@aira/auth` out-of-scope; evita runtime em shared-types declaração-pura. **Dívida** registrada. |
| Client-role não-fatal; realm-role fatal | só a parte nova vira best-effort | núcleo (realm role → `realm_access`) mantém garantia; #5 fechado sem mascarar falha do núcleo. |

---

## Notas de incerteza (validar, não assumir)

1. **Shape do token `MJV-Aira-dev` (KCF-09):** `azp`, `aud`, e se as Aira-roles vêm em `realm_access` e/ou `resource_access.nest-app` — **desconhecido daqui** (VPN-only). Defaults de allowlist/realm/issuer são **provisórios** até a introspecção real.
2. **Perfil dos controllers de email (KCF-07):** `@Roles` exato (mjv-admin? mjv-member?) é decisão de produto — default `mjv-admin`; confirmar.
3. **`bearerOnly` no `nest-app` dev (KCF-08):** confirmar que não quebra o import do realm nem a emissão de `resource_access`/audience usada nos testes locais.
4. **Lista completa de rotas `@Public` (DD-6):** enumerar todos os controllers hoje sem auth no api-app antes de ligar o guard global (fail-closed se faltar).
