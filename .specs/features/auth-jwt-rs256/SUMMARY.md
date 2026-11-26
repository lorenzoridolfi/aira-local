# Auth JWT RS256 — SUMMARY da execução

**Branch:** `feat/auth-jwt-rs256` (sem push — MR/decisão do usuário)
**Data:** 2026-06-13
**Escopo:** Complex — substituto da autenticação removida com o Keycloak. Emissão/validação
de tokens RS256 (access + refresh rotativo com reuse detection), login local + Google (ID token),
cookie HttpOnly + CSRF, gateway re-apontado para a api-auth.

## Resultado: 18/18 tasks concluídas ✅ (todas commitadas atomicamente)

| Fase | Tasks | Gate |
|------|-------|------|
| 1 Foundation | T1 env+deps (`6cd9d81`), T2 migration password_hash (`1287e2f`) | ✅ |
| 2 Building blocks | T3 JwtTokenService (`9ca396d`), T4 RefreshTokenStore (`0c004e1`)+refino (`c62a377`), T5 GoogleIdToken (`c2bf331`), T6 AppUserClient (`a0a24c3`), T7 CsrfGuard (`cf12189`), T8 PasswordService (`a1978df`), T15 gateway (`c003f91`) | ✅ |
| 3 Use cases + endpoints | T9 endpoints internos (`8a77daf`), T10 LoginLocal (`9a9e6bd`), T11 LoginGoogle (`587dbb0`), T12 Refresh (`01ffaaf`), T13 Logout (`6e1027b`) | ✅ |
| 4 Presentation | T14 AuthController+wiring+cookies+throttle (`cfe6e88`) | ✅ |
| 5 web | T16 AuthProvider+apiFetch (`a219957`), T17 LoginForm ID token (`d650428`) | ✅ |
| 6 Integração | T18 chaves RS256 + smoke cross-service (este doc) | ✅ |

## Gates finais (estado combinado)
- **api-auth**: `pnpm test` **58/58** · `pnpm typecheck` limpo · `nest build` ok · boot DI ok (mesmo com vars de ambiente ausentes — specs herméticos).
- **api-gateway**: `pnpm test` **72/72** · typecheck limpo.
- **api-app**: `pnpm test` **624/626** (as 2 falhas + 8 arquivos são baseline pré-existente: jest-sob-vitest em `vectors/*`/`update-document-status`, asserts SQS em `delete-document`/`complete-upload`) · integração nova `internal-users` **8/8**.
- **web**: `pnpm test` **232/234** (as 2 falhas são baseline: `use-internal-members`, `QualiResearchView`) · typecheck limpo.

## Smoke cross-component (T18) — 11/11 PASS
Material **real** (par RS256 gerado + Redis ao vivo em `localhost:6379`):
- Access token RS256 assinado com a privada → **validado com a pública** + claim shape do design (`sub`, `azp:'aira-auth'`, `realm_access.roles` → `x-app-roles`).
- Issuer inválido e token assinado por outra chave **rejeitados**.
- Refresh family no Redis real: `issue → rotate` (OK devolve `[OK,userId,email]`, TTL preservado) → **reuso do secret antigo detectado** (`REUSE` + chave apagada) → refresh seguinte na família morta `NOT_FOUND`.

## Decisões de arquitetura/segurança (ver `context.md`/`design.md`)
- **D1** Validação no **gateway** re-apontado para a api-auth (chave pública estática via env); api-app/personas inalterados — **SD-1**.
- **D2** Senha argon2id na **api-app/Postgres**; refresh + reuse detection no **Redis** da api-auth (por família).
- **D3** Google por **ID token** (`google-auth-library`).
- **D4** Refresh em cookie **HttpOnly/Secure/SameSite=Lax** + **CSRF double-submit**; access no corpo, em memória no front.
- **DR-1** (refino na execução) o registro da família guarda `email` para o refresh re-buscar o usuário (roles/tenant/status frescos) e re-emitir o access — `issue(userId,email)`, `rotate→{secret,userId,email}`.

## SPEC_DEVIATIONs sinalizadas
- **SD-1** api-app não valida o JWT diretamente (validação local fica no gateway). Aprovado.
- **SD-2** `POST /auth/google` é a rota canônica; `POST /auth/google/verify` mantido como **alias** (`@Post(['google','google/verify'])`). `GET /auth/google` e `GET /auth/callback` (redirect/popup) **removidos** — front usa ID token direto; `SsoCallbackView` removido.
- `JwtTokenService` registrado via `useFactory` (DI do Nest não resolve parâmetro tipado por interface).
- `ValidationError` (422) adicionado ao domínio do api-auth (projeto não usa class-validator).
- Botão Google no front trocado do custom (`useGoogleLogin`, só access/code) para `<GoogleLogin>` nativo (único caminho do `@react-oauth/google` que entrega ID token). UX próxima via `text=continue_with`.
- `forgot-password`/`reset-password` seguem **501** (fora deste escopo; fluxo de reset tem scaffolding próprio).

## Variáveis de ambiente a configurar (deploy)
**api-auth** (Secrets Manager em staging/prod; `.env` local — gitignored):
`JWT_PRIVATE_KEY` (PEM PKCS#8), `JWT_PUBLIC_KEY` (PEM SPKI), `JWT_ISSUER` (`http://localhost:3002` em dev), `JWT_AUDIENCE` (`aira-app`), `ACCESS_TOKEN_TTL` (900), `REFRESH_TOKEN_TTL` (604800), `COOKIE_SECURE` (true em prod), `COOKIE_DOMAIN` (vazio em dev; domínio-pai em prod p/ o CSRF cross-subdomínio), `AUTH_RATE_LIMIT_TTL` (60), `AUTH_RATE_LIMIT_MAX` (10). Já existentes: `GOOGLE_CLIENT_ID`, `REDIS_URL`, `API_APP_URL`, `INTERNAL_UPLOAD_TOKEN`.
**api-gateway**: `AUTH_JWT_PUBLIC_KEY` (= `JWT_PUBLIC_KEY`), `AUTH_ISSUER` (= `JWT_ISSUER`), `AUTH_AUDIENCE` (= `JWT_AUDIENCE`), `CORS_ORIGIN` **explícito** (não `*` — credentials). `KEYCLOAK_AZP_ALLOWLIST` já contém `aira-auth`.
**api-app**: nenhuma nova var (só a migration `password_hash`).

Par RS256 de dev gerado em `apps/api-auth/.keys/` (gitignored; privada `chmod 600`). Reproduzir:
```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt-private.pem
openssl pkey -in jwt-private.pem -pubout -out jwt-public.pem
```

## UAT manual pendente (precisa de browser + Google + DB)
Não automatizável neste ambiente (DB do api-app aponta p/ RDS dev — VPN; Google exige navegador). Checklist:
1. Subir api-auth (3002), api-app (3001), api-gateway (3000), web (5173) com as envs acima.
2. Aplicar `prisma migrate deploy` no banco alvo (a migration `password_hash`); semear um usuário com `passwordHash` (via PasswordService.hash) para login local.
3. **Login local** → 200, access no corpo, cookies `aira_rt` (HttpOnly) + `aira_csrf` setados.
4. **Login Google** → botão GIS → ID token → 200 + cookies.
5. `/app/*` com `Authorization: Bearer <access>` → 200 (gateway valida + injeta `x-app-roles`).
6. **Refresh** → rotaciona cookie; reapresentar o cookie antigo → 401 (família revogada).
7. **Logout** → cookies limpos; refresh posterior → 401.
8. Rate limit: estourar login/refresh → 429.

## Follow-ups / fora de escopo
- Limpeza de resíduos Keycloak (vars `KEYCLOAK_*` órfãs no gateway, CDK/k8s/secrets) — follow-up de `remover-keycloak`.
- Em prod, `COOKIE_DOMAIN` e `CORS_ORIGIN` devem ser explícitos para o CSRF double-submit funcionar cross-subdomínio.
- Evolução possível: JWKS endpoint na api-auth (hoje a pública é estática no gateway) para rotação de chave sem redeploy.
- `forgot/reset-password`, MFA, logout global, refresh durável em Postgres — não neste incremento.
