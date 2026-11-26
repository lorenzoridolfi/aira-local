# Dashboard admin (KPIs + gráficos) — endpoint agregador — Specification

> Épico: Visão geral global (tab=dashboard) · Perfis: `mjv-admin` · **Irmã de** `monitoramento-faturas-vencidas` (FPV), `monitoramento-erros-sistema` (MES), `monitoramento-atividades-recentes` (MAR)

## Problem Statement

A aba **dashboard** (`AdminDashboard.tsx`, `settings?tab=dashboard`, só `mjv-admin`) é a **única tela 100% mockada no frontend** — diferente dos feeds de monitoramento (tab=usage), que já consomem endpoints reais. Ela renderiza 4 blocos, todos lidos de `apps/web/src/mocks/dashboard-mock-data.ts` via `useMockResource` (sem fetch):

| Bloco | Hook atual | Constante mock |
|---|---|---|
| KPIs (margem, custo IA, MRR, clientes) | `useDashboardKpis` (`use-dashboard.ts:24`) | `MOCK_DASHBOARD_KPIS` |
| Série MRR (12 meses) | `useMrrSeries` (`use-dashboard.ts:28`) | `MOCK_MRR_SERIES` |
| Consumo de IA (diário) | `useAiCostSeries` (`use-dashboard.ts:32`) | `MOCK_AI_COST_SERIES` |
| Custo de infra (realizado vs projeção) | `useInfraCostSeries` (`use-dashboard.ts:36`) | `MOCK_INFRA_COST_SERIES` |

Os 4 hooks são consumidos **exclusivamente** por `AdminDashboard.tsx`. As **interfaces de tipo** (`DashboardKpis`, `MrrPoint`, `AiCostPoint`, `InfraCostPoint`) também são importadas pelos charts (`MrrChart`/`AiCostChart`/`InfraCostChart`).

**Decisão (usuário, 2026-06-03):** criar um **endpoint agregador** `GET /app/admin/dashboard` (mockado no backend, no mesmo padrão Clean Arch de `overdue-invoices`) que devolve os 4 blocos numa só chamada, e religar o `AdminDashboard` a ele via um hook único `useAdminDashboard`.

## Goals

- [ ] `mjv-admin` vê a tela de dashboard populada por dados vindos da API (não mais por mock de frontend).
- [ ] Um único endpoint agregador, restrito a `mjv-admin`, devolve KPIs + 3 séries numa só chamada (1 fetch p/ a tela).
- [ ] Backend retorna dados **mockados** (não há billing/usage real no Prisma), isolados atrás de uma porta DI para troca futura por Prisma sem tocar controller/use-case.
- [ ] Mock do frontend (4 constantes `MOCK_*` de dashboard) removido; tipos preservados.

## Out of Scope

| Item | Motivo |
|---|---|
| Model de billing/usage real no Prisma | Não há modelagem; mock determinístico no backend (igual feeds irmãos). |
| `useTopConsumers` / `useFailingJobs` (mocks em `use-dashboard.ts`) | Não pertencem à tela de dashboard; ficam intocados. |
| Demais telas mockadas (OperationsPanel/tenant-detail) | Confirmado fora do escopo pelo usuário. |
| Filtros/parâmetros de período na query | A tela não oferece seleção de período; agregador sem params. |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-DAO-001 | A tela de dashboard agrega métricas globais (todos os clientes) para `mjv-admin`. |
| RN-DAO-002 | Apenas `mjv-admin` acessa o endpoint (401 sem `x-tenant-id`, 403 sem a role). |
| RN-DAO-003 | Resposta é um objeto único `{ kpis, mrrSeries, aiCostSeries, infraCostSeries }` (sem paginação — é agregação, não lista). |
| RN-DAO-004 | Backend responde em **camelCase** (convenção Nest); o frontend mapeia `kpis` camelCase→snake_case na borda (padrão `mapOverdueInvoice`). As séries têm campos neutros (`month`/`value`/`date`/`actual`/`forecast`), idênticos nas duas pontas. |
| RN-DAO-005 | Mock determinístico (sem `Math.random`/`Date.now` em runtime): valores portados de `dashboard-mock-data.ts`; série de IA gerada pela mesma fórmula `sin`. |

---

## Requirement Traceability

| ID | Requisito | Verificação |
|---|---|---|
| DAO-01 | `GET /admin/dashboard` retorna `{ kpis, mrrSeries, aiCostSeries, infraCostSeries }` | e2e + controller unit |
| DAO-02 | `kpis` no shape camelCase de 9 campos; séries no shape `{month,value}` / `{date,value}` / `{month,actual?,forecast?}` | unit (mock repo) |
| DAO-03 | Endpoint restrito a `mjv-admin` (401/403 conforme irmãos) | controller unit (RolesGuard) |
| DAO-04 | Repositório mock isolado atrás de `DASHBOARD_REPOSITORY` (porta DI), marcado `@mock` | unit |
| DAO-05 | `useAdminDashboard` consome o endpoint, mapeia `kpis` camelCase→snake_case e devolve `{ data, loading, error }` | mapper unit |
| DAO-06 | `AdminDashboard` repontado p/ `useAdminDashboard` (1 fetch); charts inalterados | typecheck + manual |
| DAO-07 | 4 constantes `MOCK_*` de dashboard e os 4 hooks antigos removidos do front; tipos preservados | typecheck |

---

## Contrato da API (fonte da verdade p/ backend e frontend)

```
GET /app/admin/dashboard
Auth: x-tenant-id (qualquer) + x-app-roles ∋ mjv-admin
200 →
{
  "kpis": {
    "activeClients": 2, "trialClients": 1, "pausedClients": 1,
    "mrrBrl": 64200, "mrrChangePct": 12,
    "aiCostBrl": 21680, "aiCostPctOfMrr": 33.8,
    "marginBrl": 42520, "marginPct": 66.2
  },
  "mrrSeries":     [ { "month": "mai/2025", "value": 24000 }, ... 12 itens ],
  "aiCostSeries":  [ { "date": "2026-04-01", "value": 612 }, ... 28 itens ],
  "infraCostSeries": [
    { "month": "nov/2025", "actual": 7800 }, ...,
    { "month": "abr/2026", "actual": 12300, "forecast": 12300 },
    { "month": "mai/2026", "forecast": 13100 }, ...
  ]
}
```

Mock = porte de `MOCK_DASHBOARD_KPIS`/`MOCK_MRR_SERIES`/`MOCK_AI_COST_SERIES`/`MOCK_INFRA_COST_SERIES` (`apps/web/src/mocks/dashboard-mock-data.ts`) em camelCase.

### Mapeamento camelCase (API) → snake_case (UI) — só `kpis`

| API (camelCase) | UI (`DashboardKpis`, snake_case) |
|---|---|
| `activeClients` | `active_clients` |
| `trialClients` | `trial_clients` |
| `pausedClients` | `paused_clients` |
| `mrrBrl` | `mrr_brl` |
| `mrrChangePct` | `mrr_change_pct` |
| `aiCostBrl` | `ai_cost_brl` |
| `aiCostPctOfMrr` | `ai_cost_pct_of_mrr` |
| `marginBrl` | `margin_brl` |
| `marginPct` | `margin_pct` |

`mrrSeries`/`aiCostSeries`/`infraCostSeries` → `MrrPoint[]`/`AiCostPoint[]`/`InfraCostPoint[]` sem renomear (campos idênticos).
