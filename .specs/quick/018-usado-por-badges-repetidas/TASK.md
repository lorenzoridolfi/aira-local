# Quick Task 018: "Usado por" lista o mesmo squad duas vezes

**Date:** 2026-08-25
**Status:** Done

## Description

No painel de detalhe do doc (`KnowledgeDocPanel`), a linha "Usado por" mostra chips
repetidos porque a fonte dos vínculos (`knowledgeUsedBy`, em `LibraryView`) concatena
`squads` (seed do backend) com `librarySquads` (corpus do JSON) **sem deduplicar por id**.

Causa confirmada nos dados: o squad `squad-opportunity-committee` existe nas DUAS coleções
com os mesmos `knowledgeIds` (`k-res-conjunta-of`, `k-panorama-pix`, `k-benchmark-neobancos`),
e com nomes de exibição DIFERENTES — "Ranking de oportunidades" (seed, `aira-squad-mock-data.ts:1049`)
e "Comitê de Oportunidades" (corpus, `mocks/squad-screen-data.json`). Logo, cada um desses
3 docs rende 2 chips para a MESMA entidade.

O lado dos perfis já não duplica: `squadExpertPool` unifica por id num `Map`. O lado dos
squads é o único sem essa disciplina.

Efeito colateral do mesmo defeito: `KnowledgeDocPanel` usa `key={label}` no `.map` — dois
rótulos iguais dariam duplicate key no React. Deduplicar na origem fecha os dois.

## Approach

Em `knowledgeUsedBy`, unificar `squads` + `librarySquads` por `id` num `Map` (corpus por
último = corpus vence, mesma convenção já usada em `squadExpertPool` e `profilesForDisplay`),
e deduplicar a lista final de rótulos — dois nomes idênticos são ruído visual e quebram a
`key` do painel, ainda que venham de entidades distintas.

## Files Changed

- `apps/web/src/features/aira-squad/LibraryView.tsx` — dedupe em `knowledgeUsedBy`
- `apps/web/src/features/aira-squad/LibraryView.test.tsx` — teste de regressão

## Verification

- [x] Teste novo: squad presente nas duas coleções com o MESMO id rende UM chip, com o
      nome do corpus (não o do seed) — falha antes do fix
- [x] Teste novo: dois squads de ids distintos com o MESMO nome rendem UM chip
- [x] Teste existente "o 'Usado por' enxerga squads e perfis do corpus" segue verde
- [x] `pnpm --filter @aira/web test -- LibraryView` verde
- [x] `pnpm --filter @aira/web exec tsc -b --noEmit` sem erro novo

## Commit

Branch `fix/usado-por-badges-repetidas` — commit único
`fix(web): dedupe os vínculos "Usado por" por id de squad`
