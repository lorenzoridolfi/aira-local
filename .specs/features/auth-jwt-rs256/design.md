# Autenticação JWT RS256 — Design

**Spec**: `.specs/features/auth-jwt-rs256/spec.md`
**Context**: `.specs/features/auth-jwt-rs256/context.md` (decisões D1–D4, SD-1, suposições A1–A6)
**Status**: Draft

---

## Architecture Overview

A api-auth vira o **Authorization Server** próprio: valida credenciais (delegando à
api-app) ou o ID token do Google, e emite um **access token JWT RS256** (curto) + um
**refresh token opaco** (longo, em cookie HttpOnly). O **api-gateway** continua sendo
o único ponto de validação do access token em rotas `/app/*` — agora apontado para a
chave pública da api-auth — e segue injetando `x-app-roles`/`x-tenant-id` para a
api-app, que **não muda** (D1/SD-1). O refresh vive no **Redis** da api-auth por
**família**, habilitando rotação e detecção de reuso (D2). A senha (argon2id) e sua
verificação ficam na **api-app** (D2).

```mermaid
graph TD
    FE[web<br/>access em memória] -->|POST /auth/login,/google,/refresh,/logout<br/>cookie HttpOnly + CSRF| GW[api-gateway<br/>Fastify]
    FE -->|/app/* Bearer access| GW
    GW -->|/auth/* passthrough Cookie/Set-Cookie| AUTH[api-auth<br/>Authorization Server]
    GW -->|/app/* valida RS256 c/ chave pública<br/>injeta x-app-roles/x-tenant-id| APP[api-app<br/>GatewayContextGuard]
    AUTH -->|verify-credentials / by-email / provision<br/>x-internal-token| APP
    AUTH -->|verifyIdToken| G[Google<br/>google-auth-library]
    AUTH -->|refresh:familyId| R[(Redis)]
    APP -->|password_hash argon2id| PG[(Postgres)]
```

### Sequência — Login local (AUTH-01/02)

```mermaid
sequenceDiagram
    participant FE as web
    participant GW as gateway
    participant AU as api-auth
    participant AP as api-app
    participant R as Redis
    FE->>GW: POST /auth/login {email,password}
    GW->>AU: passthrough (público)
    AU->>AP: POST /internal/users/verify-credentials {email,password} (x-internal-token)
    AP->>AP: argon2.verify(hash, password)
    AP-->>AU: {valid, user}
    alt inválido / sem senha
        AU-->>FE: 401 genérico
    else válido
        AU->>AU: assina access RS256 (15m)
        AU->>R: cria família refresh:{familyId} = hash(secret)
        AU-->>FE: 200 {access_token,expires_in,user} + Set-Cookie aira_rt (HttpOnly) + aira_csrf
    end
```

### Sequência — Login Google via ID token (AUTH-03/04)

```mermaid
sequenceDiagram
    participant FE as web
    participant AU as api-auth
    participant G as google-auth-library
    participant AP as api-app
    FE->>AU: POST /auth/google {id_token}
    AU->>G: verifyIdToken({idToken, audience: GOOGLE_CLIENT_ID})
    G-->>AU: payload {sub,email,email_verified,name,hd}
    alt assinatura/aud/iss/exp inválido ou email_verified=false
        AU-->>FE: 401
    else válido
        AU->>AP: GET /internal/users/by-email?email=
        alt não existe
            AU->>AP: POST /internal/users/provision {sub,email,name}
        end
        AP-->>AU: user {id,email,name,appRole,tenantId}
        AU->>AU: emite access + refresh (idêntico ao local)
        AU-->>FE: 200 {access_token,...} + Set-Cookie
    end
```

### Sequência — Refresh com rotação + reuse detection (AUTH-08/09/10)

```mermaid
sequenceDiagram
    participant FE as web
    participant AU as api-auth
    participant R as Redis
    FE->>AU: POST /auth/refresh (cookie aira_rt=familyId.secret + header X-CSRF-Token)
    AU->>AU: CSRF double-submit (cookie aira_csrf == header)? senão 403
    AU->>R: GET refresh:{familyId}
    alt família ausente/expirada
        AU-->>FE: 401
    else hash(secret) != corrente (REUSO)
        AU->>R: DEL refresh:{familyId} (revoga família)
        AU-->>FE: 401
    else hash(secret) == corrente
        AU->>R: rotaciona (novo secret, SET com rotatedFrom) — atômico (Lua/WATCH)
        AU->>AU: novo access RS256
        AU-->>FE: 200 {access_token} + Set-Cookie aira_rt (novo) + aira_csrf
    end
```

### Sequência — Validação no gateway (AUTH-12/13)

```mermaid
sequenceDiagram
    participant FE as web
    participant GW as gateway
    participant AP as api-app
    FE->>GW: GET /app/... Authorization: Bearer <access RS256>
    GW->>GW: jwtVerify (RS256 + iss=AUTH_ISSUER + azp/aud allowlist via chave pública estática)
    GW->>GW: deleta headers forjados; deriva x-app-roles (realm_access.roles), x-tenant-id, x-user-*
    GW->>AP: proxy + headers de contexto
    AP->>AP: GatewayContextGuard + RolesGuard (inalterados)
    AP-->>FE: 200
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| `GoogleAuthClient` / `IGoogleAuthPort` | `apps/api-auth/src/infrastructure/google/`, `domain/ports/google-auth.port.ts` | **Alterar**: `verifyAccessToken` → `verifyIdToken` via `google-auth-library`. |
| `RedisTokenClient` + `RedisModule` (ioredis) | `apps/api-auth/src/infrastructure/redis/` | **Padrão de reuso**: criar `RedisRefreshTokenStore` no mesmo módulo/conexão. |
| `AppProvisionClient` / `IAppProvisionPort` | `apps/api-auth/src/infrastructure/app/`, `domain/ports/app-provision.port.ts` | **Estender** (ou novo `AppUserClient`) com `verifyCredentials` e `findByEmail`; corrigir `keycloakId`→`sub` (A2). |
| `DomainExceptionFilter` + `DomainError` | `apps/api-auth/src/presentation/filters/`, `domain/errors/` | Mapear novos erros (Unauthorized, CsrfError, ReuseDetected) para status HTTP. |
| Zod `env` + `loadEnv()` | `apps/api-auth/src/config/env.ts` | Adicionar vars JWT/cookie/CSRF/rate-limit ao schema. |
| `secret-loader` (AWS Secrets Manager) | `apps/api-auth/src/config/secret-loader.ts` | Carregar `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (A5). |
| Stubs 501 `AuthController` | `apps/api-auth/src/presentation/auth/auth.controller.ts` | **Substituir** stubs por handlers reais (mesmos paths). |
| `authPlugin` (`@fastify/jwt`) | `apps/api-gateway/src/plugins/auth.ts` | **Re-apontar**: chave pública estática + `allowedIss=AUTH_ISSUER`; remover get-jwks p/ o novo issuer. |
| `auth.helpers.ts` (`extractNativeRoles`, `deriveAuthHeaders`, `azpAllowed`) | `apps/api-gateway/src/plugins/` | **Reuso sem mudança**: já lê `realm_access ∪ resource_access`; `aira-auth` já na allowlist. |
| `users.controller` + `/internal/users/provision` | `apps/api-app/src/presentation/users/` | **Estender** com `verify-credentials` e `by-email`; provision intocado. |
| `UserRepository` (Prisma) | `apps/api-app/src/infrastructure/persistence/` | Adicionar leitura/escrita de `password_hash`. |
| `@react-oauth/google`, `AuthProvider`, `LoginForm`, `apiFetch` | `apps/web/src/...` | Migrar Google p/ ID token; remover refresh do localStorage; `credentials:'include'` + CSRF. |

### Integration Points

| System | Integration Method |
| --- | --- |
| api-auth ↔ api-app | REST interno `x-internal-token` (existente): `verify-credentials`, `by-email`, `provision`. |
| api-auth ↔ Redis | `refresh:{familyId}` (nova keyspace; mesma conexão ioredis). |
| api-auth ↔ Google | `google-auth-library` `OAuth2Client.verifyIdToken`. |
| gateway ↔ api-auth | Validação offline via chave pública (env) + passthrough de cookies em `/auth/*`. |
| api-app ↔ Postgres | Migration Prisma `password_hash` no model `User`. |
| web ↔ gateway | `credentials:'include'`, header `X-CSRF-Token`, CORS com origin explícito. |

---

## Components

### api-auth

#### `JwtTokenService` (infra)
- **Purpose**: assinar/decodificar o access token RS256.
- **Location**: `apps/api-auth/src/infrastructure/token/jwt-token.service.ts`
- **Interfaces**:
  - `signAccessToken(claims: AccessTokenClaims): string` — RS256, `exp=+ACCESS_TOKEN_TTL`.
  - `verifyAccessToken(token: string): AccessTokenClaims` — usado por `GET /auth/me`.
- **Dependencies**: `@nestjs/jwt` (RS256, `privateKey`/`publicKey`), `env`.
- **Reuses**: `env`/secret-loader p/ chaves.

#### `RefreshTokenStore` / `IRefreshTokenStorePort` (domain port + infra Redis)
- **Purpose**: ciclo de vida do refresh por família com reuse detection.
- **Location**: port `domain/ports/refresh-token-store.port.ts`; impl `infrastructure/redis/redis-refresh-token.store.ts`
- **Interfaces**:
  - `issue(userId: string): { familyId: string; secret: string }` — cria família, grava `hash(secret)`.
  - `rotate(familyId: string, presentedSecret: string): { secret: string } | 'REUSE' | 'NOT_FOUND'` — comparação + rotação **atômica**.
  - `revokeFamily(familyId: string): void` — logout/reuse.
- **Dependencies**: ioredis, `crypto`.
- **Reuses**: conexão/modulo do `RedisTokenClient`.

#### `GoogleIdTokenVerifier` (altera `GoogleAuthClient`)
- **Purpose**: verificar o ID token do Google localmente.
- **Location**: `apps/api-auth/src/infrastructure/google/google-auth.client.ts`
- **Interfaces**: `verifyIdToken(idToken: string): Promise<GoogleUserInfo>` (valida `aud=GOOGLE_CLIENT_ID`, `iss`, `exp`, `email_verified`).
- **Dependencies**: `google-auth-library` (`OAuth2Client`).
- **Reuses**: `IGoogleAuthPort` (assinatura ajustada).

#### `AppUserClient` (estende `AppProvisionClient`)
- **Purpose**: ponte REST para credenciais/usuário na api-app.
- **Location**: `apps/api-auth/src/infrastructure/app/app-provision.client.ts`
- **Interfaces**:
  - `verifyCredentials(email, password): Promise<{ valid: boolean; user?: AppUser }>`
  - `findByEmail(email): Promise<AppUser | null>`
  - `provisionUser({ sub, email, name }): Promise<AppUser>` (corrige `keycloakId`→`sub`, A2)
- **Dependencies**: `fetch`, `env.API_APP_URL`, `env.INTERNAL_UPLOAD_TOKEN`.

#### Use-cases (application)
- `LoginLocalUseCase`, `LoginGoogleUseCase`, `RefreshTokenUseCase`, `LogoutUseCase`, `GetMeUseCase`.
- **Location**: `apps/api-auth/src/application/auth/`.
- Orquestram ports; **não** tocam HTTP/cookies (isso fica no controller).

#### `AuthController` (presentation) + guards
- **Purpose**: rotas `/auth/*`, set/clear de cookies, CSRF, throttle.
- **Location**: `apps/api-auth/src/presentation/auth/auth.controller.ts`
- **Interfaces** (paths preservados):
  - `POST /auth/login` → `{ access_token, expires_in, user }` + `Set-Cookie`
  - `POST /auth/google` → idem (novo path; ver SD-2 abaixo)
  - `POST /auth/refresh` → `{ access_token, expires_in }` + novo `Set-Cookie`
  - `POST /auth/logout` → `204/200` + cookie limpo
  - `GET /auth/me` → `{ sub, email, name, roles, tenant_id }` (P3)
- **Dependencies**: use-cases, `JwtTokenService`, `CsrfGuard`, `@nestjs/throttler`, `cookie-parser`.
- **Reuses**: `DomainExceptionFilter`.

> **SD-2 (contrato de rotas):** o prompt pede `POST /auth/google`; o stub atual expõe
> `POST /auth/google/verify` (+ `GET /auth/google`, `GET /auth/callback` de redirect).
> Decisão: implementar **`POST /auth/google`** (ID token) como rota canônica e **manter
> `POST /auth/google/verify` como alias** apontando ao mesmo handler (retrocompat com o
> front atual durante a transição). `GET /auth/google` + `GET /auth/callback` (fluxo de
> redirect/popup) saem de escopo — o front passa a usar ID token direto. Sinalizado.

### api-gateway

#### `authPlugin` re-apontado
- **Purpose**: validar o access token da api-auth (offline) e manter injeção de headers.
- **Location**: `apps/api-gateway/src/plugins/auth.ts`
- **Mudança**: registrar `@fastify/jwt` com `secret: AUTH_JWT_PUBLIC_KEY` (PEM, RS256) e
  `verify.allowedIss: AUTH_ISSUER`; **remover** `get-jwks`/`resolveIssuer` para o novo
  emissor. `azpAllowed` mantido (`aira-auth` já na allowlist). `AuthenticatedClaims`
  ganha `realm_access?: { roles: string[] }`.
- **Reuses**: `deriveAuthHeaders`/`extractNativeRoles` sem alteração.

#### Cookie passthrough + CORS
- **Location**: `apps/api-gateway/src/app.ts`
- **Mudança**: `@fastify/cors` com `origin: env.CORS_ORIGIN` (explícito, não `*`) +
  `credentials: true`; garantir que o proxy `/auth/*` repassa `Cookie` (entrada) e
  `Set-Cookie` (saída) — `@fastify/http-proxy` repassa por padrão; validar com teste.

### api-app

#### Migration + `password_hash`
- **Location**: `apps/api-app/prisma/schema.prisma` (model `User`) + nova migration.
- **Modelo**: `passwordHash String? @map("password_hash")` (nullable — A1).

#### `PasswordService` + endpoints internos
- **Purpose**: hashing/verify argon2id e contrato interno.
- **Location**: `apps/api-app/src/.../users/` (service + controller).
- **Interfaces**:
  - `POST /internal/users/verify-credentials` `{ email, password }` → `{ valid, user? }` (argon2.verify).
  - `GET /internal/users/by-email?email=` → `AppUser | 404`.
  - hashing: `setPassword(userId, plain)` (consumido pelo fluxo de reset existente; verify-only nesta feature).
- **Dependencies**: `argon2`, `UserRepository`, `InternalAuthMiddleware` (`x-internal-token`).
- **Reuses**: `@Public()` + middleware interno do `provision`.

### web

- **`AuthProvider`**: access em memória; **remove** `localStorage.aira_refresh_token`;
  init chama `POST /auth/refresh` (`credentials:'include'` + CSRF).
- **`LoginForm`**: Google passa a enviar **ID token** (credential do GIS) p/ `POST /auth/google`.
- **`apiFetch`/cliente**: `credentials:'include'` nas rotas `/auth/*`; envia `X-CSRF-Token`
  (lido do cookie `aira_csrf`) em `/auth/refresh` e `/auth/logout`.

---

## Data Models

### Access token claims (JWT RS256) — compatível com o gateway (D1)

```typescript
interface AccessTokenClaims {
  iss: string;        // env.JWT_ISSUER (api-auth)
  sub: string;        // user.id (UUID api-app)
  aud: string;        // env.JWT_AUDIENCE
  azp: 'aira-auth';   // já na KEYCLOAK_AZP_ALLOWLIST do gateway
  email: string;
  name: string;
  tenant_id: string;  // gateway → x-tenant-id
  realm_access: { roles: string[] }; // gateway extractNativeRoles → x-app-roles
  iat: number;
  exp: number;        // iat + ACCESS_TOKEN_TTL (15 min)
}
```

### Refresh token (opaco) + registro de família no Redis

- **Cookie `aira_rt`** = `"<familyId>.<secret>"` (ambos aleatórios, `crypto.randomBytes`).
- **Redis** `refresh:{familyId}` (TTL = `REFRESH_TOKEN_TTL` 7d):

```typescript
interface RefreshFamilyRecord {
  userId: string;
  currentHash: string;   // sha256(secret) do refresh corrente
  rotatedFrom?: string;  // hash anterior (auditoria/diagnóstico)
  createdAt: number;
  rotatedAt: number;
}
```

- **Reuse detection**: `sha256(presentedSecret) !== currentHash` ⇒ token antigo/roubado
  ⇒ `DEL refresh:{familyId}` (revoga família) ⇒ 401.
- **Rotação atômica**: script Lua (ou `WATCH/MULTI`) compara `currentHash` e troca em uma
  operação, evitando a race de refresh concorrente (edge case da spec).

### CSRF (double-submit)
- Cookie `aira_csrf` (**não** HttpOnly; `Secure`; `SameSite=Lax`; **`Path=/`** — precisa
  ser legível pela SPA em `/` via `document.cookie`; com `/auth` o refresh no reload falha
  com CSRF ausente) com valor aleatório, emitido junto do refresh (este, `aira_rt`, segue
  `Path=/auth`). Cliente espelha em `X-CSRF-Token`. Servidor compara
  em `/auth/refresh` e `/auth/logout`.

### `AppUser` (contrato interno api-app → api-auth)

```typescript
interface AppUser {
  id: string;
  email: string;
  name: string;
  appRole: string;     // → realm_access.roles
  tenantId: string;
  status: string;      // 'active' | 'disabled'
}
```

---

## Error Handling Strategy

| Cenário | Tratamento | Status / Impacto |
| --- | --- | --- |
| Senha errada / usuário inexistente / sem `password_hash` | `UnauthorizedError` genérico (não distingue) | 401 — "credenciais inválidas" |
| Corpo inválido | Zod/DTO → `ValidationError` | 422 antes de I/O |
| ID token Google inválido (aud/iss/exp/sig) ou `email_verified=false` | `InvalidGoogleTokenError` | 401 |
| Provision falha no login Google | `GoogleProvisioningError` | 502 — sem emissão de token |
| Refresh ausente/expirado/desconhecido | `UnauthorizedError` | 401 |
| Reuso de refresh detectado | revoga família + `UnauthorizedError` | 401 (família morta) |
| CSRF ausente/divergente | `CsrfError` | 403 antes de rotacionar |
| Redis indisponível em refresh | `ServiceUnavailableError` | 503 — nunca emite refresh sem persistir |
| Rate limit excedido | `@nestjs/throttler` | 429 + `Retry-After` |
| Gateway: token inválido/ausente em `/app/*` | `jwtVerify` → 401 normalizado | 401 |
| Disabled user | `verify-credentials`/`by-email` tratam `status!=active` como inválido | 401/403 |

---

## Tech Decisions (não óbvias)

| Decisão | Escolha | Racional |
| --- | --- | --- |
| Validação no gateway (não na api-app) | Re-apontar gateway p/ chave pública da api-auth | Diff cirúrgico; api-app/personas inalterados (D1/SD-1). |
| Chave pública no gateway | **Estática via env** (`AUTH_JWT_PUBLIC_KEY`), não JWKS | Determinístico, sem dependência de endpoint/kid; rotação por env + restart. JWKS endpoint fica como evolução futura (documentado). |
| Forma dos claims | Mimetiza Keycloak (`realm_access.roles`, `azp`) | Reusa `extractNativeRoles`/`deriveAuthHeaders` e a allowlist sem reescrever o gateway/api-app. |
| Refresh token | **Opaco** (random) + hash no Redis, **não** JWT | Revogável de verdade; reuse detection trivial; cookie pequeno. |
| Hash de senha | **argon2id** | Recomendação OWASP atual; D2. |
| Rotação atômica | Lua/WATCH no Redis | Evita race de refresh concorrente (edge case da spec). |
| SameSite | **Lax** + double-submit CSRF | Cookie só em `/auth/*`; Lax não envia em POST cross-site; double-submit cobre o resíduo. (context.md D4) |
| Lib de JWT | `@nestjs/jwt` (RS256) | Ecossistema NestJS exigido pelo prompt; sem dep pesada extra. |
| Rate limiting | `@nestjs/throttler` | Ecossistema NestJS; aplicado só em login/refresh. |
| `POST /auth/google` vs `/auth/google/verify` | Implementar `/auth/google` + alias legado | Atende prompt sem quebrar o front atual (SD-2). |

---

## Variáveis de ambiente

### api-auth (novas)
| Var | Default (dev) | Notas |
| --- | --- | --- |
| `JWT_PRIVATE_KEY` | — (Secrets Manager) | PEM PKCS#8 RS256; **nunca** commitar. |
| `JWT_PUBLIC_KEY` | — | PEM; espelhada no gateway. |
| `JWT_ISSUER` | `http://localhost:3002` | = `AUTH_ISSUER` do gateway. |
| `JWT_AUDIENCE` | `aira-app` | Validado no gateway. |
| `ACCESS_TOKEN_TTL` | `900` (15m) | segundos. |
| `REFRESH_TOKEN_TTL` | `604800` (7d) | segundos = TTL Redis + Max-Age cookie. |
| `COOKIE_SECURE` | `false` (dev) / `true` (prod) | |
| `COOKIE_DOMAIN` | vazio (host-only) | |
| `AUTH_RATE_LIMIT_TTL` / `AUTH_RATE_LIMIT_MAX` | `60` / `10` | janela/teto login+refresh. |
| _existentes_ | `GOOGLE_CLIENT_ID`, `REDIS_URL`, `API_APP_URL`, `INTERNAL_UPLOAD_TOKEN`, `SES_*` | reuso. |

### api-gateway
| Var | Notas |
| --- | --- |
| `AUTH_JWT_PUBLIC_KEY` | PEM RS256 da api-auth (substitui o JWKS Keycloak p/ validação). |
| `AUTH_ISSUER` | = `JWT_ISSUER`. |
| `AUTH_AUDIENCE` | = `JWT_AUDIENCE` (opcional; `azp` allowlist já cobre). |
| `CORS_ORIGIN` | **explícito** (ex.: `http://localhost:5173`), não `*` (credentials). |
| _existentes_ | `KEYCLOAK_AZP_ALLOWLIST` (mantém `aira-auth`). Demais `KEYCLOAK_*` de validação ficam órfãos → remover no cleanup. |

### api-app
- Sem novas vars de auth. Apenas a migration `password_hash`.

### web
- `VITE_GOOGLE_CLIENT_ID` (existe). Sem novas vars.

---

## Passos de migração/configuração

1. **Gerar par RS256** (dev):
   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt-private.pem
   openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
   ```
   - dev: carregar em `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (api-auth) e `AUTH_JWT_PUBLIC_KEY` (gateway).
   - staging/prod: armazenar a privada no **Secrets Manager** (A5); a pública pode ir em config normal.
2. **Migration Prisma** (`password_hash`): `pnpm -F api-app prisma:migrate:dev` (local) e
   `prisma migrate deploy` no banco alvo (lição recorrente do projeto: aplicar no runtime).
3. **Dependências**: api-auth `@nestjs/jwt`, `google-auth-library`, `@nestjs/throttler`,
   `cookie-parser`; api-app `argon2`. (Justificadas; dentro do ecossistema NestJS.)
4. **Gateway**: ajustar `authPlugin` + CORS; configurar `AUTH_*`.
5. **Front**: migrar Google p/ ID token; remover refresh do localStorage; `credentials:'include'` + CSRF.

---

## Pontos de atenção / fora de escopo

- **SD-1** (api-app não valida JWT diretamente) e **SD-2** (`/auth/google` + alias) — desvios sinalizados.
- **Resíduos Keycloak** no gateway (vars/JWKS) e infra: limpeza é follow-up de `remover-keycloak`.
- **Concorrência de refresh** depende da atomicidade Redis — testar explicitamente.
- **`keycloakId`** no model `User`/contrato `provision`: vira legado; `sub` Google ocupa o papel (A2) — confirmar na execução se reusa a coluna ou adiciona campo.
- **Multi-tenant**: `DEFAULT_DEV_TENANT_ID` segue como bypass (TODO pré-existente do gateway) — não resolvido aqui.
- Fora de escopo: MFA, sign-up, logout global, reescrita do password-reset.

---

## Requirement coverage (todos os AUTH-NN mapeados a componentes)

| Req | Componente(s) |
| --- | --- |
| AUTH-01/02 | LoginLocalUseCase + AppUserClient.verifyCredentials + AuthController |
| AUTH-03/04 | LoginGoogleUseCase + GoogleIdTokenVerifier + AppUserClient.findByEmail/provision |
| AUTH-05 | JwtTokenService.signAccessToken |
| AUTH-06/07 | RefreshTokenStore.issue + AuthController (cookie) |
| AUTH-08/09 | RefreshTokenStore.rotate (reuse) |
| AUTH-10 | CsrfGuard |
| AUTH-11 | LogoutUseCase + RefreshTokenStore.revokeFamily |
| AUTH-12/13 | authPlugin re-apontado + CORS/cookie passthrough |
| AUTH-14 | migration + PasswordService (argon2id) |
| AUTH-15/16 | endpoints verify-credentials / by-email |
| AUTH-17 | provision preservado |
| AUTH-18 | @nestjs/throttler |
| AUTH-19/20/21 | AuthProvider + LoginForm + apiFetch |
| AUTH-22 | GetMeUseCase + JwtTokenService.verifyAccessToken |
