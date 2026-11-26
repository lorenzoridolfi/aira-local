# Sidebar carrega só os menus do plano do tenant — Specification

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Escopo:** Medium (1 arquivo de produção no `apps/api-app` + testes; `apps/web` só ganha testes)
**Apps:** `apps/api-app` (regra) · `apps/web` (consumidor, sem mudança de produção prevista)
**Design:** inline
**Data:** 2026-09-24
**Branch/worktree:** `feat/sidebar-menus-pelo-plano` em `../Plataform-wt-sidebar-plano`
**Origem:** pedido de 24/09/2026: *"No projeto plataform/apps/web o sidebar deve carregar os menus
baseado nas feature flags QUE ENCONTRAM-SE DISPONIVEIS NO PLANO ASSOCIADO AO TENANT."*
**Irmãs:** `propagacao-da-flag-do-plano` · `sanitizacao-flags-pelo-plano` · `tool-fora-do-plano-some-do-cliente`

---

## O que já existe (não é trabalho desta spec)

Desde o commit `5ff326f9` (22/09, já em `develop` **e** `homolog`), o plano é teto de leitura:

- `resolveUserFeatureFlags` (`apps/api-app/src/application/use-cases/resolve-user-feature-flags.ts`)
  grava `false` explícito em toda tool que o plano não cobre, no login, no refresh e na troca de
  cliente (`refreshForTenant`).
- O sidebar (`AppSidebarMVP`, `AppSidebarDemoFebraban`), a `HomeView` e as rotas (`RequireFeature`)
  leem essas flags pelo `useCanUseFeature`.

| Tool (chave) | Itens do sidebar |
|---|---|
| `workspaces` | card **Espaços** (+ "Criar novo espaço") |
| `personas_sinteticas` | **Minhas Personas**, **Pesquisas Quali** |
| `ai_squad` | **Novo chat**, **Minhas Squads**, **Sessões** (o **Squad Studio** saiu em 24/09: ver a emenda da UI1) |

## Problem Statement

A brecha está na leitura de **ausência de plano**. `GetPlanToolsUseCase.caps` devolve `plan: null`
quando o cliente não tem `planId` **ou** o `planId` aponta para plano apagado, e
`resolveUserFeatureFlags` trata esse `null` como **sem teto**. Resultado: tenant sem plano vê **todos**
os menus. Em 22/09 isso valia para 9 de 10 tenants em dev; em 24/09 os 10 já têm plano.

A regra de produto pedida é outra: o sidebar mostra só o que o plano associado ao tenant
**disponibiliza**. Sem plano associado, não há o que disponibilizar.

## Decisões

| ID | Decisão | Origem |
|---|---|---|
| **D-1** | Tenant **sem plano** (sem `planId` ou com plano inexistente) → as 3 tools saem `false` na leitura, e **nenhum** menu de tool aparece. | Usuário, 24/09 |
| **D-2** | A mudança vale **só na LEITURA** (`resolveUserFeatureFlags`). `resolvePlanTools(null)` continua "sem teto" para a ESCRITA (convite, toggles, `TOOL_NOT_IN_PLAN`), porque inverter ali reabre o defeito "Customer Admin sem plano não convida" documentado em `plan-tools.ts`. | Agente: proposta, a confirmar |
| **D-3** | Cliente **inexistente** (`CustomerNotFoundError`) também vira teto zero. O login continua sem 404: capar a zero não derruba a autenticação, e esse era o único motivo do "sem teto". | Agente: proposta, a confirmar |
| **D-4** | Atualização segue no **próximo `/auth/refresh`** (access de 15 min) ou novo login. Nada de polling nem de refetch por foco. | Usuário, 24/09 |
| **D-5** | `mjv-*` **sem cliente escolhido** segue sem teto (decisão de 21/09 mantida). Com cliente escolhido, D-1 vale também para ele, inclusive `mjv-admin` sem assignment. | Usuário, 24/09 |
| **D-6** | Itens que não são tool (Clientes, Dashboard, Novo cliente, Visão geral, Perfil, logo/Home) **não** entram no teto. | Agente: o pedido fala de feature flags do plano |

## Goals

- [x] **G1**: tenant com plano: menus = tools do plano ∩ flags do usuário (já vale hoje; vira caso de teste explícito).
- [x] **G2**: tenant sem plano ou com plano apagado: nenhum menu de tool, e as rotas das tools fechadas (`RequireFeature`).
- [x] **G3**: escrita de flags inalterada para cliente sem plano.
- [ ] **G4**: antes do deploy, um SQL de diagnóstico lista **quem perde menus** por ambiente. *(dev: 0 afetados em 24/09; homolog/prod pendentes)*

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **RD1** | `customer-*`/`admin` de tenant **sem `planId`** → `personas_sinteticas`, `workspaces`, `ai_squad` = `false` **e** os nomes legados de Personas = `false`. | `resolve-user-feature-flags.spec.ts`: caso novo |
| **RD2** | Idem para `planId` apontando para plano inexistente. | idem |
| **RD3** | Idem para `CustomerNotFoundError`; outro erro (ex.: banco fora) continua subindo. | idem: o caso "banco fora" já existente segue verde |
| **RD4** | `mjv-*` **com** `tenantId` de cliente sem plano → as 3 tools `false`, com ou sem assignment (`mjv-admin`). | idem |
| **RD5** | `mjv-*` **sem** `tenantId` → baseline intacta (nenhum teto). | caso existente segue verde |
| **RD6** | Tenant com plano: comportamento idêntico ao de hoje. | casos existentes seguem verdes |
| **RD7** | Escrita (`GetPlanToolsUseCase.execute`, `resolvePlanTools(null)`) inalterada. | `plan-tools.spec.ts` e specs de escrita sem alteração |
| **UI1** | Com as 3 tools `false`, o `AppSidebarMVP` não renderiza Espaços, Personas, Quali, Novo chat, Minhas Squads nem Sessões; os itens de D-6 continuam. **Emendada em 24/09** por `sidebar-nav-sync-mock` (D2): o Squad Studio é autoria da MJV e fica para o mjv-admin. | `AppSidebarMVP.test.tsx`: caso novo (se ainda não coberto) |
| **OP1** | `scripts/dev/tenants-sem-plano.sql` (somente `SELECT`) lista tenants sem plano ou com plano órfão, com a contagem de usuários ativos. | executar em dev; homolog só com acesso válido |

## Riscos

- **Perda de acesso em massa no deploy.** Em dev, em 24/09, nenhum tenant está sem plano (OP1 = 0); homolog e prod não
  foram lidos. Sem atribuir plano antes, esses clientes perdem **todas** as tools, e não só o menu,
  porque o `RequireFeature` fecha as rotas junto. **Portão de deploy:** rodar o OP1 no ambiente e
  atribuir plano a quem deve manter acesso **antes** do merge para `homolog`.
- **Inconsistência nas telas de admin.** `TenantToolsPanel`/`FeatureToggleMatrix` com
  `planTools = null` mostram as 3 tools ligáveis, mas o membro não verá nada. Fica em Deferred.
- **Backfill `sanitizacao-flags-pelo-plano`** também lê "sem plano = sem teto" (não mexe nesses
  tenants). Não conflita com esta spec, porque o teto aqui é de leitura, mas a premissa dele deixa de
  descrever o produto.

## Fora de escopo / Deferred

- Atualização do sidebar sem refresh (D-4).
- Telas de admin exibirem "cliente sem plano: nenhuma tool" (UI2 da spec irmã passaria a mentir).
- Atribuir plano aos tenants existentes: operação de dados, feita pelo admin a partir do OP1.
- Mudar a regra de escrita para cliente sem plano (D-2).

## Execução prevista (tasks implícitas)

1. Testes vermelhos RD1–RD4 em `resolve-user-feature-flags.spec.ts`.
2. `resolve-user-feature-flags.ts`: ausência de plano / cliente inexistente → teto zero (constante
   `TETO_ZERO`, no lugar do `SEM_TETO`, nos ramos com cliente em contexto); atualizar o docblock.
3. UI1 em `AppSidebarMVP.test.tsx` (só se a combinação "3 tools false" ainda não estiver coberta).
4. OP1 (`scripts/dev/tenants-sem-plano.sql`) e execução em dev.
5. Gates: `vitest` do api-app (arquivo + suíte), `tsc` do api-app; `pnpm test` do web no arquivo do
   sidebar. Commit atômico por passo.

## Status (24/09/2026)

| Passo | Estado | Evidência |
|---|---|---|
| RD1–RD6 | ✅ | `resolve-user-feature-flags.spec.ts` 34/34; 6 casos novos vermelhos antes do fix |
| RD7 | ✅ | suíte do api-app 1953/1953; `plan-tools`/use cases de escrita intocados |
| Efeito colateral | ✅ | `verify-credentials.use-case.spec.ts` usava `fakePlanTools()` (= sem plano) como "sem teto"; passou a injetar plano completo |
| `tsc` api-app | ✅ | 137 erros, todos pré-existentes; nenhum nos arquivos tocados |
| UI1 | ✅ | `AppSidebarMVP.test.tsx` 66/66; mutação (`ai_squad` ligada) derruba os 2 casos novos |
| OP1 dev | ✅ | 24/09: **0 linhas**. 10 de 10 tenants têm plano, todos o `Padrão` (3 tools): em dev o deploy não muda nada |
| Portão de deploy | 🔴 | rodar OP1 em homolog e atribuir plano **antes** do merge para `homolog` |

---

## Incremento 2 (24/09/2026): listagem com as flags do plano; cliente selecionado usa o plano

**Origem:** *"a requisição `/app/admin/customers` precisa retornar a feature flags do plano também e,
quando o usuário selecionar um cliente, o sistema DEVE utilizar as features flag do plano do tenant e
não do tenant."*

### Decisões

| ID | Decisão | Origem |
|---|---|---|
| **D-7** | `GET /admin/customers` devolve, por cliente, `planFeatureFlags` no formato do overview (`PlanFeatureFlagsDto`: `{personasSinteticas, workspaces, aiSquad}`), resolvido por `resolvePlanTools`. | Usuário |
| **D-8** | Cliente sem plano (ou com plano órfão) → `planFeatureFlags: null`. | Usuário |
| **D-9** | `mjv-*` **com cliente selecionado**: as 3 tools valem **exatamente o plano**. Saem do cálculo o `tools_enabled` do tenant **e** as flags de tool da atribuição (`mjv_customer_assignments`). Desfaz o teto de `tools_enabled` de 21/09. | Usuário |
| **D-10** | Flags que **não são tool** da atribuição (ex.: `demo_febraban`) continuam valendo por cliente. O plano só fala das 3 tools. | Agente |
| **D-11** | `mjv-member` sem atribuição no cliente segue `{}`: a atribuição é a concessão de acesso, e o plano não a substitui. | Agente (inalterado) |
| **D-12** | `useTenantToolEnabled` (homes de Personas/Quali) lê as tools do **plano** do tenant, não o `tools_enabled`; plano `null` → desligada (D-1). | Agente |

### Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **LS1** | Cada item da listagem traz `planFeatureFlags` com as 3 tools do plano (inclui plano legado e nomes antigos de Personas via `resolvePlanTools`). | `list-customers.usecase.spec.ts` |
| **LS2** | Sem plano, ou com plano órfão → `planFeatureFlags: null`. | idem |
| **LS3** | Uma única leitura de planos para a lista inteira (sem N+1). | idem: `findAll` do plano chamado 1× |
| **MJ1** | mjv-* com cliente: tool do plano = `true` mesmo com a atribuição `false`; tool fora do plano = `false` mesmo com a atribuição `true`. | `resolve-user-feature-flags.spec.ts` |
| **MJ2** | `tools_enabled` do tenant não altera as flags do mjv-*. | idem: os casos de "teto do tools_enabled" são reescritos |
| **MJ3** | `demo_febraban` da atribuição segue valendo. | caso existente segue verde |
| **FE1** | `Tenant` do front ganha `plan_tools` (de `planFeatureFlags`); `useTenantToolEnabled` lê `plan_tools`. | teste do hook |

### Status do incremento 2 (24/09/2026)

| Req | Estado | Evidência |
|---|---|---|
| LS1–LS3 | ✅ | `list-customers.usecase.spec.ts` (5 casos novos) |
| MJ1–MJ3 | ✅ | `resolve-user-feature-flags.spec.ts` 33/33; o bloco "teto do `tools_enabled`" (7 casos) virou "exatamente o plano"; mutação (`fixarNoPlano`→`aplicarTeto`) derruba 3 |
| api-app | ✅ | suíte 1957/1957; `tsc` 137 (= baseline); e2e `admin-guards`: 19/20, a falha (`/customers/:id/members`) é idêntica em develop |
| FE1 | ✅ | `use-tenant-tool-enabled.test.ts` (novo, 6) + `use-tenants.test.tsx` (3 novos); mutações nos dois derrubam 1 e 4 |
| web | ✅ | `tsc -b` limpo; tenants/settings/providers/shared/synthetic-users 1290/1290 |

**Nota:** as mutações de cliente não devolvem `planFeatureFlags`; o provider só grava `plan_tools`
quando a resposta traz o campo, senão o spread apagaria o valor da listagem. Atribuir outro plano ao
cliente só reflete no `plan_tools` do front no próximo carregamento da lista.
