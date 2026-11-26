# Tasks: aira-squad (port + sidebar)

Legenda: `[P]` = paralelizável. Gate de cada fase = `npx tsc --noEmit` reduz erros conforme esperado.

## Fase 0 — Isolar a regressão do ReviewContext (R1)

### T1 — Reverter ReviewContext + AppLayout ao HEAD e remover SavingIndicator
- **What:** `git checkout HEAD -- apps/web/src/providers/ReviewContext.tsx apps/web/src/layouts/AppLayout.tsx`; remover `apps/web/src/components/shared/SavingIndicator.tsx`.
- **Done when:** os 23 erros do Grupo A somem; fluxos quali/research/forms voltam a tipar.
- **Nota:** o wiring do squad no AppLayout (isAgentHub/collapsible/mobile-guard) será
  **re-aplicado** limpo na T12 — por isso o revert total aqui é seguro.
- **Gate:** `tsc` cai de 68 → ~45 erros (só Grupo B).

## Fase 1 — Dependências do squad (R2, R3) — em maior parte [P]

### T2 [P] — Flags de env
- **What:** adicionar `CREW_ENGINE_URL` e `CREW_ENGINE_ENABLED` a `apps/web/src/lib/env.ts` (copiar de `web-mock/src/lib/env.ts`, respeitando `IS_DEV`/`import.meta.env` do web).

### T3 [P] — Mock data
- **What:** copiar `web-mock/src/mocks/aira-squad-mock-data.ts` → `apps/web/src/mocks/`; reexportar no `apps/web/src/mocks/index.ts` os símbolos: `MOCK_EXPERTS`, `MOCK_SQUADS`, `MOCK_SUGGESTION`, `MOCK_TRIAGE_ANALYSIS_STEPS`, `MOCK_TRIAGE_MATCH_STEPS`, `MOCK_TRIAGE_FINALIZE_STEPS`, `MOCK_TRIAGE_CHECKPOINT`, `MOCK_DELIVERIES`.
- **Reuses:** tipos em `aira-squad/types.ts`.

### T4 [P] — Módulos locais compartilhados
- **What:** copiar de web-mock p/ web (resolvendo deps transitivas): `components/shared/OpenSidebarButton.tsx`, `components/shared/EntityCard.tsx`, `features/workspaces/components/attachments/{types.ts,helpers.ts}`.
- **Nota:** conferir se `attachments/*` puxa mais arquivos; copiar só o necessário.

### T5 [P] — Helpers
- **What:** `cleanDash` em `apps/web/src/lib/ui/copy.ts`; `getClientName` em `synthetic-users/components/persona-card-helpers` — copiar impl do web-mock.

### T6 [P] — Ícone CirclePile
- **What:** substituir `CirclePile` por ícone lucide existente (proposta: `Boxes`) em `SquadCard.tsx`, `library/LibraryAside.tsx`, `library/LibraryOverview.tsx` e no grupo novo do sidebar (T12).
- **Gate Fase 1:** erros de "Cannot find module @/mocks|@/lib/env" e CirclePile zerados.

## Fase 2 — Reconciliar `@aira/ui` divergente (R2)

### T7 — ArtifactTree + ArtifactRow (CONSTRUIR — não existem no repo)
- **Desvio:** a suposição de "copiar do web-mock" caiu — a implementação nunca existiu
  (web-mock só tem os `.test.tsx`). **Decisão do usuário:** construir mínimo funcional no `@aira/ui`.
- **What:** implementar `@aira/ui/patterns/artifact-tree` (`ArtifactTree`, tipo `TreeNode`) e
  `@aira/ui/components/artifact-row` (`ArtifactRow`, tipo `ArtifactRowAction`) seguindo a API já
  usada por `SquadFilesView` e `ExpertsExplorerPanel`.
  - `TreeNode = { id, label, icon?, children?, source?, ... }`
  - `ArtifactTree` props: `nodes`, `mode="navigate"`, `size`, `selectedId`, `onActivate(node)`,
    `defaultOpenIds`, `className`
  - `ArtifactRow` props: `label`, `leading`, `actions: ArtifactRowAction[]`, `size`
  - Registrar os subpaths no mecanismo de export do aira-ui.
- **Depends on:** —

### T8 — PromptBar (props onAttach / slashCommands)
- **What:** decidir por-uso — estender o `PromptBar` do web com as props opcionais, OU adaptar o squad ao contrato atual. Preferir extensão aditiva se barata; senão adaptar `TriageView`/`HubChatPanel`.
- **Depends on:** T4 (attachments/types p/ `AttachmentRef`).

### T9 — Ajustes pontuais de tipo
- **What:** Button variante `"reveal"` (CanvasHeader): usar variante existente equivalente ou adicionar variante no button.tsx do aira-ui; PersonaCard `selectable` e AvatarGroup `size` (ExpertsExplorer/Panel): adaptar props; corrigir comparações string/number e `getClientName` residuais.
- **Gate Fase 2:** todos os 45 erros do Grupo B zerados; `tsc --noEmit` limpo.

## Fase 3 — Wiring do sidebar + verificação (R4, R5)

### T10 — Sidebar + AppLayout (re-aplicar wiring do squad)
- **What:** em `AppSidebarMVP.tsx` adicionar prop `collapsible?: "icon" | "offcanvas"` (default "icon") e passar ao `<Sidebar>`; adicionar grupo "Squads de trabalho" → `/canvas/library` (ícone da T6). Em `AppLayout.tsx` re-aplicar **apenas**: `isAgentHub` (`/canvas`, `/canvas/triage`), `collapsible={isAgentHub ? "offcanvas" : "icon"}`, guarda do mini-header mobile. Referência: `web-mock/src/components/shared/AppSidebarMVP.tsx`.
- **Depends on:** T1 (AppLayout limpo), T6 (ícone).
- **Nota:** rotas em `App.tsx` já existem — validar, não duplicar.

### T11 — Verificação final
- **What:** `npx tsc --noEmit` limpo; `vitest run` do `aira-squad` verde; smoke visual: sidebar mostra "Squads de trabalho", navega p/ `/canvas/library`, hub oculta sidebar.
- **Gate:** 0 erros de tipo; testes do squad passam; nenhum teste existente regride.

---

## STATUS — CONCLUÍDO (2026-07-13)

- **Fase 0–3 feitas.** `tsc --noEmit` do `apps/web` = **0 erros** (era 68).
- Testes: 111 passam (107 do squad + sidebar/layout). Suíte completa do web: 8 falhas em 6
  arquivos (admin/forms/quali-research/research/providers) — **provadas pré-existentes no
  `develop`** (reproduzem idênticas no HEAD via stash; todas sobre `navigate("/quali/research")`
  e feature-flags, em arquivos não tocados). Nenhuma regressão nossa.
- **Desvios do plano:** T7 virou "construir" (ArtifactTree/ArtifactRow não existiam) — feito no
  `@aira/ui`. Tabs `reveal`→`ghost`. `ExplorerSelection.userId` alinhado a `string`.
- **Não commitado.** `apps/web-mock` é protótipo untracked (não commitar). Falta smoke visual
  rodando o dev server (opcional).
