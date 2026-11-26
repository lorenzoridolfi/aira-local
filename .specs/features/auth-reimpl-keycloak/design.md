# Auth Reimplementation — Design

**Spec**: `.specs/features/auth-reimpl-keycloak/spec.md`
**Status**: Draft

---

## Architecture Overview

```mermaid
sequenceDiagram
    participant F as Frontend (React SPA)
    participant GW as api-gateway :3000
    participant AU as api-auth :3002
    participant G as Google OAuth
    participant KC as Keycloak (AWS)

    Note over F,KC: Fluxo 1: Google SSO via idToken

    F->>F: Google Sign-In popup → obtém idToken
    F->>GW: POST /auth/google/verify { idToken }
    GW->>AU: proxy (sem JWT validation)
    AU->>G: GET /tokeninfo?id_token=X
    G-->>AU: { sub, email, name, email_verified }
    AU->>KC: GET /admin/realms/R/users?email=X (SA token)
    KC-->>AU: [ ] ou [{ id, ... }]
    alt User não existe
        AU->>KC: POST /admin/realms/R/users { email, name, enabled }
        KC-->>AU: 201 + Location header
        AU->>KC: POST /admin/realms/R/users/{id}/role-mappings/realm
        KC-->>AU: 204
    end
    AU->>AU: oneTimePass = crypto.randomUUID()
    AU->>KC: PUT /admin/realms/R/users/{id}/reset-password { value: oneTimePass }
    KC-->>AU: 204
    AU->>KC: POST /realms/R/protocol/openid-connect/token (ROPC)
    KC-->>AU: { access_token, refresh_token, expires_in }
    AU-->>GW: 200 { access_token, refresh_token, expires_in }
    GW-->>F: 200 { access_token, refresh_token, expires_in }

    Note over F,KC: Fluxo 2: Login email/senha

    F->>GW: POST /auth/login { email, password }
    GW->>AU: proxy
    AU->>KC: POST /realms/R/protocol/openid-connect/token (ROPC direto)
    KC-->>AU: tokens ou 401
    AU-->>F: tokens ou 401

    Note over F,KC: Fluxo 3: Refresh

    F->>GW: POST /auth/refresh { refresh_token }
    GW->>AU: proxy
    AU->>KC: POST /token { grant_type=refresh_token }
    KC-->>AU: new tokens
    AU-->>F: new tokens

    Note over F,KC: Fluxo 4: Logout

    F->>GW: POST /auth/logout { refresh_token }
    GW->>AU: proxy
    AU->>KC: POST /logout { refresh_token }
    KC-->>AU: 204
    AU-->>F: 204
```

---

## Component Architecture

```
apps/api-auth/src/
├── config/
│   └── env.ts                          # + KEYCLOAK_* vars (Zod validated)
├── domain/
│   ├── errors/
│   │   └── auth-errors.ts              # Existente — reutilizar
│   ├── ports/
│   │   ├── google-auth.port.ts         # Existente — adicionar verifyIdToken()
│   │   ├── keycloak-admin.port.ts      # NOVO — interface Admin API
│   │   └── keycloak-token.port.ts      # NOVO — interface Token endpoint
│   └── use-cases/
│       ├── google-verify.use-case.ts   # NOVO — orquestra Google → KC
│       ├── login.use-case.ts           # NOVO — ROPC direto
│       ├── refresh.use-case.ts         # NOVO — refresh token
│       └── logout.use-case.ts          # NOVO — revogação
├── infrastructure/
│   ├── google/
│   │   ├── google-auth.client.ts       # Existente — adicionar verifyIdToken()
│   │   └── google.module.ts            # Existente
│   └── keycloak/
│       ├── keycloak.module.ts          # NOVO — NestJS module
│       ├── keycloak-admin.client.ts    # NOVO — implementa IKeycloakAdminPort
│       ├── keycloak-token.client.ts    # NOVO — implementa IKeycloakTokenPort
│       └── keycloak.types.ts           # NOVO — types KC responses
└── presentation/
    └── auth/
        ├── auth.controller.ts          # REESCREVER — implementar handlers
        ├── auth.module.ts              # ATUALIZAR — imports dos novos modules
        └── dto/
            ├── google-verify.dto.ts    # NOVO — { idToken: string }
            ├── login.dto.ts            # NOVO — { email, password }
            ├── refresh.dto.ts          # NOVO — { refresh_token }
            ├── logout.dto.ts           # NOVO — { refresh_token }
            └── token-response.dto.ts   # NOVO — response shape
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|---|---|---|
| `GoogleAuthClient` | `infrastructure/google/google-auth.client.ts` | Adicionar método `verifyIdToken()` que chama tokeninfo endpoint |
| `IGoogleAuthPort` | `domain/ports/google-auth.port.ts` | Extender interface com `verifyIdToken(idToken): Promise<GoogleUserInfo>` |
| Domain errors | `domain/errors/auth-errors.ts` | Todos os erros necessários já existem |
| `DomainExceptionFilter` | `presentation/filters/domain-exception.filter.ts` | Já mapeia `DomainError` → HTTP. Nada a mudar |
| Env validation (Zod) | `config/env.ts` | Padrão existente — só adicionar campos KC |
| `secret-loader.ts` | `config/secret-loader.ts` | Carregar `KEYCLOAK_CLIENT_SECRET` do AWS Secrets Manager |

---

## Port Interfaces (domain layer)

### IKeycloakAdminPort

```typescript
export interface KeycloakUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
  emailVerified: boolean;
}

export interface IKeycloakAdminPort {
  findUserByEmail(email: string): Promise<KeycloakUser | null>;
  createUser(data: { email: string; firstName: string; lastName: string; emailVerified: boolean }): Promise<string>; // returns user ID
  setUserPassword(userId: string, password: string): Promise<void>;
  assignRealmRole(userId: string, roleName: string): Promise<void>;
}
```

### IKeycloakTokenPort

```typescript
export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface IKeycloakTokenPort {
  loginWithPassword(username: string, password: string): Promise<TokenResponse>;
  refreshToken(refreshToken: string): Promise<TokenResponse>;
  logout(refreshToken: string): Promise<void>;
}
```

---

## Infrastructure Clients (implementation details)

### KeycloakAdminClient

**Service Account Token Management:**
- Obtém token via `client_credentials` grant no **realm do app** (não master)
- Cache em memória com TTL = `expires_in - 30s` (buffer de segurança)
- Auto-refresh: se chamada retorna 401, re-adquire e retenta (1x)

```
POST /realms/{REALM}/protocol/openid-connect/token
  grant_type=client_credentials
  client_id={CLIENT_ID}
  client_secret={CLIENT_SECRET}
→ { access_token (SA), expires_in: 300 }
```

**Endpoints utilizados:**
| Operação | Método | Path |
|---|---|---|
| Find user | GET | `/admin/realms/{R}/users?email={E}&exact=true` |
| Create user | POST | `/admin/realms/{R}/users` |
| Set password | PUT | `/admin/realms/{R}/users/{id}/reset-password` |
| Get role | GET | `/admin/realms/{R}/roles/{name}` |
| Assign role | POST | `/admin/realms/{R}/users/{id}/role-mappings/realm` |

### KeycloakTokenClient

**Endpoints utilizados (público — sem SA token):**
| Operação | Método | Path | Body |
|---|---|---|---|
| ROPC | POST | `/realms/{R}/protocol/openid-connect/token` | `grant_type=password&...` |
| Refresh | POST | `/realms/{R}/protocol/openid-connect/token` | `grant_type=refresh_token&...` |
| Logout | POST | `/realms/{R}/protocol/openid-connect/logout` | `client_id&client_secret&refresh_token` |

---

## Use Cases

### GoogleVerifyUseCase

```
Input: { idToken: string }
Output: TokenResponse

Steps:
  1. googleAuth.verifyIdToken(idToken) → { email, name, sub, emailVerified }
  2. if (!emailVerified) throw InvalidGoogleTokenError
  3. kcAdmin.findUserByEmail(email)
  4. if (!user) {
       userId = kcAdmin.createUser({ email, firstName, lastName, emailVerified: true })
       kcAdmin.assignRealmRole(userId, env.KEYCLOAK_DEFAULT_ROLE)
     }
  5. oneTimePass = crypto.randomUUID()
  6. kcAdmin.setUserPassword(userId, oneTimePass)
  7. tokens = kcToken.loginWithPassword(email, oneTimePass)
  8. return tokens
```

### LoginUseCase

```
Input: { email: string, password: string }
Output: TokenResponse

Steps:
  1. try { return kcToken.loginWithPassword(email, password) }
     catch { throw InvalidCredentialsError("Credenciais inválidas") }
```

### RefreshUseCase

```
Input: { refreshToken: string }
Output: TokenResponse

Steps:
  1. try { return kcToken.refreshToken(refreshToken) }
     catch { throw TokenRefreshError("Token expirado ou inválido") }
```

### LogoutUseCase

```
Input: { refreshToken: string }
Output: void

Steps:
  1. try { kcToken.logout(refreshToken) }
     catch { throw LogoutError("Falha ao revogar sessão") }
```

---

## Environment Configuration

### Additions to `config/env.ts`

```typescript
// Novas variáveis (adicionar ao EnvSchema)
KEYCLOAK_BASE_URL: z.string().url(),
KEYCLOAK_REALM: z.string().min(1),
KEYCLOAK_CLIENT_ID: z.string().min(1),
KEYCLOAK_CLIENT_SECRET: z.string().min(1),
KEYCLOAK_DEFAULT_ROLE: z.string().default('mjv-member'),
```

### Injection Tokens

```typescript
export const KEYCLOAK_ADMIN_PORT = Symbol('IKeycloakAdminPort');
export const KEYCLOAK_TOKEN_PORT = Symbol('IKeycloakTokenPort');
export const GOOGLE_AUTH_PORT = Symbol('IGoogleAuthPort');
```

---

## Error Mapping

| Cenário | Domain Error | HTTP | Code |
|---|---|---|---|
| idToken Google inválido/expirado | `InvalidGoogleTokenError` | 401 | `INVALID_GOOGLE_TOKEN` |
| Email não verificado (Google) | `InvalidGoogleTokenError` | 401 | `INVALID_GOOGLE_TOKEN` |
| Falha ao criar user no KC | `UserProvisioningError` | 502 | `USER_PROVISIONING_ERROR` |
| Falha no reset-password ou ROPC (Google flow) | `SsoExchangeError` | 502 | `SSO_EXCHANGE_ERROR` |
| Credenciais email/senha inválidas | `InvalidCredentialsError` | 401 | `INVALID_CREDENTIALS` |
| Refresh token inválido/expirado | `TokenRefreshError` | 401 | `TOKEN_REFRESH_ERROR` |
| Falha na revogação | `LogoutError` | 502 | `LOGOUT_ERROR` |

---

## Google idToken Verification

### Opção escolhida: tokeninfo endpoint (sem nova dependência npm)

```
GET https://oauth2.googleapis.com/tokeninfo?id_token={TOKEN}
→ 200: { sub, email, email_verified, name, picture, aud, iss, exp }
→ 400: token inválido
```

**Validações no api-auth:**
1. HTTP 200 (token válido)
2. `aud` === `GOOGLE_CLIENT_ID` (proteção contra token emitido para outra app)
3. `email_verified` === `"true"` (string no tokeninfo)
4. `exp` > now (não expirado — Google já verifica, mas double-check)

### Atualização do GoogleAuthClient

Adicionar método:
```typescript
async verifyIdToken(idToken: string): Promise<GoogleUserInfo> {
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${idToken}`);
  if (!res.ok) throw new InvalidGoogleTokenError('idToken inválido');
  const data = await res.json();
  // validar aud, email_verified
  return { sub, email, name, emailVerified, picture, hostedDomain };
}
```

---

## Sequence: Service Account Token Lifecycle

```mermaid
stateDiagram-v2
    [*] --> NoToken: app starts
    NoToken --> Acquiring: first Admin API call
    Acquiring --> Cached: token obtained (TTL = expires_in - 30s)
    Cached --> Cached: Admin API call (token valid)
    Cached --> Expired: TTL elapsed
    Expired --> Acquiring: next Admin API call
    Cached --> RetryOnce: Admin API returns 401
    RetryOnce --> Acquiring: discard cached token
    Acquiring --> Cached: new token obtained
```

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| Google verification | tokeninfo endpoint (não `google-auth-library`) | Zero deps novas; endpoint estável; MVP first |
| SA token scope | Realm-level `client_credentials` (não `master`) | Menor superfície de permissão; token válido apenas no realm |
| Senha one-time | `crypto.randomUUID()` | 122 bits de entropia; nativo do Node.js; sem deps |
| Validation | Zod (DTOs) | Já usado no projeto; consistência com env.ts |
| HTTP client (KC) | `fetch` nativo (Node 18+) | Sem deps; projeto já usa fetch no GoogleAuthClient |
| DI tokens | Symbols | Padrão NestJS para interface injection |
| Error handling | Domain errors → DomainExceptionFilter | Padrão existente no projeto; consistente |
