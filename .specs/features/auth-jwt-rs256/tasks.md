# Autenticação JWT RS256 — Tasks

**Design**: `.specs/features/auth-jwt-rs256/design.md`
**Spec**: `.specs/features/auth-jwt-rs256/spec.md`
**Status**: Done ✅ (18/18 — ver `SUMMARY.md`)

> **Execução concluída (2026-06-13)** — todas as 18 tasks commitadas atomicamente na
> branch `feat/auth-jwt-rs256` (sem push). Gates finais: api-auth 58/58 + build; gateway
> 72/72; api-app 624/626 (baseline) + integração 8/8; web 232/234 (baseline). Smoke
> cross-component (chave RS256 real + Redis ao vivo) 11/11. Commits: T1 `6cd9d81` · T2
> `1287e2f` · T3 `9ca396d` · T4 `0c004e1`(+`c62a377` refino email) · T5 `c2bf331` · T6
> `a0a24c3` · T7 `cf12189` · T8 `a1978df` · T9 `8a77daf` · T10 `9a9e6bd` · T11 `587dbb0`
> · T12 `01ffaaf` · T13 `6e1027b` · T14 `cfe6e88` · T15 `c003f91` · T16 `a219957` · T17
> `d650428`. UAT manual (browser/Google/DB) pendente — checklist no SUMMARY.
> Correção registrada: em api-app o script de unit é `pnpm test` (= `vitest run`).

> Gates efetivos (lições do projeto, D-KCR-02): **api-auth** = typecheck + test;
> **api-app** = test (typecheck é red no baseline; `pnpm test:vitest` p/ unit);
> **api-gateway/web** = typecheck + test. `lint` é red no baseline (sem eslint.config
> em api-auth) — não usar como gate.

---

## Execution Plan

### Phase 1 — Foundation (Parallel)
Config/migration que destravam o resto. Apps distintos → `[P]`.
```
T1 [P]  (api-auth: env + deps)
T2 [P]  (api-app: migration password_hash)
```

### Phase 2 — Building blocks (Parallel)
Adapters/infra isolados + gateway. Todos unit parallel-safe.
```
T1 ──┬─→ T3 [P] JwtTokenService
     ├─→ T4 [P] RefreshTokenStore
     ├─→ T5 [P] GoogleIdTokenVerifier
     ├─→ T6 [P] AppUserClient
     └─→ T7 [P] CsrfGuard
T2 ────→ T8 [P] PasswordService (api-app)
(none) → T15 [P] Gateway re-point + CORS/cookie
```

### Phase 3 — Use cases + endpoints internos
```
T3,T6 ─────→ T10 [P] LoginLocalUseCase
T3,T5,T6 ──→ T11 [P] LoginGoogleUseCase
T3,T4 ─────→ T12 [P] RefreshTokenUseCase
T4 ────────→ T13 [P] LogoutUseCase
T8 ────────→ T9  (api-app endpoints — integration, NÃO [P])
```

### Phase 4 — api-auth presentation (Sequential)
```
T10,T11,T12,T13,T7,T3 ─→ T14 AuthController + wiring + throttler + /me
```

### Phase 5 — web (Sequential)
```
T14,T15 ─→ T16 AuthProvider + apiFetch ─→ T17 LoginForm (Google ID token)
```

### Phase 6 — Integração/config (Sequential)
```
T14,T15,T9,T16,T17 ─→ T18 chaves RS256 + wiring de env + smoke cross-service
```

---

## Task Breakdown

### T1: api-auth — env schema + dependências [P]
**What**: Adicionar vars JWT/cookie/CSRF/rate-limit ao Zod env e instalar deps.
**Where**: `apps/api-auth/src/config/env.ts`, `apps/api-auth/package.json`
**Depends on**: None
**Reuses**: `loadEnv()` Zod + `secret-loader` existentes
**Requirement**: AUTH-05, AUTH-18 (config)
**Tools**: MCP NONE · Skill `coding-guidelines`
**Done when**:
- [ ] `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ACCESS_TOKEN_TTL`(900), `REFRESH_TOKEN_TTL`(604800), `COOKIE_SECURE`, `COOKIE_DOMAIN`, `AUTH_RATE_LIMIT_TTL`(60), `AUTH_RATE_LIMIT_MAX`(10) no schema com defaults de dev
- [ ] deps adicionadas: `@nestjs/jwt`, `google-auth-library`, `@nestjs/throttler`, `cookie-parser` (+ `@types/cookie-parser`)
- [ ] env spec atualizado/valida defaults; Gate passa: `cd apps/api-auth && pnpm test && pnpm typecheck`
- [ ] Test count: specs de env verdes (sem deleções)
**Tests**: unit · **Gate**: quick
**Commit**: `chore(api-auth): env vars JWT/cookie/CSRF + deps de auth`

### T2: api-app — migration `password_hash` [P]
**What**: Adicionar coluna nullable `password_hash` ao model `User` + migration.
**Where**: `apps/api-app/prisma/schema.prisma`, `apps/api-app/prisma/migrations/<ts>_add_user_password_hash/`
**Depends on**: None
**Reuses**: padrão das migrations existentes (ex.: `add_user_last_access_at`)
**Requirement**: AUTH-14
**Tools**: MCP NONE · Skill NONE
**Done when**:
- [ ] `passwordHash String? @map("password_hash")` no model `User`
- [ ] migration gerada **e aplicada** no banco alvo (`prisma migrate dev` local + plano `migrate deploy`); `prisma:generate` ok
- [ ] `prisma migrate status` limpo; Gate passa: `cd apps/api-app && pnpm test:vitest`
- [ ] Test count: suíte unit api-app sem regressão (baseline mantido)
**Tests**: none (schema) · **Gate**: build (prisma generate + test:vitest)
**Commit**: `feat(api-app): coluna password_hash (nullable) no User`

### T3: api-auth — JwtTokenService (RS256) [P]
**What**: Serviço que assina/decodifica o access token RS256 com os claims do design.
**Where**: `apps/api-auth/src/infrastructure/token/jwt-token.service.ts` (+ spec)
**Depends on**: T1
**Reuses**: `@nestjs/jwt`, `env`
**Requirement**: AUTH-05, AUTH-22
**Tools**: MCP NONE · Skill `coding-guidelines`
**Done when**:
- [ ] `signAccessToken(claims)`: RS256, `alg=RS256`, claims `iss/sub/aud/azp='aira-auth'/email/name/tenant_id/realm_access.roles/iat/exp(+TTL)`
- [ ] `verifyAccessToken(token)`: valida assinatura/exp e retorna claims
- [ ] unit: decode confirma header/claims; token expirado e assinatura inválida rejeitados
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): JwtTokenService RS256 (access token)`

### T4: api-auth — RefreshTokenStore (Redis, família) [P]
**What**: Port + impl Redis para emitir/rotacionar/revogar refresh por família com reuse detection atômica.
**Where**: `apps/api-auth/src/domain/ports/refresh-token-store.port.ts`, `apps/api-auth/src/infrastructure/redis/redis-refresh-token.store.ts` (+ spec)
**Depends on**: T1
**Reuses**: `RedisModule`/ioredis do `RedisTokenClient`
**Requirement**: AUTH-06, AUTH-08, AUTH-09, AUTH-11
**Tools**: MCP NONE · Skill `coding-guidelines`, `security-best-practices`
**Done when**:
- [ ] `issue(userId)` grava `refresh:{familyId}` = `{userId,currentHash,createdAt,rotatedAt}` TTL=REFRESH_TOKEN_TTL; retorna `{familyId,secret}`
- [ ] `rotate(familyId,secret)`: compara `sha256(secret)` ao `currentHash`; igual → rotaciona (atômico via Lua/WATCH) e retorna novo secret; diferente → `REUSE`; ausente → `NOT_FOUND`
- [ ] `revokeFamily(familyId)` apaga a chave
- [ ] unit (Redis mock/in-memory): rotação feliz, reuso → REUSE, revogação, expiração
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): RefreshTokenStore Redis com rotação + reuse detection`

### T5: api-auth — GoogleIdTokenVerifier [P]
**What**: Trocar `verifyAccessToken` por `verifyIdToken` (google-auth-library) validando aud/iss/exp/email_verified.
**Where**: `apps/api-auth/src/infrastructure/google/google-auth.client.ts`, `apps/api-auth/src/domain/ports/google-auth.port.ts` (+ spec)
**Depends on**: T1
**Reuses**: `IGoogleAuthPort`, `GoogleUserInfo`, `env.GOOGLE_CLIENT_ID`
**Requirement**: AUTH-03
**Tools**: MCP NONE · Skill `security-best-practices`
**Done when**:
- [ ] `verifyIdToken(idToken)` usa `OAuth2Client.verifyIdToken({idToken, audience: GOOGLE_CLIENT_ID})`; extrai `sub,email,name,emailVerified,hostedDomain`
- [ ] aud divergente / iss inválido / expirado / `email_verified=false` → `InvalidGoogleTokenError`
- [ ] unit com `OAuth2Client` mockado (sem rede): caminhos válido e inválidos
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): verificação de Google ID token via google-auth-library`

### T6: api-auth — AppUserClient (verify/find/provision) [P]
**What**: Estender o client REST p/ api-app: `verifyCredentials`, `findByEmail`, `provisionUser` (corrige `keycloakId`→`sub`, mantendo o wire do endpoint provision).
**Where**: `apps/api-auth/src/infrastructure/app/app-provision.client.ts`, `apps/api-auth/src/domain/ports/app-provision.port.ts` (+ spec)
**Depends on**: T1
**Reuses**: `fetch`, `env.API_APP_URL`, `env.INTERNAL_UPLOAD_TOKEN`, `GoogleProvisioningError`
**Requirement**: AUTH-01, AUTH-04, AUTH-17
**Tools**: MCP NONE · Skill `coding-guidelines`
**Done when**:
- [ ] `verifyCredentials(email,password)` → `POST /internal/users/verify-credentials` → `{valid,user?}`
- [ ] `findByEmail(email)` → `GET /internal/users/by-email?email=` → `AppUser|null`
- [ ] `provisionUser({sub,email,name})` → `POST /internal/users/provision` **preservando o contrato** (mapeia `sub`→campo aceito hoje, sem quebrar)
- [ ] tipos do port migrados de `keycloakId` para `sub` (resíduo removido)
- [ ] unit com `fetch` mockado: ok / 401(valid:false) / 404 / 502
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): AppUserClient (verify-credentials/by-email) + fix contrato provision`

### T7: api-auth — CsrfGuard (double-submit) [P]
**What**: Guard que compara cookie `aira_csrf` (não-HttpOnly) ao header `X-CSRF-Token`.
**Where**: `apps/api-auth/src/presentation/auth/guards/csrf.guard.ts` (+ spec)
**Depends on**: T1
**Reuses**: `cookie-parser`, padrão de guards Nest
**Requirement**: AUTH-10
**Tools**: MCP NONE · Skill `security-best-practices`
**Done when**:
- [ ] cookie ausente, header ausente, ou divergência → `CsrfError`(403); igual → passa
- [ ] unit cobrindo os 4 casos
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): CsrfGuard double-submit`

### T8: api-app — PasswordService (argon2id) [P]
**What**: Serviço de hashing/verify argon2id.
**Where**: `apps/api-app/src/.../users/password.service.ts` (+ `__tests__` spec)
**Depends on**: T2
**Reuses**: `UserRepository`; dep nova `argon2`
**Requirement**: AUTH-14
**Tools**: MCP NONE · Skill `security-best-practices`
**Done when**:
- [ ] `hash(plain)` argon2id (parâmetros de custo adequados); `verify(hash, plain)`
- [ ] dep `argon2` adicionada ao `apps/api-app/package.json`
- [ ] unit: hash≠plain, verify true/false; nunca loga plain
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-app): PasswordService argon2id`

### T9: api-app — endpoints internos verify-credentials + by-email
**What**: Dois endpoints internos (`x-internal-token`) p/ a api-auth validar credenciais e resolver usuário por email.
**Where**: `apps/api-app/src/presentation/users/users.controller.ts` (+ use case/DTO), `apps/api-app/test/integration/users/internal-users.spec.ts`
**Depends on**: T8 (T2 transitivo)
**Reuses**: `@Public()` + `InternalAuthMiddleware`, `UserRepository`, padrão do `provision`
**Requirement**: AUTH-15, AUTH-16, AUTH-17
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] `POST /internal/users/verify-credentials {email,password}` → `{valid, user?}` (usa PasswordService; `status!=active` ou sem hash → `valid:false`)
- [ ] `GET /internal/users/by-email?email=` → `AppUser` ou 404 (sem hash no payload)
- [ ] `x-internal-token` inválido/ausente → 401/403
- [ ] `POST /internal/users/provision` segue verde (contrato preservado)
- [ ] presentation unit + integration (Prisma real) cobrindo 200/valid:false/404/403
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest && pnpm test:integration`; Test count registrado
**Tests**: integration · **Gate**: full
**Commit**: `feat(api-app): endpoints internos verify-credentials e by-email`

### T10: api-auth — LoginLocalUseCase [P]
**What**: Orquestra login local (verifyCredentials → emite tokens), 401 genérico.
**Where**: `apps/api-auth/src/application/auth/login-local.usecase.ts` (+ spec)
**Depends on**: T3, T6
**Reuses**: `JwtTokenService`, `AppUserClient`, `RefreshTokenStore`(injeção)
**Requirement**: AUTH-01, AUTH-02
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] credenciais válidas → `{accessToken, refresh:{familyId,secret}, user}`
- [ ] inválidas/sem senha/usuário inexistente → `UnauthorizedError` genérico (sem distinção)
- [ ] unit com ports mockados (vi.fn): caminhos feliz e 401
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): LoginLocalUseCase`

### T11: api-auth — LoginGoogleUseCase [P]
**What**: Verifica ID token → resolve/provisiona → emite tokens.
**Where**: `apps/api-auth/src/application/auth/login-google.usecase.ts` (+ spec)
**Depends on**: T3, T5, T6
**Reuses**: `GoogleIdTokenVerifier`, `AppUserClient`, `JwtTokenService`, `RefreshTokenStore`
**Requirement**: AUTH-03, AUTH-04
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] ID token válido + usuário existente → tokens
- [ ] usuário inexistente → `provisionUser` e então tokens
- [ ] ID token inválido/`email_verified=false` → 401; provision falho → 502
- [ ] unit com ports mockados cobrindo os 4 ramos
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): LoginGoogleUseCase (ID token)`

### T12: api-auth — RefreshTokenUseCase [P]
**What**: Rotaciona refresh e emite novo access; reuse → revoga família.
**Where**: `apps/api-auth/src/application/auth/refresh-token.usecase.ts` (+ spec)
**Depends on**: T3, T4
**Reuses**: `RefreshTokenStore.rotate`, `JwtTokenService`
**Requirement**: AUTH-08, AUTH-09
**Tools**: MCP NONE · Skill `dev-guided`, `security-best-practices`
**Done when**:
- [ ] cookie corrente → novo access + novo refresh (mesma família)
- [ ] `REUSE` → revoga família + `UnauthorizedError`; `NOT_FOUND`/expirado → 401
- [ ] unit cobrindo rotação, reuso e ausência
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): RefreshTokenUseCase (rotação + reuso)`

### T13: api-auth — LogoutUseCase [P]
**What**: Revoga a família do refresh apresentado (idempotente).
**Where**: `apps/api-auth/src/application/auth/logout.usecase.ts` (+ spec)
**Depends on**: T4
**Reuses**: `RefreshTokenStore.revokeFamily`
**Requirement**: AUTH-11
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] com familyId → revoga; sem cookie → no-op sucesso
- [ ] unit cobrindo ambos
- [ ] Gate passa: `cd apps/api-auth && pnpm test`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): LogoutUseCase`

### T14: api-auth — AuthController + wiring + throttler + /me
**What**: Implementar as rotas reais (substituindo stubs 501): set/clear de cookies HttpOnly+CSRF, throttle em login/refresh, `/auth/google` (+ alias `/auth/google/verify`), `GET /auth/me`; wiring no module.
**Where**: `apps/api-auth/src/presentation/auth/auth.controller.ts`, `auth.module.ts`, `app.module.ts` (ThrottlerModule), `main.ts` (cookie-parser) (+ atualizar `auth.controller.spec.ts`)
**Depends on**: T10, T11, T12, T13, T7, T3
**Reuses**: use-cases, `CsrfGuard`, `JwtTokenService`, `DomainExceptionFilter`, `@nestjs/throttler`
**Requirement**: AUTH-02, AUTH-06, AUTH-07, AUTH-10, AUTH-18, AUTH-22
**Tools**: MCP NONE · Skill `dev-guided`, `security-best-practices`, `aira-ux-writing` (mensagens)
**Done when**:
- [ ] `POST /auth/login` e `POST /auth/google` (+alias `/auth/google/verify`) → 200 `{access_token,expires_in,user}` + `Set-Cookie aira_rt` (HttpOnly/Secure/SameSite=Lax/Path=/auth/Max-Age) + `aira_csrf`
- [ ] `POST /auth/refresh` (CsrfGuard) → novo access + novo Set-Cookie; reuse/ausente → 401; CSRF inválido → 403
- [ ] `POST /auth/logout` (CsrfGuard) → limpa cookie (Max-Age=0); idempotente
- [ ] `GET /auth/me` → dados do token; 401 sem token
- [ ] Throttle (429) em login/refresh por `AUTH_RATE_LIMIT_*`
- [ ] specs de 501 **atualizados** para o comportamento real (não deletados sem substituir)
- [ ] nenhum token/senha logado
- [ ] Gate passa: `cd apps/api-auth && pnpm test && pnpm typecheck`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-auth): AuthController (login/google/refresh/logout/me) + cookies + throttle`

### T15: api-gateway — re-point validação + CORS/cookie passthrough [P]
**What**: Validar o token da api-auth (chave pública estática, issuer api-auth), `realm_access` nos claims, CORS com credentials e passthrough de cookie em `/auth/*`.
**Where**: `apps/api-gateway/src/plugins/auth.ts`, `apps/api-gateway/src/app.ts`, `apps/api-gateway/src/config/env.ts` (+ specs)
**Depends on**: None (contrato fixado no design)
**Reuses**: `auth.helpers.ts` (`extractNativeRoles`/`deriveAuthHeaders`/`azpAllowed` sem mudança); `KEYCLOAK_AZP_ALLOWLIST` (já tem `aira-auth`)
**Requirement**: AUTH-12, AUTH-13
**Tools**: MCP NONE · Skill `dev-guided`, `security-best-practices`
**Done when**:
- [ ] `@fastify/jwt` registrado com `secret: AUTH_JWT_PUBLIC_KEY` (PEM RS256) + `verify.allowedIss: AUTH_ISSUER`; get-jwks removido do caminho do novo issuer
- [ ] `AuthenticatedClaims` inclui `realm_access?: {roles: string[]}`
- [ ] env `AUTH_JWT_PUBLIC_KEY`, `AUTH_ISSUER`, `AUTH_AUDIENCE`; `CORS_ORIGIN` explícito + `credentials:true`
- [ ] `/auth/*` repassa `Cookie` (req) e `Set-Cookie` (res)
- [ ] unit: token api-auth válido → headers `x-app-roles/x-tenant-id`; token inválido/iss errado → 401; azp fora da allowlist → 401
- [ ] Gate passa: `cd apps/api-gateway && pnpm test && pnpm typecheck`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-gateway): validar token da api-auth + CORS credentials + passthrough de cookie`

### T16: web — AuthProvider + apiFetch (cookie + CSRF)
**What**: Access em memória; remover refresh do localStorage; refresh-on-init via cookie; `credentials:'include'` + `X-CSRF-Token`.
**Where**: `apps/web/src/providers/AuthProvider.tsx`, `apps/web/src/lib/api.ts` (+ testes)
**Depends on**: T14, T15
**Reuses**: `AuthProvider`, `apiFetch`, padrão `useFetch`
**Requirement**: AUTH-19, AUTH-20
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] login guarda access em memória; **nenhuma** escrita de refresh em `localStorage`
- [ ] init chama `POST /auth/refresh` com `credentials:'include'` + CSRF; falha → estado deslogado
- [ ] `apiFetch` envia `credentials:'include'` em `/auth/*` e `X-CSRF-Token` (lido de `aira_csrf`) em refresh/logout
- [ ] testes (vitest/jsdom) cobrindo memória/sem-localStorage/refresh-on-init
- [ ] Gate passa: `cd apps/web && pnpm test && pnpm typecheck`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): refresh via cookie HttpOnly + CSRF; access em memória`

### T17: web — LoginForm (Google ID token)
**What**: Migrar o login Google para enviar o **ID token** (credential GIS) a `POST /auth/google`.
**Where**: `apps/web/src/features/auth/components/LoginForm.tsx` (+ teste)
**Depends on**: T16
**Reuses**: `@react-oauth/google`, `useAuth`
**Requirement**: AUTH-21
**Tools**: MCP NONE · Skill `dev-guided`
**Done when**:
- [ ] botão Google obtém credential (ID token) e chama `POST /auth/google {id_token}`
- [ ] sucesso processa tokens como o login local
- [ ] teste cobrindo o submit do ID token (GIS mockado)
- [ ] Gate passa: `cd apps/web && pnpm test && pnpm typecheck`; Test count registrado
**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): login Google via ID token`

### T18: Integração — chaves RS256 + wiring de env + smoke cross-service
**What**: Gerar par RS256, ligar envs nos 3 apps e validar os 5 fluxos ponta-a-ponta localmente.
**Where**: `.env`/secrets dos apps (não commitar privada), `docs`/`SUMMARY` da feature
**Depends on**: T14, T15, T9, T16, T17
**Reuses**: `secret-loader` (api-auth); passos do design (openssl)
**Requirement**: AUTH-05 (chaves) + success criteria
**Tools**: MCP NONE · Skill `verify`
**Done when**:
- [ ] par `jwt-private.pem`/`jwt-public.pem` gerado; privada só em env/Secrets; pública em api-auth + gateway
- [ ] smoke: login local emite access+refresh; login Google idem; `/app/*` aceita o token; refresh rotaciona; reapresentar refresh antigo → 401; logout → refresh 401
- [ ] nenhum segredo/token em log
- [ ] Gate (build): `pnpm typecheck && pnpm test` (apps tocados) verdes
**Tests**: none (config/smoke) · **Gate**: build
**Commit**: `chore(auth): geração de chaves RS256 + wiring de ambiente`

---

## Parallel Execution Map
```
Phase 1: T1 [P]  T2 [P]
Phase 2: ├ T3 [P] ┐
         ├ T4 [P] │ (api-auth, dep T1)
         ├ T5 [P] │
         ├ T6 [P] │
         └ T7 [P] ┘
         T8 [P] (api-app, dep T2)
         T15 [P] (gateway, dep none)
Phase 3: ├ T10 [P] (T3,T6)
         ├ T11 [P] (T3,T5,T6)
         ├ T12 [P] (T3,T4)
         ├ T13 [P] (T4)
         └ T9  (api-app integration — sequencial, NÃO [P])
Phase 4: T14 (T10,T11,T12,T13,T7,T3)
Phase 5: T16 (T14,T15) → T17 (T16)
Phase 6: T18 (T14,T15,T9,T16,T17)
```
**Constraint aplicada**: T9 perde `[P]` porque api-app integration é **Parallel-Safe: No** (banco compartilhado, singleFork). Demais `[P]` são unit parallel-safe (api-auth/api-app-unit/gateway/web).

---

## Check 1 — Task Granularity
| Task | Escopo | Status |
|------|--------|--------|
| T1 | env+deps (1 arquivo config + manifest) | ✅ coeso |
| T2 | 1 migration | ✅ |
| T3 | 1 serviço | ✅ |
| T4 | 1 port + 1 adapter (coeso) | ✅ |
| T5 | 1 adapter (altera) | ✅ |
| T6 | 1 client (3 métodos coesos) | ✅ |
| T7 | 1 guard | ✅ |
| T8 | 1 serviço | ✅ |
| T9 | 2 endpoints internos (mesmo controller) | ✅ coeso |
| T10–T13 | 1 use case cada | ✅ |
| T14 | 1 controller + wiring (coeso) | ✅ |
| T15 | adaptação do gateway (auth+cors+cookie, área coesa) | ⚠️ aceitável (1 deliverable: gateway aceita token api-auth) |
| T16 | provider+cliente (cookie/CSRF coeso) | ✅ |
| T17 | 1 componente | ✅ |
| T18 | config/smoke | ✅ |

## Check 2 — Diagram ↔ Definition Cross-Check
| Task | Depends (body) | Diagram | Status |
|------|----------------|---------|--------|
| T1 | None | raiz | ✅ |
| T2 | None | raiz | ✅ |
| T3 | T1 | T1→T3 | ✅ |
| T4 | T1 | T1→T4 | ✅ |
| T5 | T1 | T1→T5 | ✅ |
| T6 | T1 | T1→T6 | ✅ |
| T7 | T1 | T1→T7 | ✅ |
| T8 | T2 | T2→T8 | ✅ |
| T15 | None | raiz | ✅ |
| T10 | T3,T6 | T3,T6→T10 | ✅ |
| T11 | T3,T5,T6 | →T11 | ✅ |
| T12 | T3,T4 | →T12 | ✅ |
| T13 | T4 | T4→T13 | ✅ |
| T9 | T8 | T8→T9 | ✅ |
| T14 | T10,T11,T12,T13,T7,T3 | →T14 | ✅ |
| T16 | T14,T15 | →T16 | ✅ |
| T17 | T16 | T16→T17 | ✅ |
| T18 | T14,T15,T9,T16,T17 | →T18 | ✅ |
Sem `[P]` interdependente dentro da mesma fase. ✅

## Check 3 — Test Co-location Validation
| Task | Camada criada/alterada | Matriz exige | Task diz | Status |
|------|------------------------|--------------|----------|--------|
| T1 | api-auth config | unit | unit | ✅ |
| T2 | prisma migration | (sem camada de teste) | none | ✅ |
| T3 | api-auth infrastructure | unit | unit | ✅ |
| T4 | api-auth infra+port | unit | unit | ✅ |
| T5 | api-auth infrastructure | unit | unit | ✅ |
| T6 | api-auth infrastructure | unit | unit | ✅ |
| T7 | api-auth presentation(guard) | unit | unit | ✅ |
| T8 | api-app (service) | unit | unit | ✅ |
| T9 | api-app presentation+integration | integration (highest) | integration | ✅ |
| T10–T13 | api-auth application | unit | unit | ✅ |
| T14 | api-auth presentation | unit | unit | ✅ |
| T15 | api-gateway plugins | unit | unit | ✅ |
| T16 | web providers/lib | unit | unit | ✅ |
| T17 | web component | unit | unit | ✅ |
| T18 | config (sem camada) | none | none | ✅ |
Nenhuma `Tests: none` mascarando deferral. ✅

---

## Requirement coverage
22/22 mapeados: AUTH-01(T6,T10) · 02(T10,T14) · 03(T5,T11) · 04(T6,T11) · 05(T1,T3,T18) · 06(T4,T14) · 07(T14) · 08(T4,T12) · 09(T4,T12) · 10(T7,T14) · 11(T4,T13) · 12(T15) · 13(T15) · 14(T2,T8) · 15(T9) · 16(T9) · 17(T6,T9) · 18(T1,T14) · 19(T16) · 20(T16) · 21(T17) · 22(T3,T14).
