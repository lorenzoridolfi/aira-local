# Sidebar primária sincronizada com o aira-squad-mock — Specification

## Problem Statement

A nav primária do web (`apps/web/src/components/shared/AppSidebarMVP.tsx`) ficou para trás da mesma sidebar no `aira-squad-mock` (`apps/web/src/components/shared/AppSidebar.tsx`, 24/09/2026). Hoje o rail recolhido mostra todos os ícones, os itens usam o tamanho `sm` e o Squad Studio some junto com a tool `ai_squad`. No mock, o Studio é tratado como autoria da MJV, e não como tool do cliente.

A cópia NÃO pode ser feita de arquivo inteiro: nestes pontos o web está à frente do mock:
- ele usa `GLOSSARY_PHRASES.MINHAS_SQUADS`, onde o mock tem a string fixa;
- tem comentários mais novos;
- tem os testes de "tenant sem plano".

## Goals

- [ ] O `AppSidebarMVP` reproduz os 3 comportamentos do `AppSidebar` do mock (P1–P3), sem regredir o que o web já tem.
- [ ] `pnpm test` (gate do web) sem falha nova em `AppSidebarMVP.test.tsx` / `AppSidebarDemoFebraban.test.tsx`, e `tsc -b` sem erro novo.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Renomear `AppSidebarMVP` → `AppSidebar` | Decisão D3: o diff fica menor |
| `CollapsibleAside`, `collapsesToRail` do `PageSidebarLayout`, `LibraryAside`/`SettingsAside` em rail | Decisão D1: o escopo é só a nav primária |
| `SidebarStepItem` (trilha de etapas) | D1. Além disso, os desenhos divergem (o do web é de 22/09 e o do mock de 17/09) |
| `AppSidebarDemoFebraban` | O diff contra o mock é só de comentário |
| `@aira/ui` `sidebar.tsx` | Idêntico nos dois projetos |

---

## User Stories

### P1: Rail recolhido mostra só o logo ⭐ MVP

**User Story**: Como usuário com a sidebar recolhida, quero ver só o ícone da Aira em repouso, com os ícones de navegação aparecendo quando encosto no rail. Assim, a lateral não compete com o conteúdo.

**Acceptance Criteria**:
1. WHEN a sidebar está recolhida (desktop) THEN o `<Sidebar>` SHALL receber `group/rail cursor-pointer border-transparent` e o `SidebarContent` SHALL receber `opacity-0 pointer-events-none` + `group-hover/rail:opacity-100 group-hover/rail:pointer-events-auto` + `group-focus-within/rail:*`.
2. WHEN a sidebar está expandida THEN nenhuma dessas classes SHALL estar aplicada (o `className` do `SidebarContent` fica vazio), e a borda volta.
3. WHEN o foco de teclado entra no rail THEN os ícones SHALL ficar visíveis (`focus-within`), para o Tab não pousar em botão invisível.
4. WHEN o usuário clica na área vazia do rail recolhido THEN o `handleSidebarClick` SHALL continuar reabrindo o painel (sem regressão).

### P2: Itens de navegação no tamanho padrão ⭐ MVP

**Acceptance Criteria**:
1. Os `SidebarMenuButton` de Espaços, Dashboard, Novo cliente, Home (mobile), Minhas Personas, Pesquisas Quali e Novo chat SHALL usar `size="default"` (hoje usam `sm`), igualando Minhas Squads, Squad Studio e Sessões.

### P3: Squad Studio independe da tool `ai_squad` ⭐ MVP

**User Story**: Como mjv-admin, quero o Squad Studio no menu mesmo quando o cliente escolhido não tem a tool AI Squads, ou quando nenhum cliente está escolhido, porque autorar squad é trabalho da MJV e não uso do cliente.

**Acceptance Criteria**:
1. WHEN `canManageSquad` = true AND `canUseAiSquad` = false THEN o grupo SHALL renderizar só o Squad Studio: sem o rótulo "AI Squads", sem Minhas Squads e sem Sessões.
2. WHEN `canUseAiSquad` = true THEN o grupo SHALL ficar como hoje: o rótulo "AI Squads", depois Minhas Squads → Squad Studio (se `canManageSquad`) → Sessões.
3. WHEN `canUseAiSquad` = false AND `canManageSquad` = false THEN o grupo SHALL sair inteiro (nenhum `SidebarGroup` vazio).
4. WHEN o tenant não tem plano (as 3 tools `false`) e o usuário é mjv-admin THEN Espaços, Personas, Quali, Novo chat, Minhas Squads e Sessões SHALL sumir, e o Squad Studio SHALL ficar. Isto emenda a UI1 de `sidebar-menus-pelo-plano`.
5. O rótulo Minhas Squads SHALL continuar vindo de `GLOSSARY_PHRASES.MINHAS_SQUADS`, e não da string fixa do mock.

---

## Traceability

| ID | Prova |
| --- | --- |
| P1.1–P1.2 | `AppSidebarMVP.test.tsx`: caso novo que verifica as classes em `collapsed` × `expanded` |
| P1.4 | teste existente do clique no rail (sem regressão) |
| P2.1 | caso novo: `data-size="default"` nos 7 botões (se o primitivo expõe `data-size`; senão, revisão de diff) |
| P3.1 | teste `revogada a tool, o grupo inteiro some…` REESCRITO: Studio presente, rótulo/Minhas Squads/Sessões ausentes |
| P3.3 | caso novo: sem tool e sem capability → nenhum dos 4 textos |
| P3.4 | `tenant sem plano`: 'Squad Studio' sai de `ITENS_DE_TOOL`. O caso mjv-admin passa a esperar o Studio, e o caso customer-admin define `canManageSquad = false` (o gate real é só do mjv-admin) |

---

## Validação (24/09/2026)

| ID | Status | Evidência |
| --- | --- | --- |
| P1.1–P1.3 | ✅ | `AppSidebarMVP.test.tsx` › "rail colapsado e tamanho dos itens" (colapsada × expandida × mobile). Com a mutação `collapsedRevealClass = false`, 1 caso fica vermelho |
| P1.4 | ✅ | `handleSidebarClick` intocado. Os dublês do `@aira/ui` não propagam `onClick`, então não há teste de clique no rail (não havia antes). Falta UAT visual |
| P2.1 | ✅ | caso `data-size="default"` em Home, Dashboard, Novo cliente, Minhas Personas, Pesquisas Quali e Novo chat. Espaços é só revisão de diff (o tooltip varia) |
| P3.1–P3.5 | ✅ | 3 casos reescritos + 2 novos. Com a mutação que tira `|| canManageSquad`, 3 casos ficam vermelhos |
| Gate | ✅ | `vitest` AppSidebarMVP + AppSidebarDemoFebraban: 90/90. `tsc -b`: 0 erros |
