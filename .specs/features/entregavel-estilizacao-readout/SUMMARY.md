# Summary — `entregavel-estilizacao-readout`

**Executado em:** 2026-07-27 · **Status:** implementado, UAT visual pendente

## O que foi feito

| Task | Status | Arquivos |
|---|---|---|
| T1 — portar o CSS do entregável | ✅ | `apps/web/src/index.css` (+106 linhas, append puro) |
| T2 — validar a paleta | ✅ com ressalva | — (ver § FR-7 da spec) |
| T3 — renderer inline de markdown | ✅ | `apps/web/src/features/aira-squad/components/readout-inline.tsx` (novo) |
| T4 — ligar nos slots | ✅ | `.../components/readout-blocks.tsx` |
| T5 — testes | ✅ | `.../components/readout-inline.test.tsx` (novo, 10 testes) |
| T6 — gate | ✅ | — |

## Gate

| Verificação | Baseline | Depois |
|---|---|---|
| `vitest run src/features/aira-squad` | 64 arquivos / 498 testes / 0 falhas | **65 / 508 / 0 falhas** |
| `tsc --noEmit` | — | **0 erros** |
| `vite build` | — | **✓ built**, tokens no bundle |

O baseline estava limpo (0 falhas), então o gate é absoluto: qualquer falha seria da mudança.

**Verificação do bundle** (o build é a única prova de que o CSS é válido — os testes não processam CSS): `dist/assets/index-*.css` contém `--cat-3:#4338ca` (claro), `--cat-3:#6366f1` (escuro) e `body.readout-printing #root{display:none!important}`.

**Teste de mutação (FR-5):** trocando `InlineMarkdown` por `ChatMarkdown` no `<h3>` do `RecommendationCard`, o teste falha com `expected <p><strong></strong></p> to be null`. Confirma que o gate tem dentes e que reusar o `ChatMarkdown` (render de bloco) teria produzido HTML inválido — era a decisão de design em risco.

## Decisões tomadas durante a execução

1. **Não portar as linhas 145-182 do `web-demo`** (hardening de totem/kiosk). Trariam `user-select: none` e `touch-action: manipulation` globais para o `apps/web`, que não é um totem.
2. **Renderer inline próprio em vez de reusar `ChatMarkdown`.** Validado por mutação (acima).
3. **Remover marcadores de bloco antes do parse** (`- `, `1. `, `## `, `> `) em vez de deixar o parser montar a lista e desembrulhar depois — desembrulhar juntaria os itens sem separador. O regex exige espaço após o marcador, então `**negrito**` no início não é confundido com bullet (há teste).
4. **Manter a paleta como portada** apesar do par `cat-3`~`cat-4` ficar em ΔE00 ~7 no claro. Racional completo na spec, § FR-7.

## Correção de rota durante a execução

O primeiro append converteu o `index.css` inteiro de **CRLF para LF** (o arquivo original é CRLF), transformando o diff num rewrite de 140 linhas. Corrigido: o diff agora é **+106 / -0**, append puro. Vale para quem editar esse arquivo depois — ele é CRLF, ao contrário do `web-demo`.

## O que NÃO foi feito

- **UAT visual.** Ninguém abriu a tela. Os gráficos coloridos, o tema escuro e o PDF A4 estão verificados por bundle e por teste, não por olho.
- **Plano B (FB-1/FB-2).** Não acionado — nenhuma das causas-raiz estava no caminho do iframe. Só faz sentido se a UAT achar uma sessão que caia no HTML do banco *e* ele divergir do disco.
- **Backend intocado.** Nenhuma mudança em `apps/api-ai-squad`.
- **Commit.** Nada commitado; working tree com as mudanças.

## Para a UAT

1. Abrir uma sessão com entregável pronto na aba **Entregável**.
2. Conferir: scatter, ranking, matriz e treemap com **cores distintas** (antes: pretas/sem cor).
3. Alternar para o **tema escuro** — os gráficos devem permanecer legíveis.
4. **Baixar PDF**: deve sair A4 multipágina, colorido, só com o entregável (antes: o app inteiro, sem paginação).
5. Procurar `**`, `##` ou crases no texto de títulos, recomendações, campos e listas — não deve haver.
