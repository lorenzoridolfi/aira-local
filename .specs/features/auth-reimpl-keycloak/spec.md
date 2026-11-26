# Reimplementação da Autenticação — KC Token via Reset-Password + ROPC

> **Feature:** `auth-reimpl-keycloak`
> **Branch:** `feat/auth-reimpl-keycloak`
> **Status:** Draft
> **Sizing:** Large (multi-component, >10 tasks)
> **Data:** 2026-06-13

---

## Problem Statement

Toda a integração Keycloak foi removida do `api-auth` (branch `chore/remover-keycloak`). As rotas
`/auth/*` retornam 501 — login está inoperante. Precisamos reimplementar a autenticação usando uma
abordagem **comprovada e segura** com o Keycloak 26.6.3 na AWS, que utiliza **Token Exchange V2
Standard** (sem suporte a `subject_issuer`, `requested_subject` ou id_tokens como `subject_token`).

A solução validada é: verificar o `idToken` do Google no próprio `api-auth`, gerenciar o usuário via
Admin API do KC, gerar senha one-time via `PUT /users/{id}/reset-password`, e obter tokens KC via
ROPC (`grant_type=password`). Testado com sucesso em 2026-06-13.

---

## Context & Technical Decisions

### D1: Por que não Token Exchange direto?

O Keycloak 26.6.3 (AWS) com `token-exchange-standard-v2` **não suporta**:
- `subject_issuer` (trocar token externo por KC token) — retorna `"Parameter 'subject_issuer' is not supported for standard token exchange"`
- `subject_token` como `id_token` — retorna `"Parameter 'subject_token' supports access tokens only"`
- `requested_subject` (impersonation) — retorna `"Parameter 'requested_subject' is not supported for standard token exchange"`

O feature flag `TOKEN_EXCHANGE_EXTERNAL_INTERNAL_V2` (experimental) está **DISABLED** no servidor e
requer restart com flag — fora do controle da equipe.

### D2: Abordagem escolhida — Reset-Password + ROPC (validada)

```
Frontend → POST /auth/google/verify { idToken }
api-auth → Google: verifica idToken com google-auth-library (tokeninfo)
api-auth → KC Admin API: busca user por email (GET /users?email=X)
  └─ Se não existe: cria user (POST /users) + atribui role
api-auth → KC Admin API: PUT /users/{id}/reset-password { value: crypto.randomUUID() }
api-auth → KC Token: POST /token { grant_type=password, username=email, password=<one-time> }
api-auth → Front: { access_token, refresh_token }
```

**Segurança da abordagem:**
- A senha one-time é um UUID v4 gerado com `crypto.randomUUID()` — entropia 122 bits
- A senha é usada imediatamente (< 1 segundo entre set e uso) — janela de ataque ~0
- A senha nunca é armazenada, retornada, ou logada
- A cada login uma nova senha é gerada — não há senha persistente no usuário KC
- O usuário Google SSO nunca conhece nem precisa de uma senha KC

### D3: Token Exchange V2 Standard habilitado (atributo no client)

Executado e confirmado em 2026-06-13:
```
PUT /admin/realms/{realm}/clients/{client-uuid}
Body: { "attributes": { "standard.token.exchange.enabled": "true" } }
→ HTTP 200 OK
```

### D4: ROPC habilitado no client (`directAccessGrantsEnabled: true`)

Confirmado via análise do client — ROPC funcional.

### D5: Login email/senha (customers) mantém ROPC direto

Customers já possuem senha no KC. O fluxo permanece idêntico ao anterior:
`POST /auth/login { email, password }` → ROPC direto, sem reset-password.

---

## Keycloak AWS — Estado Atual Confirmado

| Configuração | Valor | Status |
|---|---|---|
| Server version | 26.6.3 | - |
| Realm | `MJV-Aira-dev` | - |
| Client ID | `mjv-aira-plataform-dev` | - |
| Client UUID | `d6ec39ca-761c-40e4-9da7-37457c1fe89a` | - |
| `serviceAccountsEnabled` | `true` | OK |
| `directAccessGrantsEnabled` (ROPC) | `true` | OK |
| `standardFlowEnabled` | `true` | OK |
| `standard.token.exchange.enabled` | `true` | OK (habilitado em 2026-06-13) |
| SA role: `manage-users` | atribuída | OK |
| SA role: `view-users` | atribuída | OK |
| SA role: `view-realm` | atribuída | OK (verificado em 2026-06-13) |
| SA role: `impersonation` | atribuída | OK |
| Protocol mapper: `app_role` | presente | OK (verificado em 2026-06-13) |
| IdP Google (`GoogleAuth`) | configurado | OK |
| Access token lifespan | 300s (5 min) | OK |
| Refresh token lifespan | 1800s (30 min) | OK |

---

## Goals

- [REQ-01] Implementar `POST /auth/google/verify` — recebe `idToken` do Google, retorna tokens KC
- [REQ-02] Implementar `POST /auth/login` — ROPC direto para email/senha (customers)
- [REQ-03] Implementar `POST /auth/refresh` — renova tokens via KC
- [REQ-04] Implementar `POST /auth/logout` — revoga tokens no KC
- [REQ-05] Provisionar usuário Google (criar + atribuir role `mjv-member`)
- [REQ-06] Manter contrato HTTP das rotas (paths iguais, DTOs documentados)
- [REQ-07] Env vars do KC adicionadas ao config (`env.ts`) com validação Zod
- [REQ-08] Service account token (client_credentials) com cache e auto-refresh
- [REQ-09] Testes unitários cobrindo os fluxos happy path + erros
- [REQ-10] Compatibilidade com `api-gateway` JWT validation (issuer, azp, RS256)

---

## Out of Scope

| Item | Motivo |
|---|---|
| `GET /auth/google` (popup redirect flow) | Substituído por `POST /auth/google/verify` (idToken direto) |
| `GET /auth/callback` (authorization code) | Idem — não há mais redirect flow |
| `POST /auth/forgot-password` | Feature separada (ver `.specs/features/password-reset`) |
| `POST /auth/reset-password` | Feature separada |
| `POST /internal/roles/*` | Escopo separado, depende de decisão de produto |
| Migração de `google-auth-library` (npm) | O `GoogleAuthClient` existente já funciona |
| Alteração no `api-gateway` | Gateway já valida JWT via JWKS — inalterado |
| Token Exchange V2 direto (external→internal) | Requer feature flag experimental no KC server |

---

## User Stories

### US-01: Google SSO via idToken [P1 — MVP]

**Como** usuário MJV com conta Google corporativa,
**Quero** fazer login clicando "Continuar com Google" no frontend,
**Para** obter acesso à plataforma sem precisar de senha.

**Fluxo técnico:**
1. Frontend obtém `idToken` via Google Sign-In (popup)
2. Frontend envia `POST /auth/google/verify { idToken }`
3. `api-auth` valida `idToken` com Google (tokeninfo endpoint)
4. `api-auth` busca/cria usuário no KC via Admin API
5. `api-auth` gera senha UUID one-time, seta via `PUT /users/{id}/reset-password`
6. `api-auth` faz ROPC com email + senha one-time → obtém `access_token` + `refresh_token`
7. `api-auth` retorna tokens ao frontend

**Acceptance criteria:**
- Token retornado é validável pelo `api-gateway` (JWKS, issuer, azp)
- Usuário criado no KC tem role `mjv-member`
- Se `email_verified=false` no Google → rejeita com 401
- Se domínio restrito (hostedDomain) → aceita apenas domínios permitidos

---

### US-02: Login email/senha [P1 — MVP]

**Como** usuário customer com credenciais de email/senha,
**Quero** fazer login com meu email e senha,
**Para** acessar o painel de cliente.

**Fluxo técnico:**
1. Frontend envia `POST /auth/login { email, password }`
2. `api-auth` faz ROPC direto no KC → `grant_type=password&username=email&password=senha`
3. Retorna tokens

**Acceptance criteria:**
- Credenciais inválidas → 401 com mensagem genérica (sem revelar se email existe)
- Tokens contêm roles atribuídas ao usuário

---

### US-03: Refresh token [P1 — MVP]

**Como** frontend,
**Quero** renovar o access_token usando o refresh_token armazenado,
**Para** manter sessão sem re-login.

**Fluxo:**
1. Frontend envia `POST /auth/refresh { refresh_token }`
2. `api-auth` faz `grant_type=refresh_token` no KC
3. Retorna novo par `{ access_token, refresh_token }`

---

### US-04: Logout [P2]

**Como** usuário logado,
**Quero** encerrar minha sessão,
**Para** garantir que meu token não seja mais utilizável.

**Fluxo:**
1. Frontend envia `POST /auth/logout { refresh_token }`
2. `api-auth` revoga o token via KC logout endpoint

---

## API Contracts

### POST /auth/google/verify

```
Request:
  Body: { "idToken": "eyJhbGci..." }

Response 200:
  {
    "access_token": "eyJhbGci...",
    "refresh_token": "eyJhbGci...",
    "expires_in": 300,
    "token_type": "Bearer"
  }

Response 401: { "code": "INVALID_GOOGLE_TOKEN", "message": "..." }
Response 502: { "code": "SSO_EXCHANGE_ERROR", "message": "..." }
```

### POST /auth/login

```
Request:
  Body: { "email": "user@example.com", "password": "..." }

Response 200:
  {
    "access_token": "eyJhbGci...",
    "refresh_token": "eyJhbGci...",
    "expires_in": 300,
    "token_type": "Bearer"
  }

Response 401: { "code": "INVALID_CREDENTIALS", "message": "..." }
```

### POST /auth/refresh

```
Request:
  Body: { "refresh_token": "eyJhbGci..." }

Response 200:
  {
    "access_token": "eyJhbGci...",
    "refresh_token": "eyJhbGci...",
    "expires_in": 300,
    "token_type": "Bearer"
  }

Response 401: { "code": "TOKEN_REFRESH_ERROR", "message": "..." }
```

### POST /auth/logout

```
Request:
  Body: { "refresh_token": "eyJhbGci..." }

Response 204: (no body)
Response 502: { "code": "LOGOUT_ERROR", "message": "..." }
```

---

## Environment Variables (novas para api-auth)

```bash
# Keycloak connection (api-auth → KC Admin API + Token endpoint)
KEYCLOAK_BASE_URL=https://key-cloak-dev.mjvmobile.com.br
KEYCLOAK_REALM=MJV-Aira-dev
KEYCLOAK_CLIENT_ID=mjv-aira-plataform-dev
KEYCLOAK_CLIENT_SECRET=kFfpEXDKp1C8UXKg7nYvU3CBuWszVqjq
KEYCLOAK_DEFAULT_ROLE=mjv-member
```

---

## Testing Strategy

### Testes Unitários (vitest)

| Módulo | O que testa |
|---|---|
| `KeycloakAdminClient` | Mock de fetch — verifica chamadas corretas para Admin API |
| `KeycloakTokenClient` | Mock de fetch — verifica ROPC, refresh, logout |
| `GoogleVerifyUseCase` | Mock de GoogleAuthPort + KC clients — orquestra o fluxo completo |
| `LoginUseCase` | Mock de KC token client — verifica ROPC direto |
| `RefreshUseCase` | Mock de KC token client — verifica refresh |
| `AuthController` | Teste de integração NestJS (supertest) — HTTP 200/401/502 |

### Testes Manuais — Verificação End-to-End

#### Pré-requisitos

| Variável | Valor (dev) |
|---|---|
| `KC_URL` | `https://key-cloak-dev.mjvmobile.com.br` |
| `REALM` | `MJV-Aira-dev` |
| `CLIENT_ID` | `mjv-aira-plataform-dev` |
| `CLIENT_SECRET` | (secret do client) |
| `ADMIN_USER` | admin |
| `ADMIN_PASS` | (senha admin) |

#### Teste 1: Reset-Password + ROPC (abordagem segura)

**Unix/macOS:**
```bash
# 1. Obter admin token
ADMIN_TOKEN=$(curl -s -X POST \
  "${KC_URL}/realms/master/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}" \
  | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

# 2. Buscar user por email
USER_ID=$(curl -s -X GET \
  "${KC_URL}/admin/realms/${REALM}/users?email=test-token-exchange@mjv.com.br&exact=true" \
  -H "Authorization: Bearer ${ADMIN_TOKEN}" \
  | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)

# 3. Reset password com UUID one-time
ONE_TIME_PASS="OneTime-$(cat /proc/sys/kernel/random/uuid | cut -c1-8)"
curl -s -o /dev/null -w "%{http_code}" -X PUT \
  "${KC_URL}/admin/realms/${REALM}/users/${USER_ID}/reset-password" \
  -H "Authorization: Bearer ${ADMIN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"type\":\"password\",\"value\":\"${ONE_TIME_PASS}\",\"temporary\":false}"
# Esperado: 204

# 4. ROPC com a senha one-time
curl -s -X POST \
  "${KC_URL}/realms/${REALM}/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&username=test-token-exchange@mjv.com.br&password=${ONE_TIME_PASS}"
# Esperado: 200 com access_token + refresh_token
```

**Windows (Git Bash):**
```bash
# 1. Obter admin token (sem jq — usa grep+cut)
ADMIN_TOKEN=$(curl -s -X POST "${KC_URL}/realms/master/protocol/openid-connect/token" -H "Content-Type: application/x-www-form-urlencoded" -d "grant_type=client_credentials&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}" | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)

# 2. Buscar user por email
USER_ID=$(curl -s -X GET "${KC_URL}/admin/realms/${REALM}/users?email=test-token-exchange@mjv.com.br&exact=true" -H "Authorization: Bearer ${ADMIN_TOKEN}" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)

# 3. Gerar senha one-time (sem /proc — usa $RANDOM)
ONE_TIME_PASS="OneTime-${RANDOM}${RANDOM}-$(date +%s)"

# 4. Reset password
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "${KC_URL}/admin/realms/${REALM}/users/${USER_ID}/reset-password" -H "Authorization: Bearer ${ADMIN_TOKEN}" -H "Content-Type: application/json" -d "{\"type\":\"password\",\"value\":\"${ONE_TIME_PASS}\",\"temporary\":false}")
echo "Reset password: ${HTTP_CODE}"
# Esperado: 204

# 5. ROPC
curl -s -X POST "${KC_URL}/realms/${REALM}/protocol/openid-connect/token" -H "Content-Type: application/x-www-form-urlencoded" -d "grant_type=password&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&username=test-token-exchange@mjv.com.br&password=${ONE_TIME_PASS}"
# Esperado: 200 com access_token + refresh_token
```

#### Teste 2: ROPC direto (login email/senha customer)

```bash
# Unix ou Windows Git Bash (idêntico — sem jq)
curl -s -X POST "${KC_URL}/realms/${REALM}/protocol/openid-connect/token" -H "Content-Type: application/x-www-form-urlencoded" -d "grant_type=password&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&username=user@example.com&password=SenhaDoUsuario123"
# Esperado: 200 com tokens ou 401 se credenciais erradas
```

#### Teste 3: Refresh Token

```bash
REFRESH_TOKEN="<refresh_token do teste 1 ou 2>"
curl -s -X POST "${KC_URL}/realms/${REALM}/protocol/openid-connect/token" -H "Content-Type: application/x-www-form-urlencoded" -d "grant_type=refresh_token&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&refresh_token=${REFRESH_TOKEN}"
# Esperado: 200 com novo access_token + refresh_token
```

#### Teste 4: Logout (revogação)

```bash
REFRESH_TOKEN="<refresh_token ativo>"
curl -s -o /dev/null -w "%{http_code}" -X POST "${KC_URL}/realms/${REALM}/protocol/openid-connect/logout" -H "Content-Type: application/x-www-form-urlencoded" -d "client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&refresh_token=${REFRESH_TOKEN}"
# Esperado: 204
```

---

## Architecture Components

### Novos módulos a criar em `apps/api-auth/src/`

```
infrastructure/
  keycloak/
    keycloak.module.ts          # NestJS module, exports clients
    keycloak-admin.client.ts    # Admin API: find/create user, set password, assign role
    keycloak-token.client.ts    # Token endpoint: ROPC, refresh, logout
    keycloak.types.ts           # Interfaces e DTOs KC

domain/
  ports/
    keycloak-admin.port.ts      # Interface do admin client
    keycloak-token.port.ts      # Interface do token client
  use-cases/
    google-verify.use-case.ts   # Orquestra: verify Google → find/create KC user → reset-pw → ROPC
    login.use-case.ts           # ROPC direto
    refresh.use-case.ts         # grant_type=refresh_token
    logout.use-case.ts          # Revogação

presentation/
  auth/
    auth.controller.ts          # Substituir stubs pelos handlers reais
    dto/                        # Request/Response DTOs com validação (zod ou class-validator)
```

### Scaffolding existente reutilizável

| Componente | Path | Uso |
|---|---|---|
| `GoogleAuthClient` | `infrastructure/google/google-auth.client.ts` | Verificação do token Google (adaptar para idToken) |
| `IGoogleAuthPort` | `domain/ports/google-auth.port.ts` | Interface (adicionar `verifyIdToken`) |
| Domain errors | `domain/errors/auth-errors.ts` | Errors já definidos para cada cenário |
| `DomainExceptionFilter` | `presentation/filters/domain-exception.filter.ts` | Mapeia DomainError → HTTP response |
| `env.ts` (Zod) | `config/env.ts` | Adicionar vars KC com validação |
| `AppProvisionClient` | `infrastructure/app/app-provision.client.ts` | Notificar api-app de novo usuário (opcional) |

---

## Security Considerations

| Aspecto | Mitigação |
|---|---|
| Senha one-time exposta em memória | Gerada com `crypto.randomUUID()`, usada em <1s, nunca persistida/logada |
| Admin token (SA) exposto | Cache em memória com TTL (< master token lifespan). Renovado automaticamente |
| idToken falso enviado ao endpoint | Verificação obrigatória via Google (tokeninfo ou `google-auth-library`) |
| Timing attack na busca de user | Resposta genérica "credenciais inválidas" em todos os cenários de falha |
| Brute-force no login | KC policies existentes (brute force detection no realm) |
| Secrets no código | Env vars carregadas via `secret-loader.ts` (AWS Secrets Manager em prod) |

---

## Dependencies

| Dependência | Tipo | Justificativa |
|---|---|---|
| `google-auth-library` | npm (nova) | Verificação de idToken Google com JWKS caching. Alternativa: usar tokeninfo endpoint (já implementado) |
| Keycloak Admin API | Rede (existente) | Gerenciamento de usuários |
| Keycloak Token endpoint | Rede (existente) | ROPC, refresh, logout |
| `api-gateway` | Inalterado | Validação JWT continua funcionando — tokens emitidos são do KC |

**Decisão sobre `google-auth-library`:** O `GoogleAuthClient` existente usa o endpoint `userinfo` com
access_token. Para idToken, temos duas opções:
1. **Google tokeninfo endpoint** (`https://oauth2.googleapis.com/tokeninfo?id_token=X`) — simples, sem dep
2. **`google-auth-library`** (`OAuth2Client.verifyIdToken()`) — mais robusto, cacheia JWKS

Recomendação: usar o tokeninfo endpoint (opção 1) no MVP para evitar nova dependência, migrar para
`google-auth-library` se necessário.

---

## Risks & Mitigations

| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| KC Admin token expira mid-request (60s TTL no master) | Média | Request falha | Retry automático: se 401, re-adquirir token e repetir |
| KC rate limit na Admin API | Baixa | Login lento | Cache de user lookup (opcional, não no MVP) |
| Google desativa tokeninfo endpoint | Muito Baixa | Login Google quebra | Migrar para `google-auth-library` (plano B documentado) |
| Latência extra (3 requests KC por login Google) | Média | ~500ms adicionais | Aceitável para SSO; login email/senha é 1 request |

---

## Compatibilidade com api-gateway

O `api-gateway` valida tokens com estas regras (ver `apps/api-gateway/src/plugins/auth.ts`):

| Validação | Valor esperado no token KC |
|---|---|
| Algoritmo | RS256 |
| Issuer (`iss`) | `https://key-cloak-dev.mjvmobile.com.br/realms/MJV-Aira-dev` |
| AZP (`azp`) | `mjv-aira-plataform-dev` (está no allowlist: `aira-auth,nest-app`) |
| JWKS endpoint | `{KEYCLOAK_PUBLIC_URL}/realms/{REALM}/protocol/openid-connect/certs` |

**Ação necessária:** Adicionar `mjv-aira-plataform-dev` ao `KEYCLOAK_AZP_ALLOWLIST` do gateway em
staging/prod. (Em dev, o allowlist default já inclui o necessário.)

---

## Validation Checklist (Definition of Done)

- [ ] `POST /auth/google/verify` funciona end-to-end (frontend → api-auth → KC → tokens válidos)
- [ ] `POST /auth/login` funciona com credenciais válidas e rejeita inválidas
- [ ] `POST /auth/refresh` renova tokens corretamente
- [ ] `POST /auth/logout` revoga refresh token
- [ ] Tokens retornados são aceitos pelo `api-gateway` (JWKS, issuer, azp)
- [ ] Usuário Google é criado no KC com role `mjv-member` no primeiro login
- [ ] Testes unitários passam (`pnpm --filter api-auth test`)
- [ ] Typecheck passa (`pnpm --filter api-auth typecheck`)
- [ ] Build passa (`pnpm --filter api-auth build`)
- [ ] Env vars documentadas no `.env.example`
