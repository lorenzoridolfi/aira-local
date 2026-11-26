# Spec — Rota de path para Planos & serviços (plans-services) do settings

**Escopo:** Médio · **Status:** em execução · **Data:** 2026-06-04

## Problema

A tab Planos & serviços (`plans-services`, mjv-admin) só carrega via
`/settings?tab=plans-services`. Queremos a rota de path `/settings/plans`.
Quarta tab a migrar, após internos/dashboard/usage.

## Decisões (convenção das migrações anteriores)

- **D1 — URL antiga:** `/settings?tab=plans-services` **redireciona** (replace)
  para `/settings/plans`.
- **D2 — Escopo:** migrar **apenas** `plans-services`.

## Nota de slug

O id da tab é `plans-services`, mas o path pedido é `/settings/plans` (slug
encurtado, ≠ id). O `TAB_ROUTES` já mapeia tab→rota com strings arbitrárias,
então a divergência é suportada sem código extra.

## Requisitos

- **R1** — `/settings/plans` renderiza a tab Planos & serviços (idêntica).
- **R2** — `/settings?tab=plans-services` redireciona (replace) para `/settings/plans`.
- **R3** — Trocar para outra tab sai do path corretamente.
- **R4** — Nenhuma regressão (carregamento sob demanda do catálogo via
  `nav.activeTab === 'plans-services'` segue válido — reverse-lookup resolve
  `plans-services` na rota).

## Arquitetura da mudança

Aproveita o mapa generalizado já existente:

1. `use-settings-navigation.ts` — adicionar `'plans-services': '/settings/plans'`
   ao `TAB_ROUTES`.
2. `apps/web/src/App.tsx` — rota `settings/plans` (mesmo `SettingsView`).

Sem navegações hardcoded `?tab=plans-services` no código (verificado).

## Verificação

- `tsc --noEmit` limpo.
- Testes `features/settings` verdes.
- Manual (mjv-admin): sidebar Planos abre `/settings/plans`; colar
  `/settings?tab=plans-services` redireciona; CTAs de criar/editar/excluir plano
  seguem funcionando.
