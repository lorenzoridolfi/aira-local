# Tenant Detail Overview — Design

## Arquitetura

Novo endpoint `GET /admin/customers/:id/overview` no `api-app`, consumido por novo hook `useCustomerOverview` no `web`. O endpoint agrega 4 fontes de dados em um use case único e retorna um `CustomerOverviewDto`.

---

## Backend

### Novo endpoint

```
GET /app/admin/customers/:id/overview
Roles: mjv-admin, mjv-member
```

### DTO de resposta: `CustomerOverviewDto`

```typescript
// apps/api-app/src/presentation/admin/customers/dto/customer-overview.dto.ts

export interface TenantKpisDto {
  membersUsed: number;
  seatsLimit: number;
  workspacesUsed: number;
  aiTokensConsumed: number;
  aiTokensLimit: number;
  aiTokensBreakdown: {
    chat: number;
    personasSinteticas: number;
    pesquisaQuali: number;
    airaInsights: number;
    radarTrends: number;
  };
  storageUsedGb: number;
  storageLimitGb: number;
  aiCostBrl: number;
  mrrBrl: number;
  marginBrl: number;
  healthScore: number;
  personasThisMonth: number;
  interviewsThisMonth: number;
  pendingInvites: number;
  activeJobs: number;
}

export interface PaymentInfoDto {
  status: 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial';
  nextRenewalAt: string | null;
}

export interface PlanInfoDto {
  id: string;
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  featureFlags: {
    personasSinteticas: boolean;
    pesquisaQuali: boolean;
    airaInsights: boolean;
    radarTrends: boolean;
  };
  monthlyPrice: number | null;
  yearlyPrice: number | null;
}

export interface OverviewMemberDto {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastAccessAt: string | null;
  source: 'customer' | 'mjv';
}

export interface CustomerOverviewDto {
  kpis: TenantKpisDto;
  payment: PaymentInfoDto;
  plan: PlanInfoDto | null;
  members: OverviewMemberDto[];
}
```

### Mapeamento de feature flags (string[] → struct)

As flags do plano são `string[]`. O mapeamento é direto:

```typescript
const FLAGS_MAP: Record<string, keyof PlanInfoDto['featureFlags']> = {
  'personas_sinteticas': 'personasSinteticas',
  'pesquisa_quali':      'pesquisaQuali',
  'aira_insights':       'airaInsights',
  'radar_trends':        'radarTrends',
};
```

### Novo use case: `GetCustomerOverviewUseCase`

**Localização**: `apps/api-app/src/application/customer/get-customer-overview.usecase.ts`

**Injeções**:
- `CUSTOMER_ACCOUNT_REPOSITORY` — busca o customer pelo ID
- `PLAN_REPOSITORY` — busca o plano pelo planId do customer
- `CUSTOMER_MEMBER_REPOSITORY` — lista customer members
- `MJV_ASSIGNMENT_REPOSITORY` — lista MJV assignments com member info
- `TENANT_USAGE_REPOSITORY` — retorna TenantUsageRowProps para o tenant (nova operação por ID)

**Fluxo**:
1. `customerRepo.findById(id)` → 404 se não existe
2. `[plan, customerMembers, mjvAssignments, usage]` em paralelo via `Promise.all`
3. Mapeia `TenantUsageRowProps` → `TenantKpisDto` + `PaymentInfoDto`
4. Mapeia `Plan` → `PlanInfoDto` (incluindo featureFlags struct)
5. Mapeia `CustomerMemberProps[]` + `MjvAssignmentWithMember[]` → `OverviewMemberDto[]`
6. Retorna `CustomerOverviewDto`

### Extensão do `TenantUsageRepository`

Adicionar método `findOneByTenantId(tenantId: string): Promise<TenantUsageRowProps | null>`:

```typescript
// domain/tenant-usage/tenant-usage.repository.ts
export interface TenantUsageRepository {
  findUsage(query: TenantUsageQuery): Promise<PaginatedResult<TenantUsageRowProps>>;
  findOneByTenantId(tenantId: string): Promise<TenantUsageRowProps | null>; // NOVO
}
```

Implementação no `PrismaTenantUsageRepository`:
- `prisma.tenant.findUnique({ where: { id: tenantId }, include: { _count, plan } })`
- Aplica `buildMockUsageFields` identicamente ao `findUsage`
- Retorna `null` se tenant não encontrado

Implementação no mock existente (`tenant-usage.mock.ts` ou repositório mock em memória):
- Filtra `MOCK_TENANT_USAGE_DATA` por `tenant_id`

### Wiring no CustomersModule / CustomersController

- Adicionar `GetCustomerOverviewUseCase` ao `CustomersModule`
- Adicionar rota `@Get(':customerId/overview')` ao `CustomersController` com guard `mjv-admin, mjv-member`

---

## Frontend

### Novo tipo: `CustomerOverviewData`

**Localização**: `apps/web/src/features/admin/types/customer-overview.ts`

Espelha `CustomerOverviewDto` do backend (mesmo shape, camelCase):

```typescript
export interface OverviewMember {
  id: string;
  name: string;        // → full_name no Member shape
  email: string;
  role: string;
  status: string;
  lastAccessAt: string | null;
  source: 'customer' | 'mjv';
}

export interface CustomerOverviewData {
  kpis: {
    membersUsed: number;
    seatsLimit: number;
    workspacesUsed: number;
    aiTokensConsumed: number;
    aiTokensLimit: number;
    aiTokensBreakdown: {
      chat: number;
      personasSinteticas: number;
      pesquisaQuali: number;
      airaInsights: number;
      radarTrends: number;
    };
    storageUsedGb: number;
    storageLimitGb: number;
    aiCostBrl: number;
    mrrBrl: number;
    marginBrl: number;
    healthScore: number;
    personasThisMonth: number;
    interviewsThisMonth: number;
    pendingInvites: number;
    activeJobs: number;
  };
  payment: {
    status: 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial';
    nextRenewalAt: string | null;
  };
  plan: {
    id: string;
    name: string;
    seats: number;
    tokens: number;
    storageGb: number;
    featureFlags: {
      personasSinteticas: boolean;
      pesquisaQuali: boolean;
      airaInsights: boolean;
      radarTrends: boolean;
    };
    monthlyPrice: number | null;
    yearlyPrice: number | null;
  } | null;
  members: OverviewMember[];
}
```

### Novo hook: `useCustomerOverview`

**Localização**: `apps/web/src/features/admin/hooks/use-customer-overview.ts`

```typescript
// Padrão idêntico ao useFetch existente (uso de apiFetch + token)
export function useCustomerOverview(tenantId: string | undefined) {
  // retorna: { overview: CustomerOverviewData | null, loading: boolean, error: string | null, refresh }
}
```

- Guard: se `tenantId` undefined, não faz fetch
- Deps: `[tenantId, accessToken]`
- Race condition: guard `alive` + `reqId` (padrão do projeto)
- Error: `toast.error` + seta `error`

### Converter `OverviewMember` → `Member`

Para compatibilidade com `MembersList` que aceita `Member[]`:

```typescript
function overviewMemberToMember(m: OverviewMember): Member {
  return {
    id: m.id,
    full_name: m.name,
    email: m.email,
    role: m.role as Member['role'],
    status: m.status === 'active' ? 'active' : 'inactive',
    last_access_at: m.lastAccessAt,
  };
}
```

### Mudanças nos componentes

#### `TenantStoragePanel`

Adicionar prop opcional `overrideData?: { usedGb: number; limitGb: number }`.  
Quando presente, ignora `MOCK_TENANTS_USAGE` e usa os valores diretamente.

#### `TenantTokensPanel`

Adicionar prop opcional `overrideData?: { consumed: number; limit: number; breakdown?: ... }`.  
Quando presente, ignora `MOCK_TENANTS_USAGE`.

#### `TenantSnapshotHeader`

Adicionar prop opcional `overrideKpis?: { mrrBrl, aiCostBrl, marginBrl, healthScore }`.  
Quando presente, ignora `MOCK_TENANTS_USAGE` e `MOCK_INVOICES`.

#### `ClienteMembersDrillIn`

Adicionar prop opcional `overrideMembers?: Member[]`.  
Quando presente, passa diretamente para `MembersList.members` (ignora `useCustomerMembers`).

#### `SettingsView`

No bloco `showTenantDrillIn`:
1. Chamar `useCustomerOverview(currentTenant?.id)` → `{ overview, loading }`
2. Passar `overrideData` para `TenantStoragePanel`, `TenantTokensPanel`, `TenantSnapshotHeader`
3. Passar `overrideMembers` para `ClienteMembersDrillIn` (convertido via `overviewMemberToMember`)

---

## Decisões de Design

### Por que `overrideData` props em vez de refatorar para remover MOCK_TENANTS_USAGE completamente?

**Alternativa descartada**: remover completamente `MOCK_TENANTS_USAGE` dos componentes.  
**Razão da escolha**: os componentes são usados em contextos onde o overview ainda não está disponível (ex.: `customer-admin` na tab `overview` sem drill-in MJV). Usar props de override preserva o fallback mock para esses cenários e evita quebrar usos existentes. Limpeza definitiva fica como dívida técnica para quando o mock for substituído globalmente.

### Por que incluir members no overview e não em endpoint separado?

**Razão**: o pedido explícito é "requisitar um endpoint" singular ao carregar. Membros são relativamente poucos (bounded por `seats_limit`) — incluí-los no overview evita um segundo round-trip.

### Permissões

`GET /admin/customers/:id/overview` segue o mesmo guard de `GET /admin/customers/:id/members`:
- `mjv-admin`: acesso total
- `mjv-member`: acesso (sem filtro de scope no backend — o gateway já filtra)
- `customer-admin`: **negado** (não exibe a seção de usage/snapshot para customer-admin)

---

## Componentes afetados (resumo)

| Arquivo | Mudança |
|---------|---------|
| `domain/tenant-usage/tenant-usage.repository.ts` | + `findOneByTenantId` |
| `infrastructure/persistence/prisma-tenant-usage.repository.ts` | + implementação |
| `infrastructure/persistence/tenant-usage.mock.ts` (ou mock repo) | + implementação mock |
| `application/customer/get-customer-overview.usecase.ts` | NOVO |
| `application/customer/index.ts` | exportar novo use case |
| `presentation/admin/customers/customers.controller.ts` | + rota GET `/:customerId/overview` |
| `presentation/admin/customers/customers.module.ts` | + `GetCustomerOverviewUseCase` |
| `presentation/admin/customers/dto/customer-overview.dto.ts` | NOVO |
| `features/admin/types/customer-overview.ts` (web) | NOVO |
| `features/admin/hooks/use-customer-overview.ts` (web) | NOVO |
| `features/tenants/components/TenantStoragePanel.tsx` | + prop `overrideData` |
| `features/tenants/components/TenantTokensPanel.tsx` | + prop `overrideData` |
| `features/tenants/components/TenantSnapshotHeader.tsx` | + prop `overrideKpis` + `overridePayment` |
| `features/settings/components/ClienteMembersDrillIn.tsx` | + prop `overrideMembers` |
| `features/settings/SettingsView.tsx` | + `useCustomerOverview`, passar overrides |
