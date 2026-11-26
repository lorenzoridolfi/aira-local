# Quick Task 005: Página /personas não deve buscar a lista completa de personas

**Date:** 2026-07-03
**Status:** Done

## Description

A home de `/personas` (`HomePersonasView`) só precisa da lista de grupos, mas o
grid compartilhado (`SyntheticUsersGrid`) chamava `usePersonas()` sem argumento
em toda montagem, disparando `GET /personas` (lista completa) desnecessariamente.

## Files Changed

- `apps/web/src/features/synthetic-users/hooks/use-personas.ts` — `usePersonas` ganhou opção `enabled` (mesmo padrão de `usePersonaGrupos`), permitindo pular o fetch.
- `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx` — troca `usePersonas()` por `usePersonas(viewedCluster?.id, { enabled: !!viewedCluster })`: só busca personas (escopadas ao grupo) quando o modal de um grupo é aberto.

## Verification

- [x] Typecheck (`tsc --noEmit`) sem erros nos arquivos alterados.
- [ ] Teste unitário `use-personas.test.ts` não pôde ser rodado — ambiente vitest/jsdom quebrado (`Cannot find module 'undici/lib/handler/wrap-handler.js'`), confirmado pré-existente via `git stash` (mesmo erro sem a mudança). Reexecutar quando o ambiente for corrigido.
- [ ] Manual: abrir `http://localhost:5173/personas`, checar aba Network — só `GET /personas/grupos`, sem `GET /personas`; abrir um card e confirmar modal com personas certas.

## Effect

Efeito colateral aceito: avatares "com rosto real" nos cards do grid caem no
fallback genérico (já existente em `AvatarGroup`), já que `allPersonas` só é
populado quando um grupo específico está com o modal aberto.

## Commit

Pendente.
