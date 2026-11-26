# Ferramentas só no tenant — Design

**Spec:** `spec.md` · **Decisões:** `context.md`
**Branch:** `feat/ferramentas-so-no-tenant` (a partir de `develop`)

---

## Antes × depois

```mermaid
flowchart LR
  subgraph Antes
    P1[plans.feature_flags] -- teto escrita/leitura --> T1[tenants.tools_enabled]
    P1 -- teto + capTenantMembers --> U1[users / assignments .feature_flags]
    T1 -- cascadeFeatureFlags --> U1
    P1 -- planTools na sessão --> S1[sidebar + RequirePlanTool]
    U1 -- featureFlags capado --> R1[RequireFeature: rotas e ações]
  end
  subgraph Depois
    T2[tenants.tools_enabled] -- tenantTools na sessão --> S2[sidebar + RequireTenantTool: menu e área]
    U2[users / assignments .feature_flags] -- featureFlags cru --> R2[RequireFeature: só ações de Personas/Quali + telas em modo leitura]
    P2[plans: sem ferramentas]
  end
```

Ninguém escreve no nível de baixo. Cada nível só é **lido** pelo consumidor dele.

## Componentes

### api-app

| Componente | Mudança |
|---|---|
| `domain/shared/tenant-tools.ts` **(novo)** | `resolveTenantTools(stored: TenantToolsSettings \| Record<string,unknown> \| null): TenantToolsEnabled` é o espelho do `resolveToolsEnabled` do web. Chave ausente ou NULL = `true` (D-7). Personas soma os nomes legados por OR com `legacyNamesForUser` (sem `pesquisa_quali`). Também move para cá o `TOOL_KEYS`. |
| `application/customer/get-tenant-tools.usecase.ts` **(novo, substitui `GetPlanToolsUseCase`)** | `execute(customerId): Promise<TenantToolsSettings \| null>` devolve o `tools_enabled` cru. `CustomerNotFoundError` quando o cliente não existe. Uma consulta só (`customerRepo.findById`), sem plano. |
| `resolve-user-feature-flags.ts` | Recebe `GetTenantToolsUseCase`. `contextoDoCliente` → `{ tools: resolveTenantTools(raw), qualiLigada }`. Cliente inexistente → as três `false`, com o mesmo `catch` por tipo de hoje. Saem `aplicarTeto`, `fixarNoPlano`, `TETO_ZERO`. `featureFlags` = `fixarQuali(toEffectiveFeatureFlags(flags), qualiLigada)`. Devolve `tenantTools`. As regras de quem tem cliente em contexto não mudam. |
| `verify-credentials` / `find-user-by-email` | `AppUser.planTools` → `tenantTools`. Injetam `GetTenantToolsUseCase`. |
| `update-tenant-tools.usecase.ts` | Sai o teto (`getPlanTools`, `assertTenantToolsWithinPlan`). Sai `cascadeFeatureFlags` e `valoresDaCascata`, junto com as dependências de `userRepo`/`assignmentRepo`, se ficarem sem uso. Continua preservando `pesquisa_quali` quando omitido. O audit de hoje fica. |
| `assign-plan.usecase.ts` | Só grava `planId`. Saem `resolvePlanTools`, `planCaps`, `capTenantTools` e `capTenantMembers`. A resposta perde `planFeatureFlags`. |
| `update-customer-member-feature-flags` / `update-mjv-member-feature-flags` | Sai o `assertToolsWithinPlan` e a injeção de `GetPlanToolsUseCase`. |
| Overviews (`get-customer-overview`, `list-customers`, `get-organization-overview`) + DTOs + `prisma-customer.repository` | Saem `plan.featureFlags`, `planFeatureFlags`, `PlanFeatureFlagsDto` e `toPlanFeatureFlagsDto`. O join do plano fica só com o que ainda é usado (nome, limites). |
| Plano (entity, DTOs, repo, create/update/list, controller) | Sem `featureFlags` (resolve de quebra o bug do `applyFeatureFlagField`). O zod dos DTOs **não** usa `.strict()`, então um `featureFlags` que chegar é descartado (FT-02). Sai `POST :id/impact`. |
| Propagação | Apagar `propagate-plan-tools.usecase.ts`, `get-plan-impact.usecase.ts`, `plan-propagation.repository.ts`, `prisma-plan-propagation.repository.ts` e `plan-impact.dto.ts`, com os specs deles e o wiring em `plans.module.ts` / `persistence.module.ts`. |
| `domain/shared/plan-tools.ts`, `get-plan-tools.usecase.ts`, `ToolNotInPlanError` | Apagados no fim, com `grep` zero. |
| `domain/shared/feature-flags.ts` | O comentário de `legacyNamesFor` que fala de `plans.feature_flags` é atualizado. A função fica: é a base de `legacyNamesForUser`. |
| Prisma | Migration `YYYYMMDDHHMMSS_drop_plan_feature_flags`: `ALTER TABLE plans DROP COLUMN feature_flags;`. `schema.prisma` e `seed.ts` sem o campo. As migrations antigas não são tocadas, porque são histórico. |
| `scripts/dev/quem-perde-acesso-pelo-plano.sql`, `sanitizar-flags-pelo-plano-dry-run.py` | Apagados, porque leem a coluna que deixa de existir. `tenants-sem-plano.sql` fica, porque não lê ferramenta. |

### api-auth

`AppUser.planTools`/`PlanTools` → `tenantTools`/`TenantTools` no port, na whitelist do `toAppUser` e nos specs. O `auth.controller` repassa `result.user` sem mudança de código, só nos testes.

### web

| Componente | Mudança |
|---|---|
| `AuthProvider.tsx` | `UserDto`/`User.tenantTools`, com os tipos `TenantToolKey`/`TenantTools`. `buildUser` lê `tenantTools`. `usePlanTool` → `useTenantTool`. O refresh sem `user` continua preservando o valor anterior. |
| `FeatureGuard.tsx` | `RequirePlanTool` → `RequireTenantTool`, com a mesma lógica e o escape do `mjv-*` sem cliente. |
| `App.tsx` | A área `/personas` e `/quali` fica em `RequireTenantTool tool="personas_sinteticas"`. `:140` (workspaces) e `:151` (ai_squad) passam de `RequireFeature` para `RequireTenantTool tool="ai_squad"` (D-6). `:112/:129/:130` não mudam (D-5). |
| `AppSidebarMVP.tsx` | `usePlanTool` → `useTenantTool`, e os comentários são atualizados. |
| `/settings/plans` | `PlansServicesPanel` perde o `tools` state, o `confirmarRevogacao`, a lista do detalhe e o `PlanToolsControl`. O `SettingsView` perde o `onFetchImpact`. `PlansProvider` fica sem `featureFlags`, `planoParaTools`, `fetchImpact` e `PlanImpact`. `plans-services-storage` fica sem `tools`/`hydrateTools`. `plan-impact-copy.ts` é apagado com o teste. |
| Tools do cliente | `tools-meta.tsx` perde `toolsDoPlano`/`aplicarTetoDoPlano`. `TenantToolsPanel` lista o `TOOL_META` inteiro e manda o patch sem cap. O `TenantDrillInContent` fica sem `overviewPlanTools`. `customer-overview.ts` perde o `overviewPlanTools` e o `plan.featureFlags` do tipo. O `TenantsProvider` perde `plan_tools`/`planoParaTenantTools`, e o comentário do PATCH deixa de dizer que cascateia. O `tenants/types.ts` perde `plan_tools`. |
| Matriz do membro | `FeatureToggleMatrix` perde a prop `planTools` e lista o `TOOL_META` inteiro. A prop sai de toda a cadeia: `MembersList`, `ClienteMembersDrillIn`, `MjvTenantOverviewView`, `TenantOverviewView`, `OperationsPanel` e `use-org-access`. |
| `use-tenant-tool-enabled.ts` | Fica fora do escopo: não tem consumidor de produção e não lê plano. |

## Decisões de design

- **Um resolvedor só no backend (`resolveTenantTools`).** A regra "ausente = ligada + legado por OR" já existe no front. A spec pede que o backend entregue `tenantTools` pronto, e o front só compara com `=== true`. Assim a sessão não depende de o front reinterpretar `tools_enabled`.
- **`GetTenantToolsUseCase` novo em vez de renomear o de plano.** O nome e o contrato mudam, e a busca pelo nome antigo tem de dar zero no fim.
- **Ordem de execução pelo compilador:** primeiro entram os consumidores novos (resolvedor, use-case, sessão). Depois cada consumidor antigo é desligado. Por último se apaga o que ficou órfão (`plan-tools.ts`, propagação) e a coluna. Cada commit compila.
- **A migration é a última do api-app.** Até ela, o Prisma ainda conhece a coluna e o código só para de lê-la. Um revert do código antes da migration não perde dado.

## Riscos de implementação

- `resolve-user-feature-flags.spec.ts` e `test/integration/admin/*.spec.ts` afirmam o teto e a cascata. Esses testes são **invertidos** (ex.: "PATCH do tenant NÃO altera flags do membro"), e não apagados em silêncio.
- A mudança de CRLF/LF em arquivos do web é um risco já documentado. As edições são feitas com o Edit, nunca por script que reescreve o arquivo inteiro.
- O gate do web já está vermelho em develop, e o `tsc` tem baseline. A comparação é por conjunto de falhas, medido no T0.
