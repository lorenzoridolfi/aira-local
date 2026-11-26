# components/ do aira-squad alinhada ao aira-demo-febraban

Status: ✅ CONCLUÍDA (2026-08-18)
Branch: `feat/squad-v2-knowledge-slice` (agora com `feat/readout-do-febraban` mergeada)

**Objetivo (do usuário):** a pasta `apps/web/src/features/aira-squad/components/`
passa a ser a mesma do `aira-demo-febraban`, e compilando.

Resultado medido: `tsc --noEmit` **0 erros**; `vitest run` **262 arquivos /
3063 testes / 0 falhas**; `vite build` OK.

## O que estava quebrado

A pasta foi substituída por uma cópia byte-a-byte de
`aira-demo-febraban/frontend/src/features/aira-squad/components/` (commit
`000d53e`), com a versão anterior guardada em `components-legacy/`.
**86 erros de TS.**

Causa: a cópia trouxe só a camada folha. As camadas de que ela depende
(`lib/readout.ts`, `lib/squad-engine.ts`, `@/components/icons`, `@/lib`)
continuavam na versão da plataforma.

## A descoberta que mudou o plano

O port **já existia, feito e validado**: branch `feat/readout-do-febraban`,
commit `540d8897`, documentado em `.specs/features/readout-do-febraban/`
(15/15 tasks, suíte medida). Ele fez o merge por símbolo de `readout.ts` e
`squad-engine.ts`, reescreveu `readout-markdown.ts`, criou `SourceChips` e
`readout-blocks`, e podou os 3 readouts (T12, decisão de desenho — não acidente).

As duas branches saem de `70f78a91` e não se cruzam (esta só tocou
`api-ai-squad` e `.specs`). `git merge-tree`: **zero conflitos**.

## Caminho executado

1. Reverter a cópia bruta; tirar `components-legacy/` de dentro de `src/`
   (o `tsc` varria a pasta — sozinha ela respondia por 65 erros).
   Ela é idêntica aos `components/` de `d87f0505`: recuperável por
   `git checkout d87f0505 -- <path>`. Cópia também no scratchpad da sessão.
2. `git merge feat/readout-do-febraban` → base com **0 erros**.
3. Recopiar `components/` do demo por cima → **1 erro**, 10 falhas de teste.
4. Fechar as 10 falhas (abaixo).
5. Restaurar os 7 testes da plataforma que a cópia apagou: **todos passam**
   contra os componentes do demo — 97 testes de cobertura de volta.

## Requisitos e verificação

| ID | Requisito | Verificação | ✔ |
|---|---|---|---|
| R1 | `components/` = a do demo, salvo desvios registrados | `diff -rq` contra `000d53e` = só os 7 desvios | ✅ |
| R2 | `lib/` merge por símbolo, sem perder trabalho da plataforma | veio do `540d8897`; `SquadPlan`, `fetchStreamTicket`, `squadSessionPath` etc. presentes | ✅ |
| R3 | Módulos compartilhados portados | `src/components/icons/astroid.tsx`, `src/lib/email.ts` | ✅ |
| R4 | Typecheck limpo | `tsc --noEmit` = 0 | ✅ |
| R5 | Suíte sem falha | 262 arquivos / 3063 testes / 0 falhas | ✅ |
| R6 | Build de produção OK | `vite build` ✓ em 23s | ✅ |
| R7 | Cobertura da plataforma preservada onde ainda vale | 7 testes restaurados, 97 testes, todos verdes | ✅ |

## Os 7 desvios do demo (deliberados)

### DESVIO-1 · `ReasoningFeed.tsx` + `HubChatPanel.tsx` — versão da PLATAFORMA
O motor da plataforma emite `plan` e `progress` por SSE e **não** emite tokens
(o `CanvasView` documenta: o `progress` "substituiu o fluxo de fragmentos de
texto"). O componente do demo monta a lista só de `steps` e espera uma prop
`live` de tokens — que aqui seria sempre nula. Adotá-lo apagaria o roteiro de
fases sem contrapartida, e é o que os 2 testes da plataforma provavam ao falhar.
`ReasoningFeed.test.tsx` volta junto. Regra aplicada: *visual do febraban,
lógica do web*.

### DESVIO-2 · `SquadInfoDialog.tsx` — guarda `onSwitchSquad &&` restaurada
A versão do demo monta "Alternar time" incondicionalmente; sem handler o botão
fica inerte (clique sem efeito). A plataforma tinha a guarda, e
`TriageView.test.tsx` — teste da plataforma, fora de `components/` — a exige.
Não é diferença de desenho: é defeito que o demo ainda tem.

### DESVIO-3 a 5 · Nome de exibição do squad nos testes copiados
`readout-blocks.test.tsx` (5 casos) e `DeliverableReadout.test.tsx` (1) cravavam
"Comitê de Oportunidades". A plataforma **renomeou de propósito** em
`lib/engine-squads.ts`: `opportunity-committee` → **"Ranking de oportunidades"**
(com o nome antigo mantido como alias). As asserções passaram a ler o nome da
plataforma; o input do alias em `DeliverableReadout.test.tsx:152` ficou, porque
prova justamente o caminho do alias.

### DESVIO-6 · Classe da badge do DS
`OpportunityCommitteeReadout.test.tsx` cravava `bg-muted/60`; a `Badge` do
`@aira/ui` da plataforma renderiza `bg-muted`. Asserção ajustada — a intenção do
teste (badge neutra, não `text-primary`) é preservada.

### DESVIO-7 · `ReasoningFeed.test.tsx` existe aqui e não no demo
Consequência do DESVIO-1.

## Removidos junto com a cópia (correto)

`readout-inline.tsx` e seu teste: ninguém mais importa `InlineMarkdown` — o
`readout-blocks.tsx` do demo usa os helpers de `lib/readout`. Confirmado pelo
typecheck limpo.

`DecisionCouncilReadout` / `StructuredDebateReadout` / `FocusGroupReadout`:
poda deliberada da T12 do `readout-do-febraban` (despacho de 7 receitas para 4).

## Pendências

- **MRs a abrir.** `feat/readout-do-febraban` está mergeada aqui localmente,
  mas nenhuma das duas branches subiu. Ver `project_readout_do_febraban_port`.
- `components-legacy/` foi movida para o scratchpad da sessão. Nada a commitar.
