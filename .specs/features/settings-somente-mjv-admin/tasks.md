# Tasks — settings-somente-mjv-admin

Branch: `feat/settings-somente-mjv-admin` (a partir de `develop`)

As tasks marcadas com `[P]` podem rodar em paralelo. Front e backend são independentes.

## Front (`apps/web`)

### T1 ✅ — Predicado `canAccessSettings`

- **Onde:** `providers/app-role.ts` e seu teste.
- **O quê:** `canAccessSettings(appRole, pathname, rawTab)`:
  - `mjv-admin` → sempre `true`;
  - `customer-admin` e `mjv-member` → `true` só com `pathname === '/settings'` e `rawTab` igual a `'profile'` ou `'overview'`;
  - os demais → `false`.
- **Pronto quando:** houver teste unitário cobrindo toda a matriz da spec, incluindo `/settings` sem tab, as tabs legacy `perfil`/`uso` e `null`.
- **Requisito:** SET-04.

### T2 ✅ — Guard `RequireSettingsAccess` (depende de T1)

- **Onde:** `providers/RequireSettingsAccess.tsx` e o teste.
- **Padrão a seguir:** `StudioGuard` e `GuardOutlet`.
- **O quê:** lê `useLocation()` e `useSearchParams()`. Se não permitido, chama `logout()` num efeito e renderiza `<Navigate to="/login" replace />`, sem `<Outlet/>`. Se permitido, renderiza `<Outlet/>`.
- **Testes:**
  - as células ⛔ da matriz chamam `logout`, vão para `/login` e não renderizam o filho;
  - as células ✅ renderizam o filho;
  - o customer-admin alternando entre `?tab=profile` e `?tab=overview` não chama `logout`.
- **Requisitos:** SET-02, SET-03.

### T3 ✅ — Envolver as rotas (depende de T2)

- **Onde:** `App.tsx:249-273`.
- **O quê:** colocar as 10 rotas de settings dentro de `<Route element={<RequireSettingsAccess/>}>`.
- **Teste:** um caso em `App.routes.test.tsx`, se o padrão do arquivo permitir.
- **Requisito:** SET-01.

### T4 ✅ [P] — Links

- **O quê:**
  - `UserMenu.tsx:120`: o item "Configurações" some só para customer-member.
  - Auditar os caminhos internos do customer-admin e do mjv-member: aside, `MembersList.tsx:668`, normalização/redirect do `use-settings-navigation` (em particular o default `overview` quando falta tab) e `TenantSwitcher.tsx:20`. Confirmar que nenhum deles gera `/settings` sem `?tab=` para ele. Corrigir se gerar.
- **Testes:** ajustar os existentes.
- **Requisitos:** SET-05, SET-06.

### T4b ✅ — Visão geral do mjv-member (depende de T3)

- **Onde:** `use-settings-navigation.ts` (`MJV_MEMBER_TABS` ganha `overview`) e `SettingsView.tsx` (`renderContent`).
- **O quê:** mjv-member em `?tab=overview` renderiza o `MjvTenantOverviewView`, não o `TenantOverviewView`.
- **Testes:** mjv-member vê Perfil e Visão geral no aside; o overview usa `GET /admin/customers/:id/overview` do cliente selecionado.
- **Requisito:** SET-06a.

### T5 ✅ — Testes de settings que simulam perfis bloqueados (depende de T3)

- **Onde:** `SettingsView.test.tsx` e `use-settings-navigation*.test.tsx`.
- **O quê:** esses testes renderizam o `SettingsView` direto, sem o guard, então devem continuar passando. Se algum quebrar, investigar antes de alterar.

## Backend (`apps/api-app`)

### T6 ✅ — Guard de associação do mjv-member

- **Onde:** `common/guards/mjv-member-assignment.guard.ts` e o spec.
- **O quê:** se `req.user.roles` inclui `mjv-member` e não inclui `mjv-admin`, lê o `x-user-sub` (mesma fonte do `ListCustomersUseCase`) e o param `customerId` ou `id`, e chama `MjvAssignmentRepository.existsAssignment`. Se falso ou sem sub, 403. Os outros perfis passam direto.
- **Spec:** member associado passa; não associado, 403; sem sub, 403; admin e customer-admin passam sem consultar o repositório.
- **Requisito:** SET-10.

### T7 ✅ [P] (depende de T6) — `customers.controller.ts`

- **O quê:**
  - método `:72` (audit-events): `@Roles('mjv-admin')`;
  - método `:65` (overview): aplicar o guard da T6.
- **Requisitos:** SET-07, SET-07b.

### T8 ✅ [P] (depende de T6) — `customer-members.controller.ts` e `organization.controller.ts`

- **O quê:**
  - no CustomerMembers, aplicar o guard da T6 na classe, sem mudar roles;
  - no Organization, `@Roles('mjv-admin', 'customer-admin')`;
  - atualizar os comentários de decisão, inclusive o de `resolveManagedCustomerId`, que diz "Perfis MJV administram qualquer organização".
- **Requisitos:** SET-08, SET-09.

### T9 ✅ — E2E de guards (depende de T7 e T8)

- **Onde:** `test/e2e/admin-guards.e2e.spec.ts`.
- **O quê:** casos de mjv-member associado recebendo 2xx, não associado recebendo 403, e 403 em audit-events e Organization.

## Verificação final

- **Gates:** web com `test` e `typecheck`; api-app com `test`, `test:e2e` e `typecheck`.
- **Baseline:** comparar com develop. O web já tem 15 falhas.
- **Manual (local):**
  - Logar como customer-admin. `?tab=profile` e `?tab=overview` devem funcionar. Tirar o `?tab` deve levar a `/login`, e um F5 não pode voltar logado.
  - Logar como customer-member e abrir `/settings?tab=profile`. Deve ir para `/login`.
  - Logar como mjv-member. `?tab=overview` deve mostrar o cliente selecionado. `/settings/tenant/<id>` deve levar a `/login`. Chamar a API de overview com o id de um cliente não associado deve dar 403.
