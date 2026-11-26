# Spec — Rota de path para a tela de Internos

**Escopo:** Médio · **Status:** concluído · **Data:** 2026-06-04 · **Bug fix:** 2026-06-05

## Problema

A tela de "Internos" (gestão da equipe MJV) só carrega via query param:
`/settings?mjvTeam=mjv`. Queremos acessá-la por uma rota de path limpa:
`/settings/internals`.

## Decisões (do usuário)

- **D1 — URL antiga:** `/settings?mjvTeam=mjv` deve **redirecionar** para
  `/settings/internals` (mantém bookmarks/links vivos).
- **D2 — Escopo:** migrar **apenas** Internos. Clientes reais continuam por
  query param (`/settings?tenantId=...`).

## Requisitos

- **R1** — A rota `/settings/internals` renderiza a tela de Internos
  (drill-in do pseudo-tenant `mjv`), idêntica à atual.
- **R2** — Acessar `/settings?mjvTeam=mjv` redireciona (replace) para
  `/settings/internals`.
- **R3** — O botão "Internos" da sidebar passa a navegar para
  `/settings/internals`.
- **R4** — Sair de Internos (clicar numa tab ou num cliente) leva de volta a
  `/settings?...` corretamente — nada de `/settings/internals?tab=...`.
- **R5** — Nenhuma regressão no estado de URL de tabs/clientes/e-mails.

## Arquitetura da mudança (contida)

Todo o fluxo de Internos passa pelo hook `useSettingsNavigation`:
- **Leitura** `nav.mjvTeamParam` (consumido por `SettingsView` e `SettingsAside`).
- **Escrita** `nav.setActiveMjvTeam`.

Logo a migração se resolve em 2 pontos:

1. `apps/web/src/App.tsx` — adicionar rota `settings/internals` (mesmo
   `SettingsView`).
2. `apps/web/src/features/settings/hooks/use-settings-navigation.ts`:
   - derivar `mjvTeamParam = 'mjv'` quando `pathname === '/settings/internals'`;
   - `setActiveMjvTeam` → `navigate('/settings/internals')`;
   - `setActiveTab`/`setActiveTenant` viram path-aware (navegam para
     `/settings?...`) p/ não herdar o pathname `/settings/internals` (R4);
   - effect de redirect legacy: `?mjvTeam=mjv` em `/settings` → `/settings/internals` (R2).

Nenhuma alteração necessária em `SettingsView.tsx` nem `SettingsAside.tsx`
(consomem o hook). Nenhum link hardcoded de `mjvTeam` existe fora do hook.

## Bug fix (2026-06-05) — normalização redireciona prematuramente de `/settings/internals`

**Sintoma (R1):** acessar `/settings/internals` diretamente podia redirecionar para
`/settings?tab=dashboard` antes de estabilizar.

**Causa raiz:** o efeito de normalização em `useSettingsNavigation` usava `showDrillIn`
(= `isMjvAdmin && mjvTeamParam !== null`) como guarda de saída antecipada. `isMjvAdmin`
pode resolver `false` em renders intermediários mesmo após `AuthGuard` passar. Com
`showDrillIn = false`, o efeito alcançava a lógica de normalização de tabs e redirecionava
para o default.

**Fix:** adicionada guarda `if (onInternalsRoute) return;` imediatamente após a guarda
`showDrillIn`. `onInternalsRoute = currentPath === '/settings/internals'` é derivado de
pathname — estável desde o primeiro render, sem dependência de role. Adicionado ao array
de dependências do efeito. Ver D-SIR-01 no STATE.md.

## Verificação

- Typecheck/lint do app web sem erros.
- Manual (dev): sidebar → Internos abre `/settings/internals`; abrir
  `/settings?mjvTeam=mjv` redireciona; sair p/ tab/cliente volta a `/settings`.
- Bug fix: abrir `/settings/internals` diretamente (F5 / link direto) não redireciona.
