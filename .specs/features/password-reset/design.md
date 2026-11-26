# Password Reset — Design

**Spec**: `.specs/features/password-reset/spec.md`
**Status**: Draft

---

## Architecture Overview

Dois endpoints novos no `api-auth`. O fluxo de request usa Keycloak Admin (busca usuário por e-mail) + Redis (armazena token) + SES (envia e-mail). O fluxo de reset usa Redis (valida token) + Keycloak Admin (seta senha). O frontend substitui os mocks por `fetch` diretos ao `VITE_API_URL`.

```mermaid
sequenceDiagram
    participant Browser
    participant AuthController
    participant ForgotPasswordUseCase
    participant ResetPasswordUseCase
    participant KeycloakAdmin
    participant Redis
    participant SES

    Browser->>AuthController: POST /auth/forgot-password { email }
    AuthController->>ForgotPasswordUseCase: execute(email)
    ForgotPasswordUseCase->>KeycloakAdmin: findUserByEmail(email)
    KeycloakAdmin-->>ForgotPasswordUseCase: userId | null
    alt user found & not MJV
        ForgotPasswordUseCase->>Redis: save(token, email, ttl=1800s, createdAt)
        ForgotPasswordUseCase->>SES: sendPasswordResetEmail(email, link)
    end
    ForgotPasswordUseCase-->>AuthController: void (sempre)
    AuthController-->>Browser: 204

    Browser->>AuthController: POST /auth/reset-password { token, password }
    AuthController->>ResetPasswordUseCase: execute(token, password)
    ResetPasswordUseCase->>Redis: findByToken(token)
    Redis-->>ResetPasswordUseCase: { email, used, createdAt } | null
    alt token inválido → TOKEN_INVALID (422)
    else token usado → TOKEN_USED (422)
    else token expirado → TOKEN_EXPIRED (422)
    else senha fraca → PASSWORD_TOO_WEAK (422)
    else token válido
        ResetPasswordUseCase->>KeycloakAdmin: findUserByEmail(email)
        ResetPasswordUseCase->>KeycloakAdmin: setUserPassword(userId, password)
        ResetPasswordUseCase->>Redis: markAsUsed(token)
        ResetPasswordUseCase-->>AuthController: void
        AuthController-->>Browser: 204
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | Como usar |
|---|---|---|
| `DomainError` | `domain/errors/domain-error.ts` | Base class para os 4 novos erros |
| `DomainExceptionFilter` | `presentation/filters/domain-exception.filter.ts` | Já mapeia DomainError → HTTP, zero mudança |
| `KeycloakAdminClient` | `infrastructure/keycloak/keycloak-admin.client.ts` | Adicionar 2 métodos novos |
| `IKeycloakAdminPort` | `domain/ports/keycloak-admin.port.ts` | Adicionar 2 métodos à interface |
| `MJV_EMAIL_DOMAIN` | `config/constants.ts` | Reusar a constante para checar domínio MJV |
| `env.ts` + Zod schema | `config/env.ts` | Adicionar vars Redis + SES ao schema existente |
| `EmailPasswordLoginUseCase` | `application/use-cases/...` | Padrão a seguir: Inject via port, domain errors |
| `useMutation` hook | `apps/web/src/hooks/use-mutation.ts` | Já usado em ForgotPasswordView — mantém |
| `VITE_API_URL` env var | `apps/web` (LoginForm.tsx) | Mesmo padrão de base URL para os novos fetches |

### Integration Points

| Sistema | Como integra |
|---|---|
| Keycloak Admin REST API | Novos métodos no `KeycloakAdminClient` existente (GET users?email=, PUT users/:id/reset-password) |
| Redis | Novo `RedisTokenClient` via `ioredis` — módulo isolado |
| AWS SES | Novo `SesMailerClient` via `@aws-sdk/client-ses` — módulo isolado |

---

## Components

### 1. Novos Domain Errors

- **Purpose**: Representar os 4 estados de erro do reset via DomainError (mapeados automaticamente pelo filtro existente)
- **Location**: `apps/api-auth/src/domain/errors/auth-errors.ts` (adicionar ao arquivo existente)
- **Interfaces**:
  - `PasswordResetTokenExpiredError` — httpStatus 422, code `TOKEN_EXPIRED`
  - `PasswordResetTokenUsedError` — httpStatus 422, code `TOKEN_USED`
  - `PasswordResetTokenInvalidError` — httpStatus 422, code `TOKEN_INVALID`
  - `PasswordTooWeakError` — httpStatus 422, code `PASSWORD_TOO_WEAK`
- **Reuses**: `DomainError` base class, padrão dos erros existentes

---

### 2. IPasswordResetTokenPort (novo port)

- **Purpose**: Contrato de domínio para armazenar e consultar tokens de reset
- **Location**: `apps/api-auth/src/domain/ports/password-reset-token.port.ts`
- **Interfaces**:
  ```typescript
  interface TokenEntry { email: string; used: boolean; createdAt: number }

  interface IPasswordResetTokenPort {
    save(token: string, email: string): Promise<void>
    findByToken(token: string): Promise<TokenEntry | null>
    markAsUsed(token: string): Promise<void>
  }
  ```
- **Dependencies**: nenhuma (port puro)

---

### 3. IMailerPort (novo port)

- **Purpose**: Contrato de domínio para envio de e-mail
- **Location**: `apps/api-auth/src/domain/ports/mailer.port.ts`
- **Interfaces**:
  ```typescript
  interface IMailerPort {
    sendPasswordResetEmail(to: string, resetLink: string): Promise<void>
  }
  ```
- **Dependencies**: nenhuma (port puro)

---

### 4. Extensão: IKeycloakAdminPort + KeycloakAdminClient

- **Purpose**: Adicionar busca de usuário por e-mail e reset de senha via Keycloak Admin REST API
- **Location**: arquivos existentes (`keycloak-admin.port.ts` e `keycloak-admin.client.ts`)
- **Interfaces a adicionar**:
  ```typescript
  findUserByEmail(email: string): Promise<{ id: string } | null>
  setUserPassword(userId: string, password: string): Promise<void>
  ```
- **Keycloak REST API calls**:
  - `findUserByEmail`: `GET /admin/realms/{realm}/users?email={email}&exact=true` (já existe lógica similar em `upsertUser` — extrair/reusar)
  - `setUserPassword`: `PUT /admin/realms/{realm}/users/{id}/reset-password` com body `{ type: 'password', value, temporary: false }`
- **Reuses**: `getAdminToken()`, `adminBase` getter — ambos já existem

---

### 5. RedisTokenClient

- **Purpose**: Implementar `IPasswordResetTokenPort` usando Redis (ioredis)
- **Location**: `apps/api-auth/src/infrastructure/redis/redis-token.client.ts`
- **Chave Redis**: `pwdreset:<token>` (Hash com campos `email`, `used`, `createdAt`)
- **TTL**: 7200s — chave permanece 2h para distinguir "expirado" (createdAt > 30min atrás) de "inválido" (chave não existe)
- **Validade do token**: verificada em código — `Date.now() - createdAt > 1_800_000ms`
- **Módulo**: `apps/api-auth/src/infrastructure/redis/redis.module.ts`
  - Provê `ioredis` client e registra `RedisTokenClient` como `PASSWORD_RESET_TOKEN_PORT`
- **Dependencies**: `ioredis`, `REDIS_URL` env var

---

### 6. SesMailerClient

- **Purpose**: Implementar `IMailerPort` via AWS SES SDK v3
- **Location**: `apps/api-auth/src/infrastructure/mailer/ses-mailer.client.ts`
- **E-mail enviado**: texto simples + HTML básico com o link de reset
- **Link format**: `${env.FRONTEND_URL}/forgot-password?token=${token}`
- **Módulo**: `apps/api-auth/src/infrastructure/mailer/mailer.module.ts`
  - Registra `SesMailerClient` como `MAILER_PORT`
- **Dependencies**: `@aws-sdk/client-ses`, `SES_REGION`, `SES_FROM_EMAIL` env vars

---

### 7. ForgotPasswordUseCase

- **Purpose**: Orquestrar solicitação de reset — nunca revela se e-mail existe
- **Location**: `apps/api-auth/src/application/use-cases/forgot-password.use-case.ts`
- **Interfaces**: `execute(email: string): Promise<void>`
- **Lógica**:
  1. Se e-mail contém `@mjv` → return (silencioso)
  2. `keycloakAdmin.findUserByEmail(email)` → se null → return (silencioso)
  3. `crypto.randomUUID()` → token
  4. `tokenPort.save(token, email)` → Redis
  5. `mailerPort.sendPasswordResetEmail(email, link)` → SES — falha é logada mas não relançada
- **Dependencies**: `KEYCLOAK_ADMIN_PORT`, `PASSWORD_RESET_TOKEN_PORT`, `MAILER_PORT`
- **Reuses**: `MJV_EMAIL_DOMAIN` constante, padrão `@Inject(PORT)` dos use cases existentes

---

### 8. ResetPasswordUseCase

- **Purpose**: Validar token e atualizar senha no Keycloak
- **Location**: `apps/api-auth/src/application/use-cases/reset-password.use-case.ts`
- **Interfaces**: `execute(token: string, password: string): Promise<void>`
- **Lógica**:
  1. `tokenPort.findByToken(token)` — se null → `PasswordResetTokenInvalidError`
  2. Se `entry.used` → `PasswordResetTokenUsedError`
  3. Se `Date.now() - entry.createdAt > 1_800_000` → `PasswordResetTokenExpiredError`
  4. Validar política de senha → se inválida → `PasswordTooWeakError`
  5. `keycloakAdmin.findUserByEmail(entry.email)` → userId
  6. `keycloakAdmin.setUserPassword(userId, password)`
  7. `tokenPort.markAsUsed(token)`
- **Política de senha** (duplicar no backend — boundary de segurança):
  - Mínimo 8 chars, ao menos 1 maiúscula, ao menos 1 dígito
- **Dependencies**: `PASSWORD_RESET_TOKEN_PORT`, `KEYCLOAK_ADMIN_PORT`

---

### 9. AuthController + AuthModule (extensão)

- **Location**: arquivos existentes em `presentation/auth/`
- **Novos endpoints**:
  ```typescript
  @Post('forgot-password')
  @HttpCode(204)
  async forgotPassword(@Body() body: { email: string }): Promise<void>

  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(@Body() body: { token: string; password: string }): Promise<void>
  ```
- **AuthModule**: importar `RedisModule` e `MailerModule`; adicionar os 2 novos use cases em `providers`

---

### 10. ForgotPasswordView.tsx (integração frontend)

- **Location**: `apps/web/src/features/auth/ForgotPasswordView.tsx`
- **Mudanças**:
  - `requestMutation.mutationFn`: substituir `setTimeout` por `fetch(`${apiBase}/auth/forgot-password`, { method: 'POST', body: { email } })`
  - `resetMutation.mutationFn`: substituir `setTimeout` por `fetch(`${apiBase}/auth/reset-password`, { method: 'POST', body: { token: tokenParam, password } })`
  - Em `resetMutation.onError`: ler `error.code` da resposta → `navigate(`/forgot-password?token=${slug}`)` para `TOKEN_EXPIRED`, `TOKEN_USED`, `TOKEN_INVALID`
  - `apiBase`: `import.meta.env.VITE_API_URL ?? 'http://localhost:3000'` — mesmo padrão do `LoginForm`

---

## Data Models

### Token no Redis (Hash)

```
Key:   pwdreset:<uuid>
TTL:   7200s (2 horas)

Fields:
  email:     string   (e-mail do usuário)
  used:      '0'|'1'  (flag de uso único)
  createdAt: string   (Date.now() como string — ms desde epoch)
```

**Regras de validade em código:**
- `used === '1'` → TOKEN_USED
- `Date.now() - Number(createdAt) > 1_800_000` → TOKEN_EXPIRED
- key não existe → TOKEN_INVALID

---

## Env Vars Novas

| Variável | Default (dev) | Descrição |
|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` | URL de conexão do Redis |
| `SES_REGION` | `us-east-1` | Região AWS do SES |
| `SES_FROM_EMAIL` | `noreply@aira.com` | Remetente dos e-mails de reset |

Adicionadas ao schema Zod em `config/env.ts`.

---

## Error Handling Strategy

| Cenário | Tratamento | Resposta ao cliente |
|---|---|---|
| Email MJV | Return silencioso em ForgotPasswordUseCase | 204 |
| Email não encontrado no Keycloak | Return silencioso em ForgotPasswordUseCase | 204 |
| SES falha no envio | Log error, não relançar | 204 (não revela falha) |
| Token inválido (não existe) | `PasswordResetTokenInvalidError` → DomainExceptionFilter | 422 `TOKEN_INVALID` |
| Token expirado | `PasswordResetTokenExpiredError` → DomainExceptionFilter | 422 `TOKEN_EXPIRED` |
| Token já usado | `PasswordResetTokenUsedError` → DomainExceptionFilter | 422 `TOKEN_USED` |
| Senha fraca | `PasswordTooWeakError` → DomainExceptionFilter | 422 `PASSWORD_TOO_WEAK` |
| Frontend recebe 422 | `resetMutation.onError` lê `error.code` e navega para `?token=<slug>` | UI mostra estado de erro |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| TTL do token Redis | 7200s (2h), validade em código para 1800s | Chave precisa sobreviver à expiração para diferenciar "expirado" de "inválido" |
| Redis client | `ioredis` | Padrão do ecossistema NestJS; suporte nativo a Hash + TTL atômico |
| Email body | Texto simples + HTML inline básico | MVP — sem template engine; suficiente para o link funcionar |
| Validação de senha no backend | Duplicada (não reusada do frontend) | Security boundary — backend não depende de código frontend |
| `forgot-password` sempre 204 | Nunca retorna 4xx para erros de negócio | Previne enumeração de e-mails — decisão de segurança |
| Injection tokens novos | `PASSWORD_RESET_TOKEN_PORT`, `MAILER_PORT` | Consistência com padrão `KEYCLOAK_AUTH_PORT`, `KEYCLOAK_ADMIN_PORT` |
