# Feature: aira-squad (port + wiring no sidebar)

## Contexto

A feature `aira-squad` (orquestração de squads de especialistas — triagem → canvas →
biblioteca) foi **copiada manualmente** do app protótipo `apps/web-mock` para o app real
`apps/web` (68 arquivos em `apps/web/src/features/aira-squad/`). O objetivo imediato: **fazer
compilar** e **disponibilizar no sidebar**, rodando com **dados mock** (engine real fica
opt-in via `VITE_CREW_ENGINE=1`, dev-only, como já desenhado no código).

`web-mock` é referência de **design**, não de compilação — ele próprio tem ~1614 erros de
tipo. Portanto o port exige adaptar o código à realidade do `web` + do pacote compartilhado
`@aira/ui` (que fica em `apps/web/packages/aira-ui`, consumido pelos dois apps).

## Estado atual (working tree, não commitado)

- `??` `apps/web/src/features/aira-squad/` — 68 arquivos novos
- `M` `apps/web/src/App.tsx` — rotas `canvas`, `canvas/triage`, `canvas/library` (manter)
- `M` `apps/web/src/layouts/AppLayout.tsx` — mistura wiring do squad + regressão
- `M` `apps/web/src/providers/ReviewContext.tsx` — **regressão** (reescrita que removeu API)
- `??` `apps/web/src/components/shared/SavingIndicator.tsx` — parte da regressão

## Diagnóstico: 68 erros `tsc`, dois grupos independentes

### Grupo A — Regressão no ReviewContext (23 erros) — NÃO relacionada ao squad
A reescrita de `ReviewContext.tsx` (−210 linhas) removeu membros usados pelos fluxos
existentes de quali/research/forms: `entrevistaId`, `editingEntrevistaId`,
`entrevistaResultado`, `beginProcessing/updateProcessing/endProcessing`, `processingMeta`,
prop `initialReview`. Confirmado que `aira-squad` **não** importa `ReviewContext`.
**Decisão do usuário:** reverter e isolar (restaurar original; SavingIndicator/saveStatus
vira feature própria depois, se desejado).

### Grupo B — Port do aira-squad (45 erros)
- **Mock data ausente** (`@/mocks`): `MOCK_EXPERTS`, `MOCK_SQUADS`, `MOCK_SUGGESTION`,
  `MOCK_TRIAGE_ANALYSIS_STEPS`, `MOCK_TRIAGE_MATCH_STEPS`, `MOCK_TRIAGE_FINALIZE_STEPS`,
  `MOCK_TRIAGE_CHECKPOINT`, `MOCK_DELIVERIES` — fonte: `web-mock/src/mocks/aira-squad-mock-data.ts`
- **Flags de env ausentes** (`@/lib/env`): `CREW_ENGINE_URL`, `CREW_ENGINE_ENABLED`
- **Módulos locais ausentes** (existem em web-mock, copiar): `components/shared/OpenSidebarButton`,
  `components/shared/EntityCard`, `features/workspaces/components/attachments/{types,helpers}`
- **Helpers ausentes**: `cleanDash` (`@/lib/ui/copy`), `getClientName` (`persona-card-helpers`)
- **Ícone inexistente**: `CirclePile` (lucide) — usado em SquadCard, LibraryAside,
  LibraryOverview e no grupo novo do sidebar; substituir por ícone lucide existente
- **APIs divergentes do `@aira/ui`**:
  - `@aira/ui/patterns/artifact-tree` + `@aira/ui/components/artifact-row` — existem locais
    em `web-mock/src/components/artifact-tree/`; copiar p/ web e reapontar imports
  - `PromptBar`: props `onAttach` / `slashCommands` — reconciliar com o PromptBar do web
  - Button variante `"reveal"`; PersonaCard prop `selectable`; AvatarGroup prop `size`;
    comparações string/number em `ExpertsExplorer` — adaptação pontual

## Requisitos

- **R1** — Os 23 erros do Grupo A eliminados restaurando o `ReviewContext`/`AppLayout`
  originais, sem alterar comportamento dos fluxos quali/research/forms.
- **R2** — Os 45 erros do Grupo B eliminados; `apps/web` compila (`tsc --noEmit`) limpo.
- **R3** — aira-squad roda com dados mock; engine real opt-in via `VITE_CREW_ENGINE=1`.
- **R4** — Item "Squads de trabalho" no sidebar → `/canvas/library`; rotas canvas/triage/library
  funcionando; sidebar oculto no hub (`/canvas`, `/canvas/triage`) via `collapsible="offcanvas"`.
- **R5** — Testes do `aira-squad` (vitest) passam; nenhum teste existente do `web` regride.

## Fora de escopo

- Integração real com o crew-engine (backend).
- Recriar/estender `@aira/ui` além do mínimo para o squad compilar.
- Feature `SavingIndicator`/`saveStatus` (parqueada; reavaliar depois).
