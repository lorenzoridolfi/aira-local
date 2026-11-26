# Tasks — sidebar-menus-so-pelo-plano

Branch: `feat/sidebar-menus-so-pelo-plano` a partir de `develop`. Um commit por task.

| # | Task | Onde | Depende | Pronto quando | Req |
|---|---|---|---|---|---|
| **T1** ✅ | `planTools` no resolver | `api-app/src/application/use-cases/resolve-user-feature-flags.ts` + spec | — | 5 testes do spec verdes; `featureFlags` inalterado nos testes existentes | SPP-01..03 |
| **T2** ✅ | `planTools` no `AppUser` do fio | `verify-credentials.use-case.ts`, `find-user-by-email.use-case.ts` + spec | T1 | `o AppUser carrega planTools` verde; suíte do api-app sem falha nova | SPP-04 |
| **T3** ✅ | Repasse no api-auth | `domain/ports/app-provision.port.ts`, `infrastructure/app/app-provision.client.ts` + specs do client e do controller | T2 (contrato) | login/refresh devolvem `user.planTools`; suíte do api-auth sem falha nova | SPP-05 |
| **T4** ✅ | `User.planTools` + `usePlanTool` | `web/src/providers/AuthProvider.tsx` + teste | T3 (contrato) | refresh sem `user` preserva; hook não lê `featureFlags` | SPP-06, 07 |
| **T5** ✅ | Sidebar pelo plano | `web/src/components/shared/AppSidebarMVP.tsx` + `.test.tsx` | T4 | testes do spec verdes; `tsc -b` sem erro novo | SPP-08..12 |

T1–T3 e T4–T5 só se acoplam pelo contrato `planTools: {personas_sinteticas, workspaces, ai_squad}` (snake_case, igual a `TenantToolsEnabled`).
