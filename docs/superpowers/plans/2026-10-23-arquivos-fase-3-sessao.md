# Arquivos, fase 3 (sessão) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/canvas/:sessionId` passa ao layout do `/client-context`: o chat na coluna da esquerda com o header de 48px, e a janela à direita com as abas Arquivos · Entregável · Apresentação na barra de cima, o Baixar e o X; sem o Compartilhar; o Entregável com o `LayoutTemplate`.

> **Na `flint-squad-completo` (26/10):** a fase 3 entrou sem a aba Apresentação, que não existe aqui (`HubTab` é só `files` e `deliverable`): a barra da janela tem Arquivos · Entregável, e o Baixar oferece sempre .md e PDF. O gate responde pelo `/approve` do v4, não pelo `/resume`.

**Architecture:** `CanvasComJanela` ganha o que a sessão precisa controlar por código (um `ref` com `recolherChat` · `mostrarChat` · `mostrarJanela` · `fecharJanela`, o aviso `onChatRecolhidoChange`, e o `titulo` nas partes que a janela hospeda com o chat recolhido). `JanelaComArvore` passa a funcionar sem a linha do título, com o recolher da coluna na barra do arquivo. O header da sessão vira partes (`HeaderDaSessao.tsx`: `NomeDaSessao`, `HistoricoDeVersoes`), a barra da janela vira `JanelaDaSessao.tsx` (abas, Baixar, X ou os botões do header), e o `SquadFilesView` vira a coluna Conhecimento + o arquivo aberto (`BarraDoArquivo` + `CorpoDeTexto`) dentro do `JanelaComArvore`, mantido montado entre as abas para a seleção não se perder. O véu do gate sai do `CanvasShell` como `VeuDeValidacao` e cobre a janela.

**Tech Stack:** React 19, `@aira/ui`, Vitest + Testing Library (o `resizable` mockado por passthrough).

**Spec:** `docs/superpowers/specs/2026-10-23-arquivos-design.md`, §2.5, §4 (Sessão), §4.1, §8 fase 3.

## Global Constraints

- Tokens do DS, nunca cor literal; strings pelo `aira-ux-writing` (só o verbo no toggle do chat: **Recolher** · **Mostrar**; a coluna da sessão se chama **Arquivos**; o X do véu vira **Fechar aviso**, porque a janela já tem o **Fechar**).
- Nada no motor; as rotas `/canvas/:sessionId/:tab?` e os slugs (`session-route.ts`) ficam.
- O fluxo mock da biblioteca (`DeliveryCanvas.ProcessFilesView`, `CanvasIdle`, `CanvasSkeleton`) entra na janela como está; o `CanvasShell` fica para o Squad Studio e o editor de agente.
- `pnpm --filter web typecheck` e os testes de `features/aira-squad` (menos os vermelhos anteriores: `LibraryView`, `ComposeView`, `SquadSessions*`) e de `features/workspaces` verdes a cada task; commits por pathspec.

## Review Focus

- Sessão nova dispara com o chat recolhido e a janela aberta em Arquivos; o gate reabre o chat e escurece só a janela; o Responder tira o véu e foca o chat (Task 1 e 4).
- Janela fechada quando o gate chega: `showTab("files")` reabre a janela antes de focar a fase (Task 4).
- Chat recolhido: o nome da sessão (editável) e o histórico aparecem na barra da janela, e o X some (Task 2 e 4).
- Aba Apresentação: o Baixar só oferece PDF, e segue a aba que está aberta (Task 2).
- Trocar de aba e voltar a Arquivos: a fase selecionada e a árvore aberta continuam como estavam (Task 3).

---

### Task 1: o que a sessão precisa das peças compartilhadas

**Files:**
- Modify: `apps/web/src/components/shared/arquivos/CanvasComJanela.tsx`
- Modify: `apps/web/src/features/aira-squad/components/CanvasShell.tsx` (o véu vira `VeuDeValidacao` exportado; `CanvasShell` o usa)
- Test: `apps/web/src/components/shared/arquivos/CanvasComJanela.test.tsx` (novo), `features/workspaces/components/ContextoDoClienteCanvas.test.tsx` segue verde

**Interfaces:**
- `CanvasComJanela` já tem `chatRecolhivel` (23/10; o contexto e o Espaço não passam, e lá o chat não recolhe): a sessão passa, e a peça aceita `ref: Ref<CanvasComJanelaHandle>` com `{ recolherChat(), mostrarChat(), mostrarJanela(), fecharJanela() }` (React 19, `ref` como prop + `useImperativeHandle`) e `onChatRecolhidoChange?: (recolhido: boolean) => void` (botão, arrasto e o handle avisam). Recolher o chat com a janela fechada **abre a janela** em vez de não fazer nada. `JanelaDoCanvas.cabecalho` ganha `titulo: ReactNode` (o `header.titulo`), para quem tem largura de mostrá-lo.
- `JanelaComArvore`: `titulo?: string` (sem ele, sem a linha do título) e `arquivo(c)` ganha `c.recolherArvore()`.
- `VeuDeValidacao({ onResponder?, onFechar?, className? })`: o `data-slot="canvas-veil"` e o cartão de hoje; o X diz **Fechar aviso**. `CanvasShell` passa as classes de posição de hoje.

- [ ] **Step 1: teste** `CanvasComJanela.test.tsx` (resizable mockado): `ref.recolherChat()` chama `onChatRecolhidoChange(true)` e põe o `titulo` e o `logo` na janela (`cabecalho`), `mostrarChat()` desfaz; `fecharJanela()` seguido de `recolherChat()` reabre a janela (o `janela(j)` volta a renderizar); `JanelaComArvore` sem `titulo` não tem `heading` e `c.recolherArvore` tira a árvore.
- [ ] **Step 2: rodar** → falha.
- [ ] **Step 3: implementar**; `ContextoDoClienteCanvas.test` e `CanvasShell.test` verdes.
- [ ] **Step 4: commit:** `feat(web): o canvas com janela aceita comando de fora e hospeda o título`.

### Task 2: o header e a barra da sessão

**Files:**
- Create: `apps/web/src/features/aira-squad/components/HeaderDaSessao.tsx` (`NomeDaSessao`, `HistoricoDeVersoes`, `ALVO_DO_TOTEM`, de `CanvasHeader.tsx`), `JanelaDaSessao.tsx`, `HeaderDaSessao.test.tsx`, `JanelaDaSessao.test.tsx`
- Delete: `CanvasHeader.tsx`, `CanvasHeader.test.tsx`

**Interfaces:**
- `NomeDaSessao({ nome, onChange })`: o botão com o nome, a edição com Enter/Escape e os botões **Salvar nome** · **Cancelar** (`icon-xs`, `ALVO_DO_TOTEM`); os seis casos de nome do `CanvasHeader.test` passam a ele.
- `HistoricoDeVersoes()`: o dropdown de hoje (`MOCK_VERSIONS`, item com `LayoutTemplate`).
- `JanelaDaSessao({ tab, onTabChange, presentation, onDownload, downloadDisabled, janela, children })`: a barra de 40px da janela: `[j.cabecalho?.inicio][j.cabecalho?.titulo][Tabs reveal xs: Arquivos (Folder) · Entregável (LayoutTemplate) · Apresentação (Presentation)] … [Baixar ▾ .md/PDF, sem .md na Apresentação, `disabled`][j.cabecalho ? j.cabecalho.fim : X "Fechar"]`; `tab === null` (idle) esconde abas e Baixar; abaixo, `children` em `min-h-0 flex-1`. Sem `min-h-11`: os botões são `xs` com `ALVO_DO_TOTEM`.

- [ ] **Step 1: testes**: os de nome portados; `JanelaDaSessao.test`: clicar a aba avisa o pai; Baixar oferece .md e PDF e, na Apresentação, só PDF; `downloadDisabled` trava; idle some tudo menos o X; com `cabecalho` mostra o título e o `fim` no lugar do X.
- [ ] **Step 2: rodar** → falham; **Step 3: implementar**; **Step 4: verde + typecheck**.
- [ ] **Step 5: commit:** `feat(web): a sessão ganha a barra da janela, sem o Compartilhar`.

### Task 3: os arquivos da sessão na coluna Conhecimento

**Files:**
- Modify: `apps/web/src/features/aira-squad/components/SquadFilesView.tsx`, `SquadFilesView.test.tsx`, `SquadSessionCanvas.tsx`, `SquadSessionCanvas.test.tsx` (se precisar), `lib/zip.ts` fica; o anchor do zip vira `baixarBlob`

**Interfaces:**
- `SquadFilesView({ phases, deliverable?, running, plan?, progress?, error, title?, attachments?, estadoDoAnexo?, guardarAnexo?, focusPhaseId? })`: sem `tab`, `readoutSlot`, `presentationSlot`. Renderiza `JanelaComArvore` sem título: a coluna com o topo (`h-9 px-3 pt-2`: "N arquivos" · `IconButton` **Baixar tudo (.zip)**), a `ArtifactTree size="xs"` (sem a raiz com o nome da sessão; `fileIcon` nas folhas; a pasta **Fases do processo** com `meta` da contagem; a linha viva **Próxima fase…**; a pasta **Anexos** com os anexos como folhas, `meta` "Não chega"/"Não chegou"/"Nos documentos", a ação **Guardar nos documentos de X** no ⋮, e as frases de rodapé abaixo da árvore); o arquivo aberto com `BarraDoArquivo` (`inicio` = o recolher/mostrar da coluna, `PanelLeftClose`/`PanelLeftOpen`, **Recolher arquivos** · **Mostrar arquivos**; `centro` = `AlternadorDeVista`; `acoes` = **Baixar .md**), a linha dos contribuidores e o `CorpoDeTexto`. O vazio e o "andamento" de hoje ficam.
- `SquadSessionCanvas`: o `SquadFilesView` fica montado sempre (`hidden` fora de Arquivos, para a seleção e as pastas abertas não se perderem) e, nas outras abas, `ReadoutView`/`ApresentacaoView` por cima.

- [ ] **Step 1: testes** em `SquadFilesView.test`: resizable mockado; a raiz com o nome da sessão sai; os três de "desliza" viram "a coluna recolhe pelo botão da barra e volta"; os de Anexos leem a pasta **Anexos** e o ⋮ da folha; "Nenhum anexo" sai (sem anexo não há pasta).
- [ ] **Step 2-4:** falha → implementar → verde + typecheck.
- [ ] **Step 5: commit:** `feat(web): os arquivos da sessão abrem na coluna Conhecimento, xs e formatados`.

### Task 4: a sessão no canvas com janela

**Files:**
- Modify: `apps/web/src/features/aira-squad/CanvasView.tsx`, `CanvasView.test.tsx`, `CanvasView.mock.test.tsx`, `CanvasView.session.test.tsx`

**Interfaces:**
- `CanvasView` monta `CanvasComJanela` com `chatRecolhivel` e `ref`: `header = { logo: <OpenSidebarButton/>, titulo: stage !== "idle" && <NomeDaSessao/>, fim: (c) => [canToggleChat && <HistoricoDeVersoes/>][c.janelaFechada && Mostrar arquivos][(canToggleChat || c.chatRecolhido) && <CanvasChatToggle/>] }`; `chat = <HubChatPanel/>`; `janela = (j) => <JanelaDaSessao … janela={j}>{veu}{renderCanvas()}</JanelaDaSessao>` com o `VeuDeValidacao` (`absolute inset-0`) quando `squadGate && !veuFechado`. Os `setChatCollapsed(true/false)` viram `canvasRef.current?.recolherChat()/mostrarChat()`, e `onChatRecolhidoChange={setChatCollapsed}` mantém `chatHidden` para o que mais o lê; `showTab("files")` e o `onOpenTab` do chat chamam `mostrarJanela()` antes. `shareDisabled` vira `downloadDisabled`; `sessionId`, `SendByEmailModal` e `Share2` saem.
- Testes: `vi.mock("@aira/ui/components/resizable")` passthrough e `vi.mock("./components/JanelaDaSessao")` com `data-tab`, `data-download-disabled`, botões `tab-files`, `tab-deliverable`, `download-md`, `download-pdf` e `children`; o chat lido pelos botões reais **Recolher** / **Mostrar**; o véu pelo `data-slot` e **Fechar aviso**; "compartilhar só libera…" vira "baixar só libera com a sessão entregue".

- [ ] **Step 1: testes** adaptados; **Step 2-4:** falha → implementar → `src/features/aira-squad` verde (menos os anteriores) + typecheck; na tela: nova sessão, gate, Entregável, Apresentação, recolher o chat, fechar a janela.
- [ ] **Step 5: commit:** `feat(web): a sessão abre na janela do canvas, com as abas e sem Compartilhar`.

### Task 5: mapa e spec

- [ ] `CLAUDE.md`: a linha `/canvas/:sessionId?/:tab?` descreve a janela; a tabela de peças cita `JanelaDaSessao`; o comentário do `CanvasShell` deixa de citar a sessão. Spec §8 fase 3 feita, com o que ficou (o zip e o `baixarMarkdown` seguem onde estão se não couberem). Commit `docs: a sessão entra na janela no mapa e a fase 3 fecha na spec`.
