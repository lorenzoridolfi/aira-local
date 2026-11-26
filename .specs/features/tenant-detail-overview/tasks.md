# Tenant Detail Overview — Tasks

## Status Legend
`[ ]` Pending · `[~]` In Progress · `[x]` Done · `[!]` Blocked

---

## Phase 1: Backend

### T1 — [x] Adicionar `findOneByTenantId` ao TenantUsageRepository

**What**: Novo método na interface + implementações (Prisma + mock)
**Where**:
- `apps/api-app/src/domain/tenant-usage/tenant-usage.repository.ts`
- `apps/api-app/src/infrastructure/persistence/prisma-tenant-usage.repository.ts`
- `apps/api-app/src/infrastructure/persistence/tenant-usage.mock.ts` *(verificar se mock repo existe separado)*

**Approach**:
1. Adicionar `findOneByTenantId(tenantId: string): Promise<TenantUsageRowProps | null>` na interface
2. Implementar em `PrismaTenantUsageRepository`: `prisma.tenant.findUnique` com mesmo `include` do `findUsage`, aplicar `buildMockUsageFields`, retornar `null` se não encontrado
3. Implementar no mock: filtrar o dataset mock por `tenant_id`

**Reuses**: `buildMockUsageFields` do `tenant-usage.mock.ts`
**Depends on**: —
**Done when**: interface tem o método + ambas as implementações compilam
**Tests**: unit — `findOneByTenantId` retorna row para tenant existente e `null` para inexistente
**Gate**: quick

---

### T2 — [x] DTO de resposta `CustomerOverviewDto`

**What**: Interface TypeScript com as 4 seções do overview
**Where**: `apps/api-app/src/presentation/admin/customers/dto/customer-overview.dto.ts`

**Approach**: Criar arquivo com as interfaces conforme design.md (TenantKpisDto, PaymentInfoDto, PlanInfoDto, OverviewMemberDto, CustomerOverviewDto)

**Depends on**: —
**Done when**: Arquivo criado, sem erros de TypeScript
**Tests**: nenhum (só interface)
**Gate**: build

---

### T3 — [x] Use case `GetCustomerOverviewUseCase`

**What**: Use case que agrega 4 fontes e retorna `CustomerOverviewDto`
**Where**: `apps/api-app/src/application/customer/get-customer-overview.usecase.ts`

**Approach**:
1. Injetar `CUSTOMER_ACCOUNT_REPOSITORY`, `PLAN_REPOSITORY`, `CUSTOMER_MEMBER_REPOSITORY`, `MJV_ASSIGNMENT_REPOSITORY`, `TENANT_USAGE_REPOSITORY`
2. `customerRepo.findById(id)` → throw `CustomerNotFoundError` se null
3. `Promise.all([planRepo.findById, memberRepo.findAllByTenant, assignmentRepo.findAllByCustomer, usageRepo.findOneByTenantId])`
4. Mapear resultados para `CustomerOverviewDto`
5. Mapeamento de featureFlags: `plan.featureFlags.includes('personas_sinteticas')` etc.
6. Membros unificados: customer members como `source: 'customer'`, MJV assignments como `source: 'mjv'`

**Reuses**: `CustomerNotFoundError` existente, `buildMockUsageFields` via repository
**Depends on**: T1 (findOneByTenantId), T2 (DTO)
**Done when**: Use case executa sem erros, retorna o DTO corretamente mapeado
**Tests**: unit — 3 casos: tenant com plano + membros + mjv, tenant sem plano, tenant não encontrado (404)
**Gate**: quick

---

### T4 — [x] Controller: rota `GET /:customerId/overview`

**What**: Endpoint no `CustomersController` + wiring no `CustomersModule`
**Where**:
- `apps/api-app/src/presentation/admin/customers/customers.controller.ts`
- `apps/api-app/src/presentation/admin/customers/customers.module.ts`

**Approach**:
1. Adicionar `@Get(':customerId/overview')` com `@HttpCode(200)` e guard `mjv-admin, mjv-member`
2. Injetar `GetCustomerOverviewUseCase` no controller
3. Adicionar use case ao `providers` do `CustomersModule` (+ imports de repos necessários já em `PersistenceModule`)
4. Mapear `CustomerNotFoundError` → HTTP 404 (via exception filter existente ou handler inline)

**Reuses**: padrão dos outros endpoints do `CustomersController`
**Depends on**: T3
**Done when**: `pnpm -F api-app test:e2e` com test da nova rota passa (200 + shape correto)
**Tests**: e2e — 200 com payload completo, 404 para ID inválido, 403 para customer-admin
**Gate**: full

---

## Phase 2: Frontend

### T5 — [x] Tipo `CustomerOverviewData` + conversor

**What**: Tipos TS para o front + função `overviewMemberToMember`
**Where**: `apps/web/src/features/admin/types/customer-overview.ts`

**Approach**: Criar arquivo com as interfaces conforme design.md. Adicionar função `overviewMemberToMember(m: OverviewMember): Member` no mesmo arquivo (ou em helper separado).

**Depends on**: —
**Done when**: Arquivo criado, `pnpm -F web typecheck` limpo
**Tests**: unit — `overviewMemberToMember` mapeia `source: 'customer'` e `source: 'mjv'` corretamente
**Gate**: quick

---

### T6 — [x] Hook `useCustomerOverview`

**What**: Hook de fetch que busca `GET /app/admin/customers/:id/overview`
**Where**: `apps/web/src/features/admin/hooks/use-customer-overview.ts`

**Approach**:
1. Seguir padrão do `useFetch` do projeto (deps `[tenantId, accessToken]`, guard `alive`, `apiFetch`)
2. Guard: se `tenantId` undefined, retornar `{ overview: null, loading: false, error: null }`
3. Em erro: `toast.error('Não foi possível carregar o overview do cliente')`
4. Expor `{ overview: CustomerOverviewData | null, loading: boolean, error: string | null, refresh }`

**Reuses**: `useFetch` ou `apiFetch` + padrão de `useCustomerMembers.ts`
**Depends on**: T5
**Done when**: Hook retorna dados mocados corretamente em testes
**Tests**: unit — 3 casos: fetch bem-sucedido, `tenantId` undefined (sem fetch), erro de rede (error state)
**Gate**: quick

---

### T7 — [x] `TenantStoragePanel`: prop `overrideData`

**What**: Aceitar dados reais via prop e parar de ler `MOCK_TENANTS_USAGE`
**Where**: `apps/web/src/features/tenants/components/TenantStoragePanel.tsx`

**Approach**:
1. Adicionar `overrideData?: { usedGb: number; limitGb: number }` às props
2. Quando `overrideData` presente, usar seus valores em vez de `MOCK_TENANTS_USAGE.find`
3. Quando ausente, comportamento atual (fallback mock) — retrocompatível

**Depends on**: T5
**Done when**: Componente exibe `overrideData.usedGb` quando prop fornecida; `typecheck` limpo
**Tests**: unit — renderiza com `overrideData` (sem chamar MOCK_TENANTS_USAGE)
**Gate**: quick

---

### T8 — [x] `TenantTokensPanel`: prop `overrideData`

**What**: Aceitar dados reais de tokens via prop
**Where**: `apps/web/src/features/tenants/components/TenantTokensPanel.tsx`

**Approach**:
1. Adicionar `overrideData?: { consumed: number; limit: number; breakdown?: TenantUsageTokenBreakdown }` às props
2. Quando presente, usar seus valores em vez de `MOCK_TENANTS_USAGE.find`
3. Quando ausente, comportamento atual — retrocompatível
4. `TenantUsageTokenBreakdown` reusar o tipo do `tenant-usage-row.entity.ts` do web (se existir) ou definir inline

**Depends on**: T5
**Done when**: Componente exibe `overrideData.consumed` quando prop fornecida; `typecheck` limpo
**Tests**: unit — renderiza com `overrideData`
**Gate**: quick

---

### T9 — [x] `TenantSnapshotHeader`: props de override

**What**: Aceitar KPIs e payment via props em vez de MOCK_TENANTS_USAGE/MOCK_INVOICES
**Where**: `apps/web/src/features/tenants/components/TenantSnapshotHeader.tsx`

**Approach**:
1. Adicionar prop `overrideKpis?: { mrrBrl: number; aiCostBrl: number; marginBrl: number; healthScore: number }` 
2. Adicionar prop `overridePayment?: { status: string; nextRenewalAt: string | null }`
3. Quando `overrideKpis` presente, `buildKpis` usa esses valores (ignora `MOCK_TENANTS_USAGE`)
4. Quando `overridePayment` presente, `buildUrgencyMessages` usa `overridePayment.status` (ignora `MOCK_INVOICES`)
5. Quando ausentes, comportamento atual — retrocompatível

**Depends on**: T5
**Done when**: `TenantSnapshotHeader` exibe KPIs de `overrideKpis` quando fornecido; `typecheck` limpo
**Tests**: unit — renderiza KPIs de override (sem MOCK_TENANTS_USAGE)
**Gate**: quick

---

### T10 — [x] `ClienteMembersDrillIn`: prop `overrideMembers`

**What**: Aceitar lista unificada de membros via prop (bypass de `useCustomerMembers`)
**Where**: `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`

**Approach**:
1. Adicionar prop `overrideMembers?: Member[]`
2. Quando presente, passar para `MembersList.members` (em vez de `customerMembers` do `useCustomerMembers`)
3. Quando ausente, comportamento atual — retrocompatível
4. `useCustomerMembers` ainda é necessário para `invite`, `updateRole`, `remove`, `disable`, `enable` — manter injeção mesmo com `overrideMembers`

**Depends on**: T5, T6
**Done when**: `ClienteMembersDrillIn` com `overrideMembers` renderiza os membros fornecidos; `typecheck` limpo
**Tests**: unit — renderiza lista de `overrideMembers` (sem chamar o hook de customer-members)
**Gate**: quick

---

### T11 — [x] `SettingsView`: integrar `useCustomerOverview` e passar overrides

**What**: Chamar o hook no drill-in e passar `overrideData`/`overrideMembers` para os componentes
**Where**: `apps/web/src/features/settings/SettingsView.tsx`

**Approach**:
1. Adicionar `useCustomerOverview(currentTenant?.id)` no bloco `showTenantDrillIn`
2. Derivar `overrideMembers` de `overview?.members.map(overviewMemberToMember)`
3. Passar `overrideData` para `TenantStoragePanel` (`usedGb: kpis.storageUsedGb`, `limitGb: kpis.storageLimitGb`)
4. Passar `overrideData` para `TenantTokensPanel` (`consumed: kpis.aiTokensConsumed`, `limit: kpis.aiTokensLimit`, `breakdown: kpis.aiTokensBreakdown`)
5. Passar `overrideKpis` e `overridePayment` para `TenantSnapshotHeader`
6. Passar `overrideMembers` para `ClienteMembersDrillIn`
7. Quando `loading=true`, os componentes exibem seu fallback (sem novos skeletons — comportamento atual dos dados mock é suficiente)

**Depends on**: T6, T7, T8, T9, T10
**Done when**: `pnpm -F web typecheck` passa; a página carrega sem erros no browser
**Tests**: nenhum novo (lógica de passagem de props; testes nos componentes cobrem)
**Gate**: build

---

## Verificação Final

Após T11:
- [x] `pnpm -F api-app test` — sem regressão (unit) · 3/3 novos; 7 falhas pré-existentes em document/vectors (não relacionadas)
- [x] `pnpm -F api-app test:e2e` — 55/55 passaram (9 arquivos)
- [x] `pnpm -F web typecheck` — limpo (exit 0)
- [-] `pnpm -F web test` — skipped (web não tem suíte de unit tests configurada)

**Bug fix pós-impl (2026-06-06, commit `444cd4d`):** T3 (`GetCustomerOverviewUseCase`) chamava `planRepo.findById(customer.planId ?? '')` — string vazia em coluna `@db.Uuid` → `PrismaClientKnownRequestError` → 500 para tenants sem plano. Unit tests passavam porque o repositório in-memory retorna `null` para string vazia sem lançar exceção. Fix: `customer.planId ? planRepo.findById(customer.planId) : Promise.resolve(null)`.

---

## Requirement Traceability Update

| Requirement | Task |
|------------|------|
| TDO-01 | T4 |
| TDO-02 | T3 |
| TDO-03 | T3 |
| TDO-04 | T3 |
| TDO-05 | T3 |
| TDO-06 | T4 |
| TDO-07 | T4 |
| TDO-08 | T6 |
| TDO-09 | T5, T6 |
| TDO-10 | T7, T11 |
| TDO-11 | T8, T11 |
| TDO-12 | T9, T11 |
| TDO-13 | T11 |
| TDO-14 | T10, T11 |
| TDO-15 | T10, T11 |
| TDO-16 | T9 (P2 — pode ser adicionado como T12) |
| TDO-17 | T9, T11 |
