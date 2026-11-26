# Summary — Quick Task 018

## O que era

Os chips "Usado por" do painel de detalhe do doc (`KnowledgeDocPanel`) apareciam repetidos.
O painel não tinha defeito: ele renderiza o array `usedBy` que recebe.

A origem é `knowledgeUsedBy` em `LibraryView.tsx`, que concatenava `squads` (seed do backend,
`GET /squad/catalog/squads`) com `librarySquads` (corpus, `mocks/squad-screen-data.json`) sem
unificar por id. O squad `squad-opportunity-committee` está nas DUAS, com os mesmos
`knowledgeIds` — `k-res-conjunta-of`, `k-panorama-pix`, `k-benchmark-neobancos` — e com nomes
de exibição diferentes: "Ranking de oportunidades" (seed) e "Comitê de Oportunidades" (corpus).
Logo, cada um desses 3 docs rendia 2 chips para a MESMA entidade.

O lado dos perfis já estava correto: `squadExpertPool` unifica por id num `Map`.

## O que mudou

`LibraryView.tsx` — `knowledgeUsedBy` passou a:
1. unificar `squads` + `librarySquads` num `Map` por id, com o **corpus por último** (vence, mesma
   disciplina de `squadExpertPool`/`profilesForDisplay`, e é o nome que a aba Squads exibe);
2. deduplicar a lista final de rótulos (`new Set`) — o rótulo é a `key` do `.map` no
   `KnowledgeDocPanel`, então nomes iguais de entidades distintas dariam duplicate key no React.

Corrige os dois consumidores da função de uma vez: os chips e o aviso de vínculos ao apagar um doc
(`KnowledgeExplorer.tsx:352`).

## Verificação

Os 2 testes novos foram rodados ANTES do fix e falharam com o defeito exato:

```
squad presente nas duas coleções rende UM vínculo, com o nome do corpus
  expected [ 'Ranking de oportunidades', 'Comitê de Oportunidades' ] to deeply equal [ 'Comitê de Oportunidades' ]
entidades distintas de mesmo nome rendem um único vínculo
  expected [ 'Comitê', 'Comitê', 'Comitê' ] to deeply equal [ 'Comitê' ]
```

Depois do fix:

- `vitest run src/features/aira-squad/LibraryView.test.tsx` — **56 passed** (54 antes + 2 novos)
- `vitest run src/features/knowledge` — **31 passed** (5 arquivos)
- `pnpm exec tsc -b` — **0 erros**

## Decisão do usuário

Quando o mesmo squad tem nomes diferentes nas duas coleções, o chip mostra o nome do **corpus**.

## Commit

Branch `fix/usado-por-badges-repetidas` — commit único
`fix(web): dedupe os vínculos "Usado por" por id de squad`
