# Context — decisões de gray areas (Monitoramento de uso por cliente)

Decisões capturadas do usuário durante a fase Specify (2026-06-03).

## 1. Estratégia de mock para campos sem origem no Prisma

**Decisão:** Backend devolve o **shape completo** (`TenantUsageRow`), com campos reais do Prisma + placeholders mockados (determinísticos) para os ausentes. O frontend passa a consumir direto e remove a lógica de mock local.

**Por quê:** Contrato estável — quando o dado real chegar (onda de billing/usage), só muda a origem no backend, sem mexer no frontend. Evita espalhar lógica de mock no client.

**Campos reais (Prisma):** `tenant_id`, `tenant_name`, `tenant_slug`, `status` (map `active|trial|disabled`→`ativo|trial|pausado`), `plan_id`, `members_used` (`_count.users`), `seats_limit` (`plan.seats`), `workspaces_used` (`_count.workspaces`), `ai_tokens_limit` (`plan.tokens`), `storage_limit_gb` (`plan.storageGb`), `created_at`.

**Campos mockados no backend (sem origem persistida):** `avatar_url`, `paused_reason` (derivável parcialmente de `disabledAt`), `ai_cost_brl`, `mrr_brl`, `margin_brl`, `workspaces_limit`, `personas_this_month`, `interviews_this_month`, `ai_tokens_consumed`, `ai_tokens_breakdown`, `storage_used_gb`, `last_activity_at`, `next_renewal_at`, `health_score`, `payment_status`, `pending_invites`, `active_jobs`.

**Regra do mock:** determinístico por `tenant_id` (seed estável), com invariantes coerentes (`margin = mrr - ai_cost`, `tokens_consumed <= tokens_limit`, breakdown soma ≈ consumido). Isolar em função/módulo marcado `// @mock` para troca futura fácil.

## 2. Filtros, busca e ordenação

**Decisão:** Mover **filtros + busca + ordenação para o servidor** (query params), aplicados antes da paginação.

**Por quê:** Com paginação 10/10, filtrar/ordenar client-side só veria a página atual — quebraria a semântica dos controles existentes (`UsageFilters`).

**Ressalva honesta:** filtros/ordenação sobre campos **mockados** (custo IA, margem, health, payment, `onlyIssues`) operam sobre os valores mock determinísticos — não são dado real ainda. Status e busca por nome são filtros reais. Documentar isso para não dar falsa impressão de dado vivo.

## 3. Rota do endpoint

**Decisão:** `GET /admin/customers/usage` — estende o `CustomersController` existente (`apps/api-app/src/presentation/admin/customers`).

**Por quê:** Reaproveita módulo, `RolesGuard` e wiring já prontos. Frontend chama via gateway `/app/admin/customers/usage`.

## Referências de código (descobertas na exploração)

- Frontend lista hoje: `apps/web/src/providers/TenantsProvider.tsx` → `apiFetch('/app/admin/customers')`; mapeia `CustomerDto`→`Tenant`.
- Hook da tab usage: `apps/web/src/features/admin/hooks/use-uso-global.ts` (`useTenantsUsage`) — hoje mapeia `useTenants` zerando métricas.
- Mock atual: `apps/web/src/mocks/tenants-usage-mock-data.ts` (`TenantUsageRow`, `MOCK_TENANTS_USAGE`).
- Tabela: `apps/web/src/features/settings/components/uso-global/UsageTable.tsx`; filtros: `UsageFilters.tsx`; container: `UsoGlobalView.tsx`.
- Padrão de paginação backend (espelhar): `apps/api-app/src/application/workspace/list-workspaces.usecase.ts`, `prisma-workspace.repository.ts`, `presentation/workspaces/dto/list-workspaces.dto.ts` (envelope `{ data, total, page, limit }`, Zod `page/limit`).
- Slice de customer existente: `presentation/admin/customers/customers.controller.ts`, `application/customer/list-customers.usecase.ts`, `domain/customer/customer-account.entity.ts`, `infrastructure/persistence/prisma-customer.repository.ts`.
- RolesGuard / `@Roles('mjv-admin')`: `apps/api-app/src/common/guards/roles.guard.ts`, `common/roles.ts`.
- Prisma models: `apps/api-app/prisma/schema.prisma` — `Tenant`, `User`, `Workspace`, `Plan (seats, storageGb, tokens)`, `MjvCustomerAssignment`.
