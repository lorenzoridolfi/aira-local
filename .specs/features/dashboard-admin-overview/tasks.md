# Dashboard admin (KPIs + gráficos) — endpoint agregador — Tasks

> Spec: [spec.md](./spec.md) · Template de referência: módulo `overdue-invoices` (Clean Arch)

Legenda: `[ ]` pendente · `[x]` feito · `[P]` paralelizável

## Backend (`apps/api-app`)

- [x] **T1 — Domínio: entidades + porta DI**
  - Onde: `src/domain/dashboard/dashboard-overview.ts` (interfaces `DashboardKpis`, `MrrPoint`, `AiCostPoint`, `InfraCostPoint`, `DashboardOverview`) e `src/domain/dashboard/dashboard.repository.ts` (`DashboardRepository` + `DASHBOARD_REPOSITORY` symbol).
  - Reusa: padrão de `domain/overdue-invoice/*`.
  - Done when: tipos camelCase batem com o contrato (DAO-02); símbolo exportado (DAO-04).

- [x] **T2 — Mock repository** (depende de T1)
  - Onde: `src/infrastructure/persistence/dashboard/mock-dashboard.repository.ts`.
  - Reusa: `mock-overdue-invoice.repository.ts`. Marcar `@mock`.
  - Done when: `getOverview()` devolve os 4 blocos portados de `dashboard-mock-data.ts` (DAO-02/DAO-05); série de IA via fórmula `sin` determinística.

- [x] **T3 — Use case** (depende de T1)
  - Onde: `src/application/dashboard/get-dashboard-overview.usecase.ts`.
  - Reusa: `list-overdue-invoices.usecase.ts` (sem input/paginação).
  - Done when: `execute()` retorna `DashboardOverview` do repo via `@Inject(DASHBOARD_REPOSITORY)`.

- [x] **T4 — Controller + Module** (depende de T2, T3)
  - Onde: `src/presentation/admin/dashboard/dashboard.controller.ts` (`@Controller('admin/dashboard')`, `@Get()`, `@UseGuards(RolesGuard)`, `@Roles('mjv-admin')`) e `dashboard.module.ts` (liga `DASHBOARD_REPOSITORY → MockDashboardRepository`).
  - Done when: `GET /admin/dashboard` responde 200 com o agregado (DAO-01/DAO-03).

- [x] **T5 — Registrar no AppModule** (depende de T4)
  - Onde: `src/app.module.ts` (import + `imports[]`).
  - Done when: módulo carregado junto dos irmãos.

- [x] **T6 — Testes backend** [P] (depende de T4)
  - Onde: `src/presentation/admin/dashboard/__tests__/dashboard.controller.spec.ts`.
  - Reusa: spec do `overdue-invoices` (RolesGuard: permite `mjv-admin`, nega `mjv-member`/`customer-member`/sem user; controller retorna o shape do use case).
  - Gate: `npm test` (vitest) verde em `apps/api-app`.

## Frontend (`apps/web`)

- [x] **T7 — Hook conectado** (depende do contrato; pode ir em paralelo ao backend)
  - Onde: `src/features/admin/hooks/use-admin-dashboard.ts` — `useAdminDashboard()` consome `GET /app/admin/dashboard` via `apiFetch`/`useAuth`, mapeia `kpis` camelCase→snake_case, devolve `{ data: { kpis, mrr, ai, infra }, loading, error }`.
  - Reusa: padrão de `use-overdue-invoices.ts` (mapper na borda).
  - Done when: mapper unit cobre DAO-05.

- [x] **T8 — Repontar AdminDashboard** (depende de T7)
  - Onde: `src/features/settings/components/dashboard/AdminDashboard.tsx` — trocar os 4 hooks por `useAdminDashboard()` (1 fetch); charts inalterados.
  - Done when: typecheck ok; tela renderiza igual (DAO-06).

- [x] **T9 — Cleanup do mock** (depende de T8)
  - Onde: remover `MOCK_DASHBOARD_KPIS`/`MOCK_MRR_SERIES`/`MOCK_AI_COST_SERIES`/`MOCK_INFRA_COST_SERIES` de `dashboard-mock-data.ts` e os 4 hooks antigos de `use-dashboard.ts`. **Preservar** as interfaces de tipo (charts as importam).
  - Done when: typecheck/lint ok, sem dead code de dashboard (DAO-07).

## Gate final
- [x] `apps/api-app`: `npm test` + typecheck verdes.
- [x] `apps/web`: typecheck verde (0 erros) + teste do mapper verde. ⚠️ `npm run lint` está quebrado no repo inteiro (falta `eslint.config.*`, ESLint v9) — pré-existente, não roda.
