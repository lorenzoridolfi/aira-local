# Design — Port do PromptBar flagship (web-demo → web)

## Estratégia

Copiar a árvore de arquivos do PromptBar flagship do `web-demo` para o `web`,
adaptando 4 pontos onde o `web` diverge:
1. **`focusedResearch`** — enxertar de volta na `PromptBar` nova (o web-demo removeu; o web mantém).
2. **DS `artifact-tree` triple** — reconciliar (não sobrescrever cego) para não quebrar consumidores atuais.
3. **`onSubmit` signature** — `File[]` → `AttachmentRef[]`; migrar os consumidores do web.
4. **`RunModeProvider`** — montar no App root do web (`apps/web/src/App.tsx`).

Origem sempre em `apps/web-demo/...`; destino espelhado em `apps/web/...`.

## Decisão de risco: DS `artifact-tree` / `artifact-row` / `context-menu`

**Problema:** o `web` já tem esses 3 arquivos com API mais simples (`mode="navigate"`
apenas, `TreeNode.kind: string`). Consumidores atuais: `ExpertsExplorerPanel.tsx`
e `squad-tree.ts`. Eles produzem `kind` fora do union fechado do flagship
(`"artifact"`, `"persona-user"`, `"persona-file"` vs `folder|file|skill|expert|squad|research`).

**Decisão (escolhida, não requer input do usuário — detalhe interno):**
Adotar a versão flagship dos 3 arquivos, mas **alargar `TreeNode.kind`** de volta
para aceitar os literais extras (na prática, manter `kind?: string` ou o union +
`"artifact" | "persona-user" | "persona-file"`). O flagship só usa `kind === "folder"`
internamente (droppable/pasta), que funciona com `string`. Assim mantemos **um único**
componente DS, com o superset de funcionalidade (modo `select` para o picker +
`navigate` para os painéis existentes) e sem quebrar `ExpertsExplorerPanel`/`squad-tree`.

**Fallback** (se a reconciliação de `artifact-row`/`context-menu` se mostrar
inviável sem regressão visual nos consumidores atuais): isolar a versão flagship
sob um novo caminho (`patterns/artifact-tree-select.tsx`) usado só pelo
`ArtifactPicker`, deixando os 3 arquivos atuais intactos. Custo: duplicação de DS.

**Gate obrigatório desta parte:** após tocar os 3 arquivos DS, rodar typecheck +
smoke visual do `ExpertsExplorerPanel` (abas Times e Perfis) antes de prosseguir.

## Mapa de arquivos (origem web-demo → destino web)

Legenda ação: **C**=copiar idêntico · **CA**=copiar+adaptar · **N**=novo (copiar) · **M**=mesclar/editar existente

| # | Destino no `apps/web` | Ação | Notas |
|---|---|---|---|
| npm | `package.json` | M | +`@tiptap/extension-mention@3.23.1`, +`@tiptap/suggestion@3.23.1` (pinados) |
| a | `src/components/icons/circle-pile.tsx` | N | autossuficiente |
| b | `src/providers/RunModeProvider.tsx` | N | só react; montar em `App.tsx` |
| c | `src/features/knowledge/knowledge-nav.ts` | N | autossuficiente (KnowledgeDoc, labels, matcher) |
| d | `src/features/workspaces/components/use-slash-commands.ts` | N | só react |
| e | `src/features/workspaces/components/attachments/use-file-drop-zone.ts` | N | só react |
| f | `src/components/shared/RunModeToggle.tsx` | N | usa RunModeProvider (b) |
| g | `src/mocks/knowledge-mock-data.ts` (`MOCK_KNOWLEDGE_DOCS`) | N | usa knowledge-nav (c); import direto, não via mocks/index |
| h | `src/features/workspaces/components/attachments/types.ts` | M | add `knowledge` no union + `SquadDeliverable`/`DeliverableFolder` |
| i | `src/features/workspaces/components/SlashMenu.tsx` | N | usa circle-pile (a), use-slash-commands (d) |
| j | DS: `patterns/artifact-tree.tsx` + `components/artifact-row.tsx` + `components/context-menu.tsx` | CA | reconciliar (ver decisão de risco); alargar `kind` |
| k | `src/mocks/*` (`MOCK_SQUAD_DELIVERABLES`) | M | portar bloco + tipo de attachments/types (h) |
| l | `src/features/workspaces/components/SlashEditor.tsx` + `slash-editor.css` | N | usa SlashMenu (i), use-slash-commands (d), tiptap (npm) |
| m | `src/features/knowledge/KnowledgePickerDialog.tsx` | N | usa knowledge-nav (c), MOCK_KNOWLEDGE_DOCS (g) |
| n | `src/features/workspaces/components/attachments/picker-model.tsx` | N | usa types (h), MOCK_SQUAD_DELIVERABLES (k), artifact-tree (j), helpers (ok) |
| o | `src/features/workspaces/components/attachments/AttachmentChip.tsx` | N | usa types (h) |
| p | `src/features/workspaces/components/ArtifactPicker.tsx` | CA | stub→flagship; usa artifact-tree (j), picker-model (n), accordion |
| q | `src/features/workspaces/components/ArtifactPickerDialog.tsx` | CA | usa ArtifactPicker (p), picker-model (n), responsive-modal (ok) |
| r | `src/features/workspaces/components/attachments/AttachmentMenu.tsx` | N | usa ArtifactPickerDialog (q), KnowledgePickerDialog (m) |
| s | `src/features/workspaces/components/PromptBar.tsx` | CA | **centerpiece**: flagship + enxerto do `focusedResearch` |
| t | consumidores do web | M | migrar `onSubmit` (File[]→AttachmentRef[]); manter focusedResearch no WorkspaceView |
| u | `App.tsx` | M | montar `<RunModeProvider initialAuto>` |
| tests | `*.test.tsx`/`*.test.ts` correspondentes | N | vitest (`pnpm --filter web test`) |

Já OK no web (sem ação): `attachments/helpers.ts` (idêntico), `use-token-counter` (API compatível),
`@aira/ui/components/chip` (API igual; tweak de hover opcional), demais componentes DS.

## `PromptBar.tsx` — reconciliação do `focusedResearch`

A `PromptBar` nova = base flagship do web-demo **+**:
- Reintroduzir props `focusedResearch?`, `onSwitchResearch?`, `onRemoveResearch?` e o
  bloco do chip de pesquisa (Popover + `MOCK_RESEARCHES` + `ClipboardPen`), posicionado
  como no web atual (acima do input, junto ao chip de `/`).
- Preservar o `import { MOCK_RESEARCHES } from "@/mocks"` (marcar `// @mock`).
- Garantir que os dois chips (pesquisa e `/`) coexistem sem conflito de layout.

## Ordem de execução (camadas de dependência)

- **L0 (paralelo):** a, b, c, d, e
- **L1:** f (←b) · g (←c) · h · i (←a,d) · j (reconciliação DS, isolada)
- **L2:** k (←h) · l (←i,d,npm) · m (←c,g)
- **L3:** n (←h,k,j) · o (←h)
- **L4:** p (←j,n) → q (←p,n) → r (←q,m)
- **L5:** s — PromptBar (←l,r,o,e,a) + enxerto focusedResearch
- **L6:** t — migração de consumidores + u (App root)
- **L7:** tests + gate (typecheck + build + vitest + smoke dos 6 consumidores e do ExpertsExplorerPanel)

## Verificação final (gate)
- `node` 24.15; `pnpm --filter web build` sem erros de tipo.
- `pnpm --filter web test` verde (incl. testes portados).
- Smoke manual: Home (idle+chat), Chat, AiSquadTriage, HubChat, WorkspaceChat, WorkspaceView (chip de pesquisa!), e ExpertsExplorerPanel (abas Times/Perfis).
