# Spec — Rota de path para o Dashboard do settings

**Escopo:** Médio · **Status:** em execução · **Data:** 2026-06-04

## Problema

O Dashboard do mjv-admin só carrega via query param: `/settings?tab=dashboard`.
Queremos a rota de path limpa: `/settings/dashboard`. Segue o mesmo padrão já
aplicado a Internos (`/settings/internals`).

## Decisões (do usuário)

- **D1 — URL antiga:** `/settings?tab=dashboard` **redireciona** (replace) para
  `/settings/dashboard` (mantém bookmarks/links externos).
- **D2 — Escopo:** migrar **apenas** o dashboard. Demais tabs (Monitoramento,
  Planos & serviços, Envios de e-mail, Perfil, Visão geral) continuam por `?tab=`.

## Requisitos

- **R1** — `/settings/dashboard` renderiza a tab Dashboard (idêntica à atual).
- **R2** — `/settings?tab=dashboard` redireciona (replace) para `/settings/dashboard`.
- **R3** — O landing default do mjv-admin (`/settings` sem tab) resolve para
  `/settings/dashboard` (antes resolvia para `?tab=dashboard`).
- **R4** — Navegações internas hardcoded (login, troca de tenant, sidebar global,
  redirect da home) passam a apontar direto para `/settings/dashboard`.
- **R5** — Trocar de Dashboard para outra tab volta para `/settings?tab=...`
  corretamente (sem herdar o pathname `/settings/dashboard`).
- **R6** — Nenhuma regressão nas demais tabs/drill-in de clientes/Internos.

## Arquitetura da mudança (contida)

Fluxo de tabs passa pelo hook `useSettingsNavigation` (`activeTab` + `setActiveTab`).

1. `apps/web/src/App.tsx` — rota `settings/dashboard` (mesmo `SettingsView`) +
   `MjvHomeRedirect` aponta para o path.
2. `use-settings-navigation.ts`:
   - `effectiveTabParam` = `'dashboard'` quando `pathname === '/settings/dashboard'`,
     senão `?tab` (alimenta `activeTab`).
   - effect de normalização: se `activeTab === 'dashboard'` e não está na rota,
     `navigate('/settings/dashboard', { replace })` — cobre R2 (legacy) e R3 (default).
   - na rota dashboard, normalização é no-op (canônico).
   - `setActiveTab('dashboard')` → navega para o path; demais tabs → `/settings?tab=`.
3. Navegações hardcoded `/settings?tab=dashboard` → `/settings/dashboard`:
   `LoginForm.tsx` (×3), `TenantSwitcher.tsx`, `AppSidebarMVP.tsx`.

Navegações para `?tab=profile` (UserMenu, MembersList) permanecem — profile não migra.

## Verificação

- `tsc --noEmit` limpo.
- Testes `features/settings` verdes.
- Manual (mjv-admin): login cai em `/settings/dashboard`; colar
  `/settings?tab=dashboard` redireciona; trocar para outra tab volta a `?tab=`;
  voltar para Dashboard usa o path.
