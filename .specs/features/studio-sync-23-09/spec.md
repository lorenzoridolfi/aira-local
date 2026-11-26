# Sincronizar o Squad Studio com o snapshot de 23/09 do aira-squad-mock

## Contexto medido (não estimado)

O `studio/` do Plataform **é** o `studio/` do mock no commit `b49ba12` (snapshot de
18/09) — 128 de 135 arquivos byte a byte idênticos. As 7 divergências são locais e
conhecidas (abaixo). O mock avançou para `a83b6ac` (snapshot de 23/09, "da audiência
do squad à personalização do cliente").

Logo: **o delta a portar é exatamente `b49ba12..a83b6ac`**, não uma cópia de pasta.

```
Plataform/studio  =  mock@b49ba12  +  7 arquivos locais
alvo              =  mock@a83b6ac  +  os mesmos 7 arquivos locais (rebase)
```

### As 7 divergências locais do Plataform (PRESERVAR)

| Arquivo | O que é |
|---|---|
| `StudioGuard.tsx` | gate só mjv-admin (23/09/2026) — comentário |
| `create/NewSquadRoute.tsx` | idem — comentário |
| `compose/ComposeView.tsx` | import do `KnowledgeExplorer` **local** (`../knowledge/`) + comentário do gate |
| `compose/page/phase-module.ts` (+700 linhas de diff) | trabalho local, fora do delta |
| `compose/page/phase-module.test.ts` | idem |
| `plan/aplicar-proposta.ts` | idem |
| `lib/capacidade.ts` | idem |

Mais 6 arquivos que só existem no Plataform: `studio/knowledge/*` (cópia local do
explorador, ver `studio/knowledge/LEIA-ME.md`) e `studio-provider-nesting.test.tsx`.
Nenhum é tocado pelo delta.

### O delta de 23/09 dentro do studio

28 arquivos: 26 modificados + 2 novos
(`deliverable/ComponenteDetail.test.tsx`, `shelf/MethodShelf.test.tsx`).
Só **um** deles colide com divergência local: `compose/ComposeView.tsx`.

### O delta NÃO cabe no studio sozinho

Fechamento transitivo dos imports do studio de 23/09 contra o Plataform:
**26 arquivos fora de `studio/`** (11 novos, 15 modificados) que o studio novo
importa e o Plataform não tem — ou tem sem o símbolo.

Módulos ausentes (o studio novo importa direto):
- `lib/audience.ts` — `Audience`, `audienceTone`, `describeAudience`
- `features/aira-squad/components/AudienceBadge.tsx`
- `features/aira-squad/lib/filter-squads.ts` — `audienceForDisplay`, `engineSlugOfSquad`, `filterSquadsByContext`
- `features/aira-squad/lib/use-squad-audience.ts` — `useSquadAudience`, `useSquadAudienceContext`
- `features/aira-squad/lib/download.ts` — `baixarTexto`

Símbolos ausentes em módulo existente:
- `features/aira-squad/components/Moldura.tsx` :: `ColunaDoAberto`
- `features/aira-squad/lib/catalog-card.ts` :: `DETAIL_FRAME`

Mais os componentes a quem o studio passa **props novas** (erro de `tsc` se não
acompanharem): `AgentsExplorer` (`podeAutorarAgente`, `onEditarMetodo`,
`onEditarDossie`, `confirmarDescarte`, `onSaveAgent` passa a devolver `boolean`),
`SquadExplorerModal`/`SquadExplorerBody` (`audience`, `audienceSlug`,
`onSaveContent`), `SquadCard` (`audience`), `ShelfCommandRow`, `ShelfRowActions`,
`CanvasShell`, `AgentCard`, `AgentsExplorerPanel`, `tree-icons`,
`use-squad-catalog`, `squad-engine`, `catalog-card`.
E a fixture `mocks/modulos-corpus.json`, que é de onde sai o `arquivos` dos módulos —
sem ela a ficha do componente mostra prompts vazios.

## O que o delta entrega (funcional)

| ID | Requisito |
|---|---|
| R1 | **Audiência do squad**: selo Interno/Cliente no header do compor e nos cards; "Duplicar para outro cliente" grava a audiência no rascunho e não navega |
| R2 | **Ficha do componente editável**: `modulo.yaml` e `contrato.json` como prompts editáveis, salvos em memória (`modulo/arquivo`) |
| R3 | **Detalhe do método editável**: `lerMethodCard` (card → método), ação `method/update`, Editar na linha e no ⋮ |
| R4 | **Métodos em dois níveis**: coluna lista modos, modo aberto desdobra na `ColunaDoAberto`, trilha volta à grade |
| R5 | **Fontes estruturadas do dossiê**: `StudioFonte` (string \| objeto) + `textoDaFonte` |
| R6 | **Voltar ao Workflows**: o caminho de volta pertence à ORIGEM, sobrevive a Agentes → Métodos → Dossiês |
| R7 | **Editar dados do squad na ficha**: `onSaveContent` + `useStudioDraft.save(override)` |
| R8 | **Salvar agente**: toast "Agente salvo"; recusa (`false`) para agente sem card no corpus; `podeAutorarAgente` |
| R9 | **"Editar em Métodos" / "Editar em Dossiês"** a partir do repertório do agente |
| R10 | **Critério do gate**: link "Editar em Métodos" no lugar da ajuda que repetia a descrição; réguas `xs`/`sm` |
| R11 | Saiu o "Editar agente" no ⋮ do assento (22/09) e a faixa de hover `Editar dados · Editar workflow` do card |

R1 e parte do R9 dependem da **personalização do cliente** (`ClientLayerEditor`,
`use-client-layer`, `AssociateClients`), que é a outra metade do snapshot de 23/09.

## Verificação

- `pnpm --filter web exec tsc -b` — comparar contra a baseline em worktree limpo
- `pnpm --filter web test` — comparar contra a baseline (o gate já oscila em develop)
- Não há CI que cubra isto: o gate é manual.

## Restrições

- Nenhuma das 7 divergências locais pode se perder no porte.
- `yaml@2.8.3` já está em `apps/web/package.json` — `lerMethodCard` não pede dep nova.
- O `KnowledgeExplorer` do studio no Plataform é a cópia local; as props novas
  (`docPedido`, `onDocPedidoConsumido`) vão nela, não em `features/knowledge/`.
