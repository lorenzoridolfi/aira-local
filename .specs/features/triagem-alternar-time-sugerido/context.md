# Contexto — decisões do usuário (fase Discuss)

Gray areas levantadas durante a Specify e resolvidas com o usuário em 2026-07-26.

---

## D1 — Escopo da troca: só entre os times sugeridos pela LLM

**Pergunta**: o botão "Alternar time" deve trocar entre quais times?

**Decisão**: **só entre os sugeridos** — o botão cicla pelo ranking devolvido por
`POST /squad/triage/suggest`.

**Por quê**: o botão anterior (`apps/web-demo`, `handleSwitchSquad`) pegava
`alternatives[0]` do **catálogo mock inteiro**. Foi removido de propósito no commit
`e82e4884`; o comentário em `lib/triage-agent.ts:122` registra o motivo:

> `// front decidindo por conta própria de novo (o antigo "Alternar time" pegava`
> `// alternatives[0] do catálogo inteiro).`

Restaurar aquele comportamento reintroduziria a regressão que a spec
`squad-times-sugeridos-llm` foi escrita para eliminar (front escolhendo time fora do
ranking da LLM). A reconciliação é devolver o **botão** sem devolver a **regra**.

**Consequência técnica**: reusa `triage.selectSuggestion(squadId)`, que já existe
(`lib/use-triage-agent.ts:151`) e já é guardado pelo redutor — `SELECT_SUGGESTION`
ignora `squadId` fora de `state.suggestions` e ignora fora do stage `review`. O botão
não precisa de máquina de estados nova.

**Alternativas descartadas**:

| Opção | Por que não |
| --- | --- |
| Catálogo inteiro (como web-demo) | Reintroduz a regressão acima |
| Sugeridos + atalho "ver todos" | Superfície maior; exigiria decidir o `engineSlug` de um time escolhido à mão, fora do escopo do bug reportado |

---

## D2 — Referência de layout: `apps/web-demo`, não `apps/web-mock`

**Pergunta**: qual app é a fonte de verdade do layout do bloco de squad sugerido?

**Decisão**: **`apps/web-demo`**.

**Por quê**: o pedido original citou `apps/web-mock`, mas o `web-mock` **não tem** o
botão "Alternar time" — o `SquadInfoDialog` dele (`components/SquadInfoDialog.tsx`)
não tem footer nenhum, e a linha de CTA tem só `Acionar squad`. Igualar ao `web-mock`
literalmente significaria **remover** funcionalidade que o `apps/web` já tem, e não
adicionaria o botão pedido. Quem tem o botão é o `web-demo`.

Nota de ambiente: `apps/web-mock` está no `.gitignore` (`.gitignore:68`) — é protótipo
local, não versionado. `apps/web-demo` é versionado e é a referência estável.

---

## D3 — "Layout do web-demo" = cromo do botão somado ao conteúdo atual do `web`

**Pergunta implícita** (derivada de D2, registrada aqui para não virar ambiguidade na
execução): paridade com o `web-demo` é paridade **literal**?

**Decisão**: **não**. Adota-se do `web-demo` apenas o **cromo do botão** — "Alternar
time" no footer do modal e na linha de CTA. O conteúdo que o `apps/web` já tem e o
`web-demo` não tem **permanece**:

| Elemento | Existe no `web` | Existe no `web-demo` | Fica? |
| --- | --- | --- | --- |
| Justificativa da LLM (`rationale`) | ✅ | ❌ | **Fica** |
| Bloco "Outros times sugeridos" | ✅ | ❌ | **Fica** |

**Por quê**:

- O `rationale` na tela é critério de aceite **aprovado** da spec
  `squad-times-sugeridos-llm` (P1, AC#2: *"cada um com `squadId`, `engineSlug` e
  `rationale`"*, exibido ao lado do time). Removê-lo regride uma spec entregue.
- O bloco "Outros times sugeridos" mostra nome + missão + justificativa de cada
  alternativa **antes** da troca. O botão de ciclo, sozinho, troca às cegas: o usuário
  só descobre para onde foi depois de clicar. São afordâncias complementares, não
  concorrentes.
- Dois testes verdes dependem do bloco (`TriageView.test.tsx:124` e `:137`). Removê-lo
  é apagar cobertura sem ganho.

Se a paridade literal com o `web-demo` for realmente o desejado, isto vira uma decisão
nova e a spec precisa ser revista — não é o que está especificado aqui.

---

## D4 — D3 REVERTIDA: paridade literal com o `web-demo` (decidida na execução)

**Decisão**: o usuário editou o `TriageView` durante a execução e **removeu** os dois
elementos que D3 mandava preservar:

- o bloco "Outros times sugeridos" (a lista de alternativas), e
- o parágrafo com a justificativa (`rationale`) sob o card do time selecionado.

O resultado é paridade **literal** com o `apps/web-demo`: card do time selecionado +
`Alternar time` + `Executar`, e nada mais. **D3 fica revertida por esta decisão.**

**Consequências aceitas conscientemente**:

1. **A troca é cega.** Sem a lista, o usuário só descobre para onde foi depois de clicar
   em `Alternar time`. Com 3 sugestões, comparar exige 3 cliques.
2. **O `rationale` saiu da tela por completo.** O backend continua devolvendo o campo
   (`triage-suggest.ts` → `SquadSuggestion.rationale`) e a spec `squad-times-sugeridos-llm`
   ainda o lista como critério de aceite P1/AC#2 (*"exibida ao lado do time na tela"*).
   **Essa spec passa a estar parcialmente descumprida** — não por engano de implementação,
   mas por decisão de layout tomada aqui. Registrado para que ninguém "conserte" o
   AC#2 mais tarde sem saber que foi intencional.
3. **Dois testes da spec anterior mudaram de forma** (não foram apagados): as asserções
   que liam a lista de alternativas passaram a ler o nome no card, que é o único lugar
   onde o time selecionado aparece agora.

**Limpeza aplicada junto** (o código do usuário deixou pendências que o `tsc` não pega,
porque `noUnusedLocals` está desligado no `apps/web`):

| Pendência | Ação |
| --- | --- |
| `SuggestionOption` sem consumidor | Removida a função inteira |
| `const alternatives` sem consumidor | Removido |
| `Expert` / `ExpertSquad` / `SquadSuggestion` importados sem uso | Removidos do import |
| Guarda do modal em `state.stage === "review"` enquanto a linha de CTA usava `canSwitchSquad` | Alinhada para `canSwitchSquad` nos dois lugares — senão, com 1 sugestão, o modal montava `Alternar time` inerte (ciclar volta ao mesmo time) |
