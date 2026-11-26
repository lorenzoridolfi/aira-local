# Tasks — Remover sessionStorage do fluxo de criação de pesquisa

**Status:** ✅ Concluído (T1–T4). Aprovado e executado.

Gate global (rodar em `apps/web` ao final): `pnpm typecheck` + `pnpm lint` + `pnpm test`.

**Resultado do gate:**
- `typecheck` — ✅ passou (sem erros).
- `test` — ✅ testes do escopo passam (quali-research/review/objectives, 8/8). Suíte
  completa: 4 falhas, todas PRÉ-EXISTENTES e flaky (baseline da árvore limpa tem 5);
  nenhuma toca o fluxo alterado (`use-internal-members`, `useCanUseFeature`,
  `CreateTenantModal`, `use-knowledge-uploads`).
- `lint` — ⚠️ não executável: `apps/web` não tem `eslint.config.*` e o binário eslint
  não está linkado no `.bin` (condição pré-existente do checkout, não da mudança).

---

## T1 — Remover persistência e saveStatus do ReviewContext  → R1, R2, R3
- **Onde:** `apps/web/src/providers/ReviewContext.tsx`
- **O quê:**
  - Remover `STORAGE_KEY` + comentário de version-bump (l.131-134).
  - Remover `readInitialReview()` (l.142-151); inicializar `useState` do review com
    `null` (mantendo o seed de mock em dev, se houver — verificar como o mock é
    aplicado antes de alterar).
  - Em `setReview()` (l.174-191): remover `setSaveStatus`, o `setTimeout` de save,
    o `sessionStorage.setItem` e os timers `saveTimerRef`/`clearStatusTimerRef`.
    Manter apenas `setReviewInternal(state)`.
  - Remover `type SaveStatus` (l.93), `saveStatus` da interface do contexto (l.124),
    o `useState` de `saveStatus` (l.161) e a chave `saveStatus` no value (l.317).
  - Remover refs `saveTimerRef`/`clearStatusTimerRef` e qualquer cleanup associado.
- **Done when:** sem referências a `sessionStorage`/`saveStatus`/`SaveStatus` no
  arquivo; `setReview` é setter puro em memória; typecheck do arquivo OK.

## T2 — Remover o SavingIndicator  → R3
- **Depends on:** T1 (saveStatus deixa de existir no contexto)
- **Onde:** deletar `apps/web/src/components/shared/SavingIndicator.tsx`;
  editar `apps/web/src/layouts/AppLayout.tsx` (remover import l.8 e uso l.227).
- **Done when:** nenhuma referência a `SavingIndicator` no código; AppLayout compila.

## T3 — Remover o briefing draft (sessionStorage)  → R1, R4
- **Onde:** deletar `apps/web/src/features/review/hooks/use-briefing-draft.ts`;
  editar `apps/web/src/features/review/ReviewAttributesView.tsx`:
  - remover import e destructure `useBriefingDraft` (l.17, l.48);
  - estado inicial do `briefing` (l.52-72): remover o ramo `if (initialDraft)`;
  - remover o efeito do toast "Rascunho restaurado" (l.74-80);
  - remover o efeito de autosave `saveDraft(briefing)` (l.82-86);
  - remover a chamada `clearDraft()` (l.151).
- **Done when:** `ReviewAttributesView` usa briefing só em memória; sem imports
  quebrados; sem `sessionStorage` no fluxo de briefing.

## T4 — Ajustar testes e validar gate  → R5, R6
- **Depends on:** T1, T2, T3
- **Onde:** `apps/web` — focar em `features/quali-research/QualiResearchView.test.tsx`
  e quaisquer testes que assumam persistência/`saveStatus`/restauração de rascunho.
- **O quê:** rodar `pnpm typecheck && pnpm lint && pnpm test`; corrigir asserts que
  dependiam do comportamento removido (não enfraquecer cobertura legítima).
- **Done when:** typecheck + lint + testes verdes; nenhum símbolo removido referenciado.

---

## Ordem sugerida
T1 → (T2 ∥ T3) → T4. T2 e T3 são independentes entre si após T1.
