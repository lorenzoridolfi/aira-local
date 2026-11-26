# Tasks — Home sem AI Squads

| # | Task | Depende | Cobre |
|---|---|---|---|
| T1 | `--brand-spark` no `tailwind-preset.css`: `:root` (light), bloco dark e `@theme` (`--color-brand-spark`). Valor do mock: `oklch(72% 0.23 318)`. | — | R7 |
| T2 | Portar `HomeHeroOrbit.css` do mock para `src/features/home/components/`. Conferir que todo token usado (`--muted`, `--background`, `--brand-spark`) existe no preset do `apps/web`. | T1 | R1, R7 |
| T3 | Portar `HomeHeroOrbit.tsx`. Usa `cn` (`@/lib/utils`) e `generateAvatar` (`@/lib/avatar`) — os dois já existem e a assinatura é idêntica à do mock. `aria-hidden` + `data-testid="home-hero-orbit"`. | T2 | R1, R6 |
| T4 | `HomeView.tsx`: early return quando `!canUseAiSquad` — órbita + título + apoio, botão "Rodar pesquisa" sob `useCanUseFeature("personas_sinteticas")`, `PromptBar` no rodapé → `/chat`. Remover o ramo do aviso `COPY.revoked.aiSquad` e o `disabled` da barra do squad (o `canUseAiSquad` no `onSubmit` deixa de ser necessário no ramo de cima). | T3 | R1–R5 |
| T5 | `HomeView.test.tsx`: trocar o `vi.mock` de `useCanUseFeature` por um mock **por chave** (`key === "ai_squad" ? ... : key === "personas_sinteticas" ? ... : true`) — o mock de hoje devolve o mesmo booleano para toda chave e faria o teste do R3 passar sem provar nada. Reescrever o `describe("AI Squad revogado")` (3 casos viram obsoletos: barra desabilitada, submit sem navegação, motivo abaixo da barra) e cobrir R1–R5. | T4 | verificação |
| T6 | Atualizar `feature-flags-tools.md`: a regra 7 passa a descrever o que está no código, e a tabela "Onde está no código" ganha o caminho real do `HomeHeroOrbit` no `apps/web`. | T4 | — |

**Gate (após T5):** `pnpm --filter web test -- src/features/home`, `tsc -b` e `lint` sem erro novo.

## Resultado (21/09/2026)

Todas as 6 tasks feitas. Verificação:

- `vitest run src/features/home` — 23 passed (3 arquivos), sendo 13 na `HomeView`.
- **Mutação**, porque suíte verde não prova gate: `{canUsePersonas && (` → `{true && (`
  mata exatamente 1 teste (o do R3); `if (!canUseAiSquad)` → `if (false)` mata 6.
- `tsc -b --force` — 0 erros.
- `vite build` — ok; no bundle saem `.text-brand-spark{color:var(--brand-spark)}`,
  o `--brand-spark` nos dois modes e as regras `.orbit-*`.
- Suíte completa do web: **2 falhas PRÉ-EXISTENTES** em
  `src/features/aira-squad/library/SquadSessionCard.test.tsx` ("Ideation workshop"
  não está no card), vindas do `68081f87`. Nada mais vermelho: 3537 passed.
- `lint` **não rodou**: o `eslint` não está instalado neste checkout
  (`node_modules/.bin/eslint` ausente) — falta anterior à mudança.
