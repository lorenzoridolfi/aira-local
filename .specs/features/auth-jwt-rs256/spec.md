# Autenticação JWT RS256 (access + refresh rotativo) Specification

## Problem Statement

A remoção do Keycloak (feature `remover-keycloak`) deixou a plataforma **sem
emissão de tokens**: as rotas `/auth/*` da api-auth retornam 501 e o login está
inoperante. É preciso reimplementar a autenticação como serviço próprio — emitindo
e validando tokens JWT assinados em **RS256**, com **access token de curta duração**
e **refresh token rotativo** com detecção de reuso, cobrindo os dois fluxos de
login (credenciais locais e Google) sem quebrar os contratos downstream que
sobreviveram à remoção do Keycloak.

## Goals

- [ ] api-auth emite access (RS256, 15 min) + refresh (7 dias) para login local e Google.
- [ ] Refresh rotativo com detecção de reuso e revogação de família (logout revoga).
- [ ] api-gateway valida o token da api-auth (substitui JWKS Keycloak) e segue injetando `x-app-roles`/`x-tenant-id` — **zero mudança em api-app/api-personas**.
- [ ] Refresh em cookie HttpOnly/Secure/SameSite=Lax com proteção CSRF; access no corpo.
- [ ] Senha (argon2id) e validação de credenciais na api-app; nenhum contrato existente quebrado sem sinalização.

## Out of Scope

| Feature | Reason |
| --- | --- |
| api-app validar o JWT diretamente (novo `JwtAuthGuard`) | Decisão D1: validação fica no gateway; api-app mantém `GatewayContextGuard` (diff cirúrgico, sem quebra). Documentado como SD-1. |
| Migrar refresh para Postgres (durável) | Decisão D2: Redis atende; durabilidade total é trade-off aceito. Pode virar feature futura. |
| MFA / TOTP / WebAuthn | Não solicitado; fora do escopo deste incremento. |
| Fluxo de cadastro/sign-up self-service | Usuários são provisionados (convite/Google); sign-up não faz parte deste escopo. |
| `password-reset` (forgot/reset) | Já existe scaffolding próprio (Redis + mailer); esta spec só **consome** o hash resultante, não reescreve o fluxo de reset. |
| Logout global ("encerrar todas as sessões") | P3/futuro; este escopo revoga a família do refresh apresentado. |
| Limpeza de resíduos Keycloak na infra (CDK/k8s/secrets) | Já mapeado como follow-up operacional em `remover-keycloak/SUMMARY.md`. |

---

## User Stories

### P1: Login local com email/senha ⭐ MVP

**User Story**: Como usuário com senha definida, quero fazer login com email/senha
para receber um access token e iniciar sessão.

**Why P1**: Sem isso o login local segue inoperante (501).

**Acceptance Criteria**:
1. WHEN `POST /auth/login` recebe `{ email, password }` válidos THEN a api-auth SHALL consultar a api-app (`POST /internal/users/verify-credentials`), e em caso de senha correta SHALL responder `200` com `{ access_token, expires_in, user }` no corpo e `Set-Cookie` do refresh (HttpOnly/Secure/SameSite=Lax/Path=/auth).
2. WHEN a senha está incorreta, o usuário não existe, ou não possui `password_hash` THEN a api-auth SHALL responder `401` com mensagem **genérica** (sem distinguir os casos) e SHALL NOT emitir tokens.
3. WHEN o corpo é inválido (email malformado / campos ausentes) THEN a api-auth SHALL responder `422` (ValidationError) sem chamar a api-app.
4. WHEN o login é bem-sucedido THEN a senha em texto plano SHALL existir apenas em trânsito na chamada interna server-to-server e NUNCA SHALL ser logada.

**Independent Test**: `POST /auth/login` com credenciais semeadas retorna 200 + cookie de refresh; credenciais erradas retornam 401 genérico.

---

### P1: Login Google via ID token ⭐ MVP

**User Story**: Como usuário Google (ex.: MJV), quero entrar com minha conta Google
para receber tokens sem definir senha.

**Why P1**: É o principal fluxo de entrada (usuários MJV via SSO).

**Acceptance Criteria**:
1. WHEN `POST /auth/google` recebe `{ id_token }` THEN a api-auth SHALL verificar assinatura, `aud == GOOGLE_CLIENT_ID`, `iss` (`accounts.google.com`/`https://accounts.google.com`) e `exp` via `google-auth-library`, rejeitando com `401` se qualquer verificação falhar.
2. WHEN o ID token é válido e `email_verified == true` THEN a api-auth SHALL resolver o usuário na api-app (`GET /internal/users/by-email`); se não existir, SHALL provisioná-lo (`POST /internal/users/provision`) e então emitir tokens.
3. WHEN `email_verified == false` THEN a api-auth SHALL recusar com `401`.
4. WHEN o login Google é bem-sucedido THEN o comportamento de emissão (access no corpo + refresh em cookie) SHALL ser idêntico ao do login local.

**Independent Test**: `POST /auth/google` com ID token mockado válido (lib stubada) emite access+refresh; aud/iss/exp inválidos retornam 401.

---

### P1: Emissão de tokens RS256 (encode) ⭐ MVP

**User Story**: Como serviço de auth, quero emitir um access token JWT RS256 curto
e um refresh longo para sustentar a sessão.

**Why P1**: É o núcleo do recurso; ambos os logins dependem dele.

**Acceptance Criteria**:
1. WHEN a api-auth emite um access token THEN ele SHALL ser assinado em **RS256** com a chave privada e conter os claims: `iss` (JWT_ISSUER), `sub` (user id), `aud` (JWT_AUDIENCE), `azp` (`aira-auth`), `email`, `name`, `tenant_id`, `realm_access.roles` (lista de roles do usuário), `iat`, `exp` (+15 min).
2. WHEN a api-auth emite um refresh token THEN ele SHALL ter validade longa (+7 dias), pertencer a uma **família** identificada por `familyId`, e seu hash SHALL ser persistido no Redis (`refresh:{familyId}`) com `userId`, `rotatedFrom`, `exp`.
3. WHEN o access token é emitido THEN ele SHALL voltar no corpo da resposta (não em cookie); o refresh SHALL voltar **apenas** em cookie HttpOnly.
4. WHERE a chave: a chave **privada** existe só na api-auth (via env/Secrets Manager) e a **pública** é exposta pela api-auth para o gateway validar — SHALL NOT ser commitada.

**Independent Test**: decodificar o access token emitido e validar header `alg=RS256` + todos os claims; verificar entrada no Redis para o refresh.

---

### P1: Refresh rotativo com detecção de reuso ⭐ MVP

**User Story**: Como usuário, quero renovar meu access token sem refazer login, de
forma segura contra roubo de refresh token.

**Why P1**: Sessão inutilizável sem renovação; reuse detection é requisito de segurança central.

**Acceptance Criteria**:
1. WHEN `POST /auth/refresh` recebe o cookie de refresh **corrente** e o token CSRF válido THEN a api-auth SHALL emitir um novo access token, **rotacionar** o refresh (novo valor na mesma família, invalidando o anterior) e responder com novo `Set-Cookie`.
2. WHEN um refresh **já rotacionado** (não-corrente) de uma família é reapresentado THEN a api-auth SHALL detectar reuso, **revogar a família inteira** (apaga `refresh:{familyId}`) e responder `401`.
3. WHEN o cookie de refresh está ausente, expirado ou desconhecido THEN a api-auth SHALL responder `401` e SHALL NOT emitir tokens.
4. WHEN o token CSRF (double-submit) está ausente ou não confere THEN a api-auth SHALL responder `403` antes de qualquer rotação.

**Independent Test**: refresh válido rotaciona (cookie muda); reapresentar o refresh antigo retorna 401 e invalida a família (refresh seguinte também 401).

---

### P1: Logout revoga refresh ⭐ MVP

**User Story**: Como usuário, quero sair e invalidar minha sessão de refresh.

**Why P1**: Critério de aceitação explícito; necessário para encerrar sessão com segurança.

**Acceptance Criteria**:
1. WHEN `POST /auth/logout` recebe o cookie de refresh + CSRF válido THEN a api-auth SHALL revogar a família (Redis) e responder `Set-Cookie` que **limpa** o cookie (Max-Age=0).
2. WHEN não há cookie de refresh THEN o logout SHALL responder `200` (idempotente) limpando o cookie mesmo assim.
3. WHEN o refresh é revogado por logout THEN um `POST /auth/refresh` subsequente com aquele cookie SHALL retornar `401`.

**Independent Test**: logout → cookie limpo; refresh posterior retorna 401.

---

### P1: Gateway valida tokens da api-auth (re-aponta) ⭐ MVP

**User Story**: Como plataforma, quero que o gateway valide o token emitido pela
api-auth, sem mudar api-app/api-personas.

**Why P1**: Sem isso, rotas `/app/*` rejeitam todo token novo (issuer/JWKS Keycloak inexistente).

**Acceptance Criteria**:
1. WHEN o gateway recebe uma requisição autenticada com access token da api-auth THEN SHALL validar **RS256 + `exp` + `iss` (api-auth) + `aud`/`azp`** contra a chave pública da api-auth (via JWKS `GET /.well-known/jwks.json` da api-auth, ou chave estática por env como fallback).
2. WHEN o token é válido THEN o gateway SHALL derivar e injetar `x-app-roles` (de `realm_access.roles`), `x-tenant-id` (de `tenant_id`), `x-user-name` (de `name`), após deletar quaisquer headers forjados — **comportamento atual preservado**.
3. WHEN o token é inválido/ausente em rota protegida THEN o gateway SHALL responder `401`.
4. WHEN o gateway repassa `/auth/*` THEN SHALL fazer **passthrough** de `Cookie` (entrada) e `Set-Cookie` (saída).

**Independent Test**: requisição a `/app/...` com token da api-auth passa pelo guard e a api-app recebe `x-app-roles`; token forjado retorna 401.

---

### P2: Hash de senha (argon2id) na api-app + endpoints internos

**User Story**: Como api-app (dona das credenciais), quero armazenar e verificar
senhas com hashing forte.

**Why P2**: Pré-requisito do login local (P1) do ponto de vista de dados; agrupado como peça de backend dedicada.

**Acceptance Criteria**:
1. WHEN um usuário define/atualiza senha THEN a api-app SHALL armazenar `password_hash` com **argon2id** (parâmetros de custo adequados) na coluna nova do model `User`; SHALL NOT armazenar texto plano.
2. WHEN `POST /internal/users/verify-credentials` recebe `{ email, password }` com `x-internal-token` válido THEN a api-app SHALL responder `{ valid: boolean, user? }`, fazendo o `verify` do hash internamente.
3. WHEN `GET /internal/users/by-email` recebe email + `x-internal-token` THEN a api-app SHALL responder os dados do usuário **sem** o hash.
4. WHEN `x-internal-token` é inválido/ausente THEN a api-app SHALL responder `401`/`403` e SHALL NOT processar.
5. WHEN a migration é aplicada THEN o endpoint `POST /internal/users/provision` existente SHALL continuar funcionando (contrato preservado; `password_hash` nullable).

**Independent Test**: migration aplicada; `verify-credentials` retorna `valid:true` p/ senha correta e `valid:false` p/ errada; provision continua verde.

---

### P2: Rate limiting em login e refresh

**User Story**: Como plataforma, quero limitar tentativas de login/refresh para
mitigar brute-force e abuso.

**Why P2**: Requisito de segurança do prompt; não bloqueia o caminho feliz do MVP.

**Acceptance Criteria**:
1. WHEN um cliente excede o limite configurado em `POST /auth/login` ou `POST /auth/refresh` THEN o sistema SHALL responder `429` com `Retry-After`.
2. WHERE o rate limit SHALL ser por IP (e por email no login, quando disponível) com janela e teto configuráveis por env.

**Independent Test**: estourar o teto retorna 429.

---

### P2: Integração do frontend (cookie + ID token + CSRF)

**User Story**: Como usuário no navegador, quero que o login funcione end-to-end
com o novo modelo de cookie/ID token.

**Why P2**: Fecha o fluxo real; o backend P1 é testável isoladamente sem o front.

**Acceptance Criteria**:
1. WHEN o usuário faz login THEN o front SHALL guardar o access token **em memória** e SHALL NOT escrever refresh em `localStorage` (remoção do uso atual).
2. WHEN o front inicializa THEN SHALL tentar `POST /auth/refresh` (cookie + CSRF) para restaurar sessão; falha ⇒ rota de login.
3. WHEN o login Google ocorre THEN o front SHALL enviar o **ID token** (credential do Google Identity Services) para `POST /auth/google`.
4. WHEN o front chama `/auth/refresh` e `/auth/logout` THEN SHALL incluir o token CSRF (double-submit) e `credentials: 'include'`.

**Independent Test**: login no navegador, reload mantém sessão via refresh; `localStorage` não contém refresh token.

---

### P3: `GET /auth/me`

**User Story**: Como cliente, quero obter o usuário do token atual.

**Why P3**: Conveniência; o front já recebe `user` no login. Opcional no prompt.

**Acceptance Criteria**:
1. WHEN `GET /auth/me` recebe um access token válido THEN SHALL responder os dados do usuário (`sub`, `email`, `name`, `roles`, `tenant_id`).
2. WHEN o token é inválido/ausente THEN SHALL responder `401`.

---

## Edge Cases

- WHEN o login local é tentado para usuário **sem** `password_hash` THEN responder `401` genérico (não revelar que o usuário existe mas não tem senha) — RN de A1.
- WHEN o ID token do Google tem `aud` de outro client THEN rejeitar `401` (não confiar).
- WHEN o Redis está indisponível no `/auth/refresh` THEN responder `503`/`401` (degradação controlada), nunca emitir refresh sem persistência.
- WHEN dois `/auth/refresh` concorrentes usam o mesmo cookie (race) THEN a rotação SHALL ser atômica; o segundo vê o token já rotacionado e ou (a) recebe o novo se ainda for o corrente, ou (b) é tratado como reuso → 401. Definir na fase Design (lock/CAS no Redis).
- WHEN o cookie de refresh chega sem `Secure` em produção THEN o cookie não deve ser aceito pelo navegador (config Secure obrigatória fora de dev).
- WHEN o `provision` da api-app falha no login Google THEN responder `502` (não emitir tokens para usuário não persistido).
- WHEN um token expira no meio de uma navegação THEN o gateway retorna 401 e o front dispara refresh transparente (P2).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| AUTH-01 | P1: Login local | Design | Pending |
| AUTH-02 | P1: Login local (401 genérico/validação) | Design | Pending |
| AUTH-03 | P1: Login Google (verificação ID token) | Design | Pending |
| AUTH-04 | P1: Login Google (resolve/provisiona) | Design | Pending |
| AUTH-05 | P1: Emissão access RS256 (claims) | Design | Pending |
| AUTH-06 | P1: Emissão refresh + família no Redis | Design | Pending |
| AUTH-07 | P1: Access no corpo / refresh só em cookie | Design | Pending |
| AUTH-08 | P1: Refresh rotaciona | Design | Pending |
| AUTH-09 | P1: Detecção de reuso → revoga família | Design | Pending |
| AUTH-10 | P1: CSRF em refresh/logout | Design | Pending |
| AUTH-11 | P1: Logout revoga família + limpa cookie | Design | Pending |
| AUTH-12 | P1: Gateway valida token api-auth (issuer/JWKS) | Design | Pending |
| AUTH-13 | P1: Gateway injeta headers (preservado) + passthrough de cookie | Design | Pending |
| AUTH-14 | P2: argon2id + coluna password_hash (api-app) | Design | Pending |
| AUTH-15 | P2: `verify-credentials` interno (api-app) | Design | Pending |
| AUTH-16 | P2: `by-email` interno (api-app) | Design | Pending |
| AUTH-17 | P2: Contrato `provision` preservado | Design | Pending |
| AUTH-18 | P2: Rate limiting login/refresh | Design | Pending |
| AUTH-19 | P2: Front — access em memória, sem refresh no localStorage | Design | Pending |
| AUTH-20 | P2: Front — refresh on init | Design | Pending |
| AUTH-21 | P2: Front — Google ID token + CSRF + credentials | Design | Pending |
| AUTH-22 | P3: `GET /auth/me` | - | Pending |

**ID format:** `AUTH-NN`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 22 total, 0 mapeados a tasks (Tasks pendente) ⚠️

---

## Success Criteria

- [ ] Os dois fluxos de login (local e Google) emitem access + refresh corretamente.
- [ ] Refresh rotaciona e detecta reuso (família revogada ao reapresentar token antigo).
- [ ] Logout revoga o refresh (refresh subsequente → 401).
- [ ] O gateway valida o access token localmente via chave pública da api-auth, sem chamar a api-auth por request, e api-app/personas seguem inalterados.
- [ ] Nenhum contrato existente (`provision`, headers do gateway, rotas downstream) foi quebrado sem sinalização explícita (SD-1 documentada).
- [ ] Nenhum token, senha ou segredo aparece em logs; chaves/`client_id` apenas via env/Secrets Manager.

---

## Decisões de arquitetura/segurança (resumo — detalhe em `context.md`)

- **D1** Validação no **gateway** re-apontado para a api-auth (não na api-app) — SD-1.
- **D2** Senha (argon2id) na **api-app/Postgres**; refresh + reuse detection no **Redis** da api-auth.
- **D3** Google por **ID token** (`google-auth-library`).
- **D4** Refresh em **cookie HttpOnly/Secure/SameSite=Lax** + **CSRF double-submit**; access no corpo.

### Justificativa dos TTLs
- **Access 15 min:** janela curta de exposição se o access (em memória) vazar; como
  o gateway valida offline (sem revogação por request), o TTL curto é o mecanismo de
  invalidação efetiva — 15 min equilibra segurança e churn de refresh.
- **Refresh 7 dias:** sessão "lembrada" por uma semana sem re-login, com revogação
  imediata possível via Redis (logout/reuse). Rotação a cada uso limita a janela de
  um refresh roubado a um único uso antes da detecção.

### Variáveis de ambiente previstas (detalhar no Design)
- **api-auth:** `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY` (PEM), `JWT_ISSUER`, `JWT_AUDIENCE`,
  `ACCESS_TOKEN_TTL` (15m), `REFRESH_TOKEN_TTL` (7d), `COOKIE_SECURE`, `COOKIE_DOMAIN`,
  `CSRF_*`, rate-limit (`AUTH_RATE_*`). Já existentes: `GOOGLE_CLIENT_ID`, `REDIS_URL`,
  `API_APP_URL`, `INTERNAL_UPLOAD_TOKEN`.
- **api-gateway:** issuer/JWKS da api-auth (substitui `KEYCLOAK_*` de validação),
  `CORS_ORIGIN` explícito (não `*`) + credentials. `KEYCLOAK_AZP_ALLOWLIST` já contém
  `aira-auth`.
- **api-app:** nenhuma nova var de auth (apenas migration `password_hash`).
