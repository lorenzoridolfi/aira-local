# Auth JWT RS256 — Contexto e Decisões (fase Discuss)

> Capturado em 2026-06-13. Origem: prompt de especificação fornecido pelo usuário
> (engenheiro de segurança/auth). A fase Discuss foi disparada porque a arquitetura
> que sobrou pós-`remover-keycloak` conflita em pontos-chave com o modelo descrito
> no prompt. As 4 decisões abaixo foram confirmadas pelo usuário.

## Estado atual relevante (evidência da exploração)

- **api-auth** (NestJS 10.4.4 / Express, porta 3002): rotas `/auth/*` e
  `/internal/roles/*` são **stubs 501** (`presentation/auth/auth.controller.ts`,
  `presentation/internal/internal-roles.controller.ts`). Nenhuma lib de JWT/cookie
  instalada. Já existem, prontos para reuso: `GoogleAuthClient` (hoje valida
  *access token* via userinfo), `RedisTokenClient` (ioredis, password-reset, TTL),
  `SesMailerClient` (nodemailer), `AppProvisionClient` (HTTP → api-app
  `POST /internal/users/provision`). Config via Zod (`config/env.ts`) +
  AWS Secrets Manager. Testes em **vitest**.
- **api-app** (NestJS, porta 3001): model `User`
  (`prisma/schema.prisma:49-71`) tem `id, tenantId, keycloakId?, email, name,
  appRole, status, lastAccessAt, featureFlags` — **NÃO tem campo de senha**.
  Não há `JwtAuthGuard`: a autorização usa **`GatewayContextGuard`** (global) que
  confia nos headers `x-tenant-id`/`x-app-roles`/`x-user-name` injetados pelo
  gateway, + `RolesGuard` (OR-match). Endpoint interno existente:
  `POST /internal/users/provision` (`@Public` + `x-internal-token`). Testes em
  **vitest**; migrations Prisma em `prisma/migrations/`.
- **api-gateway** (Fastify 5): valida JWT **RS256** via `@fastify/jwt` + `get-jwks`
  (`plugins/auth.ts`), issuer = realm Keycloak, `azp`/`aud` contra
  `KEYCLOAK_AZP_ALLOWLIST` (default `aira-auth,nest-app`). Em `tenant-context.ts`
  **deleta headers forjados** e re-injeta `x-app-roles` (união
  `realm_access.roles` ∪ `resource_access[client].roles`), `x-tenant-id`,
  `x-user-name` a partir do token. Proxy: `/auth/*` (público) → api-auth,
  `/app/*` (autenticado) → api-app. **Sem manejo de cookies hoje**; CORS
  `origin:'*'`.
- **web** (Vite/React): `AuthProvider` guarda **access token em memória** e
  **refresh em `localStorage.aira_refresh_token`**; Google via
  `@react-oauth/google` em **implicit flow (access token)** → `POST /auth/google/verify`.
  Token anexado como `Authorization: Bearer` (`lib/api.ts`).

## Decisões confirmadas

### D1 — Validação do JWT: **Gateway valida, re-apontado para a api-auth**
O api-gateway continua sendo o ponto único de validação do access token (RS256),
mas o issuer/chave passam a ser os da **api-auth** (substitui o JWKS do Keycloak).
O gateway segue injetando `x-app-roles`/`x-tenant-id`/`x-user-name`; **api-app e
api-personas não mudam** (continuam confiando nos headers via `GatewayContextGuard`).
- **Por quê:** diff cirúrgico e zero quebra de contrato downstream. O pedido do
  prompt ("api-app valida localmente") foi escrito sem conhecer o gateway; o gateway
  *é* a camada que valida localmente com a chave pública, sem chamar a api-auth a
  cada request. **SPEC_DEVIATION** em relação ao texto literal do prompt — registrada.
- **Consequência:** o access token precisa ter claims compatíveis com o que o
  gateway já lê → roles em `realm_access.roles`, `azp='aira-auth'`
  (já na allowlist), `tenant_id`, `sub`, `email`, `name`, `iss`/`aud` próprios.
- **Mecanismo da chave pública no gateway:** a api-auth expõe um endpoint
  **JWKS** (`GET /.well-known/jwks.json`) e o gateway resolve via `get-jwks`
  (mecanismo já instalado) — habilita rotação de chave sem redeploy. Alternativa
  mais simples (chave pública estática via env) fica documentada como fallback.

### D2 — Stores: **senha na api-app (Postgres) + refresh no Redis (api-auth)**
- **Senha:** nova coluna `password_hash` (argon2id) no model `User` da api-app
  (a api-app "detém as credenciais", conforme o prompt). Novos endpoints internos
  na api-app (protegidos por `x-internal-token`):
  - `POST /internal/users/verify-credentials` `{ email, password }` →
    `{ valid, user }` (a api-app faz o `verify` do hash; a senha em texto **nunca**
    sai da api-app além desta chamada interna server-to-server).
  - `GET /internal/users/by-email?email=` → dados do usuário p/ resolução no login
    Google (sem hash).
- **Refresh + reuse detection:** no **Redis** que a api-auth já possui. Modelo por
  **família**: `refresh:{familyId}` guarda o hash do token corrente + metadados
  (`userId`, `rotatedFrom`, `exp`). Token apresentado que não bate com o corrente
  da família ⇒ **reuso** ⇒ revoga a família inteira.
- **Por quê:** simplicidade e reuso de infra existente; alinhado a "api-app detém
  credenciais". Trade-off aceito: refresh em Redis é volátil — perda do Redis
  desloga todos (degrada para re-login, não para insegurança).

### D3 — Google: **migrar para verificação de ID token (`google-auth-library`)**
Front passa a enviar o **ID token** (credential do Google Identity Services); a
api-auth verifica assinatura/`aud=GOOGLE_CLIENT_ID`/`iss`/`exp` localmente via
`google-auth-library` (sem round-trip ao userinfo). Substitui o
`verifyAccessToken` atual.
- **Por quê:** mais seguro e alinhado ao prompt. Custo: ajustar o `LoginForm` do
  front (implicit → ID token) — incluído no escopo P2 (integração front).

### D4 — Refresh no cliente: **cookie HttpOnly + Secure + SameSite=Lax + CSRF**
Refresh entregue em cookie `HttpOnly; Secure; SameSite=Lax; Path=/auth`. O access
token volta no **corpo** (front guarda em memória). O gateway passa a fazer
**passthrough de `Cookie` e `Set-Cookie`** para `/auth/*`. CORS com `credentials`
e `origin` explícito (não `*`). CSRF por **double-submit token** em
`POST /auth/refresh` e `POST /auth/logout`.
- **SameSite=Lax (não Strict):** o cookie só é usado em `/auth/*` (mesmo site do
  app); Lax mitiga CSRF em navegação top-level e evita quebrar fluxos de retorno
  do Google sem o atrito de Strict. Double-submit cobre o gap residual.
- **Por quê:** atende o requisito de segurança do prompt (XSS não alcança cookie
  HttpOnly). Custo: toca gateway (cookies) e front (remover localStorage).

## Suposições assumidas (a confirmar na execução)

- **A1** — A maioria dos usuários MJV entra por Google (sem senha). Login local
  (email/senha) atende principalmente `customer-admin`/`customer-member` com senha
  definida (ex.: pós password-reset, que já existe). `password_hash` é **nullable**;
  usuário sem senha ⇒ login local retorna 401 genérico (sem revelar ausência de senha).
- **A2** — O contrato `ProvisionUserInput`/`ProvisionedUser` da api-auth ainda cita
  `keycloakId` (resíduo). Será renomeado/migrado para `userId`/`sub` sem quebrar o
  endpoint `POST /internal/users/provision` da api-app (campo `keycloakId` do model
  vira opcional/legado; novo `sub` Google preenche-o ou um campo equivalente).
- **A3** — `tenant_id` continua derivado pelo domínio do email no provision da
  api-app (comportamento atual). O claim `tenant_id` do access token vem do usuário
  resolvido.
- **A4** — `GOOGLE_CLIENT_ID` já existe na api-auth e no front (`VITE_GOOGLE_CLIENT_ID`).
- **A5** — Par de chaves RS256 será provisionado via Secrets Manager (api-auth já
  carrega secrets no bootstrap); em dev, via env/arquivo. Não commitar chave privada.
- **A6** — `KEYCLOAK_AZP_ALLOWLIST` do gateway já contém `aira-auth`, então o `azp`
  do novo token é aceito; só issuer/JWKS precisam mudar.

## SPEC_DEVIATIONs registradas
- **SD-1 (D1):** api-app **não** valida o JWT diretamente (o prompt pede que ela
  valide localmente). A validação local com chave pública acontece no gateway. Aprovado.
