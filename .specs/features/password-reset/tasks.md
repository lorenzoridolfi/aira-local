# Password Reset — Tasks

**Design**: `.specs/features/password-reset/design.md`
**Status**: Draft

---

## Execution Plan

### Phase 1 — Foundation (tudo em paralelo)

Interfaces, erros e config — nenhuma dependência entre si.

```
T1 [P]
T2 [P]
T3 [P]  → todos simultâneos
T4 [P]
T5 [P]
```

### Phase 2 — Core (paralelo após Phase 1)

Implementações independentes. Use cases não dependem das implementações de infra (apenas dos ports).

```
Phase 1 completa, então:

├── T6 [P]  (KeycloakAdminClient extension)
├── T7 [P]  (RedisTokenClient + RedisModule)
├── T8 [P]  (SesMailerClient + MailerModule)
├── T9 [P]  (ForgotPasswordUseCase + testes)
└── T10 [P] (ResetPasswordUseCase + testes)
```

### Phase 3 — Wiring (sequencial)

Conecta tudo no controller e no módulo.

```
T6 + T7 + T8 + T9 + T10 completos → T11
```

### Phase 4 — Frontend (sequencial)

Integração da view com o backend real.

```
T11 completo → T12
```

---

## Task Breakdown

### T1: Extend env.ts e constants.ts [P]

**What**: Adicionar 3 novas env vars ao schema Zod e 2 novos injection tokens às constantes
**Where**:
- `apps/api-auth/src/config/env.ts`
- `apps/api-auth/src/config/constants.ts`
**Depends on**: None
**Requirement**: PWDR-02, PWDR-03

**Done when**:
- [ ] `env.ts`: `REDIS_URL` (string, default `redis://localhost:6379`), `SES_REGION` (string, default `us-east-1`), `SES_FROM_EMAIL` (string, default `noreply@aira.com`) adicionadas ao schema Zod
- [ ] `constants.ts`: `PASSWORD_RESET_TOKEN_PORT = Symbol('IPasswordResetTokenPort')` e `MAILER_PORT = Symbol('IMailerPort')` exportados
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `chore(api-auth): add Redis, SES env vars and new injection token constants`

---

### T2: Add 4 new DomainErrors [P]

**What**: Adicionar `PasswordResetTokenExpiredError`, `PasswordResetTokenUsedError`, `PasswordResetTokenInvalidError` e `PasswordTooWeakError` ao arquivo de erros existente
**Where**: `apps/api-auth/src/domain/errors/auth-errors.ts`
**Depends on**: None
**Reuses**: `DomainError` base class, padrão dos 7 erros existentes no mesmo arquivo
**Requirement**: PWDR-05, PWDR-08

**Done when**:
- [ ] `PasswordResetTokenExpiredError`: `httpStatus=422`, `code='TOKEN_EXPIRED'`
- [ ] `PasswordResetTokenUsedError`: `httpStatus=422`, `code='TOKEN_USED'`
- [ ] `PasswordResetTokenInvalidError`: `httpStatus=422`, `code='TOKEN_INVALID'`
- [ ] `PasswordTooWeakError`: `httpStatus=422`, `code='PASSWORD_TOO_WEAK'`
- [ ] Todos exportados via `domain/errors/index.ts`
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add password reset domain errors`

---

### T3: IPasswordResetTokenPort interface [P]

**What**: Criar o port (interface de domínio) para armazenar e consultar tokens de reset no Redis
**Where**: `apps/api-auth/src/domain/ports/password-reset-token.port.ts` (arquivo novo)
**Depends on**: None
**Requirement**: PWDR-03, PWDR-05, PWDR-07

**Interface a criar**:
```typescript
export interface TokenEntry {
  email: string;
  used: boolean;
  createdAt: number; // Date.now() em ms
}

export interface IPasswordResetTokenPort {
  save(token: string, email: string): Promise<void>;
  findByToken(token: string): Promise<TokenEntry | null>;
  markAsUsed(token: string): Promise<void>;
}
```

**Done when**:
- [ ] Arquivo criado com a interface e o tipo `TokenEntry` exportados
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add IPasswordResetTokenPort domain interface`

---

### T4: IMailerPort interface [P]

**What**: Criar o port (interface de domínio) para envio de e-mail
**Where**: `apps/api-auth/src/domain/ports/mailer.port.ts` (arquivo novo)
**Depends on**: None
**Requirement**: PWDR-02

**Interface a criar**:
```typescript
export interface IMailerPort {
  sendPasswordResetEmail(to: string, resetLink: string): Promise<void>;
}
```

**Done when**:
- [ ] Arquivo criado com a interface exportada
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add IMailerPort domain interface`

---

### T5: Extend IKeycloakAdminPort + update mock factories [P]

**What**: Adicionar `findUserByEmail` e `setUserPassword` à interface `IKeycloakAdminPort` e atualizar os mock factories nos spec files existentes para evitar erros de TypeScript
**Where**:
- `apps/api-auth/src/domain/ports/keycloak-admin.port.ts` (modificar)
- `apps/api-auth/src/application/use-cases/email-password-login.use-case.spec.ts` (modificar mock)
- `apps/api-auth/src/application/use-cases/google-sso-callback.use-case.spec.ts` (modificar mock)
- `apps/api-auth/src/application/use-cases/google-verify.use-case.spec.ts` (modificar mock)
**Depends on**: None
**Reuses**: Padrão dos métodos já existentes na interface (`ensureUserRole`, `upsertUser`)
**Requirement**: PWDR-06

**Métodos a adicionar à interface**:
```typescript
findUserByEmail(email: string): Promise<{ id: string } | null>;
setUserPassword(userId: string, password: string): Promise<void>;
```

**Atualização dos mocks** (em cada `makeAdminPort` existente):
```typescript
findUserByEmail: jest.fn().mockResolvedValue(null),
setUserPassword: jest.fn().mockResolvedValue(undefined),
```

**Done when**:
- [ ] Interface atualizada com os 2 novos métodos
- [ ] Os 3 spec files existentes atualizados com os novos métodos no mock factory
- [ ] `cd apps/api-auth && pnpm test` passa (todos os testes existentes ainda passam)
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none (apenas garante que os testes existentes continuam passando)
**Gate**: quick
**Commit**: `feat(api-auth): extend IKeycloakAdminPort with findUserByEmail and setUserPassword`

---

### T6: Extend KeycloakAdminClient [P]

**What**: Implementar `findUserByEmail` e `setUserPassword` no `KeycloakAdminClient` existente
**Where**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` (modificar)
**Depends on**: T1 (env vars), T5 (interface atualizada)
**Reuses**:
- `getAdminToken()` e `adminBase` getter já existentes
- Lógica de `GET users?email=&exact=true` já presente em `upsertUser()` — extrair e reusar
**Requirement**: PWDR-06

**Implementações**:
- `findUserByEmail(email)`: `GET /admin/realms/{realm}/users?email={email}&exact=true` → retorna `{ id }` ou `null`
- `setUserPassword(userId, password)`: `PUT /admin/realms/{realm}/users/{userId}/reset-password` com body `{ type: 'password', value: password, temporary: false }`

**Done when**:
- [ ] `findUserByEmail` implementado e retornando `{ id: string } | null`
- [ ] `setUserPassword` implementado (lança Error se Keycloak retornar não-2xx)
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add findUserByEmail and setUserPassword to KeycloakAdminClient`

---

### T7: RedisTokenClient + RedisModule [P]

**What**: Instalar `ioredis`, criar `RedisTokenClient` implementando `IPasswordResetTokenPort`, criar `RedisModule`
**Where**:
- `apps/api-auth/src/infrastructure/redis/redis-token.client.ts` (novo)
- `apps/api-auth/src/infrastructure/redis/redis.module.ts` (novo)
**Depends on**: T1 (env `REDIS_URL`, token `PASSWORD_RESET_TOKEN_PORT`), T3 (interface)
**Requirement**: PWDR-03, PWDR-05, PWDR-07

**Instalar**:
```bash
pnpm --filter api-auth add ioredis
```

**Estrutura do token no Redis**:
- Chave: `pwdreset:<token>` (Redis Hash)
- Campos: `email` (string), `used` (`'0'`/`'1'`), `createdAt` (timestamp ms como string)
- TTL: `7200` segundos (2h) — sobrevive ao prazo de 30min para distinguir "expirado" de "inválido"

**Lógica de `save`**: `HSET pwdreset:<token> email <email> used 0 createdAt <now>` + `EXPIRE pwdreset:<token> 7200`

**Lógica de `findByToken`**: `HGETALL pwdreset:<token>` — se vazio retorna `null`; converte campos para `TokenEntry`

**Lógica de `markAsUsed`**: `HSET pwdreset:<token> used 1`

**RedisModule**: provê `ioredis` client (usando `REDIS_URL`) e registra `RedisTokenClient` como `PASSWORD_RESET_TOKEN_PORT`

**Done when**:
- [ ] `ioredis` instalado no `package.json` de `api-auth`
- [ ] `RedisTokenClient` implementa todos os métodos de `IPasswordResetTokenPort`
- [ ] `RedisModule` exporta o provider `PASSWORD_RESET_TOKEN_PORT`
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add RedisTokenClient and RedisModule for password reset tokens`

---

### T8: SesMailerClient + MailerModule [P]

**What**: Instalar `@aws-sdk/client-ses`, criar `SesMailerClient` implementando `IMailerPort`, criar `MailerModule`
**Where**:
- `apps/api-auth/src/infrastructure/mailer/ses-mailer.client.ts` (novo)
- `apps/api-auth/src/infrastructure/mailer/mailer.module.ts` (novo)
**Depends on**: T1 (env `SES_REGION`, `SES_FROM_EMAIL`, token `MAILER_PORT`), T4 (interface)
**Requirement**: PWDR-02

**Instalar**:
```bash
pnpm --filter api-auth add @aws-sdk/client-ses
```

**`sendPasswordResetEmail`**: usa `SESClient.send(new SendEmailCommand(...))` com:
- `Source`: `env.SES_FROM_EMAIL`
- `Destination.ToAddresses`: `[to]`
- `Message.Subject.Data`: `'Redefinição de senha — Aira'`
- `Message.Body.Text.Data`: texto com o link
- `Message.Body.Html.Data`: HTML simples com o link clicável

**MailerModule**: provê `SESClient` (instanciado com `SES_REGION`) e registra `SesMailerClient` como `MAILER_PORT`

**Done when**:
- [ ] `@aws-sdk/client-ses` instalado no `package.json` de `api-auth`
- [ ] `SesMailerClient` implementa `sendPasswordResetEmail`
- [ ] `MailerModule` exporta o provider `MAILER_PORT`
- [ ] `cd apps/api-auth && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(api-auth): add SesMailerClient and MailerModule`

---

### T9: ForgotPasswordUseCase + unit tests [P]

**What**: Criar `ForgotPasswordUseCase` com lógica de orquestração e suite de testes unitários
**Where**:
- `apps/api-auth/src/application/use-cases/forgot-password.use-case.ts` (novo)
- `apps/api-auth/src/application/use-cases/forgot-password.use-case.spec.ts` (novo)
**Depends on**: T1 (constants), T2 (errors), T3 (IPasswordResetTokenPort), T4 (IMailerPort), T5 (IKeycloakAdminPort)
**Reuses**: Padrão de injeção via `@Inject(PORT)` e mock factories de `email-password-login.use-case.spec.ts`
**Requirement**: PWDR-01, PWDR-02, PWDR-03, PWDR-04

**Lógica de `execute(email: string): Promise<void>`**:
1. Se `email.toLowerCase().includes(MJV_EMAIL_DOMAIN)` → return silencioso
2. `keycloakAdmin.findUserByEmail(email)` → se null → return silencioso
3. `crypto.randomUUID()` → token
4. `tokenPort.save(token, email)`
5. `mailerPort.sendPasswordResetEmail(email, link)` — falha é logada (console.error ou logger), não relançada
6. return

**Link format**: `${env.FRONTEND_URL}/forgot-password?token=${token}`

**Casos de teste obrigatórios**:
- Retorna void silenciosamente para e-mail MJV (sem chamar Keycloak)
- Retorna void silenciosamente quando usuário não encontrado no Keycloak (sem chamar save/send)
- Chama `tokenPort.save` e `mailerPort.sendPasswordResetEmail` quando usuário existe
- Link enviado contém `FRONTEND_URL` e o token gerado
- Falha no SES não relança erro (retorna void)
- Não chama SES quando usuário não encontrado

**Done when**:
- [ ] Use case implementado com a lógica completa
- [ ] Spec file com mínimo 6 testes cobrindo os casos acima
- [ ] `cd apps/api-auth && pnpm test` passa (todos os testes existentes + novos)
- [ ] `cd apps/api-auth && pnpm typecheck` passa

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-auth): add ForgotPasswordUseCase with unit tests`

---

### T10: ResetPasswordUseCase + unit tests [P]

**What**: Criar `ResetPasswordUseCase` com validação de token e reset de senha no Keycloak, e suite de testes unitários
**Where**:
- `apps/api-auth/src/application/use-cases/reset-password.use-case.ts` (novo)
- `apps/api-auth/src/application/use-cases/reset-password.use-case.spec.ts` (novo)
**Depends on**: T1 (constants), T2 (errors), T3 (IPasswordResetTokenPort), T5 (IKeycloakAdminPort)
**Reuses**: Padrão de injeção e mock factories dos spec files existentes
**Requirement**: PWDR-05, PWDR-06, PWDR-07, PWDR-08

**Lógica de `execute(token: string, password: string): Promise<void>`**:
1. `entry = tokenPort.findByToken(token)` → se null → `PasswordResetTokenInvalidError`
2. Se `entry.used` → `PasswordResetTokenUsedError`
3. Se `Date.now() - entry.createdAt > 1_800_000` → `PasswordResetTokenExpiredError`
4. Validar senha: mínimo 8 chars, ≥1 maiúscula, ≥1 dígito → se inválida → `PasswordTooWeakError`
5. `user = keycloakAdmin.findUserByEmail(entry.email)` (se null → lançar erro interno — situação inesperada)
6. `keycloakAdmin.setUserPassword(user.id, password)`
7. `tokenPort.markAsUsed(token)`

**Casos de teste obrigatórios**:
- Token não encontrado → lança `PasswordResetTokenInvalidError`
- Token marcado como usado → lança `PasswordResetTokenUsedError`
- Token expirado (createdAt > 30min atrás) → lança `PasswordResetTokenExpiredError`
- Senha sem maiúscula → lança `PasswordTooWeakError`
- Senha sem dígito → lança `PasswordTooWeakError`
- Senha com menos de 8 chars → lança `PasswordTooWeakError`
- Token válido → chama `setUserPassword` e `markAsUsed`
- Token válido → `markAsUsed` é chamado com o token correto

**Done when**:
- [ ] Use case implementado com a lógica completa
- [ ] Spec file com mínimo 8 testes cobrindo os casos acima
- [ ] `cd apps/api-auth && pnpm test` passa (todos os testes existentes + novos)
- [ ] `cd apps/api-auth && pnpm typecheck` passa

**Tests**: unit
**Gate**: quick
**Commit**: `feat(api-auth): add ResetPasswordUseCase with unit tests`

---

### T11: AuthController (2 endpoints) + AuthModule wiring

**What**: Adicionar `POST /auth/forgot-password` e `POST /auth/reset-password` ao controller existente, e importar `RedisModule` + `MailerModule` no `AuthModule`
**Where**:
- `apps/api-auth/src/presentation/auth/auth.controller.ts` (modificar)
- `apps/api-auth/src/presentation/auth/auth.module.ts` (modificar)
**Depends on**: T6, T7, T8, T9, T10
**Reuses**: Padrão dos endpoints existentes (`@Post`, `@HttpCode(204)`, `@Body()`)
**Requirement**: PWDR-01, PWDR-05, PWDR-06, PWDR-09, PWDR-10

**Endpoints no controller**:
```typescript
@Post('forgot-password')
@HttpCode(204)
async forgotPassword(@Body() body: { email: string }): Promise<void>

@Post('reset-password')
@HttpCode(204)
async resetPassword(@Body() body: { token: string; password: string }): Promise<void>
```

**AuthModule**: adicionar `RedisModule` e `MailerModule` em `imports`; adicionar `ForgotPasswordUseCase` e `ResetPasswordUseCase` em `providers`

**Done when**:
- [ ] Dois novos endpoints adicionados ao controller
- [ ] `ForgotPasswordUseCase` injetado como provider no módulo
- [ ] `ResetPasswordUseCase` injetado como provider no módulo
- [ ] `RedisModule` e `MailerModule` importados no `AuthModule`
- [ ] `cd apps/api-auth && pnpm test` passa (sem regressões)
- [ ] `cd apps/api-auth && pnpm typecheck` passa

**Tests**: none
**Gate**: quick
**Commit**: `feat(api-auth): wire password reset endpoints to AuthController and AuthModule`

---

### T12: ForgotPasswordView.tsx — integração frontend

**What**: Substituir os dois `setTimeout` mocks por chamadas reais à API, adicionando navegação para estados de erro baseada no `code` da resposta do backend
**Where**: `apps/web/src/features/auth/ForgotPasswordView.tsx` (modificar)
**Depends on**: T11
**Reuses**:
- `import.meta.env.VITE_API_URL ?? 'http://localhost:3000'` — mesmo padrão do `LoginForm.tsx`
- `tokenParam` já disponível no estado do componente (de `useSearchParams`)
- `navigate` já disponível (de `useNavigate`)
**Requirement**: PWDR-09, PWDR-10, PWDR-11

**`requestMutation.mutationFn`** — substituir:
```typescript
// antes:
await new Promise((r) => setTimeout(r, 600));

// depois:
const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const res = await fetch(`${apiBase}/auth/forgot-password`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: value }),
});
if (!res.ok) throw new Error(COPY.errors.generic);
```

**`resetMutation.mutationFn`** — substituir e adicionar mapeamento de erro:
```typescript
// antes:
await new Promise((r) => setTimeout(r, 600));

// depois:
const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const res = await fetch(`${apiBase}/auth/reset-password`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: tokenParam, password }),
});
if (!res.ok) {
  const body = await res.json() as { code?: string };
  const slug = body.code === 'TOKEN_EXPIRED' ? 'expired'
             : body.code === 'TOKEN_USED'    ? 'used'
             : 'invalid';
  navigate(`/forgot-password?token=${slug}`);
  throw new Error(); // evita toast (navigate já mostra estado de erro)
}
```

**Nota**: `apiBase` pode ser extraído para o topo da função do componente (antes dos hooks `useMutation`) para evitar duplicação.

**Done when**:
- [ ] `requestMutation` chama `POST /auth/forgot-password` com `{ email }`
- [ ] `resetMutation` chama `POST /auth/reset-password` com `{ token: tokenParam, password }`
- [ ] Erros `TOKEN_EXPIRED`, `TOKEN_USED`, `TOKEN_INVALID` navegam para os estados de UI corretos
- [ ] Nenhum `setTimeout` mock remanescente no arquivo
- [ ] `cd apps/web && pnpm typecheck` passa sem erros

**Tests**: none
**Gate**: build
**Commit**: `feat(web): integrate ForgotPasswordView with real API endpoints`

---

## Requirement Traceability Update

| Requirement ID | Story | Tasks | Status |
|---|---|---|---|
| PWDR-01 | Solicitar link — 204 sempre | T9, T11 | Pending |
| PWDR-02 | Solicitar link — SES | T4, T8, T9, T11 | Pending |
| PWDR-03 | Token UUID no Redis | T3, T7, T9, T11 | Pending |
| PWDR-04 | Ignorar MJV silenciosamente | T9 | Pending |
| PWDR-05 | Validar token (valid/expired/used/invalid) | T2, T3, T7, T10, T11 | Pending |
| PWDR-06 | Atualizar senha no Keycloak | T5, T6, T10, T11 | Pending |
| PWDR-07 | Marcar token como usado | T3, T7, T10 | Pending |
| PWDR-08 | Validar política de senha no backend | T2, T10 | Pending |
| PWDR-09 | Frontend — integrar forgot-password | T12 | Pending |
| PWDR-10 | Frontend — integrar reset-password com token | T12 | Pending |
| PWDR-11 | Frontend — mapear erros para estados de UI | T12 | Pending |

**Coverage**: 11 requirements, 12 tasks, todos mapeados ✅

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1: env.ts + constants.ts | 2 arquivos de config coesos | ✅ Granular |
| T2: 4 DomainErrors | 1 arquivo, 4 classes triviais | ✅ Granular |
| T3: IPasswordResetTokenPort | 1 interface, 1 arquivo | ✅ Granular |
| T4: IMailerPort | 1 interface, 1 arquivo | ✅ Granular |
| T5: IKeycloakAdminPort extension | 1 interface + mocks existentes que dependem dela | ✅ Granular (acoplamento necessário) |
| T6: KeycloakAdminClient extension | 2 métodos, 1 arquivo existente | ✅ Granular |
| T7: RedisTokenClient + RedisModule | Client + Module são inseparáveis (DI) | ✅ Granular |
| T8: SesMailerClient + MailerModule | Client + Module são inseparáveis (DI) | ✅ Granular |
| T9: ForgotPasswordUseCase + spec | 1 use case + seus testes unitários | ✅ Granular |
| T10: ResetPasswordUseCase + spec | 1 use case + seus testes unitários | ✅ Granular |
| T11: Controller + Module wiring | 2 endpoints + wiring de módulo — coesos | ✅ Granular |
| T12: ForgotPasswordView integration | 1 arquivo, 2 substituições de mock | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | Fase 1 isolada | ✅ |
| T2 | None | Fase 1 isolada | ✅ |
| T3 | None | Fase 1 isolada | ✅ |
| T4 | None | Fase 1 isolada | ✅ |
| T5 | None | Fase 1 isolada | ✅ |
| T6 | T1, T5 | Fase 2 após Fase 1 | ✅ |
| T7 | T1, T3 | Fase 2 após Fase 1 | ✅ |
| T8 | T1, T4 | Fase 2 após Fase 1 | ✅ |
| T9 | T1, T2, T3, T4, T5 | Fase 2 após Fase 1 | ✅ |
| T10 | T1, T2, T3, T5 | Fase 2 após Fase 1 | ✅ |
| T11 | T6, T7, T8, T9, T10 | Fase 3 após Fase 2 completa | ✅ |
| T12 | T11 | Fase 4 após T11 | ✅ |

---

## Test Co-location Validation

| Task | Camada criada/modificada | Padrão do projeto | Task diz | Status |
|---|---|---|---|---|
| T1 | Config/constants | none (sem testes de config) | none | ✅ |
| T2 | Domain errors | none (sem testes de errors) | none | ✅ |
| T3 | Domain port (interface) | none (sem testes de interface) | none | ✅ |
| T4 | Domain port (interface) | none | none | ✅ |
| T5 | Domain port extension | none — mas valida spec files existentes | none | ✅ |
| T6 | Infrastructure client | none (sem testes de infra) | none | ✅ |
| T7 | Infrastructure client | none | none | ✅ |
| T8 | Infrastructure client | none | none | ✅ |
| T9 | Application use case | unit (padrão dos 3 spec files existentes) | unit | ✅ |
| T10 | Application use case | unit | unit | ✅ |
| T11 | Presentation controller | none (sem testes de controller) | none | ✅ |
| T12 | Frontend view (integração) | none (sem testes de auth views) | none | ✅ |
