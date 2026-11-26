# Tasks — internos-auditoria-paginacao

**Status:** concluído · **Data:** 2026-06-06

## T1 — Migration Prisma: adicionar actorRole ao InternalAudit

**Where:** `apps/api-app/prisma/schema.prisma` + nova migration
**Reqs:** IAP-01
**Done when:** `actorRole String @default("mjv-admin")` no model `InternalAudit`; migration SQL gerada com `ALTER TABLE internal_audits ADD COLUMN actor_role TEXT NOT NULL DEFAULT 'mjv-admin'`
**Tests:** nenhum (DDL) — verificar com `prisma migrate status`
**Status:** done

## T2 — Entidade InternalAudit: adicionar actorRole

**Where:** `apps/api-app/src/domain/internal-audit/internal-audit.entity.ts` + `internal-audit.ts`
**Reqs:** IAP-02
**Depends:** T1
**Done when:** `InternalAuditProps.actorRole: string`; `InternalAudit.create()` recebe `actorRole` com default `'mjv-admin'`; getter `actorRole` exposto
**Tests:** ajustar specs unitários existentes se houver
**Status:** done

## T3 — Repositório: filtro actorRole LIKE 'mjv-%'

**Where:** `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts`  
          `apps/api-app/src/domain/internal-audit/internal-audit.repository.ts`
**Reqs:** IAP-03
**Depends:** T2
**Done when:** `findPaginated` passa `where: { actorRole: { startsWith: 'mjv-' } }` no Prisma; `toProps` mapeia `actorRole`; mock repository atualizado com campo
**Tests:** ajustar spec do repositório mock se existir
**Status:** done

## T4 — Use Cases: adicionar actorRole nos inputs e saves

**Where:**
- `apps/api-app/src/application/customer/create-customer.usecase.ts`
- `apps/api-app/src/application/customer/update-customer.usecase.ts`
- `apps/api-app/src/application/mjv-assignment/update-mjv-member-role.usecase.ts`
- `apps/api-app/src/application/mjv-assignment/enable-internal-member.usecase.ts`
- `apps/api-app/src/application/mjv-assignment/disable-internal-member.usecase.ts`
**Reqs:** IAP-04
**Depends:** T2
**Done when:** todos os inputs ganham `actorRole?: string`; `InternalAudit.create()` recebe `actorRole: input.actorRole ?? 'mjv-admin'`
**Tests:** ajustar specs unitários (create-customer, update-mjv-member-role)
**Status:** done

## T5 — Controllers: extrair actorRole de req.user.roles

**Where:** controllers que chamam os usecases de T4
- `apps/api-app/src/presentation/admin/customers/customers.controller.ts`
- `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`
**Reqs:** IAP-05
**Depends:** T4
**Done when:** helper `extractMjvRole(roles: string[])` inline ou local extrai primeiro item `mjv-*` de `req.user.roles`; passado como `actorRole` no input dos usecases
**Tests:** ajustar specs de controller (internals.controller.spec.ts, equivalentes)
**Status:** done

## T6 — Endpoint: aceitar page/limit + retornar total

**Where:** `apps/api-app/src/presentation/admin/internals/internals.controller.ts`
          `apps/api-app/src/application/internal-audit/get-internal-audit.usecase.ts`
**Reqs:** IAP-06, IAP-07
**Depends:** T3
**Done when:** controller valida `page`/`limit` via Zod (reutilizar `ListAuditEventsSchema` ou schema local); `GetInternalAuditUseCase.execute(input: {page, limit})` repassa para `findPaginated`; resposta `{ items, total, page, limit }`
**Tests:** `internals.controller.spec.ts` — adicionar casos page=1/limit=10
**Status:** done

## T7 — Frontend: hook paginado useInternalAuditPaginated

**Where:** `apps/web/src/features/admin/hooks/use-internal-audit.ts`
**Reqs:** IAP-08
**Depends:** T6
**Done when:** `useInternalAuditPaginated(open: boolean, pageSize: number)` retorna `{ items, total, loading, error, hasMore, loadMore }` — análogo a `useGlobalAuditEventsPaginated`; `useInternalAudit` original mantido (usado em outros lugares)
**Tests:** nenhum unitário novo (hook de fetch — coberto por typecheck)
**Status:** done

## T8 — Frontend: AuditSectionInternal com infinite scroll

**Where:** `apps/web/src/features/tenants/components/OperationsPanel.tsx`
**Reqs:** IAP-09
**Depends:** T7
**Done when:** `AuditSectionInternal` usa `useInternalAuditPaginated`; IntersectionObserver no último item da lista dispara `loadMore()`; spinner de carregamento ao fundo; `key={auditRefreshKey}` migrado para o componente resetar ao abrir
**Tests:** typecheck ✓
**Status:** done
