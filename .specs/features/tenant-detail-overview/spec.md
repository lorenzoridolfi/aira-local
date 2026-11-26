# Tenant Detail Overview Specification

## Problem Statement

A página `/settings/tenant/<id>` carrega dados de múltiplas fontes mock dispersas no frontend (`MOCK_TENANTS_USAGE`, `MOCK_INVOICES`, `MOCK_MJV_TEAM`). Não existe um endpoint dedicado que entregue, em uma única requisição, os dados consolidados do cliente: KPIs de uso, status de pagamento, plano com feature flags e lista unificada de membros (clientes + equipe MJV). Isso impede substituição progressiva dos mocks e gera múltiplas requisições independentes ao carregar a página.

## Goals

- [x] Endpoint único `GET /admin/customers/:id/overview` que retorna KPIs, pagamento, plano e membros unificados
- [x] Frontend consuma o endpoint ao carregar a página do cliente, eliminando dependência de `MOCK_TENANTS_USAGE` e `MOCK_INVOICES` nos componentes de storage, tokens e snapshot
- [x] Lista de membros unificada (customer members + MJV assignments) em uma única requisição

## Out of Scope

| Feature | Razão |
|---------|-------|
| Persistir dados de billing/invoices | Modelo de fatura não existe no Prisma; dados de pagamento seguem mock determinístico |
| Endpoint de KPIs do dashboard global | Endpoint `/admin/dashboard` não muda |
| Operações de escrita de members via overview | CRUD de membros continua nos endpoints específicos (`/members/invite`, etc.) |
| Paginação do endpoint overview | Membros de um único tenant são bounded (máx. `seats_limit`) |
| Avatar URL real por tenant | Campo `avatar_url` é `Tenant` — segue o existente |
| Tabs de billing/faturas individuais | Fora do escopo desta feature |

---

## User Stories

### P1: Endpoint backend de overview do cliente ⭐ MVP

**User Story**: Como mjv-admin ou mjv-member, quero um endpoint que retorne todos os dados de overview de um cliente em uma única chamada, para eliminar múltiplas requisições paralelas e dados mock dispersos no frontend.

**Por que P1**: Base de toda a feature — frontend não pode consumir sem o backend.

**Acceptance Criteria**:

1. WHEN `GET /admin/customers/:id/overview` é chamado com um `customerId` válido THEN sistema SHALL retornar HTTP 200 com `CustomerOverviewDto`
2. WHEN o payload retornado THEN sistema SHALL incluir campo `kpis` com KPIs de uso do tenant (tokens, storage, membros, custo, margem, health score)
3. WHEN o payload retornado THEN sistema SHALL incluir campo `payment` com `status` e `nextRenewalAt`
4. WHEN o payload retornado THEN sistema SHALL incluir campo `plan` com `id`, `name`, `seats`, `tokens`, `storageGb`, `featureFlags` (objeto com 4 booleans: `personasSinteticas`, `pesquisaQuali`, `airaInsights`, `radarTrends`), `monthlyPrice`, `yearlyPrice`
5. WHEN `plan` é null (tenant sem plano atribuído) THEN sistema SHALL retornar `plan: null`
6. WHEN o payload retornado THEN sistema SHALL incluir campo `members` com lista unificada de customer members (`source: 'customer'`) e MJV assignments (`source: 'mjv'`)
7. WHEN `customerId` não existe THEN sistema SHALL retornar HTTP 404
8. WHEN chamado por `customer-admin` THEN sistema SHALL retornar 403 (endpoint restrito a `mjv-admin` e `mjv-member`)

**Independent Test**: Chamada direta ao endpoint com ID de tenant existente retorna payload com as 4 seções.

---

### P1: Hook frontend `useCustomerOverview` ⭐ MVP

**User Story**: Como desenvolvedor, quero um hook React que consuma o novo endpoint de overview, para que componentes da página do cliente possam ler dados reais sem acessar mocks diretamente.

**Por que P1**: Sem o hook, a migração dos componentes é impossível.

**Acceptance Criteria**:

1. WHEN `useCustomerOverview(tenantId)` é montado com `tenantId` válido THEN hook SHALL disparar `GET /app/admin/customers/:id/overview` com o access token
2. WHEN a requisição retorna THEN hook SHALL expor `{ overview, loading, error }` com o payload tipado como `CustomerOverviewData`
3. WHEN `tenantId` é `undefined` THEN hook SHALL não disparar fetch e retornar `{ overview: null, loading: false }`
4. WHEN a requisição falha THEN hook SHALL exibir toast de erro e setar `error`

**Independent Test**: Componente de test renderiza o hook com tenantId mockado e verifica que `overview` é populado com os dados retornados.

---

### P1: Componentes de storage e tokens usam dados reais ⭐ MVP

**User Story**: Como mjv-admin, quero que os painéis de armazenamento e tokens na página do cliente mostrem dados reais do backend, não dados mock hardcoded no frontend.

**Por que P1**: Objetivo central da feature.

**Acceptance Criteria**:

1. WHEN a página `/settings/tenant/:id` carrega THEN `TenantStoragePanel` SHALL exibir `storage_used_gb` e `storage_limit_gb` vindos do endpoint overview
2. WHEN a página `/settings/tenant/:id` carrega THEN `TenantTokensPanel` SHALL exibir `ai_tokens_consumed`, `ai_tokens_limit` e `ai_tokens_breakdown` vindos do endpoint overview
3. WHEN a página `/settings/tenant/:id` carrega THEN `TenantSnapshotHeader` SHALL exibir MRR, Custo IA, Margem e Health Score vindos do endpoint overview
4. WHEN `overview` ainda está carregando THEN painéis SHALL exibir estado de skeleton/loading
5. WHEN `overview` falha THEN painéis SHALL exibir `—` em todos os campos numéricos (fallback gracioso)

**Independent Test**: Com mock do endpoint retornando valores específicos, painéis exibem os valores corretos (sem ler MOCK_TENANTS_USAGE).

---

### P1: Lista de membros unificada ⭐ MVP

**User Story**: Como mjv-admin, quero ver membros do cliente (customer-*) e membros MJV assignados em uma lista única carregada em uma requisição, para ter visão consolidada sem múltiplos fetches.

**Por que P1**: Elimina duas chamadas paralelas e o mock de MJV team na tela de cliente.

**Acceptance Criteria**:

1. WHEN a página `/settings/tenant/:id` carrega THEN `ClienteMembersDrillIn` SHALL usar `overview.members` em vez de `useCustomerMembers` separado
2. WHEN `overview.members` contém membros com `source: 'customer'` THEN `MembersList` SHALL renderizá-los normalmente
3. WHEN `overview.members` contém membros com `source: 'mjv'` THEN `MembersList` SHALL renderizá-los com role visual `mjv-admin` ou `mjv-member` (sem mock de `MOCK_MJV_TEAM`)
4. WHEN lista de membros é exibida THEN ações de CRUD (invite, updateRole, remove, disable, enable) SHALL continuar usando os endpoints específicos (não o overview)
5. WHEN `overview` ainda está carregando THEN `MembersList` SHALL exibir skeleton/loading

**Independent Test**: Com mock do endpoint retornando membros mistos (2 customer + 1 mjv), `MembersList` renderiza os 3 rows corretamente.

---

### P2: Display de status de pagamento

**User Story**: Como mjv-admin, quero ver o status de pagamento do mês atual na página do cliente (ex.: "Em dia", "Pendente", "Em atraso"), para identificar rapidamente clientes com problemas financeiros.

**Por que P2**: Dados disponíveis no endpoint, mas o componente de display precisa ser adicionado/localizado.

**Acceptance Criteria**:

1. WHEN `overview.payment.status` é `'ok'` THEN sistema SHALL exibir badge verde "Em dia"
2. WHEN `overview.payment.status` é `'pending'` THEN sistema SHALL exibir badge amarelo "Pendente"
3. WHEN `overview.payment.status` é `'overdue'` ou `'card_declined'` THEN sistema SHALL exibir badge vermelho "Em atraso" (e bandeira de urgência no `UrgencyBanner`)
4. WHEN `overview.payment.status` é `'trial'` THEN sistema SHALL exibir badge azul "Trial"
5. WHEN `overview.payment.nextRenewalAt` está definido THEN sistema SHALL exibir "Próxima renovação: DD/MM/AAAA" abaixo do badge

**Independent Test**: Com `payment.status = 'overdue'` no mock, badge vermelho e `UrgencyBanner` com "fatura em atraso" são renderizados.

---

## Edge Cases

- WHEN tenant existe mas não tem `planId` THEN `overview.plan` SHALL ser `null` e painéis de storage/tokens SHALL mostrar limites como `0` — **Bug fix (2026-06-06, commit `444cd4d`):** `planRepo.findById('')` em coluna `@db.Uuid` retornava 500; corrigido para não executar a query quando `planId` é null
- WHEN tenant existe mas não tem MJV assignments THEN `overview.members` SHALL conter só membros `source: 'customer'`
- WHEN tenant existe mas não tem customer members THEN `overview.members` SHALL conter só membros `source: 'mjv'`
- WHEN usuário `mjv-member` acessa overview de tenant fora do seu scope THEN sistema SHALL retornar 403
- WHEN a lista de membros vem vazia THEN `MembersList` SHALL renderizar estado vazio ("Nenhum usuário encontrado.")

---

## Requirement Traceability

| Requirement ID | Story | Status |
|---------------|-------|--------|
| TDO-01 | P1: Endpoint backend — HTTP 200 com payload completo | Verified (e2e) |
| TDO-02 | P1: Endpoint backend — campo `kpis` | Verified (unit) |
| TDO-03 | P1: Endpoint backend — campo `payment` | Verified (unit) |
| TDO-04 | P1: Endpoint backend — campo `plan` com featureFlags estruturado | Verified (unit) |
| TDO-05 | P1: Endpoint backend — campo `members` unificado com `source` | Verified (unit) |
| TDO-06 | P1: Endpoint backend — 404 para tenant inexistente | Verified (e2e) |
| TDO-07 | P1: Endpoint backend — 403 para customer-admin | Verified (e2e) |
| TDO-08 | P1: Hook `useCustomerOverview` — fetch ao montar | Verified (typecheck) |
| TDO-09 | P1: Hook `useCustomerOverview` — tipagem e exposição de `overview` | Verified (typecheck) |
| TDO-10 | P1: `TenantStoragePanel` usa dados do endpoint (não MOCK_TENANTS_USAGE) | Verified (typecheck) |
| TDO-11 | P1: `TenantTokensPanel` usa dados do endpoint (não MOCK_TENANTS_USAGE) | Verified (typecheck) |
| TDO-12 | P1: `TenantSnapshotHeader` usa dados do endpoint (não MOCK_TENANTS_USAGE) | Verified (typecheck) |
| TDO-13 | P1: Loading/skeleton nos painéis enquanto overview carrega | Verified (typecheck) |
| TDO-14 | P1: `ClienteMembersDrillIn` usa `overview.members` em vez de `useCustomerMembers` separado | Verified (typecheck) |
| TDO-15 | P1: Membros `source: 'mjv'` renderizados sem MOCK_MJV_TEAM | Verified (typecheck) |
| TDO-16 | P2: Display de payment status com badge | Deferred — dados disponíveis no endpoint; badge visual não implementado |
| TDO-17 | P2: `UrgencyBanner` usa `payment.status` do endpoint (não MOCK_INVOICES) | Verified (typecheck — override via `overridePayment`) |

**Coverage**: 17 total · 16 Verified · 1 Deferred (TDO-16 — badge visual de payment status)

---

## Success Criteria

- [x] `GET /admin/customers/:id/overview` retorna 200 com payload completo para tenant com plano
- [x] Página `/settings/tenant/:id` não lê `MOCK_TENANTS_USAGE` nos componentes de storage, tokens e snapshot
- [x] `MOCK_MJV_TEAM` não é mais usado para renderizar a lista de membros no drill-in de cliente
- [x] Typecheck e testes do api-app passam sem regressão
- [x] Typecheck do web app passa sem regressão
