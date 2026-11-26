# Sidebar MVP: menus só pelo PLANO do tenant — Specification

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Escopo:** Large (3 apps: `api-app`, `api-auth`, `web`)
**Data:** 2026-09-25
**Antecessora:** `sidebar-menus-pelo-plano` (o backend já capa as flags da sessão pelo plano)
**Decisão do usuário:** só o MENU muda; as rotas (`RequireFeature`) seguem pela tool do usuário (25/09).

---

## Problem Statement

`AppSidebarMVP` decide o que mostrar por `useCanUseFeature(...)`, que lê
`user.featureFlags` — a tool **do usuário**, já capada pelo plano no backend.
Um membro com a tool pessoal desligada perde o menu mesmo com o plano do cliente
liberando. O pedido: os menus seguem **só o plano do tenant ao qual o usuário
está associado**; a tool do usuário **não** entra na decisão.

E o recorte muda de tool em dois itens: **Espaços** e **Novo chat** passam a
seguir a tool `ai_squad` do plano (hoje: `workspaces` e `ai_squad` do usuário).

## Não há de onde ler o plano hoje

O front só conhece `plan_tools` na listagem `GET /admin/customers`, que é
**só MJV** (`TenantsProvider`). `GET /admin/organization/overview` exclui o
`customer-member`. O `resolveUserFeatureFlags` (api-app) já calcula o plano do
cliente em contexto (`contextoDoCliente` → `plano`), mas só devolve as flags
mescladas. **O plano precisa viajar na sessão**: login / google / refresh.

Caminho (sem mudança no gateway, que é proxy puro):

```
api-app resolveUserFeatureFlags → { featureFlags, planTools }
  → verify-credentials / find-user-by-email (AppUser do fio)
  → api-auth app-provision.client toAppUser (whitelist!) → AppUser do port
  → auth.controller login|google|refresh → body.user.planTools
  → web AuthProvider buildUser → user.planTools
```

## Requisitos

### Backend

| ID | Requisito |
|---|---|
| **SPP-01** | `resolveUserFeatureFlags` devolve `planTools: {personas_sinteticas, workspaces, ai_squad}` do plano do cliente em contexto — o `plano` que `contextoDoCliente` já calcula. Sem plano / cliente inexistente = tudo `false` (`TETO_ZERO`, D-1 da antecessora). |
| **SPP-02** | Cliente em contexto: `customer-*`/`admin` → o próprio tenant; `mjv-*` → o `x-customer-id` (mesma regra das flags). `mjv-*` sem cliente e `mjv-member` sem atribuição → `planTools` **ausente**. |
| **SPP-03** | `featureFlags` **não muda** (continua capado como hoje; as rotas dependem dele). |
| **SPP-04** | api-app: `AppUser` do fio (`verify-credentials`, `find-user-by-email`) carrega `planTools`. |
| **SPP-05** | api-auth: `AppUser` do port e o `toAppUser` do client repassam `planTools`; login, google e refresh o devolvem em `body.user`. |

### Front

| ID | Requisito |
|---|---|
| **SPP-06** | `User.planTools` (do corpo do login/refresh). Refresh sem `user` no corpo preserva o anterior, como já faz com `featureFlags`. |
| **SPP-07** | Hook `usePlanTool(key)`: `user.planTools?.[key] === true`. **Não** lê `featureFlags`. `planTools` ausente = `false`. |
| **SPP-08** | Grupo "Personas Sintéticas" (Minhas Personas + Pesquisas Quali) ← `usePlanTool('personas_sinteticas')`. |
| **SPP-09** | Card **Espaços** ← `usePlanTool('ai_squad')`. |
| **SPP-10** | **Novo chat** ← `usePlanTool('ai_squad')`. |
| **SPP-11** | Grupo **AI Squads** (Minhas Squads + Sessões, e o rótulo) ← `usePlanTool('ai_squad')`. O **Squad Studio** segue `canManageSquad` (não é tool do cliente — D2 de `sidebar-nav-sync-mock`). |
| **SPP-12** | `create_workspace` (criar espaço, dentro do card) segue pela flag do usuário — não é tool do plano. |

## Consequências (aceitas / a validar)

- **mjv-* sem cliente selecionado não vê nenhum desses menus** (não há plano).
  Para `mjv-admin` é o comportamento de hoje (`semClienteEscolhido`). Para
  `mjv-member` sem cliente é **mudança**: hoje ele os vê pelo escape de `CLIENT_TOOLS`.
- A tool `workspaces` do plano **deixa de afetar o menu** (Espaços segue `ai_squad`).
- Membro com tool pessoal desligada e plano ligado **vê o menu e é barrado na rota**
  (`RequireFeature` com a mensagem de revogado). Decisão do usuário.
- **Ordem de deploy: api-app → api-auth → web.** Front antes do backend = `planTools`
  ausente = sidebar sem esses menus para todos.
- Sessão aberta antes do deploy só ganha `planTools` no próximo refresh.

## Fora de escopo

- `RequireFeature` / rotas; `useCanUseFeature`; `useTenantToolEnabled`.
- `AppSidebarDemoFebraban` e outras sidebars.
- Guarda do `HomeView` (barra/convites da home).

## Critérios de aceite (testes nomeados)

- api-app `resolve-user-feature-flags.spec.ts`: `customer com plano devolve planTools do plano mesmo com a flag do usuário desligada`; `customer sem plano devolve planTools tudo false`; `mjv-admin com cliente devolve planTools do plano do cliente`; `mjv sem cliente não devolve planTools`; `mjv-member sem atribuição não devolve planTools`.
- api-app `verify-credentials.use-case.spec.ts`: `o AppUser carrega planTools`.
- api-auth `app-provision.client.spec.ts`: `toAppUser repassa planTools`; `auth.controller.spec.ts`: login e refresh devolvem `user.planTools`.
- web `AppSidebarMVP.test.tsx`: para cada um de Personas/Quali, Espaços, Novo chat, Minhas Squads, Sessões — `oculto com a tool do plano false mesmo com a flag do usuário true` e `visível com a tool do plano true mesmo com a flag do usuário false`; `Espaços segue ai_squad, não workspaces`; `Squad Studio independe do plano`.
- web `AuthProvider`: `refresh sem user no corpo preserva planTools`.
- Gates: `pnpm test` nos três apps (comparar com baseline de develop — há falhas pré-existentes conhecidas), `tsc` sem erro novo.
