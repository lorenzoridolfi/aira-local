# Feed "Pagamento" (faturas vencidas) — endpoint dedicado — Specification

> Épico: Monitoramento global (tab=usage) · Perfis: `mjv-admin` · **Irmã de** `monitoramento-erros-sistema` (D-MES-01) e `monitoramento-atividades-recentes` (D-MAR-01)

## Problem Statement

Na tela de monitoramento global (`UsoGlobalView`, tab=usage) há 3 feed cards: **Pagamento**, **Atividades recentes** e **Erros de sistema**. Os dois últimos já foram ligados a endpoints reais dedicados (`GET /admin/audit-events`, `GET /admin/system-errors`). O card de **Pagamento** é o único ainda **100% mockado no frontend**.

**Bug observado pelo usuário:** "o endpoint que deveria trazer dados para preencher o feed card de pagamento não está sendo utilizado — o front-end requisita, mas não utiliza". Diagnóstico confirmado:

- A `UsoGlobalView` dispara `GET /app/admin/customers/usage` (via `useTenantsUsage`, `use-uso-global.ts:96`). Esse retorno **já carrega `payment_status` por tenant** (`tenant-usage-row.entity.ts:64`), mas é consumido **só** pela `UsageTable`.
- O feed card de Pagamento (`BillingFeed.tsx:18`) e o drawer (`FullListDrawer.tsx:66`) **ignoram** esses dados e renderizam o array hardcoded `MOCK_OVERDUE_INVOICES` via `useOverdueInvoices` (`use-dashboard.ts:47`), que é **mock puro, sem fetch**.
- O `customers/usage` não tem granularidade de fatura (`amount_brl`/`days_overdue`/`due_date`/id), então não dá para alimentar o card só com ele.

**Decisão (usuário, 2026-06-03):** criar um **endpoint dedicado** `GET /app/admin/overdue-invoices` (mockado no backend, espelhando o padrão de `system-errors`/`audit-events`) e ligar `useOverdueInvoices` a ele. Preserva `amount_brl`/`days_overdue`/`due_date`.

## Goals

- [ ] `mjv-admin` vê o feed "Pagamento" populado por dados vindos da API (não mais por mock de frontend).
- [ ] Endpoint paginado, restrito a `mjv-admin`, no mesmo contrato dos feeds irmãos.
- [ ] Backend retorna dados **mockados** (não há model de fatura no Prisma), isolados atrás de uma porta DI para troca futura por Prisma sem tocar controller/use-case.

## Out of Scope

| Item | Motivo |
|---|---|
| Model de fatura no Prisma / billing real | Não há modelagem de cobrança; mock determinístico no backend (igual feeds irmãos). |
| ~~UI de "carregar mais" 10-em-10 no drawer~~ | **Feito** (2026-06-03, ver FPV-09 / RN-FPV-005). |
| Remover o `useOverdueInvoices` mock antigo de `use-dashboard.ts` | Mantido como dead code (precedent D-MAR-01/D-MES-01); cleanup deferido. |
| Card de cobrança por-tenant (`BillingView`/`useTenantBilling`) | Outra tela (customer-admin); não é o "feed card" reportado. |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-FPV-001 | O feed "Pagamento" exibe faturas **vencidas** (overdue) agregadas de todos os clientes. |
| RN-FPV-002 | Apenas `mjv-admin` acessa o endpoint (401 sem `x-tenant-id`, 403 sem a role). |
| RN-FPV-003 | Resultado paginado `page`/`limit` (default 1/10, teto 100), envelope `{ data, total, page, limit }`. |
| RN-FPV-004 | Ordenação por **dias em atraso desc** (mais vencida primeiro), determinística. |
| RN-FPV-005 | O modal "ver todos" busca uma **lista nova de 10 itens ao abrir** (página 1) e carrega as demais 10-em-10 via "Carregar mais". |

---

## Requirement Traceability

| ID | Requisito | Verificação |
|---|---|---|
| FPV-01 | `GET /admin/overdue-invoices` retorna envelope paginado `{ data, total, page, limit }` | e2e |
| FPV-02 | Item no shape camelCase `{ id, tenantId, tenantName, amountBrl, dueDate, daysOverdue }` | e2e + unit |
| FPV-03 | Endpoint restrito a `mjv-admin` (401/403 conforme `system-errors`) | e2e |
| FPV-04 | Paginação respeita `page`/`limit`; `limit>100` → 422 `VALIDATION_ERROR` | e2e + dto unit |
| FPV-05 | Repositório mock isolado atrás de `OVERDUE_INVOICE_REPOSITORY` (porta DI), marcado `@mock` | unit |
| FPV-06 | Ordenação por `daysOverdue` desc | unit (mock repo) |
| FPV-07 | `useOverdueInvoices` consome o endpoint e mapeia camelCase→snake_case (`OverdueInvoiceGlobal`) | mapper unit |
| FPV-08 | `BillingFeed` e `FullListDrawer` repontados para o hook conectado | typecheck + manual |
| FPV-09 | Modal "ver todos" pagina 10-em-10: busca página 1 ao abrir + "Carregar mais" acumulativo, contador "X de Y" | typecheck + manual |

---

## Contrato da API (fonte da verdade p/ backend e frontend)

```
GET /app/admin/overdue-invoices?page=1&limit=10
Auth: x-tenant-id (qualquer) + x-app-roles ∋ mjv-admin
200 →
{
  "data": [
    { "id": "INV-...", "tenantId": "tenant-...", "tenantName": "...",
      "amountBrl": 1200, "dueDate": "2026-04-15", "daysOverdue": 14 }
  ],
  "total": 14,
  "page": 1,
  "limit": 10
}
```

Mock = porte dos 14 itens de `MOCK_OVERDUE_INVOICES` (`apps/web/src/mocks/dashboard-mock-data.ts:112`) em camelCase, ordenados por `daysOverdue` desc.
