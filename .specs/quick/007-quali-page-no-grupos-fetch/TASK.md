# Quick Task 007: /quali não deve disparar GET /personas/grupos no load

**Date:** 2026-07-03
**Status:** Done

## Description

`HomeQualiView` (rota `/quali`) renderizava `SyntheticUsersGrid` sem passar a
prop `grupos`, então o grid disparava seu próprio `GET /personas/grupos`
(`usePersonaGrupos({ enabled: grupos === undefined })`) mesmo com
`showClusters={false}`. O único consumidor interno de `apiGrupos`
(`handleViewQuali`, `SyntheticUsersGrid.tsx:302`) é código morto nessa rota —
`onOpenResearch` é sempre passado por `HomeQualiView`, então o `onView`
efetivo nunca é `handleViewQuali`.

## Files Changed

- `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx` — adiciona `grupos={[]}` ao `<SyntheticUsersGrid>`, desligando o fetch interno via o gate `enabled: grupos === undefined` já existente.

## Verification

- [x] `tsc --noEmit` sem erros.
- [ ] Manual: abrir `http://localhost:5173/quali`, checar aba Network — sem `GET /personas/grupos`; `/personas` e `/quali/setup` continuam funcionando (não tocados).

## Commit

Pendente.
