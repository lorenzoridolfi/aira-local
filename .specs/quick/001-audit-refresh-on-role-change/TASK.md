# Quick Task 001: Recarregar auditoria ao alterar role de interno

**Data:** 2026-06-05
**Status:** Done

## Description

Na página `/settings/internals`, após a alteração de role de qualquer membro interno (via toggle ou
dropdown), o sistema deve recarregar automaticamente **somente** a seção de auditoria — sem refetch
da lista de membros, paginação, consumo ou qualquer outro elemento da tela.

## Context

- Página: `InternalMembersDrillIn` (`apps/web/src/features/settings/components/InternalMembersDrillIn.tsx`)
- Painel de auditoria: `AuditSectionInternal` dentro de `OperationsPanel`
  (`apps/web/src/features/tenants/components/OperationsPanel.tsx`)
- Fetch de auditoria: `useInternalAudit` → `useFetch` (`features/admin/hooks/use-internal-audit.ts`)
- O `useFetch` usa `fetchedKeyRef` para evitar re-fetch da mesma `(url, token)` — não expõe refetch.
- Role change ocorre em dois handlers: `handleChangeRole` e `handleToggleRole`.

## Approach

Adicionar prop `auditRefreshKey?: number` ao `OperationsPanel`. Passá-la como `key` para o
componente `AuditSectionInternal` — o `key` do React força remount, zerando o `fetchedKeyRef` do
`useFetch` e disparando novo GET. O `InternalMembersDrillIn` mantém um estado `auditRefreshKey`
(número) e o incrementa após cada role change bem-sucedido.

Por que key e não refetch?: mudança mínima, zero plumbing extra de callbacks, consistente com o
padrão existente (remount = reset limpo). O accordion de auditoria colapsa ao remount, mas isso é
aceitável — o usuário acabou de fazer uma ação e espera ver dados atualizados.

## Files Changed

- `apps/web/src/features/tenants/components/OperationsPanel.tsx`
  — adicionar `auditRefreshKey?: number` à interface `Props`; passar como `key` no `<AuditSectionInternal>`
- `apps/web/src/features/settings/components/InternalMembersDrillIn.tsx`
  — adicionar estado `auditRefreshKey`; incrementar após sucesso em `handleChangeRole` e `handleToggleRole`; passar para `<OperationsPanel>`

## Verification

- [ ] Alterar role de um membro interno → seção "Auditoria" exibe spinner breve e recarrega
- [ ] Lista de membros, filtros de role, paginação e seção "Consumo" permanecem intocados após a alteração
- [ ] Alterar role novamente → auditoria recarrega uma segunda vez (key incrementa)
- [ ] `pnpm --filter web typecheck` limpo

## Commit

_(a preencher após implementação)_
