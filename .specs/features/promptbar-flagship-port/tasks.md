# Tasks — Port do PromptBar flagship (web-demo → web)

Origem: `apps/web-demo/...` · Destino: `apps/web/...` (mesmo caminho relativo salvo indicado).
`[P]` = paralelizável dentro da camada. Node 24.15; pnpm; runner: vitest.

Convenção: "copiar" = trazer o arquivo do web-demo idêntico, ajustando só imports que
diferem de caminho. "adaptar" = editar após copiar.

---

## L0 — primitivas independentes

### T01 — Deps npm Tiptap
- **What:** adicionar `@tiptap/extension-mention` e `@tiptap/suggestion` (pinados `3.23.1`) em `apps/web/package.json`; `pnpm install`.
- **Where:** `apps/web/package.json` (+ lockfile).
- **Done when:** ambos resolvidos; `pnpm --filter web ls @tiptap/extension-mention` mostra 3.23.1.
- **Gate:** `pnpm install` sem erro.

### T02 [P] — Ícone CirclePile
- **Copiar:** `src/components/icons/circle-pile.tsx`.
- **Done when:** import `@/components/icons/circle-pile` resolve.

### T03 [P] — RunModeProvider
- **Copiar:** `src/providers/RunModeProvider.tsx` (exporta `RunModeProvider`, `useRunMode`).
- **Done when:** arquivo existe; sem montar ainda (montagem em T20).

### T04 [P] — knowledge-nav
- **Copiar:** `src/features/knowledge/knowledge-nav.ts` (novo feature dir).
- **Done when:** exporta `KnowledgeDoc`, `knowledgeCategoryLabel`, `matchesKnowledgeSearch`.

### T05 [P] — use-slash-commands
- **Copiar:** `src/features/workspaces/components/use-slash-commands.ts` (+ `use-slash-commands.test.ts`).
- **Done when:** exporta `useSlashCommands`, `filterSlashCommands`, `SlashCommandOption`.

### T06 [P] — use-file-drop-zone
- **Copiar:** `src/features/workspaces/components/attachments/use-file-drop-zone.ts` (+ test se houver).

---

## L1

### T07 — RunModeToggle
- **Depends:** T03.
- **Copiar:** `src/components/shared/RunModeToggle.tsx`.
- **Done when:** importa `useRunMode` de `@/providers/RunModeProvider` e compila.

### T08 — MOCK_KNOWLEDGE_DOCS
- **Depends:** T04.
- **Copiar:** `src/mocks/knowledge-mock-data.ts` (importa `KnowledgeDoc` de `@/features/knowledge/knowledge-nav`). Marcar `// @mock`.
- **Done when:** `MOCK_KNOWLEDGE_DOCS` exportado (não precisa entrar em `mocks/index.ts`).

### T09 — attachments/types.ts (merge)
- **Adaptar (M):** adicionar ao union `AttachmentRef` o membro `{ kind: "knowledge"; ... }` e os tipos `SquadDeliverable`/`DeliverableFolder`; atualizar o `switch` de rótulo (case `knowledge`).
- **Reuses:** manter o resto do types.ts atual do web.
- **Done when:** `diff` vs web-demo/types.ts só difere no que o web já tinha a mais (se houver); tipos novos exportados.

### T10 — SlashMenu
- **Depends:** T02, T05.
- **Copiar:** `src/features/workspaces/components/SlashMenu.tsx`.

### T11 — DS artifact-tree triple (reconciliação) ⚠️ risco
- **Depends:** —
- **Adaptar (CA):** trazer versão flagship de `packages/aira-ui/src/patterns/artifact-tree.tsx`, `components/artifact-row.tsx`, `components/context-menu.tsx`, **alargando `TreeNode.kind`** para aceitar `"artifact" | "persona-user" | "persona-file"` (ou `kind?: string`).
- **Reuses:** consumidores atuais `ExpertsExplorerPanel.tsx`, `squad-tree.ts` NÃO podem quebrar.
- **Done when:** typecheck do web passa **e** `ExpertsExplorerPanel` (abas Times/Perfis) renderiza igual (smoke). Se inviável → fallback `artifact-tree-select.tsx` isolado (ver design).
- **Gate:** `pnpm --filter web build` + smoke ExpertsExplorerPanel antes de seguir para L4.

---

## L2

### T12 — MOCK_SQUAD_DELIVERABLES
- **Depends:** T09.
- **Adaptar (M):** portar o bloco `MOCK_SQUAD_DELIVERABLES` (e tipo, se referenciar `SquadDeliverable` de types) para o(s) mock(s) do web. Marcar `// @mock`.
- **Done when:** export disponível para `picker-model`.

### T13 — SlashEditor + css
- **Depends:** T10, T05, T01.
- **Copiar:** `SlashEditor.tsx` + `slash-editor.css` (+ `SlashEditor.test.tsx`).
- **Done when:** editor Tiptap monta; `/` abre `SlashMenu`; token inline funciona.

### T14 — KnowledgePickerDialog
- **Depends:** T04, T08.
- **Copiar:** `src/features/knowledge/KnowledgePickerDialog.tsx`.
- **Done when:** dialog lista `MOCK_KNOWLEDGE_DOCS` com busca/checkbox; compila.

---

## L3

### T15 — picker-model
- **Depends:** T09, T12, T11.
- **Copiar:** `attachments/picker-model.tsx` (usa `MOCK_WORKSPACES` já existente, `MOCK_SQUAD_DELIVERABLES`, `TreeNode` do DS, `helpers` idêntico).
- **Done when:** `buildPickerModel`/`refsFromIds` compilam contra o DS reconciliado.

### T16 [P] — AttachmentChip
- **Depends:** T09.
- **Copiar:** `attachments/AttachmentChip.tsx` (+ test).

---

## L4 — pickers (sequencial)

### T17 — ArtifactPicker (stub → flagship)
- **Depends:** T11, T15.
- **Adaptar (CA):** sobrescrever `ArtifactPicker.tsx` pela versão flagship (Accordion + ArtifactTree modo select + `buildPickerModel`). API nova `{ selectedIds: ReadonlySet; onSelectionChange; categories }`.

### T18 — ArtifactPickerDialog
- **Depends:** T17, T15.
- **Adaptar (CA):** sobrescrever `ArtifactPickerDialog.tsx` (API `{ onConfirm }` + Set interno + `refsFromIds`; usa `responsive-modal`).

### T19 — AttachmentMenu
- **Depends:** T18, T14.
- **Copiar:** `attachments/AttachmentMenu.tsx` (botão `+` → dropdown: arquivo / artefatos (T18) / conhecimento (T14)).

---

## L5 — o componente

### T20 — PromptBar (centerpiece + enxerto focusedResearch)
- **Depends:** T13, T19, T16, T06, T02.
- **Adaptar (CA):** copiar `PromptBar.tsx` flagship e **reintroduzir** `focusedResearch`/`onSwitchResearch`/`onRemoveResearch` + bloco do chip de pesquisa (Popover, `MOCK_RESEARCHES`, `ClipboardPen`), coexistindo com o chip de `/`. Exportar `PromptBarHandle`, `SlashCommandOption`.
- **Também:** montar `<RunModeProvider initialAuto>` no `apps/web/src/App.tsx` (para `toolbarSlot={<RunModeToggle/>}` funcionar quando adotado).
- **Done when:** todas as props de **RF-01** + **RF-02** presentes; compila.
- **Copiar test:** `PromptBar.test.tsx` (adaptar p/ o caso focusedResearch).

---

## L6 — consumidores

### T21 — Migração dos consumidores do web
- **Depends:** T20.
- **Where:** `HomeView.tsx`, `ChatView.tsx`, `AiSquadTriageView.tsx`, `HubChatPanel.tsx`, `WorkspaceChat.tsx`, `WorkspaceView.tsx`.
- **Adaptar (M):** absorver `onSubmit(text, attachments?: AttachmentRef[])` (antes `File[]`) — checar quem lê o 2º arg (ex.: `HomeView` repassa `attachments` na navegação para triagem/canvas; ajustar o receptor). Confirmar `WorkspaceView` ainda passa `focusedResearch`/`onSwitchResearch`/`onRemoveResearch` (RF-02/RF-06).
- **Done when:** os 6 consumidores compilam e nenhum lê `File[]` onde agora chega `AttachmentRef[]` sem tratamento.
- **Questão Q-A (RESOLVIDA 2026-07-23: ADOTAR):** ver T24.

### T24 — Adoção de richSlash + RunModeToggle nos consumidores
- **Depends:** T21.
- **Where:** `HomeView.tsx` (idle), `AiSquadTriageView.tsx`, `HubChatPanel.tsx` (espelhando web-demo: HomeView, TriageView, HubChatPanel).
- **Adaptar (M):** passar `richSlash` + `toolbarSlot={<RunModeToggle/>}` (+ `ref`/`PromptBarHandle` na HomeView para as sugestões de desafio, como no web-demo). Conferir que `RunModeProvider` está montado no App root (T20).
- **Done when:** os consumidores igualam o comportamento do web-demo; compila e smoke ok.

---

## L7 — gate final

### T22 — Testes portados
- **Depends:** T21.
- Rodar `pnpm --filter web test`; portar/ajustar testes de `attachments/*`, `SlashEditor`, `use-slash-commands`, `PromptBar`. Verde.

### T23 — Gate de integração
- **Depends:** T22.
- `pnpm --filter web build` (typecheck ok; lembrar: sem strictNullChecks → revisar null-safety manualmente).
- Smoke manual dos 6 consumidores + `ExpertsExplorerPanel` (Times/Perfis).
- Rastreabilidade: marcar RF-01…RF-07 como atendidos no spec.md.

---

## Rastreabilidade

| Req | Tasks |
|---|---|
| RF-01 (props flagship) | T20 |
| RF-02 (focusedResearch preservado) | T20, T21 |
| RF-03 (richSlash) | T13, T20 |
| RF-04 (menu de anexos @mock) | T08,T09,T12,T14,T15,T17,T18,T19,T20 |
| RF-05 (toolbarSlot + RunMode) | T03,T07,T20 |
| RF-06 (consumidores sem regressão) | T21, T23 |
| RF-07 (onSubmit AttachmentRef[]) | T21 |
| RNF-03 (deps npm) | T01 |
| Risco DS artifact-tree | T11 |
