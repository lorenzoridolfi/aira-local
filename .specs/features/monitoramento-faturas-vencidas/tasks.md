# Tasks — Feed "Pagamento" (faturas vencidas) endpoint dedicado

Clone estrutural 1:1 de `system-errors` (D-MES-01). Referências exatas entre parênteses.

## Backend (api-app) — sub-agente A

### T1 — Domínio
- **What:** `domain/overdue-invoice/overdue-invoice.ts` (interface `OverdueInvoice` camelCase: `id, tenantId, tenantName, amountBrl, dueDate, daysOverdue`) + `domain/overdue-invoice/overdue-invoice.repository.ts` (`PaginatedResult<T>`, `OverdueInvoiceQuery {page,limit}`, `OverdueInvoiceRepository.findOverdueInvoices(query)`, `export const OVERDUE_INVOICE_REPOSITORY = Symbol('OverdueInvoiceRepository')`).
- **Reuses:** molde `domain/system-error/{system-error.ts,system-error.repository.ts}`.
- **Done when:** arquivos compilam; espelham o shape do contrato.

### T2 — Use-case [P após T1]
- **What:** `application/overdue-invoice/list-overdue-invoices.usecase.ts` (`@Inject(OVERDUE_INVOICE_REPOSITORY)`, retorna `{data,total,page,limit}`) + `__tests__/list-overdue-invoices.usecase.spec.ts`.
- **Reuses:** `application/system-error/list-system-errors.usecase.ts` (+ spec).

### T3 — Infra mock [P após T1]
- **What:** `infrastructure/persistence/overdue-invoice/mock-overdue-invoice.repository.ts` — porte dos **14** itens de `MOCK_OVERDUE_INVOICES` em camelCase, `SORTED` por `daysOverdue` **desc**, slice por page/limit, `total = 14`. Marcar `// @mock`. + `__tests__/mock-overdue-invoice.repository.spec.ts`.
- **Reuses:** `infrastructure/persistence/system-error/mock-system-error.repository.ts` (+ spec).

### T4 — Presentation (controller + dto + module) [após T2,T3]
- **What:** `presentation/admin/overdue-invoices/overdue-invoices.controller.ts` (`@Controller('admin/overdue-invoices')`, `@UseGuards(RolesGuard)`, `@Roles('mjv-admin')`, `@Get()` `@HttpCode(200)`, valida via Zod, lança `ValidationError`); `dto/list-overdue-invoices.dto.ts` (`page` default 1, `limit` default 10 max 100) + `dto/__tests__/`; `overdue-invoices.module.ts` (`{ provide: OVERDUE_INVOICE_REPOSITORY, useClass: MockOverdueInvoiceRepository }`); `__tests__/overdue-invoices.controller.spec.ts`.
- **Reuses:** `presentation/admin/system-errors/*`.

### T5 — Registro no AppModule [após T4]
- **What:** importar e adicionar `OverdueInvoicesModule` em `app.module.ts` (logo após `SystemErrorsModule`, linhas ~21 e ~51).

### T6 — e2e [após T5]
- **What:** `test/e2e/overdue-invoices.e2e.spec.ts` — clonar `system-errors.e2e.spec.ts`: 401 sem tenant, 403 sem role, 403 mjv-member, 200 page=1&limit=10 (10 itens, total 14, shape camelCase FPV-02), page=2 (4 itens), defaults, limit=101 → 422 VALIDATION_ERROR.

**Gate backend:** `pnpm --filter api-app build` ✓ · `pnpm --filter api-app test` (unit, espera +N verdes) · `pnpm --filter api-app test:e2e` (+7 da rota). *(typecheck/lint são vermelhos no baseline — D-ARP-02 — não são gate.)*

## Frontend (web) — sub-agente B (paralelo ao A; contrato na spec)

### T7 — Hook conectado
- **What:** novo `apps/web/src/features/admin/hooks/use-overdue-invoices.ts` — `useOverdueInvoices(limit = 100)` que faz `apiFetch<...>('/app/admin/overdue-invoices?page=1&limit=${limit}', {token})` e mapeia via `mapOverdueInvoice` (camelCase API → `OverdueInvoiceGlobal` snake_case). Retorna `{data,loading,error}` com `data: OverdueInvoiceGlobal[] | null`.
- **Reuses:** `use-system-errors.ts` (molde exato: `useFailingJobs`/`mapSystemError`).
- **Repontar consumidores:** `BillingFeed.tsx:3` e `FullListDrawer.tsx:11` passam a importar `useOverdueInvoices` de `@/features/admin/hooks/use-overdue-invoices` (assinaturas `useOverdueInvoices(3)` e `useOverdueInvoices()` inalteradas).
- **Done when:** `BillingFeed`/`FullListDrawer` consomem o hook conectado; o `useOverdueInvoices` mock antigo em `use-dashboard.ts` fica intocado (dead code deferido).

### T8 — Teste do mapper [P após T7]
- **What:** `apps/web/src/features/admin/hooks/use-overdue-invoices.test.ts` — testa `mapOverdueInvoice` camelCase→snake_case.
- **Reuses:** `use-global-audit.test.ts`.

**Gate frontend:** `pnpm --filter web typecheck` ✓ · `pnpm --filter web test` (+1 mapper).
