# Ferramentas só no tenant — Summary

**Data:** 2026-09-30 · **Branch:** `feat/ferramentas-so-no-tenant` (não enviada ao remoto)
**Status:** T0–T19 concluídas. A migration ainda **não** foi aplicada em dev, homolog nem prod.

## Execução

Três trilhas em paralelo, uma por app, cada uma num worktree, depois mescladas com `--no-ff`:
- api-app: T1–T10
- api-auth: T11
- web: T12–T17

T18 (docs) e T19 (gate) foram feitas na branch já mesclada.

## Gate final (T19), Node 24.15, contra os baselines `baseline-*.md`

| App | Testes | tsc |
|---|---|---|
| api-app unit | 184 arquivos / 1929 testes, **0 falhas** (o baseline tinha 26 falhas no código de plano, e esse código foi removido ou reescrito) | 135 erros, **todos em arquivo de teste**, nenhum novo. O baseline tinha 136 |
| api-app integração | 12 arquivos / 84 testes, 0 falhas (Postgres **local** `aira_app_test`, rodado pela trilha) | — |
| api-auth | 22 / 206, 0 falhas | 0 |
| web | 8 falhas na suíte completa: 2 do `BriefingStep`, iguais ao baseline, e 6 de `ComposeView`/`PlanContent` por timeout sob carga. **Isolados, os 19 arquivos passam (405 testes).** | 0 |

Nenhuma falha nova e nenhum erro novo de tsc.

## Critérios de aceite → evidência

| # | Evidência |
|---|---|
| 1 | `PlansServicesPanel.test` (criar e detalhar sem ferramentas, editar sem confirmação de revogação) |
| 2 | Migration `20260930000000_drop_plan_feature_flags` aplicada no Postgres local, e `migrate diff` sem diferença em `plans` |
| 3 | Integração `tenant-tools-nao-cascateia.spec.ts` (flags iguais byte a byte, e `updatedAt` também) |
| 4, 5 | `AppSidebarMVP.test` (menus pelo tenant) e `App.routes.test` (`/workspaces` e `/canvas` pelo `ai_squad` do tenant) |
| 6 | `App.routes.test`: `/personas/briefing` com o tenant ligado e o usuário desligado volta para `/personas` |
| 7 | `resolve-user-feature-flags.spec` (`tools_enabled` NULL → as três `true`) e `tenant-tools.spec` |
| 8 | `assign-plan.usecase.spec` |
| 9 | Specs de `update-customer-member-feature-flags` e de `update-mjv-member-feature-flags` |
| 10 | `FeatureGuard.test` (escape do mjv sem cliente) e `AppSidebarMVP.test` (`semClienteEscolhido`) |

## Desvios registrados

- `GetPlanToolsUseCase` saiu no T8, e não no T9, porque lia o campo que o T8 remove. O T7 também tocou o `assign-plan`.
- `use-tenant-tool-enabled.ts`, que estava fora de escopo, passou a ler o `tools_enabled`, porque lia `plan_tools`. Não tem consumidor de produção.
- O `CurrentPlanCard`, sem uso em produção, perdeu a lista "Tools liberadas".
- As rotas reais nos testes são `/personas/briefing` e `/canvas/library/squads`. A spec citava `/personas/new` e `/squads`.

## Pendências antes do deploy

1. **Homolog:** a migration `20260922000000_backfill_sanitize_flags_by_plan` não foi executada lá. O `migrate deploy` roda ela antes do drop e zera o `tools_enabled` pelo plano. Com a feature nova, isso esconde menus. Precisa de decisão: `migrate resolve --applied` ou deixar rodar. Ver `RUNBOOK.md`.
2. Rodar o `SELECT` de backup do RUNBOOK em cada ambiente antes do drop.
3. Ordem de deploy: api-app → api-auth → web.
4. **Revisão humana:** `apps/web/src/providers/**` e `App.tsx`, que a skill `aira-front` classifica como "só com revisão de dev".
5. O banco local `aira_app_test` já está sem a coluna.

## Fora de escopo, descoberto no caminho

- A tool `workspaces` não decide mais nada no web, porque Espaços segue `ai_squad` (D-6). O toggle continua nos painéis.
- A home (`HomeView`) e o `AppSidebarDemoFebraban` ainda leem a flag do usuário. A home pode convidar para uma área que o guard do tenant fecha.
- As regras 2 e 6 do `feature-flags-tools.md` já estavam defasadas: não existe trava contra desligar Personas e AI Squads juntas.
