# Ferramentas só no tenant (plano sem ferramentas) — Specification

**Escopo:** Large (3 apps: `api-app`, `api-auth`, `web` + 1 migration que dropa coluna)
**Data:** 2026-09-30
**Decisões:** `context.md` (D-1 a D-4 do usuário; D-5 a D-8 derivadas)
**Origem:** pedido de 30/09/2026: *"na página /settings/plans cada plano contém uma ou mais
ferramentas. Remova essas ferramentas do plano. O controle do que o usuário deve visualizar no
sidebar deve ser utilizado quando as ferramentas estiverem habilitadas no tenant. E a alteração
das ferramentas do tenant não deve influenciar nas ferramentas dos usuários associados aos tenants."*
**Substitui:** `sidebar-menus-so-pelo-plano`, `sidebar-menus-pelo-plano`, `propagacao-da-flag-do-plano`,
`tool-fora-do-plano-some-do-cliente` e a regra de cascata de 25/09 do `update-tenant-tools`.

---

## Problem Statement

O plano hoje carrega ferramentas (`plans.feature_flags`) e cumpre três papéis: teto de escrita do
tenant e do usuário (`TOOL_NOT_IN_PLAN`), teto de leitura das flags da sessão
(`resolveUserFeatureFlags`) e fonte do sidebar (`user.planTools`). Trocar o plano do cliente grava
`false` no tenant e nos usuários (`AssignPlanUseCase`). E o `PATCH /admin/customers/:id/tools`
**sobrescreve** as flags de todos os membros e atribuições MJV do cliente (`cascadeFeatureFlags`).

O pedido desfaz os três papéis: a ferramenta passa a morar só no **tenant** (para o menu e as
áreas) e no **usuário** (para as ações), e um nível não escreve no outro.

## Goals

- [ ] O plano não tem ferramentas: nem na tela, nem na API, nem no banco.
- [ ] O sidebar e os guards de área decidem pelo `tools_enabled` do tenant em contexto.
- [ ] Alterar as ferramentas do tenant (ou o plano dele) não grava nada em `users.feature_flags` nem em `mjv_customer_assignments.feature_flags`.

## Out of Scope

| Item | Motivo |
|---|---|
| Restaurar flags que a sanitização de 22/09 (`backfill_sanitize_flags_by_plan`) zerou | O dado atual fica como está; o admin religa no painel do cliente se quiser. |
| Mudar a matriz de permissões do membro além de tirar o recorte do plano | Ela continua gravando a flag individual como hoje. |
| `AppSidebarDemoFebraban` e `HomeView` | Já leem a flag do usuário e não o plano; ficam como estão. |
| Limites do plano (assentos, tokens, armazenamento, preço, trial) | Não mudam. |

---

## Requisitos

### Plano sem ferramentas

| ID | Requisito |
|---|---|
| **FT-01** | Migration Prisma dropa `plans.feature_flags`; `Plan.featureFlags` sai do `schema.prisma` e do seed. |
| **FT-02** | Entidade, DTOs (create/update), repositório e use-cases de plano deixam de ter `featureFlags`. Payload antigo com `featureFlags` é ignorado (não é erro). |
| **FT-03** | Saem o endpoint `POST /admin/plans/:id/impact` (`GetPlanImpactUseCase`) e toda a propagação plano→tenant/usuário (`PropagatePlanToolsUseCase`, `PrismaPlanPropagationRepository`, `plan-propagation.repository.ts`). |
| **FT-04** | Saem as regras de teto em `domain/shared/plan-tools.ts` (`resolvePlanTools`, `planCaps`, `capTenantTools`, `assertToolsWithinPlan`, `assertTenantToolsWithinPlan`…) e o `ToolNotInPlanError`. O que ainda servir ao tenant (ex.: `TOOL_KEYS`) é mantido ou movido. |
| **FT-05** | Os overviews (`get-customer-overview`, `list-customers`, `get-organization-overview`) deixam de devolver `plan.featureFlags`/`planFeatureFlags`. |
| **FT-06** | Web `/settings/plans`: criar, editar e detalhar plano não mostram ferramentas; some o diálogo de revogação (`plan-impact-copy`) e o `fetchImpact`. `PlansProvider` e `plans-services-storage` sem `tools`/`featureFlags`. |

### Tenant e usuário independentes

| ID | Requisito |
|---|---|
| **FT-07** | `PATCH /admin/customers/:id/tools` grava **só** `tenants.tools_enabled`. Sai o `cascadeFeatureFlags`. Sai o teto do plano. |
| **FT-08** | `POST /admin/customers/:id/plan` (`AssignPlanUseCase`) só troca o plano; não escreve em `tools_enabled` nem nas flags dos membros (sai o `capTenantMembers`). |
| **FT-09** | Os PATCHs de flags de membro do cliente e de atribuição MJV deixam de checar o plano (sai o `assertToolsWithinPlan`). |
| **FT-10** | Web: `TenantToolsPanel` e `FeatureToggleMatrix` listam todas as ferramentas; saem `toolsDoPlano`, `aplicarTetoDoPlano`, `overviewPlanTools` e o `plan_tools` do `TenantsProvider`. |

### Sessão: tools do tenant no lugar do plano

| ID | Requisito |
|---|---|
| **FT-11** | `resolveUserFeatureFlags` devolve `tenantTools: {personas_sinteticas, workspaces, ai_squad}` a partir do `tools_enabled` do cliente em contexto, com NULL ou chave ausente = `true` (D-7). Cliente inexistente = tudo `false`. Mesma regra de cliente em contexto de hoje: `customer-*`/`admin` → o próprio tenant; `mjv-*` → o `x-customer-id`; `mjv-*` sem cliente e `mjv-member` sem atribuição → `tenantTools` ausente. |
| **FT-12** | `featureFlags` da sessão não é mais capado pelo plano nem pelo tenant (sai `aplicarTeto`, `fixarNoPlano`, `TETO_ZERO`). O `mjv-*` com cliente recebe as flags da atribuição (D-8). A regra da Quali (`fixarQuali`) fica. |
| **FT-13** | `planTools` vira `tenantTools` no `AppUser` do api-app (`verify-credentials`, `find-user-by-email`), no port e no `toAppUser` do api-auth, e no corpo de login/google/refresh. |
| **FT-14** | Web: `User.tenantTools`; `usePlanTool` vira `useTenantTool(key)` = `user.tenantTools?.[key] === true`. Refresh sem `user` no corpo preserva o valor anterior. |

### Sidebar e rotas

| ID | Requisito |
|---|---|
| **FT-15** | `AppSidebarMVP`: os menus que hoje usam `usePlanTool` passam a usar `useTenantTool`, com o mesmo recorte (Personas/Quali ← `personas_sinteticas`; Espaços ← `workspaces` (emenda da D-6); Novo chat, AI Squads ← `ai_squad`; `create_workspace` segue a flag do usuário; `semClienteEscolhido` mantido). |
| **FT-16** | `RequirePlanTool` vira `RequireTenantTool` (mesmo escape de `mjv-*` sem cliente). A área `/personas` e `/quali` usa esse guard. |
| **FT-17** | As rotas de Espaços e AI Squads (`App.tsx:140,151`) trocam o `RequireFeature` do usuário por `RequireTenantTool` — Espaços com `tool="workspaces"`, AI Squads com `tool="ai_squad"` (D-4, emenda da D-6). |
| **FT-18** | Os guards de ação dentro de Personas/Quali (`App.tsx:112,129,130`) continuam por `RequireFeature` do usuário (D-5). |

### Documentação

| ID | Requisito |
|---|---|
| **FT-19** | `feature-flags-tools.md` reescrito nas regras 5, 8, 9 e 10 e em "Onde está no código": o plano não tem ferramentas, o tenant decide menu e área, o usuário decide ação, sem cascata. |

---

## Critérios de aceite

1. WHEN o mjv-admin abre `/settings/plans` e cria ou edita um plano THEN o formulário e o detalhe SHALL não mostrar ferramentas.
2. WHEN a migration roda THEN `plans.feature_flags` SHALL não existir, e as demais colunas de `plans` ficam intactas.
3. WHEN o admin desliga `ai_squad` no tenant X THEN `users.feature_flags` e `mjv_customer_assignments.feature_flags` dos membros de X SHALL ficar byte a byte iguais a antes.
4. WHEN o admin desliga `ai_squad` no tenant X e um membro de X faz refresh THEN o sidebar SHALL esconder Novo chat e AI Squads, e `/squads` por URL (e o mesmo para `workspaces` → card Espaços e `/workspaces`) SHALL redirecionar com a mensagem de revogado.
5. WHEN o tenant tem `ai_squad` ligado e o usuário tem `ai_squad: false` na flag pessoal THEN o menu SHALL aparecer e a rota SHALL abrir.
6. WHEN o tenant tem `personas_sinteticas` ligado e o usuário a tem desligada THEN a área `/personas` SHALL abrir em modo leitura, e `/personas/new` SHALL redirecionar para `/personas`.
7. WHEN o tenant tem `tools_enabled` NULL THEN a sessão SHALL trazer as três ferramentas `true`.
8. WHEN o mjv-admin troca o plano do cliente THEN `tools_enabled` e as flags dos membros SHALL ficar iguais a antes.
9. WHEN o admin liga no membro uma ferramenta que o tenant desligou THEN o backend SHALL aceitar (sem 422), e o menu continua oculto porque o tenant está desligado.
10. WHEN um `mjv-*` sem cliente selecionado usa o sidebar THEN o comportamento SHALL ser o de hoje (`semClienteEscolhido` para o mjv-admin; o escape do guard mantido).

## Riscos e consequências

- **D-1 é irreversível.** O conteúdo de `plans.feature_flags` some. Antes de migrar em dev/homolog, registrar o `SELECT id, name, feature_flags FROM plans` no runbook.
- **Ordem de deploy: api-app → api-auth → web.** Um front novo com backend velho não recebe `tenantTools` e esconde todos os menus. Sessões abertas antes do deploy só ganham `tenantTools` no próximo refresh.
- **Muda o efeito de uma ação.** Hoje desligar uma ferramenta no tenant revoga o acesso por gravação nos usuários. Depois disso, ela revoga pelo menu e pelo guard de área. As chamadas de API das ações do usuário continuam liberadas pela flag pessoal.
- **Voltam flags pessoais escondidas.** Usuários com flag pessoal ligada que antes eram capados pelo plano deixam de ser. O acesso real passa a ser o do tenant no menu e na área.
- Specs, testes e integrações que afirmam a cascata (`tenant-tools-cascade.spec.ts`, `plan-propagation.spec.ts`) são removidos ou invertidos, e não "consertados".

## Gates

- `pnpm test` e `tsc` em `apps/api-app`, `apps/api-auth` e `apps/web`, comparados com o baseline de `develop`: o web já tem falhas pré-existentes, então só conta falha nova.
- `prisma migrate` aplicado no Postgres local e `prisma generate` sem erro.
