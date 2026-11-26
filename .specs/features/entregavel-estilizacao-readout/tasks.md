# Tasks — `entregavel-estilizacao-readout`

**Baseline da suíte (2026-07-27, antes de qualquer mudança):** `pnpm exec vitest run src/features/aira-squad` → **64 arquivos, 498 testes, 0 falhas**. O gate é *permanecer* em 0 falhas (não há falha pré-existente neste escopo).

| # | Task | Depende de | Requisitos |
|---|---|---|---|
| T1 | Portar o bloco de CSS do entregável para `apps/web/src/index.css` | — | FR-1, FR-2, FR-3 |
| T2 | Validar a paleta categórica nas superfícies do `apps/web` | T1 | FR-7 |
| T3 | Criar o renderer inline de markdown (`readout-inline.tsx`) | — | FR-4, FR-5, FR-6, FR-8 |
| T4 | Ligar o renderer nos slots de texto do `readout-blocks.tsx` | T3 | FR-4, FR-5, FR-8 |
| T5 | Testes RTL do renderer e dos slots | T4 | FR-4, FR-5, FR-6, FR-8 |
| T6 | Gate final: suíte + `tsc` | T1-T5 | FR-9 |

---

## T1 — Portar o bloco de CSS do entregável

**What:** Copiar de `apps/web-demo/src/index.css` as linhas **36-142** para o fim de `apps/web/src/index.css`: o escopo `.deliverable-readout` (tokens `--cat-1..8` + `--q-*`), o bloco `@media print` (A4, `body.readout-printing #root`, `print-color-adjust`, `.readout-chapter`), `.readout-print-host` e a variante `.dark .deliverable-readout`.
**Where:** `apps/web/src/index.css`
**Não trazer:** linhas 145-182 do web-demo (hardening de totem/kiosk — `user-select: none` global, `touch-action`, alvo de 44px). São de outro contexto e afetariam o app inteiro.
**Done when:** `grep` por `--cat-1|--q-apostas|readout-print-host|readout-chapter|readout-printing` em `apps/web/src/index.css` acha as definições; nenhum `var(--cat-N)`/`var(--q-*)` usado em `readout-viz.tsx` fica sem definição.
**Gate:** `pnpm exec vitest run src/features/aira-squad` verde.

## T2 — Validar a paleta nas superfícies do `apps/web`

**What:** A ordem dos steps do web-demo foi validada contra `#fafafd`/`#06070b` **daquele** app. Conferir as superfícies reais do `apps/web` (tokens `--background` claro/escuro do DS) e revalidar a paleta: banda de luminosidade, piso de croma, separação CVD (protan/deutan) entre vizinhos e contraste ≥3:1 sobre a superfície.
**Where:** `apps/web/packages/aira-design-tokens/css/variables.css` (superfícies) + `apps/web/src/index.css` (paleta)
**Done when:** as superfícies conferem (ou os steps foram ajustados) e o resultado está registrado no SUMMARY. Reprovou → ajustar antes de fechar.
**Nota:** a ordem alterna claro/escuro entre vizinhos de propósito — é isso que dá separação sob daltonismo. Não reordenar sem revalidar.

## T3 — Renderer inline de markdown

**What:** Novo componente `InlineMarkdown` — parágrafo único, sem wrapper de bloco, herdando tipografia do pai. Reusa `react-markdown` + `remark-gfm` (já são dependências, usadas pelo `ChatMarkdown`).
Regras:
- `p` e `h1..h6` → `Fragment` (o slot já tem a própria semântica de título/parágrafo).
- Blocos que não cabem inline (`ul`, `ol`, `li`, `blockquote`, `pre`, `hr`, `table`, `img`) → desembrulhar preservando o texto.
- Preservar: `strong`, `em`, `del`, `code` inline, `a` (com estilo do DS), `br`.
- Pré-limpeza: remover marcador de lista/numeração no início das linhas (`- `, `* `, `1. `) e cercas de `#` de título, antes do parse — determinístico, e é o que garante FR-6.
- String vazia/`undefined` → `null` (nada renderiza).
**Where:** `apps/web/src/features/aira-squad/components/readout-inline.tsx`
**Reuses:** padrão de `ChatMarkdown` (`src/features/workspaces/components/ChatMarkdown.tsx`) — mas **não** o próprio `ChatMarkdown`, que é renderer de bloco e emite `<p className="text-sm">`.
**Done when:** o componente existe, exporta `InlineMarkdown`, e `tsc --noEmit` passa.

## T4 — Ligar o renderer nos slots

**What:** Passar por `InlineMarkdown` os slots que hoje interpolam string crua no JSX:
- `RecommendationCard`: `title`, `description`, `rationale`, `firstAction` (linhas 216-232)
- `BulletList`: cada item (linha 341)
- `ReadoutHeader`: `title`, `lead`, `leadNote` (linhas 82-105)
- `Field`: `children` quando for string (linha 321)
**Where:** `apps/web/src/features/aira-squad/components/readout-blocks.tsx`
**Não mudar:** `Prose` (já usa `ChatMarkdown`, corretamente — é bloco), nem as classes/estrutura dos slots.
**Done when:** nenhum dos campos acima chega ao DOM como texto com `**`/`` ` ``; classes e hierarquia de tags dos slots inalteradas.

## T5 — Testes

**What:**
- `readout-inline.test.tsx`: negrito/itálico/código/link viram tags; `**` não sobra no texto; marcador de lista à esquerda não cria `<ul>`; `##` não cria `<h1>`; vazio/`undefined` → nada.
- Nos slots: `RecommendationCard` com `title="Reduzir **em 30%** o churn"` → existe `<strong>`, `container.querySelector("h3 p")` é `null`; `BulletList` com `"- Contratar time"` → um `<li>`, sem `<ul>` interno; `ReadoutHeader` com `lead` em markdown → `<strong>` sem `<p>` aninhado.
**Where:** `apps/web/src/features/aira-squad/components/readout-inline.test.tsx`
**Gate:** suíte verde.

## T6 — Gate final

**What:** `pnpm exec vitest run src/features/aira-squad` (esperado: 0 falhas) + `pnpm exec tsc --noEmit` (esperado: 0 erros).
**Nota:** `pnpm lint` está quebrado no `apps/web` (eslint ausente) — não é gate.
