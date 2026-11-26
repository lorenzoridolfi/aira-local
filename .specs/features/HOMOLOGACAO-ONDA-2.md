# Roteiro de Homologação — Onda 2

**Features:** US-002 (Gerenciar Membros do Cliente) · US-004 (Gerenciar Membros MJV)  
**Branch:** `feat/admin`  
**Data:** 2026-05-28  
**Gate de aprovação:** Todos os cenários marcados como `[OBRIGATÓRIO]` devem passar.

---

## Pré-requisitos

### Ambiente
- [ ] Docker rodando com PostgreSQL (`aira-postgres`) e Keycloak (`aira-keycloak`)
- [ ] api-app rodando em `http://localhost:3001` (ou ajustar `API_BASE` abaixo)
- [ ] Frontend (`apps/web`) rodando em `http://localhost:5173`
- [ ] Migration `extend_user_invite_status_add_mjv_assignments` aplicada:
  ```bash
  pnpm --filter api-app prisma migrate deploy
  ```

### Dados de suporte
Criar pelo menos:
- **1 cliente** via `POST /api/app/admin/customers` (ou usar um existente)
- **1 plano** existente para associar ao cliente se necessário

### Headers obrigatórios (todos os requests de admin)
```
x-app-role: mjv-admin   (ou customer-admin conforme o cenário)
x-tenant-id: <tenant-id-do-caller>   (opcional — depende da configuração do gateway)
```

---

## Variáveis de ambiente para os exemplos

```bash
API="http://localhost:3001"
CUSTOMER_ID="<uuid-do-cliente>"      # substituir por um ID real
MJV_USER_ID="<uuid-de-um-user-mjv>"  # substituir por ID de um User com appRole=mjv-member ou mjv-admin
```

---

## US-002 — Gerenciar Membros do Cliente

### HOM-GMC-01 — Listar membros de um cliente `[OBRIGATÓRIO]`

**Pré-condição:** Cliente `CUSTOMER_ID` existe.

```bash
curl -s -X GET "$API/api/app/admin/customers/$CUSTOMER_ID/members" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200`
- Array JSON (vazio `[]` se sem membros, ou com objetos se já houver)
- Cada objeto tem: `id`, `tenantId`, `email`, `name`, `appRole`, `status`, `keycloakId`, `createdAt`

---

### HOM-GMC-02 — Convidar membros (batch) `[OBRIGATÓRIO]`

**Cenário A — Convite válido único:**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{
    "members": [
      { "name": "João Silva", "email": "joao.silva@homolog.com", "role": "customer-member" }
    ]
  }' | jq
```

**Esperado:**
- HTTP `201`
- `[{ "email": "joao.silva@homolog.com", "status": "created", "memberId": "<uuid>" }]`

**Verificação adicional:** Chamar `GET .../members` e confirmar que o novo membro aparece com `status: "pending"`.

---

**Cenário B — Batch parcial (1 válido + 1 duplicado):**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{
    "members": [
      { "name": "Maria Lima", "email": "maria.lima@homolog.com" },
      { "name": "João Silva", "email": "joao.silva@homolog.com" }
    ]
  }' | jq
```

**Esperado:**
- HTTP `201`
- Array com 2 itens: primeiro `status: "created"`, segundo `status: "duplicate"`
- Sistema **não** lança erro — processa parcialmente

---

**Cenário C — E-mail inválido:**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{
    "members": [
      { "name": "Teste", "email": "nao-e-email" }
    ]
  }' | jq
```

**Esperado:**
- HTTP `201`
- `[{ "email": "nao-e-email", "status": "error", "error": "E-mail inválido" }]`

---

**Cenário D — Body inválido (members vazio):**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "members": [] }' | jq
```

**Esperado:**
- HTTP `422` com `code: "VALIDATION_ERROR"`

---

**Cenário E — Cliente inexistente:**
```bash
curl -s -X POST "$API/api/app/admin/customers/00000000-0000-0000-0000-000000000000/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "members": [{ "name": "X", "email": "x@y.com" }] }' | jq
```

**Esperado:**
- HTTP `404`

---

### HOM-GMC-03 — Editar role de membro `[OBRIGATÓRIO]`

**Pré-condição:** Obter `MEMBER_ID` da listagem anterior.

```bash
MEMBER_ID="<uuid-do-membro-criado>"
```

**Cenário A — mjv-admin muda para customer-admin:**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID/role" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "role": "customer-admin" }' | jq
```

**Esperado:**
- HTTP `200`
- `appRole: "customer-admin"` no objeto retornado

---

**Cenário B — customer-admin tenta atribuir role proibida (RN-GMC-010):**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID/role" \
  -H "Content-Type: application/json" \
  -H "x-app-role: customer-admin" \
  -d '{ "role": "customer-admin" }' | jq
```

**Esperado:**
- HTTP `403` com `code: "MEMBER_ROLE_FORBIDDEN"`

---

**Cenário C — customer-admin atribui mjv-member (permitido):**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID/role" \
  -H "Content-Type: application/json" \
  -H "x-app-role: customer-admin" \
  -d '{ "role": "mjv-member" }' | jq
```

**Esperado:**
- HTTP `200`
- `appRole: "mjv-member"`

---

**Cenário D — Membro inexistente:**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/00000000-0000-0000-0000-000000000000/role" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "role": "customer-member" }' | jq
```

**Esperado:**
- HTTP `404` com `code: "MEMBER_NOT_FOUND"`

---

### HOM-GMC-04 — Remover membro por soft-delete `[OBRIGATÓRIO]`

**Cenário A — Remoção bem-sucedida:**
```bash
curl -s -X DELETE "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID" \
  -H "x-app-role: mjv-admin" -w "\nHTTP %{http_code}\n"
```

**Esperado:**
- HTTP `204` (sem corpo)
- `GET .../members` não retorna mais o membro removido

---

**Cenário B — Idempotência (remover novamente):**
```bash
curl -s -X DELETE "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID" \
  -H "x-app-role: mjv-admin" -w "\nHTTP %{http_code}\n"
```

**Esperado:**
- HTTP `204` — não lança erro

---

**Cenário C — Membro inexistente:**
```bash
curl -s -X DELETE "$API/api/app/admin/customers/$CUSTOMER_ID/members/00000000-0000-0000-0000-000000000000" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `404` com `code: "MEMBER_NOT_FOUND"`

---

### HOM-GMC-05 — Desabilitar e reabilitar membro `[OBRIGATÓRIO]`

> **Decisão 2026-05-29:** desabilitar/reabilitar são **exclusivos do `mjv-admin`**
> (`@Roles('mjv-admin')` nos endpoints `disable`/`enable`).

**Pré-condição:** Criar um novo membro (o anterior foi removido). Guardar novo `MEMBER_ID2`.

```bash
# Criar novo membro
MEMBER_ID2=$(curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/members/invite" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "members": [{ "name": "Ana Costa", "email": "ana.costa@homolog.com" }] }' \
  | jq -r '.[0].memberId')
echo "MEMBER_ID2: $MEMBER_ID2"
```

**Cenário A — Desabilitar com mjv-admin:**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID2/disable" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200`
- `status: "disabled"` no objeto retornado

---

**Cenário B — Idempotência (desabilitar novamente):**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID2/disable" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200` sem erro — mesmo objeto retornado

---

**Cenário C — Reabilitar com mjv-admin:**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID2/enable" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200`
- `status: "active"` e `disabledAt: null` no objeto retornado

---

**Cenário D — Acesso negado (disable/enable só mjv-admin):**
```bash
curl -s -X PATCH "$API/api/app/admin/customers/$CUSTOMER_ID/members/$MEMBER_ID2/disable" \
  -H "x-app-role: customer-admin" | jq
```

**Esperado:**
- HTTP `403` — guard bloqueia (disable/enable são exclusivos do `mjv-admin`)

---

### HOM-GMC-06 — Controle de acesso geral `[OBRIGATÓRIO]`

**Cenário — Sem header x-app-role:**
```bash
curl -s -X GET "$API/api/app/admin/customers/$CUSTOMER_ID/members" | jq
```

**Esperado:**
- HTTP `403` com mensagem `"Acesso negado: perfil insuficiente"`

---

## US-004 — Gerenciar Membros MJV Associados ao Cliente

### HOM-GMMC-01 — Listar membros MJV globais `[OBRIGATÓRIO]`

```bash
curl -s -X GET "$API/api/app/admin/mjv-members" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200`
- Array de Users com `appRole: "mjv-admin"` ou `appRole: "mjv-member"`

**Verificar também com mjv-member:**
```bash
curl -s -X GET "$API/api/app/admin/mjv-members" \
  -H "x-app-role: mjv-member" | jq
```

**Esperado:** HTTP `200` — mjv-member pode listar

**Verificar bloqueio com customer-admin:**
```bash
curl -s -X GET "$API/api/app/admin/mjv-members" \
  -H "x-app-role: customer-admin" | jq
```

**Esperado:** HTTP `403`

---

### HOM-GMMC-02 — Listar membros MJV por cliente `[OBRIGATÓRIO]`

```bash
curl -s -X GET "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- HTTP `200`
- Array vazio `[]` se nenhum MJV associado ainda

**Cliente inexistente:**
```bash
curl -s -X GET "$API/api/app/admin/customers/00000000-0000-0000-0000-000000000000/mjv-members" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:** HTTP `404` com `code: "CUSTOMER_NOT_FOUND"`

---

### HOM-GMMC-03 — Adicionar membro MJV ao cliente `[OBRIGATÓRIO]`

**Pré-condição:** `MJV_USER_ID` deve ser o ID de um User com `appRole = "mjv-member"` ou `"mjv-admin"`.  
Para obter um ID válido, use a listagem do HOM-GMMC-01:
```bash
MJV_USER_ID=$(curl -s "$API/api/app/admin/mjv-members" -H "x-app-role: mjv-admin" | jq -r '.[0].id')
echo "MJV_USER_ID: $MJV_USER_ID"
```

**Cenário A — Adição bem-sucedida:**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d "{ \"mjvUserId\": \"$MJV_USER_ID\" }" | jq
```

**Esperado:**
- HTTP `201`
- Objeto com `id`, `mjvUserId`, `customerId`, `assignedAt`

---

**Cenário B — Idempotência (adicionar o mesmo membro novamente):**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d "{ \"mjvUserId\": \"$MJV_USER_ID\" }" | jq
```

**Esperado:**
- HTTP `201` — sem erro, retorna o assignment existente

---

**Cenário C — Verificar assignment criado:**
```bash
curl -s -X GET "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "x-app-role: mjv-admin" | jq
```

**Esperado:**
- Array com 1 item: `{ id, mjvUserId, customerId, assignedAt, mjvUser: { id, email, name, appRole } }`

---

**Cenário D — MJV User inexistente:**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "mjvUserId": "00000000-0000-0000-0000-000000000000" }' | jq
```

**Esperado:** HTTP `404` com `code: "MJV_MEMBER_NOT_FOUND"`

---

**Cenário E — User não-UUID (validação DTO):**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "Content-Type: application/json" \
  -H "x-app-role: mjv-admin" \
  -d '{ "mjvUserId": "nao-e-uuid" }' | jq
```

**Esperado:** HTTP `422` com `code: "VALIDATION_ERROR"`

---

**Cenário F — Acesso bloqueado (customer-admin não pode usar este endpoint):**
```bash
curl -s -X POST "$API/api/app/admin/customers/$CUSTOMER_ID/mjv-members" \
  -H "Content-Type: application/json" \
  -H "x-app-role: customer-admin" \
  -d "{ \"mjvUserId\": \"$MJV_USER_ID\" }" | jq
```

**Esperado:** HTTP `403`

---

## Homologação de Frontend

### Setup
1. Abrir `http://localhost:5173` no browser
2. Fazer login com usuário que tenha role `mjv-admin` no Keycloak
3. Navegar para `/settings?tenantId=<CUSTOMER_ID>` (ajustar URL conforme routing)

### HOM-FE-01 — Lista de membros carregada da API `[OBRIGATÓRIO]`

- [ ] A lista de membros exibe os membros criados via API (não dados mock)
- [ ] Um membro convidado (status `pending`) aparece na lista
- [ ] Membro com status `disabled` é exibido como inativo
- [ ] Membro removido (status `removed`) **não** aparece na lista

### HOM-FE-02 — Convite via BulkInviteMembersModal `[OBRIGATÓRIO]`

- [ ] Clicar em "Convidar" abre o `BulkInviteMembersModal`
- [ ] Adicionar email `novo.teste@homolog.com` + nome `Novo Teste`
- [ ] Clicar em "Convidar X"
- [ ] Toast de sucesso aparece
- [ ] Lista atualiza automaticamente com o novo membro

### HOM-FE-03 — Equipe MJV no OperationsPanel `[OBRIGATÓRIO]`

- [ ] Seção "Equipe MJV nesse cliente" exibe os assignments criados via API (não dados mock)
- [ ] Se nenhum assignment existe, a seção não é renderizada (não aparece no accordion)
- [ ] Após criar um assignment via API, recarregar a página — membro MJV aparece na seção

### HOM-FE-04 — Controle de role no frontend `[OPCIONAL]`

> Nota: validação de role no frontend é visual apenas; o backend é a fonte de verdade.

- [ ] Com role `customer-admin`, o botão "Convidar" está habilitado
- [ ] Ações de edição de role mostram apenas as roles permitidas para o perfil

---

## Checklist de Aprovação

| ID | Cenário | Resultado | Observação |
|---|---|---|---|
| HOM-GMC-01 | Listar membros — 200 | | |
| HOM-GMC-02A | Convidar membro válido — 201 created | | |
| HOM-GMC-02B | Batch parcial — duplicate sem erro | | |
| HOM-GMC-02C | E-mail inválido — status error | | |
| HOM-GMC-02D | Body vazio — 422 | | |
| HOM-GMC-02E | Cliente inexistente — 404 | | |
| HOM-GMC-03A | mjv-admin muda role — 200 | | |
| HOM-GMC-03B | customer-admin role proibida — 403 | | |
| HOM-GMC-03C | customer-admin role mjv-member — 200 | | |
| HOM-GMC-03D | Membro inexistente — 404 | | |
| HOM-GMC-04A | Soft-delete — 204 | | |
| HOM-GMC-04B | Idempotência remoção — 204 | | |
| HOM-GMC-04C | Delete membro inexistente — 404 | | |
| HOM-GMC-05A | Desabilitar com mjv-admin — 200 | | |
| HOM-GMC-05B | Idempotência disable — 200 | | |
| HOM-GMC-05C | Reabilitar com mjv-admin — 200 (active, disabledAt null) | | |
| HOM-GMC-05D | disable/enable com customer-admin — 403 | | |
| HOM-GMC-06 | Sem header role — 403 | | |
| HOM-GMMC-01 | Listar MJV global — 200 | | |
| HOM-GMMC-02 | Listar MJV por cliente — 200 | | |
| HOM-GMMC-03A | Adicionar assignment — 201 | | |
| HOM-GMMC-03B | Idempotência add — 201 sem erro | | |
| HOM-GMMC-03C | Verificar assignment na listagem | | |
| HOM-GMMC-03D | MJV user inexistente — 404 | | |
| HOM-GMMC-03E | UUID inválido — 422 | | |
| HOM-GMMC-03F | customer-admin bloqueado — 403 | | |
| HOM-FE-01 | Lista carregada da API | | |
| HOM-FE-02 | Convite via modal dispara API | | |
| HOM-FE-03 | Equipe MJV carregada da API | | |

---

## Pontos de Atenção

### Comportamentos esperados mas que exigem refinamento futuro

| Ponto | Impacto |
|---|---|
| Membro com `status: "pending"` não tem conta Keycloak — não consegue logar | Fluxo de ativação é responsabilidade do api-auth (Onda futura) |
| `customer-admin` só pode atribuir role `mjv-member` (RN-GMC-010) | Pode parecer contraintuitivo — confirmar com produto se é o comportamento esperado |
| `GET .../members` não exclui membros `removed` — endpoint filtra no repositório (`status != 'removed'`) | Verificar se a UI exibe ou não membros desabilitados (status `disabled`) conforme design |

### Fora de escopo desta onda (não homologar)
- Remover membro MJV de um cliente
- Fluxo de aceitação de convite por e-mail
