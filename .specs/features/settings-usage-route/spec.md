# Spec — Rota de path para o Monitoramento (usage) do settings

**Escopo:** Médio · **Status:** em execução · **Data:** 2026-06-04

## Problema

A tab Monitoramento (`usage`, mjv-admin) só carrega via `/settings?tab=usage`.
Queremos a rota de path: `/settings/usage`. Terceira tab a migrar, após
Internos (`/settings/internals`) e Dashboard (`/settings/dashboard`).

## Decisões (do usuário, convenção das migrações anteriores)

- **D1 — URL antiga:** `/settings?tab=usage` **redireciona** (replace) para
  `/settings/usage`.
- **D2 — Escopo:** migrar **apenas** `usage`. Demais tabs por query inalteradas.

## Requisitos

- **R1** — `/settings/usage` renderiza a tab Monitoramento (idêntica à atual).
- **R2** — `/settings?tab=usage` redireciona (replace) para `/settings/usage`.
- **R3** — Trocar de Monitoramento para outra tab volta a `/settings?tab=...`
  (ou ao path próprio, p/ dashboard) sem herdar o pathname `/settings/usage`.
- **R4** — `usage` só é canônico para mjv-admin; um não-admin que caia em
  `/settings/usage` é normalizado para a base (resolve em `overview`).
- **R5** — Nenhuma regressão em dashboard/internos/demais tabs/drill-in.

## Arquitetura da mudança — generalização

Com 2+ tabs em path, troco a lógica ad-hoc do dashboard por um mapa único
`tab → rota` no hook `useSettingsNavigation`:

```ts
const TAB_ROUTES: Partial<Record<SettingsTab, string>> = {
  dashboard: '/settings/dashboard',
  usage: '/settings/usage',
};
```

1. `apps/web/src/App.tsx` — rota `settings/usage` (mesmo `SettingsView`).
2. `use-settings-navigation.ts`:
   - `tabParam` derivado do pathname via reverse-lookup em `TAB_ROUTES`;
     senão `?tab=`.
   - normalização: se `activeTab` tem rota em `TAB_ROUTES` e não estamos nela →
     `navigate(rota, replace)` (cobre legacy + landing default do dashboard).
     Se `activeTab` é tab de query mas estamos num path-tab que não corresponde
     (não-admin em `/settings/usage`) → volta pra base `?tab=` (R4).
   - `setActiveTab`: tab com rota → navega pro path; senão `?tab=`.

Substitui as referências diretas a `SETTINGS_DASHBOARD_PATH`/`onDashboardRoute`
pelo mapa — comportamento do dashboard preservado.

Sem links hardcoded `?tab=usage` no código (verificado) → nenhuma navegação
externa a ajustar.

## Verificação

- `tsc --noEmit` limpo.
- Testes `features/settings` verdes.
- Manual (mjv-admin): sidebar Monitoramento abre `/settings/usage`; colar
  `/settings?tab=usage` redireciona; trocar de tab sai do path corretamente;
  dashboard continua em `/settings/dashboard`.
