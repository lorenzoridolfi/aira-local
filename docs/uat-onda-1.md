# Roteiro de Homologação — Onda 1

**Features:** US-007 (Gerenciar Plano de Assinatura) · US-001 (Gerenciar Conta do Cliente)  
**Data de referência:** 2026-05-28  
**Perfil testador:** `mjv-admin`

---

## Pré-requisitos

Antes de iniciar os testes, verifique:

```bash
# 1. Infraestrutura local (banco + Keycloak + Redis)
pnpm infra:up

# 2. Migrations pendentes (apenas uma vez)
pnpm --filter api-app prisma:migrate:dev --name add-plans-and-extend-tenant

# 3. Subir os serviços
pnpm dev
```

| Serviço | URL | Status esperado |
|---|---|---|
| api-app | http://localhost:3001 | `GET /health` → 200 |
| api-gateway | http://localhost:3000 | `GET /health` → 200 |
| Frontend | http://localhost:5173 | Tela de login |
| Keycloak | http://localhost:8080 | Console admin |

**Login necessário:** entre com uma conta `mjv-admin` no frontend antes de iniciar os testes de UI.

---

## Bloco 1 — US-007: Gerenciar Plano de Assinatura

### Cenário 1.1 — Criar plano com campos obrigatórios ✅

**Critério de aceite:** GPA-US-01 AC1

**Via API:**
```bash
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{
    "name": "Starter",
    "seats": 5,
    "tokens": 10000,
    "storageGb": 10
  }'
```

**Resultado esperado:** `201 Created`
```json
{ "id": "<uuid>" }
```

**Via UI:**
1. Acesse `/settings?tab=plans-services`
2. Clique em **Criar plano**
3. Preencha: Nome = "Starter", Assentos = 5, Tokens = 10.000, Armazenamento = 10 GB
4. Clique em **Salvar**

**Resultado esperado:** plano aparece na lista de planos.

---

### Cenário 1.2 — Criar plano com feature flags ✅

**Critério de aceite:** GPA-US-02 AC1

**Via API:**
```bash
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{
    "name": "Pro",
    "seats": 20,
    "tokens": 100000,
    "storageGb": 50,
    "featureFlags": ["personas-sinteticas", "pesquisas"]
  }'
```

**Resultado esperado:** `201 Created`, plano criado com as feature flags informadas.

---

### Cenário 1.3 — Criar plano trial ✅

**Critério de aceite:** GPA-US-03 AC1

**Via API:**
```bash
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{
    "name": "Trial 14 dias",
    "seats": 3,
    "tokens": 5000,
    "storageGb": 5,
    "trialDays": 14
  }'
```

**Resultado esperado:** `201 Created`. Ao listar planos, este deve ter `"isTrial": true`.

---

### Cenário 1.4 — Listar planos ✅

**Via API:**
```bash
curl http://localhost:3000/api/app/admin/plans \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>"
```

**Resultado esperado:** `200 OK`, array com os planos criados nos cenários anteriores.

```json
[
  { "id": "...", "name": "Starter", "seats": 5, "tokens": 10000, "storageGb": 10, "featureFlags": [], "trialDays": null, "isTrial": false },
  { "id": "...", "name": "Pro", "seats": 20, "tokens": 100000, "storageGb": 50, "featureFlags": ["personas-sinteticas", "pesquisas"], "trialDays": null, "isTrial": false },
  { "id": "...", "name": "Trial 14 dias", "seats": 3, "tokens": 5000, "storageGb": 5, "featureFlags": [], "trialDays": 14, "isTrial": true }
]
```

---

### Cenário 1.5 — Validação: campos obrigatórios ausentes ❌

**Critério de aceite:** GPA-US-01 AC2, AC3, AC4, AC5

```bash
# Sem nome
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "seats": 5, "tokens": 1000, "storageGb": 5 }'
```
**Esperado:** `422 Unprocessable Entity`

```bash
# seats = 0
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "name": "X", "seats": 0, "tokens": 1000, "storageGb": 5 }'
```
**Esperado:** `422 Unprocessable Entity`

---

### Cenário 1.6 — Proteção de rota: sem autenticação ❌

```bash
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Content-Type: application/json" \
  -d '{ "name": "X", "seats": 5, "tokens": 1000, "storageGb": 5 }'
```

**Esperado:** `401 Unauthorized` (api-gateway rejeita antes de chegar ao api-app)

```bash
# Com token de customer-admin
curl -X POST http://localhost:3000/api/app/admin/plans \
  -H "Authorization: Bearer <TOKEN_CUSTOMER_ADMIN>" \
  -H "Content-Type: application/json" \
  -d '{ "name": "X", "seats": 5, "tokens": 1000, "storageGb": 5 }'
```

**Esperado:** `403 Forbidden`

---

## Bloco 2 — US-001: Gerenciar Conta do Cliente

> **Pré-requisito:** ter ao menos um plano criado (Bloco 1). Guarde o `id` do plano "Starter" como `PLAN_ID`.

### Cenário 2.1 — Criar conta de cliente ✅

**Critério de aceite:** GCC-US-01 AC1

**Via API:**
```bash
curl -X POST http://localhost:3000/api/app/admin/customers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "name": "Acme Corp" }'
```

**Resultado esperado:** `201 Created`
```json
{ "id": "<uuid>", "slug": "acme-corp" }
```

Guarde o `id` retornado como `CUSTOMER_ID`.

**Via UI:**
1. Acesse `/settings`
2. Na sidebar, clique em **+ Novo cliente**
3. Preencha o nome: "Beta Ltda"
4. Confirme

**Resultado esperado:** "Beta Ltda" aparece na lista de clientes com status **trial**.

---

### Cenário 2.2 — Listar contas de clientes ✅

```bash
curl http://localhost:3000/api/app/admin/customers \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>"
```

**Resultado esperado:** `200 OK`, lista com os clientes criados, todos com `"status": "trial"` inicialmente.

---

### Cenário 2.3 — Slug gerado automaticamente ✅

```bash
# Nome com acentos e espaços
curl -X POST http://localhost:3000/api/app/admin/customers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "name": "Fábrica São João" }'
```

**Resultado esperado:** `201 Created` com `"slug": "fabrica-sao-joao"` (sem acentos, hifenizado).

---

### Cenário 2.4 — Slug duplicado gera sufixo ✅

```bash
# Criar "Acme Corp" novamente
curl -X POST http://localhost:3000/api/app/admin/customers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "name": "Acme Corp" }'
```

**Resultado esperado:** `201 Created` com `"slug": "acme-corp-2"` (sufixo incremental).

---

### Cenário 2.5 — Associar plano ao cliente ✅

**Critério de aceite:** GCC-US-02 AC1

```bash
curl -X POST http://localhost:3000/api/app/admin/customers/$CUSTOMER_ID/plan \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "planId": "<PLAN_ID>" }'
```

**Resultado esperado:** `200 OK`
```json
{ "id": "...", "status": "active", "planId": "<PLAN_ID>", ... }
```

**Verificação:** listar clientes — o cliente agora deve ter `"status": "active"` e `"planId"` preenchido.

---

### Cenário 2.6 — Associar plano inexistente ❌

**Critério de aceite:** GCC-US-02 AC2

```bash
curl -X POST http://localhost:3000/api/app/admin/customers/$CUSTOMER_ID/plan \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "planId": "00000000-0000-0000-0000-000000000000" }'
```

**Resultado esperado:** `404 Not Found`
```json
{ "code": "PLAN_NOT_FOUND" }
```

---

### Cenário 2.7 — Desabilitar cliente e membros ✅

**Critério de aceite:** GCC-US-03 AC1

```bash
curl -X PATCH http://localhost:3000/api/app/admin/customers/$CUSTOMER_ID/disable \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>"
```

**Resultado esperado:** `200 OK`
```json
{ "id": "...", "status": "disabled", "disabledAt": "<timestamp>", ... }
```

**Verificação adicional:** listar clientes — o cliente deve estar com `"status": "disabled"`.

**Via UI:**
1. Na sidebar, clique no cliente
2. Localize o botão **Desabilitar conta** (ou equivalente em `TenantStatusActions`)
3. Confirme a ação

**Resultado esperado:** o status do cliente muda para "desabilitado".

---

### Cenário 2.8 — Desabilitar cliente (idempotência) ✅

**Critério de aceite:** GCC-US-03 AC2

```bash
# Chamar disable novamente no mesmo cliente já desabilitado
curl -X PATCH http://localhost:3000/api/app/admin/customers/$CUSTOMER_ID/disable \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>"
```

**Resultado esperado:** `200 OK` — sem erro, retorna o estado atual (status já "disabled").

---

### Cenário 2.9 — Desabilitar cliente inexistente ❌

**Critério de aceite:** GCC-US-03 AC3

```bash
curl -X PATCH http://localhost:3000/api/app/admin/customers/00000000-0000-0000-0000-000000000000/disable \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>"
```

**Resultado esperado:** `404 Not Found`
```json
{ "code": "CUSTOMER_NOT_FOUND" }
```

---

### Cenário 2.10 — Validação: nome vazio ❌

**Critério de aceite:** GCC-US-01 AC2

```bash
curl -X POST http://localhost:3000/api/app/admin/customers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN_MJVADMIN>" \
  -d '{ "name": "" }'
```

**Resultado esperado:** `422 Unprocessable Entity`

---

### Cenário 2.11 — Proteção de rota ❌

```bash
# Sem token
curl http://localhost:3000/api/app/admin/customers
```
**Esperado:** `401 Unauthorized`

```bash
# Com token de customer-admin
curl http://localhost:3000/api/app/admin/customers \
  -H "Authorization: Bearer <TOKEN_CUSTOMER_ADMIN>"
```
**Esperado:** `403 Forbidden`

---

## Bloco 3 — Fluxo integrado end-to-end

Teste o fluxo completo na sequência:

1. **Criar plano "Enterprise"** com 50 assentos, 500.000 tokens, 100 GB, featureFlags `["personas-sinteticas", "pesquisas", "documentos"]`
2. **Criar cliente "TechCorp"** → anotar `id` e `slug`
3. **Associar o plano "Enterprise"** ao cliente "TechCorp" → verificar `status: "active"`
4. **Criar segundo cliente "StartupX"** com mesmo slug → verificar sufixo `-2`
5. **Desabilitar "TechCorp"** → verificar `status: "disabled"`
6. **Tentar desabilitar novamente "TechCorp"** → verificar idempotência (200, sem erro)
7. **Listar todos os clientes** → verificar TechCorp `disabled`, StartupX `trial`

---

## Checklist de Aprovação

### US-007 — Gerenciar Plano de Assinatura

| # | Cenário | Resultado | Aprovado? |
|---|---|---|---|
| 1.1 | Criar plano com campos obrigatórios → 201 | | ☐ |
| 1.2 | Criar plano com feature flags → 201, flags salvas | | ☐ |
| 1.3 | Criar plano trial com trialDays → isTrial: true | | ☐ |
| 1.4 | Listar planos → 200 com todos os planos criados | | ☐ |
| 1.5 | Campos ausentes/inválidos → 422 | | ☐ |
| 1.6 | Sem auth → 401; perfil errado → 403 | | ☐ |

### US-001 — Gerenciar Conta do Cliente

| # | Cenário | Resultado | Aprovado? |
|---|---|---|---|
| 2.1 | Criar conta → 201 com id e slug | | ☐ |
| 2.2 | Listar clientes → 200 com status trial | | ☐ |
| 2.3 | Slug gerado de nome com acentos | | ☐ |
| 2.4 | Slug duplicado gera sufixo -2 | | ☐ |
| 2.5 | Associar plano → status active, planId preenchido | | ☐ |
| 2.6 | Plano inexistente → 404 PLAN_NOT_FOUND | | ☐ |
| 2.7 | Desabilitar → status disabled, disabledAt preenchido | | ☐ |
| 2.8 | Desabilitar novamente → 200 idempotente | | ☐ |
| 2.9 | Cliente inexistente → 404 CUSTOMER_NOT_FOUND | | ☐ |
| 2.10 | Nome vazio → 422 | | ☐ |
| 2.11 | Sem auth → 401; perfil errado → 403 | | ☐ |

### Fluxo integrado

| # | Cenário | Resultado | Aprovado? |
|---|---|---|---|
| 3.1 | Fluxo completo (criar plano → criar cliente → associar → desabilitar) | | ☐ |

---

## Como obter o token de mjv-admin

```bash
# Via Keycloak ROPC (apenas para testes locais)
curl -X POST http://localhost:8080/realms/aira/protocol/openid-connect/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password" \
  -d "client_id=aira-web" \
  -d "username=<EMAIL_MJVADMIN>" \
  -d "password=<SENHA>" \
  | jq -r '.access_token'
```

Substitua `<TOKEN_MJVADMIN>` pelo valor retornado no campo `access_token`.
