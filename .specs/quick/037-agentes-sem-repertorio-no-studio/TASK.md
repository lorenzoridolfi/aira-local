# 037 — Aba Agentes do Studio sem métodos e dossiês

**Pedido (23/10):** o "Analisador de Padrões" não mostra métodos nem dossiês em
`/canvas/studio/agents`. `GET /squad/v1/agents/{slug}` SEMPRE deve trazer métodos e dossiês,
sem parâmetro de URL que decida isso.

## Diagnóstico

| Onde | Achado |
|---|---|
| Serviço (`/squad/v1/agents/{slug}`, gateway → `localhost:5803`) | ✅ sempre devolve `methods` e `dossiers`; não há parâmetro nem ramo. `analista-de-custos-e-roi`: 2 métodos, `dossiers: []` |
| Banco | os dois agentes têm 2 métodos e **0 dossiês** (`uses_dossiers=false`); o vault confirma `dossies: 0` para o Analisador de Padrões |
| Front (causa) | a aba monta o painel com `/squad/v1/participants`, que não traz repertório; a ficha completa era lida ao abrir o agente mas só servia ao Salvar — **nenhum** agente mostrava método no painel |
| Front (achado junto) | vínculo de dossiê sem arquivo (= dossiê inteiro, D-7) não virava item nenhum |

## Correção

- `studio/lib/use-studio-agents.ts`: o agente cuja ficha já chegou vai ao store completo (sem o `_cru`); salvar relê a ficha.
- `studio/lib/participant-to-vitrine.ts` + `studio/compose/ComposeView.tsx`: o card da lista de participantes empresta os vínculos do acervo.
- `lib/agent-repertoire.ts`: vínculo sem arquivo lista todas as fatias do dossiê.
- Serviço: e2e `test_the_studio_sheet_always_carries_methods_and_dossiers` trava a regra na rota exata (com e sem `x-customer-id`).

## Verificação

- `pnpm --filter web typecheck` limpo; `agent-repertoire`, `use-studio-agents`, `participant-to-vitrine`, `ComposeView`, `AgentsExplorerPanel` verdes.
- `AgentsExplorer.test.tsx`: 2 falhas **pré-existentes** (iguais na árvore limpa: procuram `market-sizing.md` / "Editar em Métodos").
- e2e `test_parity_v3` (ficha): 2 passed.
