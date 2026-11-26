# Quick Task 006: usePersonaGrupos segue o padrão loadData() de useAdminDashboard

**Date:** 2026-07-03
**Status:** Done

## Description

Alinhar `usePersonaGrupos` ao padrão já estabelecido em `features/admin/hooks/`
(`useAdminDashboard`, `useCustomerOverview`, `useSystemErrorsPaginated`, etc.):
o hook retorna `{ loadData() }`, e a chamada real ao `useFetch` fica dentro de
`loadData`, disparada quando o consumidor invoca `.loadData()`. Pura indireção
de estrutura — nenhum comportamento (fetch, search, refetch, gate `enabled`)
foi alterado.

## Files Changed

- `apps/web/src/features/synthetic-users/hooks/use-personas.ts` — `usePersonaGrupos` agora retorna `{ loadData(): UsePersonaGruposResult }`; corpo original movido para dentro de `loadData`.
- `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx:46` — `usePersonaGrupos()` → `usePersonaGrupos().loadData()`.
- `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx:260` — idem, mantendo `{ enabled: grupos === undefined }`.
- `apps/web/src/features/quali-research/QualiResearchView.tsx:96` — idem.
- `apps/web/src/features/users/UsersView.tsx:48` — idem.
- `apps/web/src/features/quali-research/QualiResearchView.test.tsx` — mock de `usePersonaGrupos` atualizado para expor `{ loadData: () => ({...}) }`.

## Verification

- [x] `tsc --noEmit` sem erros em `apps/web`.
- [ ] `eslint`/`vitest` não puderam ser rodados — binários ausentes no ambiente local (`eslint: command not found`; vitest/jsdom quebrado por módulo `undici` ausente), pré-existente e não relacionado a esta mudança.
- [ ] Manual: navegar por `/personas`, `/quali` (setup) e `/users`, conferir que grupos continuam carregando normalmente.

## Commit

Pendente.
