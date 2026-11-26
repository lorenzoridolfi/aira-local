# Sincronizar o Squad Studio com o snapshot de 24/09 do aira-squad-mock

Segunda rodada do método estabelecido em `studio-sync-23-09`: **o delta é
`snapshot_antigo..snapshot_novo`, não uma cópia de pasta.** A memória do projeto registra o
preço de ignorar isso — cópia de pasta atingiu 23 arquivos fora do port e gerou 65 dos 86
erros de `tsc`.

## Contexto medido (não estimado)

O porte de 23/09 entrou (`e9421ef2`), então a base é o `a83b6ac` do mock. Confirmado:
`git merge-base --is-ancestor a83b6ac HEAD` → sim.

```
Plataform/studio  =  mock@a83b6ac  +  28 divergências locais
alvo              =  mock@1a573ac  +  as mesmas 28 (rebase)
```

Delta: **26 commits**, `a83b6ac..1a573ac`.

| | Quantidade |
|---|---|
| arquivos no `studio/` | **37** |
| arquivos fora do `studio/` | 51 (dos quais **7 em `packages/aira-ui`**) |
| divergências locais a PRESERVAR | **28** (13 modificados + 15 só daqui) |

## Escopo (decisão D-2)

**Só o `studio/`**, mais o mínimo que o fechamento de imports provar necessário. Os 51 de
fora são outra feature (camada do cliente: `AssociateClients`, `ClientesCard`,
`TenantSwitcher`, `app-role`, `library-nav`) e entram em entrega própria.

Medido: **o delta do `studio/` NÃO usa as props novas do design system** (`action`,
`revealAction`) — elas só aparecem fora dele. Nenhum arquivo de `packages/aira-ui` é
tocado aqui, o que mantém a entrega fora do 🔴 de `fronteiras.md`.

## Classificação dos 37, arquivo a arquivo

### NÃO PORTAR — 4

| Arquivo | Por quê |
|---|---|
| `plan/propose-motor.ts` | Decisão D-1: implementação concorrente da sugestão pelo motor |
| `plan/propose-motor.test.ts` | idem |
| `plan/use-propor-squad.ts` | idem |
| `studio-provider-nesting.test.tsx` | A Plataforma tem o seu, e ele foi editado na entrega da persistência |

### COLIDE com divergência local → merge à mão — 9

`StudioGuard.tsx` · `compose/ComposeView.tsx` · `compose/sections/CastSection.tsx` ·
`compose/sections/CastSection.level.test.tsx` · `create/NewSquadRoute.tsx` ·
`plan/PlanContent.tsx` · `plan/PlanContent.test.tsx` · `plan/aplicar-proposta.ts` ·
`plan/proposal.ts`

### LIMPO → entra como está — 24

`compose/ComposeView.test.tsx` · `compose/phase-run-mode.ts` (+test) ·
`compose/sections/AgentPickList.tsx` (novo) · `compose/sections/CastSection.picker.test.tsx`
(novo) · `compose/sections/HumanInteractionChoice.tsx` · `compose/sections/PhaseSection.tsx` ·
`compose/sections/PickAgentDialog.tsx` · `compose/sections/ReplaceAgentDialog.tsx` ·
`create/NewSquadRoute.test.tsx` · `lib/agentes-e-componentes.ts` (+test, novos) ·
`lib/corpus-files.ts` · `lib/studio-types.ts` · `lib/studio-validate.ts` (+test) ·
`lib/templates.ts` · `lib/use-create-squad.ts` · `lib/use-squads-do-cliente.ts` (novo) ·
`lib/yaml-phase-doc.ts` (+test) · `plan/plan-summary.ts` · `plan/propose.ts` ·
`shelf/AuthoredSquadShelf.tsx`

⚠ Dois deles **mencionam** os não-portados em COMENTÁRIO (`propose.ts:37` e
`ComposeView.test.tsx:102` citam `propose-motor.ts` / `use-propor-squad.ts`). Não são
imports — mas um comentário que aponta para arquivo inexistente mente para quem ler depois,
e será ajustado.

## Requisitos

| ID | Requisito |
|---|---|
| SYNC-01 | Os 24 limpos entram **byte a byte** do mock, por script — não por transcrição |
| SYNC-02 | Os 9 colidentes recebem o delta do mock **preservando** a divergência local |
| SYNC-03 | Os 4 não-portados não aparecem na árvore, e nada passa a importá-los |
| SYNC-04 | `KnowledgeWithClientFolder` NÃO é criado: o `ComposeView` da Plataforma mantém o import da cópia local (`../knowledge/`), que é a divergência conhecida |
| SYNC-05 | As 28 divergências locais seguem íntegras ao fim — conferidas arquivo a arquivo |
| SYNC-06 | A feature de persistência entregue hoje continua funcionando: `propor` vem do contexto de `lib/propor-context.ts`, não do hook do mock |

## Armadilha de nome

O mock tem `plan/use-propor-squad.ts::useProporSquad`; a Plataforma tem
`lib/propor-context.ts::useProporSquad`. **Mesmo nome, módulos e semânticas diferentes** —
o do mock monta o cliente do `POST /squad/studio/propose`; o daqui lê o contexto publicado
pela `AuthoringBoundary`. Um import errado compila e troca a feature inteira em silêncio.

## Verificação

- `pnpm --filter web typecheck` e `npx tsc -b` — zero erros (portão duro)
- `pnpm --filter web test -- --run src/features/aira-squad/studio` — **isolado**, porque a
  suíte completa oscila entre 3 e 15 falhas no mesmo commit (adendo do `baseline.md` de
  `studio-persistir-squad-autorado`). Baseline de hoje: **589/589**
- Conferência explícita das 28 divergências ao fim
