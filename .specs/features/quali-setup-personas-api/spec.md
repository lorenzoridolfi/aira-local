# Spec — Personas de `/quali/setup` vindas da API

**Feature slug:** `quali-setup-personas-api`
**Escopo:** Medium (2 arquivos, wiring de hook existente)
**Status:** Aguardando aprovação para Execute

## Contexto / Problema

A página `/quali/setup` (componente `QualiResearchView` → step `PersonasStep`) exibe as
personas a partir de dados **hardcoded** (`MOCK_PERSONA_GROUPS` do diretório `src/mocks/`),
e **não** da API. O backend já expõe `GET /personas/grupos` e o frontend já tem o hook
`usePersonaGrupos()` (`features/synthetic-users/hooks/use-personas.ts`), usado em produção
por `HomePersonasView`. O objetivo é trocar o mock pela API real nessa página, seguindo o
mesmo padrão de loading/error/empty já estabelecido em `HomePersonasView`.

O mock **não será deletado** — ainda é consumido por `ResearchView` e `QualiCard`. Apenas
os dois consumidores de `/quali/setup` deixam de importá-lo.

## Decisões (gray areas resolvidas com o usuário)

- **Ordenação:** remover a ordem visual forçada (re-stamp de `generated_at` por IDs de mock
  conhecidos). Usar a ordenação natural do `SyntheticUsersGrid` (`generated_at` DESC), igual
  à `HomePersonasView`.
- **`savedIds`:** **manter** `new Set(["1","4"])` hardcoded no `PersonasStep` (decisão
  explícita do usuário — não há fonte real ainda).

## Requisitos

- **RF-01** — Em `/quali/setup`, a lista de personas (grupos) DEVE ser obtida via
  `usePersonaGrupos()` (`GET /personas/grupos`), não de `MOCK_PERSONA_GROUPS`.
- **RF-02** — Enquanto a requisição está em andamento, a página DEVE exibir o estado de
  loading do `SyntheticUsersGrid` (`isLoading`), em vez de `isLoading={false}` fixo.
- **RF-03** — Em caso de erro, a página DEVE exibir mensagem de erro com ação "Tentar
  novamente" que chama `refetch()`, no mesmo padrão da `HomePersonasView`.
- **RF-04** — Quando não houver grupos (e sem erro/loading), exibir estado vazio coerente
  (reusar `SyntheticUsersEmptyState` ou equivalente já usado na Home).
- **RF-05** — A seleção de personas (`selectedIds`), o `commitPersonas` e o `selectedGroups`
  do `QualiResearchView` DEVEM operar sobre os grupos da API, não sobre o mock. A
  preservação de `personaIds` individuais já presentes no review (vindos de
  `/personas/selection`) DEVE continuar funcionando.
- **RF-06** — O fluxo de bootstrap via `location.state.preSelectedGroupIds` (chegada a
  partir da Home "Iniciar Pesquisa Quali") DEVE continuar funcionando com os grupos da API.
- **RF-07** — A busca/filtro client-side por `label`/`description` no `PersonasStep` DEVE
  continuar funcionando sobre os dados da API.

### Requisitos não-funcionais

- **RNF-01** — Não deletar `src/mocks/persona-groups-mock-data.ts` nem alterar os outros
  consumidores (`ResearchView`, `QualiCard`). Apenas remover os comentários `// @mock` e os
  imports de `MOCK_PERSONA_GROUPS` em `QualiResearchView.tsx` e `PersonasStep.tsx`.
- **RNF-02** — Buscar os grupos **uma única vez**: `QualiResearchView` faz o
  `usePersonaGrupos()` e passa `grupos`/`loading`/`error`/`refetch` para o `PersonasStep`
  via props (evita fetch duplicado, já que o pai precisa dos grupos para `commitPersonas`).
- **RNF-03** — Manter o comportamento de `savedIds` hardcoded `["1","4"]` (decisão do usuário).

## Fora de escopo

- Mudanças no backend `GET /personas/grupos`.
- Migração dos outros consumidores do mock (`ResearchView`, `QualiCard`).
- Exclusão do diretório `src/mocks/`.
- Qualquer alteração na ordenação server-side.

## Verificação (Done when)

- `grep -n "MOCK_PERSONA_GROUPS\|@mock"` em `QualiResearchView.tsx` e `PersonasStep.tsx`
  retorna vazio.
- `/quali/setup` renderiza grupos vindos de `GET /personas/grupos` (loading → dados);
  erro mostra retry; vazio mostra empty state.
- Selecionar uma persona avança para o step `template` com o grupo correto no review.
- Chegada via Home com `preSelectedGroupIds` pré-seleciona os grupos corretos.
- Type-check / lint do app `web` passam.

## Arquivos afetados

- `apps/web/src/features/quali-research/QualiResearchView.tsx`
- `apps/web/src/features/quali-research/steps/PersonasStep.tsx`
