# 027 — Estúdio: combo "Preencher exemplo" por setor no bloco 1 (só em dev)

**Modo:** quick (≤3 arquivos, um assunto)

## Problema

Em `/canvas/studio/squads/:slug` (ex.: `squad-novo`) o squad em branco mostra só o
bloco 1 — Nome, Decisão, Objetivo maior, O que precisa ser verdade, Contexto. Em
desenvolvimento, cada teste manual exige digitar os cinco campos antes de chegar ao
"Sugerir squad" e aos blocos 2–5.

**Revisão 1 (24/09):** o botão com 3 exemplos em ciclo virou um combo por setor
(pedido do usuário) — para testar o "Sugerir squad" em domínios diferentes.

## O que entra

- **PEX-01** Combo `Preencher exemplo` (`Select` do `@aira/ui`, o mesmo do
  `ProcessSelect`) no cabeçalho do bloco 1, ao lado de `Sugerir squad`,
  renderizado **só com `IS_DEV`** (`src/lib/env.ts`).
- **PEX-02** Nove setores, um exemplo coerente cada: Marketing, Varejo, Indústria de
  alimentos, Seguros, Bancos, Finanças, Agronegócio, Tecnologia, Vendas pela internet.
- **PEX-03** Escolher um setor preenche os 5 campos num passo do desfazer (um
  `setSquad`), com os três elos por `aplicarElo` — o caminho da digitação.
- **PEX-04** O combo volta ao placeholder depois da escolha: escolher o mesmo setor
  de novo reaplica o exemplo (útil depois de editar à mão).
- **PEX-05** Sobrescreve o bloco 1; não toca mesa, processo nem entregável.

## Onde

| Arquivo | Verbo |
|---|---|
| `apps/web/src/features/aira-squad/studio/plan/exemplos-de-objetivo.ts` | reescrever — 9 setores, sem o ciclo |
| `apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx` | editar — o combo no lugar do botão |
| `apps/web/src/features/aira-squad/studio/plan/PlanContent.test.tsx` | editar — escolher setor preenche; os 9 setores estão no combo |

Tudo 🟢 (feature). Nenhuma env nova, nenhum contrato de API.

## Fora

- Preencher blocos 2–5: é o que o `Sugerir squad` faz a partir do bloco 1.

## Verificação

`pnpm --filter web typecheck` e `pnpm --filter web test` (os arquivos do Estúdio
isolados, e a suíte — o gate do web oscila sob carga).
