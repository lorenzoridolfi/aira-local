# 032 — Resumo

- `use-studio-draft.ts`: `switch` passa a receita nova por `comAssentosOcupados` — os assentos do
  processo antigo que têm membro e que o novo não declara são somados ao fim de `roles`
  (ordinais renumerados). Assento vazio não vem. Desfazer volta à receita anterior.
- Textos: `ProcessSelect` e `SwitchRecipeDialog` diziam que a mesa "herda os assentos do processo
  escolhido" / "quem não tiver assento fica apontado na revisão" — agora dizem que quem já está
  na mesa continua.
- Testes: 3 novos em `use-studio-draft.test.tsx`; o de `ComposeView.test.tsx` ("trocar de
  processo") fixava o comportamento do bug (mesa toda vaga) e passou a afirmar que os membros
  continuam. Vitest filtrado: 30 passaram. `tsc --noEmit` sem erro.
- Não verificado no navegador.

## Revisão (07/10) — regra do usuário

"Quando troco o template, o sistema deve conter o total de assentos sugeridos somados com os
agentes selecionados manualmente."

- `comAssentosOcupados` → `comAMesaDoSquad`: a receita nova leva as FASES do template e os
  assentos OCUPADOS do processo antigo — os vagos do template não entram (eram linhas a mais na
  mesa e "assento sem agente" bloqueando o salvar).
- Nas fases do template, `participants`, `tasks` e `inject.lens` que apontavam para assento que
  não entrou são removidos.
- Mesa vazia (squad em branco escolhendo o 1º processo): assentos do template, como antes.
- Testes: 5 no reducer, `ComposeView` afirma que a mesa não ganha assento vago. 27 passaram; tsc ok.
