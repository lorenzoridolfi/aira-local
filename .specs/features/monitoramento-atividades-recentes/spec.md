# Endpoint paginado de Atividades recentes (monitoramento) — Specification

> Épico: Relatórios e Auditoria de Uso (relacionado a US-006 `consumo-auditoria-funcional`) · Perfil: `mjv-admin` · Escopo: **Medium** (1 endpoint novo, dados majoritariamente mockados no backend)

## Problem Statement

Na tab `usage` (tela de monitoramento — `UsoGlobalView`), o feed **"Atividades recentes"** lista eventos de auditoria global (ações sensíveis em todos os clientes). Hoje esse feed é alimentado por dados **mockados no frontend** (`MOCK_GLOBAL_AUDIT` via `useGlobalAuditEvents`), sem nenhum endpoint de backend. Precisamos de um endpoint real e paginado (10 em 10) que o frontend possa consumir no lugar do mock. Como o Prisma ainda **não possui** model de auditoria, o endpoint serve dados mockados no backend por enquanto, mantendo o contrato estável para troca futura por dados reais.

## Goals

- [ ] `mjv-admin` lista as atividades recentes (eventos de auditoria global) via um endpoint HTTP novo no `api-app`
- [ ] A listagem é **paginada de 10 em 10** (page/pageSize), retornando metadados de paginação
- [ ] O contrato de resposta espelha o shape `GlobalAuditEvent` já consumido pelo frontend, permitindo trocar `MOCK_GLOBAL_AUDIT` pela API sem refatorar a UI
- [ ] Onde não há dado no Prisma (caso atual: não existe model de auditoria), os itens são retornados **mockados no backend**, isolados num único ponto fácil de substituir

## Out of Scope

| Feature | Motivo |
|---|---|
| Criar model/tabela de auditoria no Prisma + persistência de eventos | O pedido é explicitamente "retornar mockado por enquanto"; a persistência real é trabalho posterior |
| Endpoints paginados dos outros 2 feeds (Pagamento / Erros de sistema) | Esta spec cobre apenas o feed "Atividades recentes" (decisão do usuário) |
| Filtros (por cliente, ação, período) e ordenação configurável | Não citado; ordenação default por `created_at` desc apenas |
| Escopo por tenant para `customer-admin`/`mjv-member` | O feed da tela de monitoramento é global e exclusivo de `mjv-admin` (`useGlobalAuditEvents`) |
| ~~Conversão do frontend para paginação "carregar mais" no drawer~~ | **Feito** (2026-06-03, ver MAR-09) — drawer pagina 10-em-10 via `useGlobalAuditEventsPaginated`, igual ao feed Pagamento (FPV-09). |

---

## Análise dos dados apresentados por atividade

Cada "atividade recente" hoje exibida na UI (`AuditFeed` preview + `FullListDrawer > AuditList` detalhe) carrega os campos do tipo `GlobalAuditEvent` (`apps/web/src/mocks/global-audit-mock-data.ts`):

| Campo | Tipo | Exibido na UI | Observação |
|---|---|---|---|
| `id` | string | detalhe (`event_id`) | identificador do evento |
| `actor` | string | título da linha | ex.: "Bruno Lima", "desconhecido" |
| `action` | enum `AuditAction` | subtítulo (via `actionLabel`) | 8 valores: `tenant_created`, `tenant_suspended`, `tenant_reactivated`, `plan_changed`, `impersonate_enter`, `impersonate_exit`, `quota_changed`, `login_failed` |
| `tenant_id` | string? | detalhe | opcional |
| `tenant_name` | string? | subtítulo / detalhe | ex.: "Itaú" |
| `metadata` | `Record<string,unknown>`? | detalhe (JSON) | ex.: `{ from:'starter', to:'pro' }`, `{ attempts:5 }` |
| `created_at` | string (ISO) | meta (data/hora) | ordenação por este campo, desc |

**Mock atual:** 15 itens (`MOCK_GLOBAL_AUDIT`). O label legível de `action` é derivado no frontend (`ACTION_LABELS`/`actionLabel`) — o backend devolve o `action` cru; o frontend mantém o mapeamento de label.

---

## User Stories

### MAR-US-01 — `mjv-admin` lista atividades recentes paginadas ⭐ MVP (P1)

**História:** Como `mjv-admin`, quero listar as atividades recentes de forma paginada (10 em 10) para auditar ações sensíveis em todos os clientes sem carregar a lista inteira de uma vez.

**Why P1:** É o núcleo do pedido — sem o endpoint paginado não há entrega.

**Acceptance Criteria:**

1. WHEN `mjv-admin` faz `GET /admin/audit-events?page=1&pageSize=10` THEN o sistema SHALL retornar no máximo 10 itens da primeira página, ordenados por `created_at` desc, com metadados de paginação (`page`, `pageSize`, `total`, `totalPages`).
2. WHEN o parâmetro `page` é omitido THEN o sistema SHALL assumir `page=1`.
3. WHEN o parâmetro `pageSize` é omitido THEN o sistema SHALL assumir `pageSize=10`.
4. WHEN cada item é retornado THEN ele SHALL conter os campos `id`, `actor`, `action`, `tenant_id?`, `tenant_name?`, `metadata?`, `created_at` (shape compatível com `GlobalAuditEvent`).
5. WHEN um usuário sem a role `mjv-admin` chama o endpoint THEN o sistema SHALL responder 403 (via `RolesGuard`).

**Independent Test:** Chamar `GET /admin/audit-events?page=2&pageSize=10` e verificar que retorna os itens 11–15 (com o mock de 15) e `totalPages=2`.

---

### MAR-US-02 — Frontend consome o endpoint no lugar do mock (P2)

**História:** Como frontend da tela de monitoramento, quero que o feed "Atividades recentes" (preview + drawer) consuma o endpoint real, mantendo o comportamento visual atual.

**Why P2:** Entrega a substituição efetiva do mock na UI; depende de MAR-US-01. Pode ser feita em PR separado sem bloquear o backend.

**Acceptance Criteria:**

1. WHEN a tela de monitoramento carrega o feed "Atividades recentes" THEN o `useGlobalAuditEvents` (ou hook equivalente) SHALL buscar os dados do endpoint em vez de `MOCK_GLOBAL_AUDIT`.
2. WHEN o usuário abre o drawer "ver tudo" THEN a lista SHALL paginar de 10 em 10 a partir do endpoint.
3. WHEN o endpoint falha ou está carregando THEN a UI SHALL manter os estados `loading`/`error` já suportados pelo shape `{ data, loading, error }`.
4. WHEN (e somente quando) o usuário tem a role `mjv-admin` **E** a página de monitoramento (`tab=usage` → `UsoGlobalView`) está aberta THEN o frontend SHALL disparar a chamada ao endpoint de auditoria. WHEN qualquer uma das condições não é satisfeita (role ≠ `mjv-admin` **ou** página de monitoramento fechada/outra aba) THEN o frontend SHALL NOT disparar a chamada.

**Independent Test:** Com o backend no ar, abrir a tab `usage` como `mjv-admin` e confirmar que o feed exibe dados vindos da rede (não do mock estático). Verificar (DevTools → Network) que **nenhuma** chamada a `/app/admin/audit-events` ocorre em outras abas ou com perfil não-`mjv-admin`.

> **Status (já satisfeito por construção — verificado no código):** `UsoGlobalView` só é renderizada no ramo `nav.isMjvAdmin` **e** quando `activeTab === 'usage'` (`SettingsView.tsx:311-314`); não-`mjv-admin` com `tab=usage` é redirecionado para `overview` (`use-settings-navigation.ts:74`). Como `AuditFeed`/`FullListDrawer` (que chamam `useGlobalAuditEvents`) só **montam** dentro de `UsoGlobalView`, e o hook só dispara o `apiFetch` no `useEffect` de montagem (com `accessToken` presente), o carregamento já é lazy e gated pelas duas condições. Nenhuma mudança de código necessária — este requisito documenta a garantia.

---

## Edge Cases

- WHEN `page` excede o número de páginas (ex.: `page=99`) THEN o sistema SHALL retornar `items: []` com os metadados corretos (sem erro).
- WHEN `page` ou `pageSize` são inválidos (≤0, não numéricos) THEN o sistema SHALL responder 422 `VALIDATION_ERROR` (convenção Zod do projeto) **ou** aplicar default — decidir no design; preferência: validar e rejeitar valores claramente inválidos, aceitar ausência com default.
- WHEN `pageSize` é maior que um teto razoável (ex.: >100) THEN o sistema SHALL limitar/rejeitar para evitar payloads gigantes.
- WHEN não há nenhum evento (lista mockada vazia / futura tabela vazia) THEN o sistema SHALL retornar `items: []`, `total: 0`, `totalPages: 0`.

---

## Decisões de contrato (propostas — confirmar no design)

- **Rota:** `GET /admin/audit-events` (segue a convenção `@Controller('admin/...')` + `@UseGuards(RolesGuard)` + `@Roles('mjv-admin')`).
- **Query params:** `page` (default 1), `pageSize` (default 10, teto 100).
- **Resposta:**
  ```jsonc
  {
    "items": [ /* GlobalAuditEvent[] */ ],
    "page": 1,
    "pageSize": 10,
    "total": 15,
    "totalPages": 2
  }
  ```
- **Origem dos dados:** como o `schema.prisma` **não tem** model de auditoria (models existentes: Tenant, User, Workspace, WorkspaceMember, Upload, Document, Plan, MjvCustomerAssignment, EmailScenario, EmailMessage), o use case lê de uma **fonte mockada no backend** (constante isolada, marcada `// @mock — substituir por Prisma quando o model existir`), paginando em memória. Contrato idêntico ao de uma futura implementação Prisma.

---

## Requirement Traceability

| ID | Requisito | Story | Phase | Status |
|---|---|---|---|---|
| MAR-01 | Endpoint `GET /admin/audit-events` paginado (10/página) com metadados | MAR-US-01 | Execute | Verified ✅ |
| MAR-02 | Defaults de paginação (page=1, pageSize=10) e ordenação por `created_at` desc | MAR-US-01 | Execute | Verified ✅ |
| MAR-03 | Item no shape `GlobalAuditEvent` (id, actor, action, tenant_id?, tenant_name?, metadata?, created_at) | MAR-US-01 | Execute | Verified ✅ |
| MAR-04 | Acesso restrito a `mjv-admin` (403 caso contrário) | MAR-US-01 | Execute | Verified ✅ |
| MAR-05 | Dados servidos mockados no backend (sem model Prisma), isolados num ponto único | MAR-US-01 | Execute | Verified ✅ |
| MAR-06 | Tratamento de page fora de faixa, params inválidos e lista vazia | Edge Cases | Execute | Verified ✅ |
| MAR-07 | Frontend consome o endpoint no lugar de `MOCK_GLOBAL_AUDIT` | MAR-US-02 | Execute | Verified ✅ (P2) |
| MAR-08 | Frontend só dispara a chamada de auditoria quando role = `mjv-admin` **E** a página de monitoramento está aberta (carregamento lazy/gated) | MAR-US-02 | Execute | Verified ✅ (P2 — satisfeito por construção via mount-gating) |
| MAR-09 | Modal "ver todos" (`FullListDrawer > AuditList`) pagina 10-em-10: busca página 1 ao abrir + "Carregar mais" acumulativo, contador "X de Y" (espelha FPV-09) | MAR-US-02 | Execute | Verified ✅ |

**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 9 total, todos cobertos no design (`design.md`); tasks implícitas (escopo Medium)

> **Resolução de edge case (design):** params inválidos (≤0, não-numérico, `pageSize`>100) → **422 `VALIDATION_ERROR`**; ausência de params → **defaults** (page=1, pageSize=10). Ver `design.md` › Error Handling.

---

## Success Criteria

- [ ] `GET /admin/audit-events?page=1&pageSize=10` retorna 10 itens + metadados corretos para `mjv-admin`
- [ ] `page=2` retorna o restante (itens 11–15) e `totalPages=2` com o mock atual
- [ ] Não-`mjv-admin` recebe 403
- [ ] O mock do backend está isolado num único arquivo/constante marcado para substituição por Prisma
- [ ] (P2) A tab `usage` exibe o feed "Atividades recentes" alimentado pela rede, sem regressão visual
