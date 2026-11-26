# Spec — Remover sessionStorage do fluxo de criação de pesquisa

**Status:** Aguardando aprovação (não iniciar Execute)
**Tamanho:** Medium (~6 arquivos)
**Origem:** Pedido do usuário — "remover o uso de sessionStorage para criar pesquisa".

## Contexto

O fluxo de criação de pesquisa (quali + briefing/personas) persiste rascunho no
`sessionStorage` em dois pontos:

1. `providers/ReviewContext.tsx` — chave `aira:review-state-v2`: autosave debounced
   (300ms) do `ReviewState` inteiro a cada `setReview()`. Alimenta o `saveStatus`
   ("saving"/"saved"/"error") consumido pelo `SavingIndicator`.
2. `features/review/hooks/use-briefing-draft.ts` — chave `aira:briefing-draft`:
   autosave debounced (500ms) do `BriefingData` no passo de briefing, com toast
   "Rascunho restaurado" e `clearDraft()` no submit.

## Decisões (confirmadas com o usuário)

- **D1 — Escopo:** remover AMBOS os usos (ReviewContext `aira:review-state-v2` +
  briefing-draft `aira:briefing-draft`). Demais usos de session/localStorage
  (auth/tenant/workspaces/chat/tags/profile) ficam **intactos**.
- **D2 — Substituição:** nenhuma. Estado vive só em memória (React). Aceito que um
  refresh (F5) perca o rascunho e que o `ReviewGuard` redirecione para `/` em
  produção. Sem persistência no backend nesta entrega.
- **D3 — Indicador:** remover o `SavingIndicator` e o `saveStatus`/`SaveStatus` do
  `ReviewContext` (passam a não ter o que refletir).

## Requisitos

- **R1** — Nenhuma leitura/escrita em `sessionStorage` no `ReviewContext`
  (`readInitialReview`, `setItem` no `setReview`, `STORAGE_KEY`, timers de save).
- **R2** — `setReview()` apenas atualiza o estado React em memória (sem debounce,
  sem persistência, sem `saveStatus`).
- **R3** — `saveStatus`/`SaveStatus` removidos do contexto; `SavingIndicator`
  removido (componente + uso no `AppLayout`).
- **R4** — `use-briefing-draft.ts` removido; `ReviewAttributesView` passa a usar
  estado de briefing puramente em memória (sem `initialDraft`/`saveDraft`/
  `clearDraft`/`hasDraft`, sem toast "Rascunho restaurado").
- **R5** — App compila (typecheck), lint limpo e a suíte de testes passa. Ajustar
  `QualiResearchView.test.tsx` se ele depender de persistência/saveStatus.
- **R6** — Sem `sessionStorage` órfão referenciado no fluxo de criação; nenhum
  import quebrado para os símbolos removidos.

## Fora de escopo

- Persistência no backend / autosave server-side.
- `SaveStatus` local do `ProfileForm.tsx` (independente — não tocar).
- Outros usos de session/localStorage (AuthProvider, TenantProvider, workspaces,
  chat, tags-store, LanguageProvider, settings).

## Riscos / Consequências

- **Refresh reseta o fluxo** em produção (ReviewGuard barra `review === null`).
  Comportamento aceito (D2). Em dev permanece OK pois o contexto é seeded com mock.
- Possível teste assumindo restauração de rascunho ou `saveStatus` — tratar em R5.
