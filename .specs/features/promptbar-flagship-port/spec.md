# Spec — Port do PromptBar "flagship" (web-demo → web)

**Status:** IMPLEMENTADO 2026-07-23 (não commitado; branch feat/api-ai-squad)

## Desvios de implementação (SPEC_DEVIATION)
- **Picker de anexos isolado:** o `ArtifactPicker`/`ArtifactPickerDialog` flagship
  foram trazidos como `AttachmentArtifactPicker.tsx` / `AttachmentArtifactPickerDialog.tsx`
  (usados só pelo `AttachmentMenu`), preservando intactos os `ArtifactPicker`/`Dialog`
  antigos do web (API diferente) que `CreateWorkspaceModal` e `KnowledgePanel` consomem.
- **DS `artifact-tree`:** adotada a versão flagship de `artifact-tree.tsx` + `artifact-row.tsx`
  com o union `TreeNode.kind` ALARGADO (add `artifact|persona-user|persona-file`) para não
  quebrar `ExpertsExplorerPanel`/`squad-tree`. `context-menu.tsx` e `index.ts` NÃO foram tocados.
- **richSlash na HomeView:** ativado (Q-A=adotar). Consequência: os testes SQTR-15/17
  viraram smoke (o menu "/" Tiptap não roda no jsdom — só valida montagem do editor).
  O caminho de falha do catálogo (SQTR-16) segue no textarea (rich exige slashCommands não-vazio).
- **RunModeToggle:** adotado como `toolbarSlot` em HomeView (idle), AiSquadTriageView e HubChatPanel;
  richSlash só na HomeView (os outros dois não têm slashCommands wired).

## Estado dos testes (2026-07-23)
- tsc --noEmit: 0 erros; `vite build`: ok.
- Componentes portados: 21/21. Consumidores/DS afetados: 34/34.
- Suíte completa: 8 falhas em 6 arquivos NÃO relacionados (admin/forms/quali-research/research/
  synthetic-users/providers) — confirmadas PRÉ-EXISTENTES por baseline (git stash → mesmas 8 falhas).

---
**Status inicial:** rascunho (aprovado 2026-07-23)
**Data:** 2026-07-23
**Escopo:** Large
**Apps:** `apps/web` (destino), `apps/web-demo` (origem/referência)

## Contexto

O `apps/web` (app real, conectado a backend) tem um `PromptBar` em
`src/features/workspaces/components/PromptBar.tsx` (362 linhas). O `apps/web-demo`
(protótipo de referência de design/UX) evoluiu a mesma barra para uma versão
"flagship" bem mais rica. O objetivo é trazer a versão do web-demo para o web,
substituindo a atual, **sem quebrar os consumidores existentes** e
**preservando o recurso `focusedResearch`** (chip de pesquisa qualitativa) que
só o web tem e que o `WorkspaceView` do web usa.

Decisões do usuário (2026-07-23):
- **Amplitude:** Flagship completo, incluindo o menu de anexos com dados **@mock**
  (fiar aos dados reais fica para depois).
- **focusedResearch:** **Preservar** — enxertar de volta na versão nova.

## Diferenças da versão flagship (web-demo) vs atual (web)

Ganhos do web-demo a portar:
1. `forwardRef` + `PromptBarHandle` (`setText`, `focus`) — API imperativa (ex.: sugestões de desafio preenchem a barra).
2. `richSlash` — editor rico Tiptap: o `/` vira token inline (estilo Claude) via `SlashEditor` + `SlashMenu` + `useSlashCommands` + `slash-editor.css`. Opt-in; sem `richSlash` mantém o textarea.
3. `toolbarSlot` — slot na toolbar (usado pelo `RunModeToggle` no web-demo).
4. Sistema de anexos completo: `AttachmentMenu` (botão `+` → artefatos + base de conhecimento), `AttachmentChip`, `use-file-drop-zone` + overlay de drag&drop, `picker-model`.
5. Chip do DS (`@aira/ui/components/chip`) + ícone `CirclePile` para a escolha via `/`.
6. `onSubmit` entrega `AttachmentRef[]` (hoje no web é `File[]`).

O que o web-demo **removeu** e o web precisa **manter**:
- `focusedResearch` / `onSwitchResearch` / `onRemoveResearch` — chip de troca de pesquisa qualitativa (usa `MOCK_RESEARCHES`), consumido por `WorkspaceView.tsx`.

## Requisitos

### Funcionais
- **RF-01** A nova `PromptBar` do web expõe todas as props da versão flagship do web-demo: `onSubmit`, `onAttach`, `placeholder`, `disabled`, `className`, `slashCommands`, `slashSelectedId`, `onSlashSelect`, `richSlash`, `toolbarSlot`, além do `ref` (`PromptBarHandle`: `setText`, `focus`).
- **RF-02** A nova `PromptBar` **também** expõe `focusedResearch`, `onSwitchResearch`, `onRemoveResearch` com o mesmo comportamento atual do web (chip de pesquisa qualitativa + popover de troca via `MOCK_RESEARCHES`).
- **RF-03** Modo `richSlash` funciona: `/` em qualquer ponto abre o menu de comandos e a escolha vira token inline (Tiptap). Exige `slashCommands`. Sem `richSlash`, o comportamento textarea+menu slash atual é preservado.
- **RF-04** Menu de anexos (`+`): permite anexar arquivos (upload/drag&drop), artefatos (`ArtifactPickerDialog`) e docs da base de conhecimento (`KnowledgePickerDialog`), todos via dados **@mock**. Cada anexo vira um `AttachmentChip` removível; `onAttach` dispara no momento do anexo.
- **RF-05** `toolbarSlot` renderiza conteúdo arbitrário na toolbar; o `RunModeToggle` (+ contexto `RunMode`) é portado para o web para poder ser usado como slot.
- **RF-06** Os consumidores atuais do web continuam funcionando: `HomeView`, `ChatView`, `AiSquadTriageView`, `HubChatPanel`, `WorkspaceChat`, `WorkspaceView`. Nenhuma regressão visual/funcional.
- **RF-07** A mudança de assinatura do `onSubmit` (`File[]` → `AttachmentRef[]`) é absorvida em todos os consumidores do web que leem o 2º argumento (ex.: `HomeView` repassa `attachments` na navegação para a triagem/canvas).

### Não-funcionais / Restrições
- **RNF-01** Fidelidade visual/UX à versão do web-demo (paridade).
- **RNF-02** Dados de anexo permanecem **@mock** nesta entrega; nenhuma fiação a endpoint real. Marcar pontos de fiação futura com `// @mock`.
- **RNF-03** Adicionar apenas as deps npm que faltam no web (`@tiptap/extension-mention`, `@tiptap/suggestion`, versões pinadas iguais às do web-demo). Node 24.15; instalar com pnpm.
- **RNF-04** Seguir convenções do `apps/web` (imports `@/…`, DS `@aira/ui/…`). Lembrar: `apps/web` NÃO tem `strictNullChecks` — o tsc não pega null-safety; verificar manualmente.
- **RNF-05** Testes: portar os testes que acompanham os componentes do web-demo (`PromptBar.test.tsx`, `SlashEditor.test.tsx`, `use-slash-commands.test.ts`, `attachments/*.test.*`) e garantir que passam no runner do web.

## Fora de escopo
- Fiar anexos (artefatos/knowledge) a dados/endpoints reais.
- Adotar `richSlash`/`RunModeToggle` nos consumidores do web (HomeView/TriageView) — decisão separada; o port deixa a capacidade disponível, a adoção é follow-up opcional (ver **Questão aberta Q-A**).

## Questões abertas
- **Q-A** Depois de portar, os consumidores do web (HomeView idle, AiSquadTriageView) devem passar a usar `richSlash` + `toolbarSlot={<RunModeToggle/>}` para igualar o web-demo, ou manter o comportamento atual? (Default proposto: manter atual; adoção como follow-up.)

## Rastreabilidade
Delta de arquivos e plano de tarefas em `design.md` / `tasks.md` (a preencher após o mapeamento transitivo de dependências).
