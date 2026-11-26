# Ferramentas só no tenant — Tasks

**Spec:** `spec.md` · **Design:** `design.md` · **Decisões:** `context.md`
**Status:** Done
**Branch:** `feat/ferramentas-so-no-tenant` (de `develop`)

Gates (`.specs/codebase/TESTING.md`):
- **quick api-app:** `cd apps/api-app && pnpm vitest run <arquivos tocados>`
- **full api-app:** `pnpm test` + `pnpm typecheck` + `pnpm test:integration` (banco local; **não** parallel-safe)
- **api-auth:** `cd apps/api-auth && pnpm test && pnpm typecheck`
- **web:** `cd apps/web && pnpm vitest run <arquivos tocados>`; full = `pnpm test` + `pnpm typecheck`
- Tudo com Node 24.15. Os resultados são comparados com o baseline do T0 **por conjunto de falhas**, nunca pelo total.

Regra transversal: **nenhuma task mexe em `*.module.ts` do Nest**. A injeção que ficar órfã é removida no T9, para que as tasks do api-app não conflitem entre si.

---

## Execution Plan

```
Fase 0          T0
                 │
Fase 1 api-app   ├─ T1 → T2 → T3 ─┐
                 ├─ T4 [P] ───────┤
                 ├─ T5 [P] ───────┤
                 ├─ T6 [P] ───────┼─→ T9 → T10
                 ├─ T7 [P] ───────┤
                 └─ T8 [P] ───────┘
Fase 1 api-auth  ├─ T11 [P]
Fase 1 web       ├─ T12 ─┬─→ T13
                 │       └─→ T14 [P]
                 ├─ T15 [P]
                 └─ T16 → T17
Fase 2           T10, T11, T13, T14, T15, T17 ──→ T18 → T19
```

---

## Task Breakdown

### T0: Branch e baseline
**What**: Criar a branch `feat/ferramentas-so-no-tenant` a partir de `develop` e registrar o baseline de `pnpm test` + `pnpm typecheck` dos três apps, e do `test:integration` do api-app, em `baseline.md` nesta pasta.
**Where**: `.specs/features/ferramentas-so-no-tenant/baseline.md`
**Depends on**: None
**Done when**:
- [ ] Branch criada. `git status` sem mudanças alheias, porque uma sessão concorrente pode estar mexendo nos mesmos arquivos.
- [ ] Lista de IDs de testes que falham e erros de `tsc` por app, gravada.
**Tests**: none · **Gate**: —

### T1: `resolveTenantTools` [P]
**What**: Criar a função pura que resolve o `tools_enabled` gravado em `TenantToolsEnabled`, com ausente/NULL = `true` e os nomes legados de Personas por OR (`legacyNamesForUser`). O `TOOL_KEYS` passa a morar aqui.
**Where**: `apps/api-app/src/domain/shared/tenant-tools.ts` (+ `__tests__/tenant-tools.spec.ts`)
**Depends on**: T0
**Reuses**: `resolveToolsEnabled` do web (`apps/web/src/features/tenants/tools-meta.tsx`), `legacyNamesForUser`
**Requirement**: FT-11
**Done when**:
- [ ] Os casos NULL, `{}`, tudo false, só uma tool false, `Personas: true` legado com `personas_sinteticas` ausente, e `pesquisa_quali: true` que **não** liga Personas.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T2: `GetTenantToolsUseCase`
**What**: Criar o use-case que devolve o `tools_enabled` cru do cliente e lança `CustomerNotFoundError` quando o cliente não existe.
**Where**: `apps/api-app/src/application/customer/get-tenant-tools.usecase.ts` (+ spec), export no `index.ts` da pasta
**Depends on**: T1
**Reuses**: `GetPlanToolsUseCase.caps` (mesma leitura, sem o plano)
**Requirement**: FT-11
**Done when**:
- [ ] Specs: cliente com tools, cliente com NULL, cliente inexistente.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T3: Sessão com `tenantTools` e sem teto
**What**: Reescrever o `resolveUserFeatureFlags` conforme o design. Trocar `planTools` → `tenantTools` no `AppUser` de `verify-credentials` e `find-user-by-email`, que passam a injetar `GetTenantToolsUseCase`. O `users.module.ts` é a **exceção** à regra dos módulos: registra o provider novo, porque sem isso a sessão não sobe.
**Where**: `apps/api-app/src/application/use-cases/{resolve-user-feature-flags.ts,verify-credentials.use-case.ts,find-user-by-email.use-case.ts}`, `presentation/users/users.module.ts` + specs
**Depends on**: T2
**Requirement**: FT-11, FT-12, FT-13
**Done when**:
- [ ] Specs com nome: `customer devolve tenantTools do tools_enabled mesmo com a flag do usuário desligada`, `customer com tools_enabled NULL devolve as três true`, `cliente inexistente devolve as três false`, `featureFlags do customer não é capado pelo tenant`, `mjv-admin com cliente devolve tenantTools do cliente e as flags da atribuição`, `mjv sem cliente não devolve tenantTools`, `mjv-member sem atribuição devolve {}`, e as regras da Quali mantidas.
- [ ] `verify-credentials.use-case.spec.ts`: `o AppUser carrega tenantTools`.
- [ ] Nenhuma referência a `aplicarTeto`/`fixarNoPlano`/`TETO_ZERO`/`planTools` em `application/use-cases`.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T4: PATCH do tenant sem teto e sem cascata [P]
**What**: `UpdateTenantToolsUseCase` grava só `tools_enabled`. Saem o `assertTenantToolsWithinPlan`, o `cascadeFeatureFlags`, o `valoresDaCascata` e as dependências que ficarem sem uso no construtor.
**Where**: `apps/api-app/src/application/customer/update-tenant-tools.usecase.ts` (+ spec); `test/integration/admin/tenant-tools-cascade.spec.ts` (invertido e renomeado para `tenant-tools-nao-cascateia.spec.ts`)
**Depends on**: T0
**Requirement**: FT-07
**Done when**:
- [ ] Spec: `PATCH não escreve em users nem em assignments`, `liga tool que o plano não cobria sem 422`, `preserva pesquisa_quali omitido`.
- [ ] Integração: as flags dos membros ficam byte a byte iguais depois do PATCH (critério de aceite 3).
- [ ] Gate quick passa. A integração roda no T19.
**Tests**: unit + integration · **Gate**: quick api-app

### T5: Troca de plano não mexe em ferramenta [P]
**What**: `AssignPlanUseCase` grava só o `planId`, e a resposta perde `planFeatureFlags`.
**Where**: `apps/api-app/src/application/customer/assign-plan.usecase.ts` (+ spec), controller/DTO da resposta se tipado
**Depends on**: T0
**Requirement**: FT-08
**Done when**:
- [ ] Spec: `trocar o plano não altera tools_enabled nem as flags dos membros`.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T6: Flags de membro e atribuição sem teto do plano [P]
**What**: Tirar o `assertToolsWithinPlan` e a injeção de `GetPlanToolsUseCase` dos dois use-cases.
**Where**: `apps/api-app/src/application/customer-member/update-customer-member-feature-flags.usecase.ts`, `application/mjv-assignment/update-mjv-member-feature-flags.usecase.ts` (+ specs; controllers que mapeiam `ToolNotInPlanError`, se houver)
**Depends on**: T0
**Requirement**: FT-09
**Done when**:
- [ ] Specs: `liga tool que o tenant desligou sem erro` (critério de aceite 9).
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T7: Overviews sem ferramentas do plano [P]
**What**: Remover `plan.featureFlags`/`planFeatureFlags` de `get-customer-overview`, `list-customers`, `get-organization-overview`, dos DTOs (`customer-overview.dto.ts`, `organization-overview.dto.ts`) e do join em `prisma-customer.repository.ts`.
**Where**: os arquivos acima + specs
**Depends on**: T0
**Requirement**: FT-05
**Done when**:
- [ ] Specs atualizados. Nenhum `PlanFeatureFlagsDto`/`toPlanFeatureFlagsDto` sobra.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T8: Plano sem ferramentas: CRUD, impacto e propagação [P]
**What**:
- Remover `featureFlags` da entidade `Plan`, dos DTOs create/update, do `prisma-plan.repository` e dos use-cases create/update/list.
- Remover a rota `POST :id/impact` do controller.
- Apagar `get-plan-impact`, `propagate-plan-tools`, `plan-propagation.repository.ts`, `prisma-plan-propagation.repository.ts`, `plan-impact.dto.ts`, os specs deles e `test/integration/admin/plan-propagation.spec.ts`.
**Where**: `apps/api-app/src/{domain/plan,application/plan,presentation/admin/plans,infrastructure/persistence}/…`
**Depends on**: T0
**Requirement**: FT-02, FT-03
**Done when**:
- [ ] Spec do controller: `POST /admin/plans com featureFlags no corpo cria o plano e ignora o campo`.
- [ ] Spec da entidade: `update sem featureFlags não apaga nada`, o que fecha o bug do `applyFeatureFlagField`.
- [ ] O `plans.module.ts`/`persistence.module.ts` **só** perdem os providers apagados, porque senão não compila. Essa é a exceção à regra dos módulos.
- [ ] Gate quick passa.
**Tests**: unit · **Gate**: quick api-app

### T9: Limpeza do teto no api-app
**What**: Apagar `domain/shared/plan-tools.ts` (+ spec), `application/plan/get-plan-tools.usecase.ts` (+ spec, `fake-plan-tools.ts`) e `ToolNotInPlanError`. Tirar `GetPlanToolsUseCase` dos módulos e atualizar o comentário de `legacyNamesFor`.
**Where**: `apps/api-app/src/…`, `*.module.ts` de customers, customer-members, mjv-assignments, organization e users
**Depends on**: T3, T4, T5, T6, T7, T8
**Requirement**: FT-04
**Done when**:
- [ ] `grep -rnE "plan-tools|GetPlanTools|ToolNotInPlan|TOOL_NOT_IN_PLAN|planTools|resolvePlanTools" apps/api-app/src apps/api-app/test` dá zero.
- [ ] `pnpm typecheck` e `pnpm test` do api-app sem falha nova em relação ao T0.
**Tests**: unit · **Gate**: full api-app (sem a integração)

### T10: Drop de `plans.feature_flags`
**What**:
- Gravar em `RUNBOOK.md` o `SELECT id, name, feature_flags FROM plans` a rodar antes de migrar em cada ambiente.
- Criar a migration `drop_plan_feature_flags`, tirar o campo do `schema.prisma` e do `seed.ts`.
- Apagar `scripts/dev/quem-perde-acesso-pelo-plano.sql` e `sanitizar-flags-pelo-plano-dry-run.py`.
**Where**: `apps/api-app/prisma/…`, `scripts/dev/…`, `.specs/features/ferramentas-so-no-tenant/RUNBOOK.md`
**Depends on**: T9
**Requirement**: FT-01
**Done when**:
- [ ] `prisma migrate dev` aplicado no **Postgres local** (nunca o RDS, que é o mesmo banco de local e dev), e `prisma generate` sem erro.
- [ ] `pnpm test:integration` sem falha nova em relação ao T0.
**Tests**: integration · **Gate**: full api-app

### T11: api-auth repassa `tenantTools` [P]
**What**: `planTools` → `tenantTools` no port, na whitelist do `toAppUser` e nos specs do client e do controller.
**Where**: `apps/api-auth/src/{domain/ports/app-provision.port.ts,infrastructure/app/app-provision.client.ts,…spec.ts,presentation/auth/auth.controller.spec.ts}`
**Depends on**: T0
**Requirement**: FT-13
**Done when**:
- [ ] Specs: `toAppUser repassa tenantTools`, e login/google/refresh devolvem `user.tenantTools`.
- [ ] `grep planTools apps/api-auth/src` dá zero.
- [ ] Gate api-auth sem falha nova.
**Tests**: unit · **Gate**: api-auth

### T12: `useTenantTool` e `RequireTenantTool`
**What**: No `AuthProvider`, `User.tenantTools`, os tipos e `usePlanTool` → `useTenantTool`, com o refresh sem `user` preservando o valor. No `FeatureGuard`, `RequirePlanTool` → `RequireTenantTool`.
**Where**: `apps/web/src/providers/{AuthProvider.tsx,FeatureGuard.tsx}` + `AuthProvider.feature-flags.test.tsx`, `AuthProvider.refresh.test.tsx`, `FeatureGuard.test.tsx`
**Depends on**: T0
**Requirement**: FT-14, FT-16
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Testes: `useTenantTool lê só tenantTools`, `tenantTools ausente = false`, `refresh sem user preserva tenantTools`, `RequireTenantTool deixa mjv sem cliente entrar`.
- [ ] Gate web dos arquivos passa.
**Tests**: unit · **Gate**: web quick

### T13: Rotas pelo tenant
**What**: Em `App.tsx`, a área Personas/Quali passa a usar `RequireTenantTool`, e Espaços (`:140`) e AI Squads (`:151`) passam a `RequireTenantTool tool="ai_squad"`. Os guards de ação `:112/:129/:130` ficam como estão.
**Where**: `apps/web/src/App.tsx` + `App.routes.test.tsx`
**Depends on**: T12
**Requirement**: FT-16, FT-17, FT-18
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Testes: `/workspaces e /squads barram com ai_squad do tenant false mesmo com a flag do usuário true`, `abrem com o tenant true e o usuário false`, `/personas/new com tenant true e usuário false redireciona para /personas`.
- [ ] Gate web dos arquivos passa.
**Tests**: unit · **Gate**: web quick

### T14: Sidebar pelo tenant [P]
**What**: `AppSidebarMVP` usa `useTenantTool`, e os comentários são atualizados.
**Where**: `apps/web/src/components/shared/AppSidebarMVP.tsx` + test
**Depends on**: T12
**Requirement**: FT-15
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Testes: para Personas/Quali, Espaços, Novo chat e AI Squads, o menu fica `oculto com a tool do tenant false e a do usuário true` e `visível com a tool do tenant true e a do usuário false`. `create_workspace segue a flag do usuário`.
- [ ] Gate web dos arquivos passa.
**Tests**: unit · **Gate**: web quick

### T15: `/settings/plans` sem ferramentas [P]
**What**: Remover as ferramentas de `PlansServicesPanel` (criar, editar e detalhe), de `PlansProvider` (`featureFlags`, `planoParaTools`, `fetchImpact`), de `plans-services-storage` e do `SettingsView` (`onFetchImpact`). Apagar `plan-impact-copy.ts` e o teste dele.
**Where**: `apps/web/src/features/settings/{components/PlansServicesPanel.tsx,lib/*,hooks/use-plans.ts,SettingsView.tsx}`, `providers/PlansProvider.tsx` + tests
**Depends on**: T0
**Requirement**: FT-06
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Testes: `criar plano não mostra ferramentas e o POST não leva featureFlags`, `detalhe do plano não lista ferramentas`, `editar não pede confirmação de revogação`.
- [ ] Gate web dos arquivos passa.
**Tests**: unit · **Gate**: web quick

### T16: Tools do cliente sem teto do plano
**What**:
- Em `tools-meta.tsx`, apagar `toolsDoPlano`/`aplicarTetoDoPlano`.
- `TenantToolsPanel` passa a listar tudo e mandar o patch sem cap.
- Tirar o `overviewPlanTools` do `TenantDrillInContent` e o `overviewPlanTools`/`plan.featureFlags` do `customer-overview.ts`.
- Tirar `plan_tools` e `planoParaTenantTools` do `TenantsProvider`, e `plan_tools` de `tenants/types.ts`.
**Where**: os arquivos acima + `TenantToolsPanel.test.tsx`, `TenantsProvider.test.tsx`
**Depends on**: T0
**Requirement**: FT-10
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Testes: `lista as três tools independentemente do plano`, `desligar manda o valor sem cap`.
- [ ] Gate web dos arquivos passa. Os erros de `tsc` dos consumidores da matriz ficam para o T17.
**Tests**: unit · **Gate**: web quick

### T17: Matriz do membro sem `planTools`
**What**: `FeatureToggleMatrix` perde a prop `planTools`, e ela sai de toda a cadeia: `MembersList`, `ClienteMembersDrillIn`, `MjvTenantOverviewView`, `TenantOverviewView`, `OperationsPanel` e `use-org-access`.
**Where**: `apps/web/src/features/settings/…`, `features/tenants/components/OperationsPanel.tsx` + tests
**Depends on**: T16
**Requirement**: FT-10
**Tools**: Skill `aira-front`
**Done when**:
- [ ] Teste: `a matriz lista as três tools`.
- [ ] `grep -rnE "planTools|plan_tools|toolsDoPlano|usePlanTool|RequirePlanTool|featureFlags.*plan" apps/web/src` dá zero.
- [ ] `pnpm typecheck` do web sem erro novo em relação ao T0.
**Tests**: unit · **Gate**: web full

### T18: Documentação
**What**:
- Reescrever `feature-flags-tools.md`: regras 5, 8, 9, 10, "Onde está no código" e "Pendências".
- Registrar em `.specs/project/STATE.md` a decisão e que as specs listadas em "Substitui" estão superadas.
- Pôr uma linha "⚠️ Superada por `ferramentas-so-no-tenant` (30/09/2026)" no topo de cada spec substituída.
**Where**: `feature-flags-tools.md`, `.specs/project/STATE.md`, os `spec.md` superados
**Depends on**: T10, T11, T13, T14, T15, T17
**Requirement**: FT-19
**Done when**: [ ] Nenhuma regra do doc descreve o plano como teto ou a cascata do tenant.
**Tests**: none · **Gate**: —

### T19: Gate final
**What**: Rodar o gate full dos três apps, incluindo o `test:integration` do api-app, e comparar com o baseline do T0. Registrar o resultado em `SUMMARY.md`.
**Depends on**: T18
**Done when**:
- [ ] Zero falha nova e zero erro novo de `tsc`.
- [ ] Os critérios de aceite 1–10 da spec estão mapeados a testes ou verificação manual.
**Tests**: all · **Gate**: full

---

## Validação

### Granularidade

| Task | Um entregável? | Status |
|---|---|---|
| T1, T2, T11, T12, T13, T14 | função / use-case / arquivo | ✅ |
| T3 | a sessão (1 regra + os 2 chamadores que só repassam) | ✅ acoplado por tipo, porque separar quebra a compilação |
| T4, T5, T6, T7 | um use-case (T6: dois irmãos idênticos) | ✅ |
| T8 | o recurso "ferramentas do plano" no backend | ⚠️ grande, mas é **só remoção**, e separar CRUD de propagação deixaria commits que não compilam |
| T9, T10 | limpeza / migration | ✅ |
| T15, T16, T17 | uma tela / um painel / uma prop pela cadeia | ✅ |

### Diagrama × Depends on

| Task | Depends on | No diagrama | ✓ |
|---|---|---|---|
| T1 | T0 | T0 → T1 | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T3 | T2 | T2 → T3 | ✅ |
| T4–T8 | T0 | ramos de T0 | ✅ |
| T9 | T3–T8 | todos → T9 | ✅ |
| T10 | T9 | T9 → T10 | ✅ |
| T11, T12, T15, T16 | T0 | ramos de T0 | ✅ |
| T13, T14 | T12 | T12 → T13/T14 | ✅ |
| T17 | T16 | T16 → T17 | ✅ |
| T18 | T10, T11, T13, T14, T15, T17 | Fase 2 | ✅ |
| T19 | T18 | T18 → T19 | ✅ |

### Testes co-localizados

| Task | Camada | Exigido (TESTING.md) | Na task | ✓ |
|---|---|---|---|---|
| T1 | api-app domain | unit | unit | ✅ |
| T2, T3, T5, T6, T7 | api-app application | unit | unit | ✅ |
| T4 | application + integração | unit + integration | ambos | ✅ (integração não é parallel-safe e roda no T10/T19) |
| T8 | domain/application/presentation/infra | unit | unit | ✅ |
| T10 | prisma | integration | integration | ✅ |
| T11 | api-auth | unit | unit | ✅ |
| T12–T17 | web hooks/components | unit | unit | ✅ |
