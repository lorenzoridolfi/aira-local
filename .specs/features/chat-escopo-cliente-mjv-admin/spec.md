# Chat do workspace no escopo do cliente selecionado (mjv-admin)

**Escopo:** Medium — design inline, tasks implícitas.

## Sintoma

Em `/workspaces/a4703b13-…`, depois de anexar `recomendacao_mensal.pdf`, o usuário manda uma
mensagem no chat e o front chama
`GET /api/app/workspaces/:wsId/chat/sessions/be4a22b9-…/messages` → **404 "Sessão não encontrada"**.

## Causa raiz (lida no código; não confirmada no banco — leitura do RDS foi bloqueada)

`ChatService` acha a sessão por `(id, tenantId, userId)`. O `tenantId` vem do `CustomerScopeGuard`:
para `mjv-admin`, o header `x-customer-id` troca o tenant pelo do cliente selecionado.

| Chamada | Carimba `x-customer-id`? | Tenant resolvido (mjv-admin) |
|---|---|---|
| `POST /chat/sessions` (`use-chat-sessions.ts`) | ✅ `customerHeaders` | cliente |
| `GET /chat/sessions` (lista) | ✅ | cliente |
| `GET /chat/sessions/:id/messages` (`WorkspaceView.tsx:171`, `WorkspaceChat.tsx:100`) | ❌ | **MJV** → 404 |
| WebSocket `chat:send` (`chat.gateway.ts`) | ❌ usa `tenant_id` do JWT | **MJV** → `SESSION_NOT_FOUND` |

Ou seja: a sessão é criada no tenant do cliente e lida/escrita no tenant da MJV. O WS tem o
mesmo defeito, e mesmo que achasse a sessão o RAG (`chatResponse.execute({ tenantId })`) buscaria
documentos no tenant da MJV — o PDF foi anexado no tenant do cliente, então a resposta não o veria.

Não afeta `customer-*` nem `mjv-member` (sem troca de cliente: POST e GET caem no mesmo tenant).

## Requisitos

- **CHAT-01** — `GET …/messages` sai com `customerHeaders` em `WorkspaceView` e `WorkspaceChat`.
- **CHAT-02** — O socket do chat envia o cliente selecionado no handshake
  (`query.customer`), e reconecta quando o cliente muda.
- **CHAT-03** — `WsJwtGuard` extrai as roles do JWT (`realm_access.roles`) e o gateway WS resolve o
  tenant efetivo com o MESMO `resolveTenantScope` do HTTP (só `mjv-admin` troca; os demais ignoram
  o `customer` → fail-closed, sem escalonamento).
- **CHAT-04** — `validateSessionOwnership`, persistência das mensagens, histórico e o RAG usam o
  tenant efetivo.
- **CHAT-05** — Testes: controller/hook web cobrem o header no GET; gateway cobre admin com
  customer (tenant do cliente), member com customer (ignora → tenant do token) e sem customer.

## Fora de escopo

- Troca de cliente para `mjv-member` (follow-up já registrado em `tenant-scope.ts`).
- Sessões já gravadas no tenant errado: não há — o POST sempre gravou no tenant do cliente.
