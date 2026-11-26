# Auth Reimplementation — Tasks

**Spec**: `spec.md` | **Design**: `design.md`
**Branch**: `feat/auth-reimpl-keycloak`

---

## Task Dependency Graph

```
T01 (env) ─┬─► T02 (ports) ─┬─► T04 (KC admin client)──┐
            │                 │                            │
            │                 └─► T05 (KC token client)───┤
            │                                             │
            └─► T03 (Google verifyIdToken) ───────────────┤
                                                          ▼
                                                    T06 (use-cases) ──► T07 (DTOs) ──► T08 (controller)
                                                                                            │
                                                                                            ▼
                                                                                      T09 (module wiring)
                                                                                            │
                                                                                            ▼
                                                                                      T10 (tests)
                                                                                            │
                                                                                            ▼
                                                                                      T11 (env.example + docs)
```

---

## Tasks

### T01: Adicionar variáveis KC ao `config/env.ts` [P]

| Field | Value |
|---|---|
| **What** | Adicionar `KEYCLOAK_BASE_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_DEFAULT_ROLE` ao schema Zod |
| **Where** | `apps/api-auth/src/config/env.ts` |
| **Depends on** | — |
| **Done when** | `pnpm --filter api-auth typecheck` passa; env vars acessíveis via `env.KEYCLOAK_*` |
| **Tests** | Typecheck |
| **Gate** | `pnpm --filter api-auth typecheck` |

---

### T02: Criar port interfaces KC [P]

| Field | Value |
|---|---|
| **What** | Criar `IKeycloakAdminPort` e `IKeycloakTokenPort` com injection tokens |
| **Where** | `apps/api-auth/src/domain/ports/keycloak-admin.port.ts`, `keycloak-token.port.ts` |
| **Depends on** | — |
| **Done when** | Interfaces exportadas, injection tokens definidos |
| **Tests** | Typecheck |
| **Gate** | `pnpm --filter api-auth typecheck` |

---

### T03: Adicionar `verifyIdToken` ao GoogleAuthClient [P]

| Field | Value |
|---|---|
| **What** | Adicionar método `verifyIdToken(idToken: string): Promise<GoogleUserInfo>` que chama `oauth2.googleapis.com/tokeninfo`, valida `aud` e `email_verified` |
| **Where** | `apps/api-auth/src/domain/ports/google-auth.port.ts`, `apps/api-auth/src/infrastructure/google/google-auth.client.ts` |
| **Depends on** | — |
| **Reuses** | Interface `GoogleUserInfo` existente |
| **Done when** | Método implementado; `GOOGLE_CLIENT_ID` usado para validar `aud` |
| **Tests** | Unit test com fetch mock |
| **Gate** | `pnpm --filter api-auth typecheck` |

---

### T04: Implementar `KeycloakAdminClient`

| Field | Value |
|---|---|
| **What** | Implementar client que: obtém SA token (client_credentials), find user by email, create user, set password, assign role. Inclui cache de SA token com auto-refresh |
| **Where** | `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` |
| **Depends on** | T01 (env vars), T02 (port interface) |
| **Done when** | Implementa `IKeycloakAdminPort`; SA token com cache e retry em 401 |
| **Tests** | Unit test com fetch mock (verifica URLs, headers, retry) |
| **Gate** | `pnpm --filter api-auth typecheck && pnpm --filter api-auth test` |

---

### T05: Implementar `KeycloakTokenClient`

| Field | Value |
|---|---|
| **What** | Implementar client para ROPC (grant_type=password), refresh (grant_type=refresh_token), logout |
| **Where** | `apps/api-auth/src/infrastructure/keycloak/keycloak-token.client.ts` |
| **Depends on** | T01 (env vars), T02 (port interface) |
| **Done when** | Implementa `IKeycloakTokenPort`; mapeia erros KC (401→domain error) |
| **Tests** | Unit test com fetch mock |
| **Gate** | `pnpm --filter api-auth typecheck && pnpm --filter api-auth test` |

---

### T06: Implementar Use Cases

| Field | Value |
|---|---|
| **What** | Criar `GoogleVerifyUseCase`, `LoginUseCase`, `RefreshUseCase`, `LogoutUseCase` |
| **Where** | `apps/api-auth/src/domain/use-cases/` |
| **Depends on** | T02 (ports), T03 (Google verify), T04 (admin), T05 (token) |
| **Done when** | Cada use-case orquestra os ports corretamente; erros mapeados para domain errors |
| **Tests** | Unit tests com mocks dos ports |
| **Gate** | `pnpm --filter api-auth test` |

---

### T07: Criar DTOs de request/response

| Field | Value |
|---|---|
| **What** | Criar DTOs Zod para validação: `GoogleVerifyDto`, `LoginDto`, `RefreshDto`, `LogoutDto`, `TokenResponseDto` |
| **Where** | `apps/api-auth/src/presentation/auth/dto/` |
| **Depends on** | — (pode ser paralelo) |
| **Done when** | Schemas Zod exportados; tipos inferidos disponíveis |
| **Tests** | Typecheck |
| **Gate** | `pnpm --filter api-auth typecheck` |

---

### T08: Reescrever `AuthController`

| Field | Value |
|---|---|
| **What** | Substituir stubs 501 por handlers reais que usam os use-cases. Validar body com DTOs. Rotas fora de escopo (`GET /auth/google`, `GET /auth/callback`, forgot/reset-password) permanecem 501 |
| **Where** | `apps/api-auth/src/presentation/auth/auth.controller.ts` |
| **Depends on** | T06 (use-cases), T07 (DTOs) |
| **Done when** | 4 rotas implementadas (google/verify, login, refresh, logout); rotas fora de escopo mantêm 501 |
| **Tests** | Integration test (supertest) |
| **Gate** | `pnpm --filter api-auth test` |

---

### T09: Module wiring (NestJS DI)

| Field | Value |
|---|---|
| **What** | Criar `KeycloakModule` (exports admin + token clients); atualizar `AuthModule` com imports e providers; registrar use-cases |
| **Where** | `apps/api-auth/src/infrastructure/keycloak/keycloak.module.ts`, `apps/api-auth/src/presentation/auth/auth.module.ts` |
| **Depends on** | T04, T05, T06, T08 |
| **Done when** | App inicia sem erros; DI resolve corretamente |
| **Tests** | `pnpm --filter api-auth build` (compila sem erro) |
| **Gate** | `pnpm --filter api-auth build` |

---

### T10: Testes completos

| Field | Value |
|---|---|
| **What** | Garantir cobertura: unit tests para clients, use-cases; integration test para controller. Atualizar/remover spec de stubs 501 |
| **Where** | `apps/api-auth/src/**/*.spec.ts` |
| **Depends on** | T08, T09 |
| **Done when** | Todos os testes passam; cenários de erro cobertos |
| **Tests** | `pnpm --filter api-auth test` |
| **Gate** | `pnpm --filter api-auth test` (todos passam, zero falhas) |

---

### T11: Atualizar `.env.example` e documentação

| Field | Value |
|---|---|
| **What** | Adicionar vars `KEYCLOAK_*` da api-auth ao `.env.example` root. Atualizar `docs/auth-flow.md` com o novo fluxo Google (idToken direto em vez de popup/redirect) |
| **Where** | `.env.example`, `docs/auth-flow.md` |
| **Depends on** | T09 (implementação completa) |
| **Done when** | Env vars documentadas; auth-flow.md reflete a realidade |
| **Tests** | — |
| **Gate** | Visual review |

---

## Execution Order

```
Parallel wave 1: T01, T02, T03, T07
Parallel wave 2: T04, T05 (depend on T01+T02)
Sequential:      T06 → T08 → T09 → T10 → T11
```

---

## Status Tracker

| Task | Status | Notes |
|---|---|---|
| T01 | ⬜ Todo | |
| T02 | ⬜ Todo | |
| T03 | ⬜ Todo | |
| T04 | ⬜ Todo | |
| T05 | ⬜ Todo | |
| T06 | ⬜ Todo | |
| T07 | ⬜ Todo | |
| T08 | ⬜ Todo | |
| T09 | ⬜ Todo | |
| T10 | ⬜ Todo | |
| T11 | ⬜ Todo | |
