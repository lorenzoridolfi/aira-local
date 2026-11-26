# Spec — Consumo da página de Internos (endpoint + wiring)

## Contexto

Na tela **Internos** (`InternalMembersDrillIn` → `OperationsPanel hideBilling`) existe a
seção **Consumo** (`UsageSection` em `apps/web/src/features/tenants/components/OperationsPanel.tsx`),
que lista os **6 meses mais atuais** de consumo interno da MJV. Hoje os dados vêm do mock
de front `MOCK_USAGE_ROWS` (`apps/web/src/mocks/tenant-detail-mock-data.ts`).

Decisão do usuário (discuss):
- **Escopo:** vertical slice completo — criar o endpoint no `api-app` com dado mockado **e**
  ligar o `UsageSection` da página de Internos para consumi-lo via hook (`useFetch`).
- **Modelo do endpoint:** interno/global (sem tenant) — `GET /admin/internals/usage`.
  O drill-in de Cliente (`ClienteMembersDrillIn`, com `tenantId`) **não** é tocado: segue no
  mock até ganhar seu próprio endpoint tenant-scoped (follow-up).

## Dado apresentado no front (contrato)

`UsageRow` (UI, snake_case): `{ month, tokens, cost_brl, personas, interviews }`.
6 linhas, ordenadas do mês mais recente para o mais antigo. Os totais (tokens, custo,
personas, entrevistas) são **calculados no front** via `reduce` — o backend devolve só as linhas.

## Requisitos

- **R1** — `GET /admin/internals/usage` retorna os 6 meses mais atuais de consumo interno,
  mockados no backend, em camelCase (`{ month, tokens, costBrl, personas, interviews }`).
- **R2** — Endpoint protegido por `RolesGuard` + `@Roles('mjv-admin')` (mesma política dos
  demais endpoints `/admin/*`).
- **R3** — Resposta no envelope `{ items: InternalUsageMonth[] }`, ordenada do mês mais
  recente para o mais antigo, limitada a 6.
- **R4** — Front: hook `useInternalUsage().loadData()` consome `/app/admin/internals/usage`,
  mapeia camelCase→snake_case na borda (`mapInternalUsage`) e devolve `{ data, loading, error }`.
  **Deve seguir o template canônico `use-admin-dashboard`** (6 elementos obrigatórios — ver
  CONVENTIONS.md › "Data-fetching no web (hooks)" › "Regra — `use-admin-dashboard` é o template
  canônico").
- **R5** ~~`OperationsPanel` ganha prop `internalUsage`~~ — **SIMPLIFICADO (2026-06-05, D-ICE-02):**
  a prop `internalUsage` e o container `UsageSectionMock` foram **removidos**. `OperationsPanel`
  usa sempre `UsageSectionInternal` (`{!hideUsage && <UsageSectionInternal />}`). Consumidores
  que não querem a seção devem passar `hideUsage`.
- **R6** ~~Comportamento do Consumo no drill-in de Cliente permanece inalterado (mock)~~ —
  **OBSOLETO:** com a remoção de `UsageSectionMock`, o drill-in de Cliente também passará a
  renderizar `UsageSectionInternal` (endpoint global) enquanto não existir endpoint tenant-scoped.
- **R7** — Totais continuam calculados no front a partir das linhas recebidas.

## Fora de escopo

- Endpoint tenant-scoped para o Consumo do Cliente.
- Persistência real (Prisma) — mock até existir model de billing/usage.
- Seção Cobrança e Auditoria (seguem mock).

## Gate

`pnpm test` · `pnpm typecheck` · `pnpm lint` (api-app + web).
