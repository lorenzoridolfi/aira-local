# Tool revogada some do menu e barra a rota — Specification

**Escopo:** Large (6 arquivos de produção + 1 novo, ~6 de teste, 2 apps de navegação)
**Apps:** `apps/web` apenas
**Decisões do usuário:** `context.md` (D-1 a D-3)
**Design:** dispensado — o guard espelha o `RequirePhase` (`providers/ReviewGuard.tsx`), padrão já no repo
**Data:** 2026-09-18

---

## Problem Statement

Hoje a tool revogada **aparece desabilitada** com o motivo no tooltip. O pedido é
que ela **não apareça**, e (D-2) que a rota correspondente também não seja
alcançável por URL.

O estado atual, todo em `disabled + tooltip`:

| Entrada | Flag | Onde |
|---|---|---|
| Minhas Personas | `personas_sinteticas` | `AppSidebarMVP`, `AppSidebarDemoFebraban` |
| Pesquisas Quali | `pesquisa_quali` | `AppSidebarMVP`, `AppSidebarDemoFebraban` |
| Espaços | `workspaces` | `AppSidebarMVP` — **três formatos**: colapsado, sem espaço selecionado, dropdown |
| Squads de trabalho | `ai_squad` | `AppSidebarMVP` |
| AI Squads **e** Sessões | `ai_squad` | `AppSidebarDemoFebraban` — as duas |
| *Criar novo espaço* | `create_workspace` | `AppSidebarMVP` — item do dropdown de Espaços |

E as rotas, todas abertas por URL:

| Área | Rotas | Flag |
|---|---|---|
| Personas | `/personas`, `/personas/briefing`, `/personas/selection` | `personas_sinteticas` |
| Quali | `/quali`, `/quali/setup`, `/quali/forms`, `/quali/research`, `/quali/:entrevistaId/research` | `pesquisa_quali` |
| Espaços | `/workspaces`, `/workspaces/:id`, `/workspaces/:id/chat` | `workspaces` |
| Squad | todo o bloco do `SquadCatalogProvider` — `/canvas/*` | `ai_squad` |

Há ainda **um caminho para o Squad que não passa pela sidebar**: o `PromptBar` da
Home navega para `/canvas/triage` (`HomeView.tsx:78`). Escondendo só a sidebar, o
cliente com `ai_squad` revogado chegaria ao squad **pelo caminho mais usado** —
e, com o guard da D-2, tomaria um redirect no meio da ação.

## Goals

- [ ] **G1** — Flag `false` ⇒ a entrada **não é renderizada** na sidebar (D-1).
- [ ] **G2** — Grupo que fica sem nenhuma entrada visível **some inteiro**, rótulo
      e espaçamento junto — nada de "Personas Sintéticas" sozinho na tela.
- [ ] **G3** — A rota da área revogada **não é alcançável**: redireciona para `/`
      com aviso (D-2).
- [ ] **G4** — O `PromptBar` da Home não leva ao squad com `ai_squad` revogado.
- [ ] **G5** — `mjv-*` sem cliente selecionado **não perde nada**: o escape do
      `useCanUseFeature` já devolve `true` para as tools do cliente, e é o que
      impede este trabalho de reintroduzir o defeito do `66ea6602`.
- [ ] **G6** — Zero regressão com todas as flags ligadas: sidebar, rotas e Home
      seguem exatamente como hoje.

## Requisitos

### Sidebar

| ID | Requisito | Verificação |
|---|---|---|
| S1 | `AppSidebarMVP`: Espaços não renderiza com `workspaces` false — **nos três formatos** | `AppSidebarMVP.test.tsx` |
| S2 | `AppSidebarMVP`: "Squads de trabalho" não renderiza com `ai_squad` false, e o `SidebarGroup` dele some junto | `AppSidebarMVP.test.tsx` |
| S3 | `AppSidebarMVP`: Minhas Personas / Pesquisas Quali não renderizam com a sua flag false | `AppSidebarMVP.test.tsx` |
| S4 | `AppSidebarMVP`: com **as duas** flags de personas/quali false, o grupo inteiro some — inclusive o rótulo "Personas Sintéticas" (G2) | `AppSidebarMVP.test.tsx` |
| S5 | `AppSidebarMVP`: "Criar novo espaço" não renderiza com `create_workspace` false (D-3) | `AppSidebarMVP.test.tsx` |
| S6 | `AppSidebarDemoFebraban`: AI Squads **e** Sessões somem com `ai_squad` false, e o grupo das duas some junto | `AppSidebarDemoFebraban.test.tsx` |
| S7 | `AppSidebarDemoFebraban`: Personas / Quali somem com a sua flag false; o grupo some quando as duas somem | `AppSidebarDemoFebraban.test.tsx` |
| S8 | Nenhum `COPY.revoked.*` nem tooltip "desativad{o,a} pelo admin" sobra nas duas sidebars | `grep` + revisão |

### Guard de rota

| ID | Requisito | Verificação |
|---|---|---|
| R1 | `RequireFeature` novo, espelhando o `RequirePhase`: `<Outlet />` quando permitido, `<Navigate to replace />` + `toast.error` quando não | `RequireFeature.test.tsx` (novo) |
| R2 | O toast dispara **uma vez** por bloqueio, não a cada render | `RequireFeature.test.tsx` |
| R3 | `/personas*` guardadas por `personas_sinteticas` | teste de rota |
| R4 | `/quali*` guardadas por `pesquisa_quali` | teste de rota |
| R5 | `/workspaces*` guardadas por `workspaces` | teste de rota |
| R6 | `/canvas/*` (bloco inteiro do `SquadCatalogProvider`) guardado por `ai_squad` | teste de rota |
| R7 | Com a flag ligada, a rota renderiza normalmente — sem redirect e sem toast | teste de rota |
| R8 | Os redirects legacy (`/home-personas`, `/briefing`, `/research`, `/personas/selecao`, …) caem no guard **depois** do redirect, não antes | teste de rota |

### Home

| ID | Requisito | Verificação |
|---|---|---|
| H1 | Com `ai_squad` false, o `PromptBar` fica desabilitado e o submit não navega | `HomeView.test.tsx` |
| H2 | Com `ai_squad` false, aparece o motivo (`COPY.revoked.aiSquad`) abaixo da barra | `HomeView.test.tsx` |
| H3 | As sugestões de desafio (demo-febraban) não aparecem com `ai_squad` false | `HomeView.test.tsx` |

## Out of Scope

- **Bloquear a API.** O guard barra navegação. Quem impede leitura fora de
  contexto segue sendo o `useTenantScope`, no hook de dados — e o backend.
- **Outros pontos de entrada para `/canvas`** além da Home: `TriageView`,
  `CanvasView` e `LibrarySessions` navegam entre telas **de dentro** da área do
  squad, já protegida pelo guard na borda.
- **`ChatView` (`/chat`)** — não tem flag hoje e não ganha uma aqui.
- **Backend.** Nenhuma mudança: as flags e a cascata são as da entrega anterior.

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| R-1 | **Esconder é o que o `66ea6602` desfez.** Se o escape do `useCanUseFeature` for removido algum dia, o MJV volta a ficar sem caminho — e agora **também barrado pelo guard**, que é pior que antes | G5 vira teste explícito: `mjv-*` sem cliente vê tudo e navega em tudo. O comentário do `66ea6602` nas sidebars é reescrito para dizer o que mudou e o que sustenta a decisão |
| R-2 | Grupo vazio com rótulo órfão (G2) | S4, S6 e S7 testam o grupo, não só o item |
| R-3 | O guard redireciona para `/` durante uma ação em andamento (ex.: submit da Home) | H1 fecha o caminho na origem: sem flag, a barra nem submete |
| R-4 | Usuário com bookmark numa rota revogada toma redirect "mudo" | R1 exige o `toast.error` com o motivo, como o `RequirePhase` faz |
| R-5 | `RequireFeature` chama `useCanUseFeature`, que chama `useTenant` — e `useTenant` **lança** fora do provider | O guard vive dentro do `BrowserRouter`, que está dentro do `TenantProvider`; o teste do guard monta a árvore completa |
