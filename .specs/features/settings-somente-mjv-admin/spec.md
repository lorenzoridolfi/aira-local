# /settings/* exclusivo do mjv-admin (exceto Perfil e Visão geral de customer-admin e mjv-member)

**Status:** Implementado (30/09/2026), não commitado
**Escopo:** Large (front `apps/web` + backend `apps/api-app`)

## Problema

Qualquer perfil logado alcança `/settings/*`. Hoje:

- todos os perfis acessam a aba **Perfil** (`UserMenu.tsx:120`, `/settings?tab=profile`);
- o **customer-admin** administra a própria organização na **Visão geral**, pelo grupo "Gestão" (`AppSidebarMVP.tsx:503-520`, `/settings?tab=overview`);
- o **mjv-member** entra no drill-in de cliente `/settings/tenant/:id`.

A regra de produto passa a ser: **`/settings` e todos os subpaths são exclusivos do `mjv-admin`**.

## Decisões (usuário, 30/09/2026)

| # | Decisão |
|---|---|
| D1 | ~~Bloqueio total~~ — **revisada (30/09)**, ver D4. |
| D2 | Perfil que acessa uma URL de settings **não permitida para ele** é **deslogado** (`POST /auth/logout` + limpa sessão) e **redirecionado para `/login`**. |
| D3 | Backend também é reforçado: endpoints consumidos **somente** por telas de settings fecham para quem perdeu acesso. |
| D4 | **customer-admin mantém a regra atual**: pode `/settings?tab=profile` e `/settings?tab=overview` (Visão geral / Gestão). Qualquer outra URL de settings — inclusive `/settings` **sem** `?tab=` (ao remover `?tab=profile`) — desloga. |
| D5 | **customer-member** não pode usar nenhuma rota de settings (nem Perfil). |
| D6 | **mjv-member** (revisada 30/09): pode `/settings?tab=profile` e `/settings?tab=overview` — o overview é a organização do **cliente selecionado** (TenantSwitcher), e só de cliente ao qual ele **está associado** (`mjv_customer_assignments`). Qualquer outra URL de settings (incl. drill-in `/settings/tenant/:id`) desloga. |

### Matriz de acesso (front)

| URL | mjv-admin | customer-admin | mjv-member | customer-member |
|---|---|---|---|---|
| `/settings?tab=profile` | ✅ | ✅ | ✅ | ⛔ logout |
| `/settings?tab=overview` | ✅ | ✅ (própria org) | ✅ (cliente selecionado **associado**) | ⛔ logout |
| `/settings` (sem tab ou outra tab, incl. legacy `perfil`/`uso`/`membros`) | ✅ | ⛔ logout | ⛔ logout | ⛔ logout |
| `/settings/*` (dashboard, usage, plans, email-templates…, internals, tenant/:id) | ✅ | ⛔ logout | ⛔ logout | ⛔ logout |

## Requisitos

### Front (`apps/web`)

| ID | Requisito |
|---|---|
| SET-01 | Todas as rotas `settings`, `settings/dashboard`, `settings/usage`, `settings/plans`, `settings/email-templates[/:section[/:scenario[/:role]]]`, `settings/internals` e `settings/tenant/:tenantId` ficam sob um guard de rota `RequireSettingsAccess`, montado dentro do `AuthGuard`. |
| SET-02 | Se a URL não for permitida para a role (matriz acima), o guard chama `logout()` e navega para `/login` com `replace`. O guard **não** preserva o destino (`state.from`); se preservasse, o usuário cairia em loop login → settings → logout. |
| SET-03 | O guard não renderiza nenhum conteúdo de settings antes do redirect (nenhum flash da tela e nenhuma chamada a `/admin/*`). |
| SET-04 | O predicado é puro e testável, `canAccessSettings(appRole, pathname, tab)` — `tab` é o valor **cru** de `?tab=` (sem resolver legacy), em `providers/app-role.ts`, no mesmo padrão de `canManageSquad`. |
| SET-05 | Nenhum link leva a logout: item "Configurações" do `UserMenu` (`/settings?tab=profile`) some só para customer-member; grupo "Gestão" do customer-admin **fica**. |
| SET-06a | mjv-member em `?tab=overview` renderiza o `MjvTenantOverviewView` (cliente do combo; a lista de clientes dele já vem recortada pela atribuição — !508), **não** o `TenantOverviewView` self-scoped (que mostraria a org MJV). `MJV_MEMBER_TABS` ganha `overview`; o aside dele mostra Perfil + Visão geral. Sem cliente selecionado → empty state existente. |
| SET-06 | Links internos de settings do customer-admin e do mjv-member sempre carregam `?tab=` explícito (aside Perfil/Visão geral, "Editar perfil" em `MembersList.tsx:668`, normalização de URL do `use-settings-navigation`) — nenhum deles pode produzir `/settings` sem tab para ele. Poda de código morto do mjv-member/customer-member **fora de escopo** (só o gate). |

### Backend (`apps/api-app`)

Hoje o backend **não verifica a atribuição do mjv-member**: `resolveManagedCustomerId` devolve o `:customerId` da URL para qualquer perfil MJV, e `GET /admin/customers/:id/overview` também não recorta. Um mjv-member lê/gere qualquer cliente trocando o id (IDOR). D6 exige a associação, então ela passa a ser verificada no servidor.

| ID | Endpoint(s) | Hoje → Depois |
|---|---|---|
| SET-07 | `GET /admin/customers/:id/audit-events` (`customers.controller.ts:72`) — só o drill-in usa | mjv-admin, mjv-member → **mjv-admin** |
| SET-07b | `GET /admin/customers/:id/overview` (`:65`) | mjv-admin, mjv-member → mesmas roles **+ mjv-member só se associado** (403 caso contrário) |
| SET-08 | `CustomerMembersController` inteiro (inclui `feature-flags` `:161`) | roles inalteradas; **mjv-member só no cliente associado** (403 caso contrário). customer-admin segue escopado ao próprio tenant pelo `@ManagedCustomerId()` |
| SET-09 | `OrganizationController` (self-scoped: para o member devolveria a org MJV) | 3 roles → **mjv-admin, customer-admin** |
| SET-10 | Verificação de associação reutilizável: guard `MjvMemberAssignmentGuard` (ou equivalente) que, para `mjv-member` e só para ele, checa `MjvAssignmentRepository.existsAssignment(x-user-sub, :customerId\|:id)`; sem sub ou sem atribuição → 403. mjv-admin e customer-admin passam direto. |

**Continuam como estão**, porque têm consumidores fora de settings:

- `GET /admin/customers`: TenantSwitcher, ClientesCard e aira-squad do mjv-member;
- `POST /admin/customers` e `POST /admin/customers/:id/plan`: já são mjv-admin;
- os demais `/admin/*`, que já são mjv-admin.

## Consequências aceitas

- customer-admin: sem mudança funcional, exceto `/settings` sem tab (antes caía na Visão geral por default) agora desloga.
- customer-member perde a aba Perfil (impacto real nulo: `ProfileForm` salva mock; troca de senha não tem endpoint).
- mjv-member perde o drill-in `/settings/tenant/:id` (vira logout) e ganha a Visão geral do cliente selecionado; perde acesso a clientes não associados em overview/members (fecha o IDOR).
- ~~Capacidades do mjv-member = convidar/trocar role/remover/flags~~ **SPEC_DEVIATION (corrigida na implementação):** no drill-in ele já era só leitura na UI (`permissionsForVariant('mjv-member')`), exceto troca de feature flag. A Visão geral mantém essa paridade (`MjvTenantOverviewView variant="mjv-member"`). O backend segue aceitando as mutações de membros para mjv-member **associado** (roles inalteradas).
- O grupo "Clientes" do aside do SettingsView (links para `/settings/tenant/:id`) passa a aparecer só para o mjv-admin — para o mjv-member ele levaria a logout.

## Fora de escopo

- Criar outra tela de Perfil ou de gestão da organização para os perfis que perderam acesso.
- O bug pré-existente do `TenantsProvider`, que dispara `GET /admin/customers` para qualquer perfil (memória `feedback_app_role_unica_no_token`).
- Trocar o `fetch` cru por `apiFetch` em `use-email-*` e `PlansProvider`.

## Critérios de aceite

1. Cada célula ⛔ da matriz, por URL direta: termina em `/login`, com `POST /auth/logout` disparado e sem render/`GET /admin/*` de settings.
2. customer-admin em `?tab=profile` e `?tab=overview` funciona como hoje, e alternar entre as duas no aside não desloga.
3. mjv-admin navega por todas as rotas de settings como hoje.
4. Backend: mjv-member **403** em audit-events e Organization; **2xx** em overview/members de cliente associado e **403** em não associado; customer-admin inalterado; mjv-admin 2xx. Prova: unit do guard + `admin-guards.e2e.spec.ts`.
5. Nenhum link visível para um perfil leva a uma célula ⛔.
5. Gates:
   - `apps/web`: `vitest run` + `tsc --noEmit` sem falhas **novas**. O baseline de develop já tem 15 falhas.
   - `apps/api-app`: `vitest run` + `test:e2e` + `typecheck` sem falhas novas.
