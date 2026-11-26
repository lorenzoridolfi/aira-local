# Monitoramento de uso por cliente (tab=usage) — Design

**Spec**: `.specs/features/usage-monitoramento-clientes/spec.md`
**Context**: `.specs/features/usage-monitoramento-clientes/context.md`
**Status**: Draft

---

## Architecture Overview

Slice vertical novo em `apps/api-app` (clean architecture: domain → application → infrastructure → presentation), **espelhando exatamente** o slice de paginação de `workspace` (envelope `{ data, total, page, limit }`) e o slice de leitura de `customer` (mapeamento `Tenant` + `_count` + `plan`). O endpoint vive dentro do `CustomersController` já existente (`/admin/customers/usage`), reusando `RolesGuard` e o `CustomersModule`.

Os campos reais vêm do Prisma (`Tenant` + `_count.users`/`_count.workspaces` + `plan`). Os campos sem origem persistida são preenchidos por um **gerador de mock determinístico** (seed = hash do `tenant_id`), isolado num módulo `// @mock` para troca futura trivial. Filtros/busca/ordenação são aplicados no servidor: status e busca via `where` do Prisma (campos reais); ordenação por health/custo/margem e flag `onlyIssues` operam sobre os valores mock determinísticos (gerados antes da ordenação/slice — ver "Ordem de operações").

```mermaid
graph TD
    UI[UsoGlobalView + UsageFilters + UsageTable + Paginação] -->|"GET /app/admin/customers/usage?page&limit&status&search&sort&dir&onlyIssues"| GW[api-gateway]
    GW --> CT[CustomersController @Get usage]
    CT -->|Zod parse query| UC[ListTenantUsageUseCase]
    UC --> REPO[TenantUsageRepository]
    REPO -.impl.-> PRISMA[PrismaTenantUsageRepository]
    PRISMA -->|findMany + _count + plan + count| DB[(Postgres / Prisma)]
    PRISMA --> MOCK[tenant-usage.mock.ts  // @mock determinístico]
    UC -->|"{ data: TenantUsageRow[], total, page, limit }"| CT
    CT --> GW --> HOOK[useTenantsUsage] --> UI
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Padrão de paginação (DTO Zod `page/limit`) | `apps/api-app/src/presentation/workspaces/dto/list-workspaces.dto.ts` | Estender o schema (default `limit=10`) |
| Envelope `{ data, total, page, limit }` + use-case | `apps/api-app/src/application/workspace/list-workspaces.usecase.ts` | Espelhar `ListXUseCase` Input/Output |
| `findMany` + `_count` + `plan` + count paralelo | `prisma-workspace.repository.ts` (count) + `prisma-customer.repository.ts:12-43` (include) | Combinar: `Promise.all([findMany, count])` com include de `_count.users/workspaces` e `plan.select` |
| Mapeamento `Tenant` → props + status | `prisma-customer.repository.ts:20-42`, `customer-account.entity.ts` | Reusar mapeamento de campos reais |
| `CustomersController` + `RolesGuard` + `@Roles` | `presentation/admin/customers/customers.controller.ts:15-31` | Adicionar `@Get('usage')` com `@Roles('mjv-admin')` |
| `CustomersModule` wiring | `presentation/admin/customers/customers.module.ts` | Registrar novo use-case nos `providers` |
| `PersistenceModule` provide/exports | `infrastructure/persistence/persistence.module.ts:56-85` | Registrar `TENANT_USAGE_REPOSITORY` |
| `ValidationError` (400) | `domain/errors` | Lançar em query inválida (padrão do controller) |
| Frontend: shape `TenantUsageRow` | `apps/web/src/mocks/tenants-usage-mock-data.ts:5-46` | Vira o **contrato de resposta** (mover o tipo p/ fora do mock) |
| Frontend: `apiFetch` + `useAuth` | `apps/web/src/lib/api.ts`, `providers/TenantsProvider.tsx` (padrão de fetch+token+toast) | Reusar no novo `useTenantsUsage` |
| Frontend: `UsageFilters`/`UsageTable` | `features/settings/components/uso-global/` | Manter; mover filtros/sort/paginação p/ controlar query |

### Integration Points

| System | Integration Method |
| --- | --- |
| api-gateway | Rota `/app/*` → api-app (mesmo caminho de `/app/admin/customers`) |
| Prisma `Tenant`/`User`/`Workspace`/`Plan` | `findMany` com `_count` e `include: { plan }` |
| Frontend `UsoGlobalView` | Troca `useTenants`/`MOCK_TENANTS_USAGE` por fetch ao novo endpoint |

---

## Components

### 1. Domain — entidade de leitura `TenantUsageRow`

- **Purpose**: Representar uma linha de uso por cliente (read model), com campos reais + campos mock.
- **Location**: `apps/api-app/src/domain/tenant-usage/tenant-usage-row.entity.ts`
- **Interfaces**:
  - `interface TenantUsageRowProps { ... }` — shape canônico (ver Data Models). É um **read model** (sem regras de negócio); pode ser uma interface + factory `reconstitute`, ou simplesmente a interface usada pelo repo (decisão: interface pura — read model não precisa de classe rica).
- **Dependencies**: nenhuma.
- **Reuses**: tipos de status de `customer-account.entity.ts`.

### 2. Domain — repositório paginado

- **Purpose**: Contrato de leitura paginada/filtrada.
- **Location**: `apps/api-app/src/domain/tenant-usage/tenant-usage.repository.ts`
- **Interfaces**:
  - `interface TenantUsageQuery { page: number; limit: number; status?: 'ativo'|'trial'|'pausado'; search?: string; sort?: 'health_score'|'ai_cost_brl'|'margin_brl'; dir?: 'asc'|'desc'; onlyIssues?: boolean }`
  - `interface PaginatedResult<T> { data: T[]; total: number }` (mesmo shape de `workspace.repository.ts`)
  - `findUsage(query: TenantUsageQuery): Promise<PaginatedResult<TenantUsageRowProps>>`
  - `export const TENANT_USAGE_REPOSITORY = Symbol('TenantUsageRepository')`
- **Reuses**: padrão `PaginatedResult` + Symbol token de `workspace.repository.ts`.

### 3. Infrastructure — gerador de mock determinístico

- **Purpose**: Preencher os campos sem origem no Prisma de forma estável por cliente.
- **Location**: `apps/api-app/src/infrastructure/persistence/tenant-usage.mock.ts` (cabeçalho `// @mock — remove when real usage data is persisted`)
- **Interfaces**:
  - `buildMockUsageFields(seed: { tenantId: string; status: TenantStatus; planTokens: number; planStorageGb: number; createdAt: Date }): MockUsageFields`
- **Algoritmo (determinístico)**: ver "Mock determinístico". Sem `Math.random`/`Date.now`.
- **Reuses**: nada externo (mock auto-contido).

### 4. Infrastructure — repositório Prisma

- **Purpose**: Buscar tenants (filtro real status/search), agregar `_count` e `plan`, aplicar mock, ordenar (incl. campos mock), paginar.
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-tenant-usage.repository.ts`
- **Interfaces**: `findUsage(query): Promise<PaginatedResult<TenantUsageRowProps>>`
- **Ordem de operações** (ver nota de trade-off): por causa de sort/filter sobre campos mock, o repo:
  1. Monta `where` real (status mapeado `ativo→active|trial→trial|pausado→disabled`; `search` → `name contains insensitive`).
  2. `findMany({ where, include: { _count: { select: { users, workspaces } }, plan: { select: { seats, storageGb, tokens } } } })` — **sem `skip/take` ainda** (precisamos do mock antes de ordenar por campo mock).
  3. Mapeia cada row → `TenantUsageRowProps` (reais) + `buildMockUsageFields(...)`.
  4. Aplica `onlyIssues` (filtro sobre campos mock) → reduz a lista.
  5. Ordena por `sort`/`dir` (campos reais ou mock).
  6. `total = lista.length`; aplica `skip = (page-1)*limit` / `take = limit` em memória.
- **Dependencies**: `PrismaService`, `tenant-usage.mock.ts`.
- **Reuses**: include de `prisma-customer.repository.ts:13-19`.

> **Trade-off explícito**: ordenar/filtrar por campos mock exige carregar o conjunto filtrado por status/search em memória antes de paginar. Para a base atual (poucos tenants) é trivial. Quando as métricas virarem colunas reais, mover `onlyIssues`/sort/skip/take para o SQL. Registrado em "Tech Decisions".

### 5. Application — use-case

- **Purpose**: Orquestrar repo e devolver o envelope.
- **Location**: `apps/api-app/src/application/tenant-usage/list-tenant-usage.usecase.ts`
- **Interfaces**:
  - `ListTenantUsageInput = TenantUsageQuery`
  - `ListTenantUsageOutput { data: TenantUsageRowProps[]; total: number; page: number; limit: number }`
  - `execute(input): Promise<ListTenantUsageOutput>`
- **Reuses**: padrão de `ListWorkspacesUseCase`.

### 6. Presentation — DTO + rota no controller

- **Purpose**: Validar query e expor a rota.
- **Location**: `apps/api-app/src/presentation/admin/customers/dto/list-tenant-usage.dto.ts` + método em `customers.controller.ts`.
- **Interfaces**:
  - `ListTenantUsageSchema` (Zod — ver Data Models).
  - `@Get('usage') @Roles('mjv-admin') @HttpCode(200) async usage(@Query() query) { parse → execute }` — usar `@Query()` + `safeParse`; em falha, `throw new ValidationError(...)`.
- **Reuses**: `ListWorkspacesSchema` (estrutura), `RolesGuard`/`@Roles`, `ValidationError`.
- **Atenção de ordem de rota**: `@Get('usage')` deve coexistir com `@Get()` — caminhos distintos, sem conflito com `:id` (o controller não tem `@Get(':id')`).

### 7. Module wiring

- `CustomersModule.providers += ListTenantUsageUseCase`.
- `PersistenceModule`: adicionar `{ provide: TENANT_USAGE_REPOSITORY, useClass: PrismaTenantUsageRepository }` em `providers` e `exports`.

### 8. Frontend — contrato + hook + UI

- **Tipo de contrato**: extrair `TenantUsageRow`/`TokenBreakdownByTool`/`PaymentStatus` para um arquivo de tipos (ex.: `features/admin/types/tenant-usage.ts`), mantendo `MOCK_TENANTS_USAGE` apenas como mock (ou removendo do caminho da lista).
- **`useTenantsUsage`** (`features/admin/hooks/use-tenants-usage.ts`): recebe `{ page, limit, status, search, sort, dir, onlyIssues }`, monta a querystring (`buildUsageQuery`) e **delega ao primitivo `useFilteredFetch`** em modo page-replace (default) — o mesmo primitivo que os drawers `*Paginated` usam em modo `accumulate` (ver `padronizar-hooks-fetching/design.md`). Expõe o estado `{ data, total, loading, error }` via o wrapper `loadData()` (D5), igual ao `useAdminDashboard` e demais hooks de dados admin — o consumidor chama `useTenantsUsage(...).loadData()`. **Gate de carregamento (USAGE-11)**: passa `enabled: useIsMjvAdmin()` ao primitivo — que só dispara o fetch quando há `accessToken` E `enabled`; caso contrário retorna estado vazio sem chamar o endpoint. A condição "página de monitoramento aberta" já é garantida pelo mount condicional da `UsoGlobalView` no `SettingsView` (`activeTab === 'usage'`). **Toast (USAGE-11)**: passa `onError: () => toast.error(...)` ao primitivo (a família filtrada toasta na falha; o `useFetch` simples não — ver D3).
- **`UsoGlobalView`**: deixar de filtrar/ordenar client-side (remover o `useMemo` de `filtered`); passar filtros como query; adicionar estado de `page`; passar `total`/`page` para a tabela. Consome `useTenantsUsage(...)` direto (shape inalterado).
- **`UsageTable`**: o sort passa a notificar o container (callback) em vez de ordenar localmente; adicionar rodapé/paginação (página atual de N).
- **Reuses**: `useFilteredFetch` (que encapsula `apiFetch`/`useAuth`/gate/race), padrão de erro/toast de `TenantsProvider`.

> **Nota honesta de produto** (do context.md): sort/filter por custo IA, margem, health e `onlyIssues` operam sobre valores **mock determinísticos** — não dado real. Status e busca por nome são reais.

---

## Data Models

### Read model (backend) — `TenantUsageRowProps`

Igual ao `TenantUsageRow` do frontend (`tenants-usage-mock-data.ts:5-46`). Campos reais vs mock:

```typescript
type TenantStatus = 'ativo' | 'trial' | 'pausado'; // mapeado de Tenant.status

interface TenantUsageRowProps {
  // ---- REAIS (Prisma) ----
  tenant_id: string;          // Tenant.id
  tenant_name: string;        // Tenant.name
  tenant_slug: string;        // Tenant.slug
  status: TenantStatus;       // map active→ativo | trial→trial | disabled→pausado
  plan_id: string;            // Tenant.planId (UUID) — mirror do customers list (cast no front)
  members_used: number;       // _count.users
  seats_limit: number;        // plan.seats ?? 10 (default seguro)
  workspaces_used: number;    // _count.workspaces
  ai_tokens_limit: number;    // plan.tokens ?? 0
  storage_limit_gb: number;   // plan.storageGb ?? 0
  created_at: string;         // Tenant.createdAt ISO
  // ---- MOCK (determinístico por tenant_id) ---- // @mock
  avatar_url?: string;            // omitido (undefined) — fallback de iniciais no front
  paused_reason?: 'inadimplencia' | 'admin'; // status==='pausado' ? 'inadimplencia' : undefined
  ai_cost_brl: number;
  mrr_brl: number;
  margin_brl: number;             // = mrr_brl - ai_cost_brl (invariante)
  workspaces_limit: number;
  personas_this_month: number;
  interviews_this_month: number;
  ai_tokens_consumed: number;     // <= ai_tokens_limit quando limit>0
  ai_tokens_breakdown: { chat: number; personas_sinteticas: number; pesquisa_quali: number; aira_insights: number; radar_trends: number }; // soma ≈ consumed
  storage_used_gb: number;        // <= storage_limit_gb quando limit>0
  last_activity_at: string;       // ISO derivado da seed (recente)
  next_renewal_at: string | null; // null se pausado; senão ISO futuro
  health_score: number;           // 0..100
  payment_status: 'ok'|'pending'|'overdue'|'card_declined'|'trial'; // coerente com status
  pending_invites: number;
  active_jobs: number;
}
```

### Query DTO (Zod) — `ListTenantUsageSchema`

```typescript
export const ListTenantUsageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10), // default 10 (pedido)
  status: z.enum(['ativo', 'trial', 'pausado']).optional(),
  search: z.string().trim().max(120).optional(),
  sort: z.enum(['health_score', 'ai_cost_brl', 'margin_brl']).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  onlyIssues: z.coerce.boolean().default(false),
});
```

### Response envelope

```json
{ "data": [ /* TenantUsageRowProps */ ], "total": 42, "page": 1, "limit": 10 }
```

### Mock determinístico (algoritmo)

- **Seed**: `h = sha256(tenant_id)` → bytes; helper `pick(min,max,offset)` deriva inteiros estáveis de fatias do hash (sem `Math.random`/`Date.now`).
- **Coerência**:
  - `ai_tokens_consumed = round(ai_tokens_limit * frac)` com `frac ∈ [0.1, 0.9]` (se `limit=0`, usa base fixa).
  - `ai_tokens_breakdown`: distribui `ai_tokens_consumed` em 5 pesos derivados da seed (soma == consumed).
  - `storage_used_gb = round1(storage_limit_gb * frac2)` (se `limit=0`, base fixa).
  - `ai_cost_brl` derivado de `ai_tokens_consumed` (custo por token fixo); `mrr_brl` por `status` (trial→0) e plano; `margin_brl = mrr_brl - ai_cost_brl`.
  - `payment_status`: `trial→'trial'`, `pausado→'overdue'`, senão `'ok'` (com fração pequena → `'pending'`).
  - `health_score`: `pausado` baixo (~20-40), `trial` médio, `ativo` alto — derivado da seed dentro da faixa.
  - `next_renewal_at`: `pausado→null`; senão `createdAt + N meses` (determinístico).
- **`createdAt` passado como seed** garante valores plausíveis sem depender da data atual.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Query inválida (page/limit/sort/status fora do enum) | `safeParse` falha → `throw new ValidationError(msg)` | 422 + mensagem (toast no front) |
| Usuário sem `mjv-admin` | `RolesGuard` | 403 "Acesso negado: perfil insuficiente" |
| `page` além do total | Retorna `data: []`, `total` correto | Tabela vazia / paginador no fim |
| `planId` nulo / plano ausente | Defaults: `seats_limit=10`, `ai_tokens_limit=0`, `storage_limit_gb=0` | Sem quebra; limites zerados |
| Falha de fetch no front | `try/catch` + `toast.error` (padrão `TenantsProvider`) | Mensagem de erro na tela |

---

## Tech Decisions (não óbvias)

| Decision | Choice | Rationale |
| --- | --- | --- |
| Onde mockar campos ausentes | Backend devolve shape completo c/ mock (context.md) | Contrato estável; troca futura só no backend |
| Paginação/sort/filter sobre mock | Carrega conjunto filtrado (status/search reais) em memória, gera mock, então `onlyIssues`/sort/slice em memória | Sort/`onlyIssues` dependem de campos mock; SQL não os tem ainda. Base pequena → custo irrelevante |
| Determinismo do mock | Seed = hash(tenant_id), sem `Math.random`/`Date.now` | Estável entre páginas e refreshes; testável |
| Rota | `@Get('usage')` no `CustomersController` (context.md) | Reusa módulo/guard; sem `:id` conflitante |
| `plan_id` no payload | Repassar `Tenant.planId` (UUID), como faz o customers list | Mirror do comportamento atual; mapeamento p/p/m/g é quirk pré-existente do front |
| Read model sem classe rica | Interface `TenantUsageRowProps` (sem entidade com regras) | É leitura/projeção; classe rica seria cerimônia desnecessária |

---

## Open Questions / Notas para Tasks

- `TESTING.md` não existe em `.specs/codebase/`. Verificar na fase Tasks se há padrão de teste no `api-app` (jest/spec) para definir o gate — provavelmente testar o gerador de mock (determinismo + invariantes) e o use-case (paginação/filtros) com repo fake.
- Confirmar na implementação se `UsageFilters` já emite os campos `status/search/onlyIssues` no formato esperado (hoje emite `period/status/onlyIssues/search`; `period` não é usado pelo endpoint — ignorar por ora).
