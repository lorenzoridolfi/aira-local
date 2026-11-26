# Baseline do web (T0, trilha web)

**Commit:** `1566db69` (docs(specs): ferramentas só no tenant) — cópia limpa de `apps/web` por `git archive`, com os mesmos `node_modules`.
**Data:** 2026-09-30 · Node 24.15.0 · vitest 4.1.5

## `pnpm typecheck` (`tsc --noEmit`)

**0 erros.** (exit 0)

## `pnpm test` (suíte inteira, com outras sessões rodando em paralelo na máquina)

`Test Files 2 failed | 364 passed (366)` · `Tests 8 failed | 4843 passed (4851)` · 420 s

| Arquivo | Teste | Isolado |
|---|---|---|
| `src/features/review/steps/BriefingStep.test.tsx` | BriefingStep — contador do perfil > aparece a partir da metade do limite | **falha** (determinística) |
| `src/features/review/steps/BriefingStep.test.tsx` | BriefingStep — contador do perfil > estourar o limite invalida o campo e trava o CTA | **falha** (determinística) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | a ficha edita e grava o ponto de vista e o raciocínio do card, só em edição | passa (timeout sob carga) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | adicionar fase pede só o nome e abre a fase nova na fila | passa (timeout sob carga) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | o avatar escolhido na biblioteca sobrevive ao Salvar | passa (timeout sob carga) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | salvar um agente avisa que salvou; cancelar não avisa nada | passa (timeout sob carga) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | trocar a aba de agentes com um agente aberto volta aos cards da aba | passa (timeout sob carga) |
| `src/features/aira-squad/studio/compose/ComposeView.test.tsx` | trocar a classe na ficha e salvar leva o agente e a tela para a outra aba | passa (timeout sob carga) |

Conjunto de falhas determinísticas do baseline: **os 2 testes do `BriefingStep.test.tsx`**.
A comparação final é por esse conjunto; falha de timeout sob carga é reconfirmada isolada.

## Final (depois do T17, `c5c3af94`)

- `pnpm typecheck`: **0 erros** (igual ao baseline).
- `pnpm test`: `Test Files 2 failed | 363 passed (365)` · `Tests 9 failed | 4818 passed (4827)` (um arquivo a menos: `plan-impact-copy.test.ts` foi apagado no T15).
  - `BriefingStep.test.tsx` (2): os mesmos do baseline, determinísticos.
  - `ComposeView.test.tsx` (7): timeout de 15 s sob carga; rodado isolado junto com o BriefingStep, o ComposeView passa inteiro (110/112, as 2 falhas são as do BriefingStep).
- **Falhas novas: nenhuma.**
