# Design — Consumo da página de Internos

Espelha exatamente a fatia vertical de `overdue-invoices` (mock admin endpoint), simplificada
para uma lista fixa de 6 meses (sem paginação / sem query params).

## Backend (`apps/api-app`)

| Camada | Arquivo | Conteúdo |
| --- | --- | --- |
| Domain (entity) | `src/domain/internal-usage/internal-usage.ts` | `InternalUsageMonth { month, tokens, costBrl, personas, interviews }` |
| Domain (port) | `src/domain/internal-usage/internal-usage.repository.ts` | `InternalUsageRepository.findRecentMonths(limit)` + `INTERNAL_USAGE_REPOSITORY` symbol |
| Application | `src/application/internal-usage/get-internal-usage.usecase.ts` | `GetInternalUsageUseCase.execute()` → `{ items }`, pede 6 meses |
| Infra (mock) | `src/infrastructure/persistence/internal-usage/mock-internal-usage.repository.ts` | `MockInternalUsageRepository` — porte de `MOCK_USAGE_ROWS` (camelCase), pré-ordenado desc, `slice(0, limit)` |
| Presentation | `src/presentation/admin/internals/internals.controller.ts` | `@Controller('admin/internals')` + `@Get('usage')`, `RolesGuard`/`mjv-admin` |
| Module | `src/presentation/admin/internals/internals.module.ts` | controller + usecase + `{ provide: SYMBOL, useClass: Mock }` |
| Wiring | `src/app.module.ts` | importa e registra `InternalsModule` |

**Endpoint:** `GET /admin/internals/usage` → `{ items: InternalUsageMonth[] }` (200).
Sem query params (lista fixa de 6). Use case fixa `RECENT_MONTHS = 6`.

## Frontend (`apps/web`)

| Arquivo | Mudança |
| --- | --- |
| `src/features/admin/hooks/use-internal-usage.ts` | **novo** — `useInternalUsage().loadData()` sobre `useFetch`; `mapInternalUsage` (camelCase→`UsageRow` snake_case); path `/app/admin/internals/usage` |
| `src/features/tenants/components/OperationsPanel.tsx` | `UsageSection` → presentacional `UsageSectionView({ rows, loading, error })` + containers `UsageSectionInternal` (hook) e `UsageSectionMock` (`MOCK_USAGE_ROWS`). Prop `internalUsage` escolhe o container. Totais calculados no `UsageSectionView`. |
| `src/features/settings/components/InternalMembersDrillIn.tsx` | `<OperationsPanel hideBilling internalUsage />` |

**Por que dois containers e não chamada condicional de hook:** `UsageSection` é compartilhado
(Internos + Cliente). Chamar o hook condicionalmente quebraria `rules-of-hooks`. Cada container
chama (ou não) o hook incondicionalmente; `OperationsPanel` decide qual renderizar por prop.

**Estados (R5):** `loading` → linha "Carregando consumo…"; `error` → "Não foi possível carregar
o consumo."; vazio → "Sem consumo nos últimos 6 meses." `useFetch` (load inicial) não dá toast,
só `setError` (convenção). Totais (tfoot) só quando há linhas.

## Testes (gate)

- Backend (vitest): usecase spec, mock-repo spec (6 itens, ordem desc, respeita limit),
  controller spec (autorização RolesGuard + 200).
- Frontend (vitest/jsdom): `mapInternalUsage` (mapeamento) + `useInternalUsage` (envelope,
  path correto) — espelha `use-overdue-invoices.test.ts`.
