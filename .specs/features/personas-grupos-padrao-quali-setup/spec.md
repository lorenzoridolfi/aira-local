# Spec — Aplicar o padrão do hook `usePersonaGrupos` em /quali/setup

## Problema

A spec `personas-grupos-fetch-unico` reescreveu `usePersonaGrupos` no estilo
`useInternalMembers` (estado de busca **dentro** do hook: `search`/`setSearch`/
`filteredGrupos`) e migrou a home `/personas` (`HomePersonasView`) para esse padrão.
Aquela spec deixou `/quali/setup` **explicitamente fora de escopo**.

Em `/quali/setup` (`QualiResearchView` → `PersonasStep`) o hook ainda é consumido
no padrão antigo:

- `QualiResearchView.tsx:88` destrutura só `grupos/loading/error/refetch` —
  ignora `search`/`setSearch`/`filteredGrupos`.
- `PersonasStep.tsx:33` mantém um `useState('')` de busca próprio e
  `PersonasStep.tsx:38-44` refaz a filtragem (`useMemo` por label/descrição) — uma
  **duplicação** do que o hook já provê.

## Decisão (confirmada com o usuário)

Alinhar o consumo de `/quali/setup` ao mesmo padrão da `HomePersonasView`: a busca
e a lista filtrada vêm do hook; `PersonasStep` deixa de ter estado/filtragem
próprios e passa a receber `search`/`onSearchChange`/lista filtrada por prop.

## Escopo

- **Apenas** a rota `/quali/setup` (`QualiResearchView` + `PersonasStep`).
- **Não** alterar o hook `usePersonaGrupos` (já está no padrão).
- **Não** alterar `HomePersonasView`, `SyntheticUsersGrid`, `/personas/selection`
  nem a home quali (comportamento preservado).

## Requisitos

- **R1** — `QualiResearchView` passa a destruturar `search`, `setSearch` e
  `filteredGrupos` do `usePersonaGrupos()`; `grupos` (lista bruta) segue usado para
  `selectedGroups`/`commitPersonas` (semântica inalterada).
- **R2** — `PersonasStep` remove o `useState` de `search` e o `useMemo` de
  filtragem; recebe a lista já filtrada e o par `search`/`onSearchChange` por prop.
- **R3** — Comportamento visível idêntico: o `FilterToolbar` filtra os cards por
  label/descrição; o `SyntheticUsersEmptyState` aparece quando a lista filtrada está
  vazia; "Limpar filtros" zera a busca.
- **R4** — Nenhuma requisição nova a `/personas/grupos` é introduzida (continua a
  única chamada do `QualiResearchView`).

## Arquivos afetados

- `apps/web/src/features/quali-research/QualiResearchView.tsx` — destrutura
  `search`/`setSearch`/`filteredGrupos`; repassa ao `PersonasStep`.
- `apps/web/src/features/quali-research/steps/PersonasStep.tsx` — remove
  estado/filtragem local; consome props.

## Verificação

- `/quali/setup` segue listando e filtrando os grupos pela busca.
- Selecionar persona e avançar para o step seguinte continua funcionando.
- `pnpm typecheck`/lint sem novos erros.
