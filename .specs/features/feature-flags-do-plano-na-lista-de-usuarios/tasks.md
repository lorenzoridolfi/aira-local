# Tasks — Feature flags do plano na lista de usuários

Ordem: backend primeiro (o front depende do contrato). `[P]` = paralelizável
com a task anterior.

## Backend (`apps/api-app`)

| # | Task | Depende | Cobre |
|---|---|---|---|
| T1 | `src/domain/shared/plan-tools.ts`: `resolvePlanTools(flags: string[] \| null): TenantToolsEnabled`. Move a regra hoje inline no `GetCustomerOverviewUseCase` (plano legado via `aira_insights`/`radar_trends`; Personas por `legacyNamesFor`). `null` → tudo `true`. Testes de unidade da função. | — | R2, R3, D6 |
| T2 | `GetCustomerOverviewUseCase` passa a chamar `resolvePlanTools` em vez do bloco inline. Comportamento idêntico — os testes existentes do use case são o gate. | T1 | D6 |
| T3 | `ToolNotInPlanError` (`domain/customer/customer-account.errors.ts`, ao lado das irmãs) + `assertToolsWithinPlan(flags, planTools, planName)` em `plan-tools.ts`. Só barra `enable: true`; ignora chave que não é tool. Conferir como o filtro de exceção do api-app mapeia os erros de domínio vizinhos e seguir o mesmo caminho para sair como `TOOL_NOT_IN_PLAN`. | T1 | R7, R8 |
| T4 | `GetPlanToolsUseCase` (`application/plan/`): `customerId` → `customer.planId` → `planRepo.findById` → `resolvePlanTools`. Cliente sem plano ou plano inexistente → `null` (sem teto). | T1 | R2 |
| T5 | Teto no `UpdateCustomerMemberFeatureFlagsUseCase`: chama T4 + T3 antes de `member.updateFeatureFlags`. | T3, T4 | R7 |
| T6 [P] | Teto no `UpdateMjvMemberFeatureFlagsUseCase`, mesmo par. | T3, T4 | R7 |
| T7 [P] | Teto no `UpdateTenantToolsUseCase`: valida o `toolsEnabled` de entrada contra o plano **antes** de `customer.updateTools` — a cascata não pode espalhar o que o teto barra. | T3, T4 | R7 |
| T8 | `OrganizationOverviewDto`: `OrganizationPlanDto` ganha `featureFlags: {personasSinteticas, workspaces, aiSquad}`; `OrganizationMemberDto` ganha `featureFlags?: FeatureFlag[] \| null`. `GetOrganizationOverviewUseCase` para de recortar os dois — os dados já vêm do `GetCustomerOverviewUseCase` que ele compõe. | T2 | R5 |
| T9 | Rota `PATCH admin/organization/members/:memberId/feature-flags` no `OrganizationController`: `@TenantId()`, valida com o `UpdateFeatureFlagsSchema` que já existe, delega ao `UpdateCustomerMemberFeatureFlagsUseCase`. Registrar o provider no `organization.module.ts`. | T5 | R6 |
| T10 | Testes do controller e dos use cases: recusa ao ligar tool fora do plano nos 3 caminhos; desligar passa; sem plano aceita tudo; plano legado conta Espaços e AI Squads; a rota nova **não** lê identificador de cliente do request (o teste prova o self-scope, não só o 200). | T7, T9 | verificação |

## Front (`apps/web`)

| # | Task | Depende | Cobre |
|---|---|---|---|
| T11 | `FeatureToggleMatrix`: props `planTools?: TenantToolsEnabled \| null` e `planName?: string \| null`. Filtra `TOOL_META`; lista vazia → linha "Nenhuma tool incluída no plano <Nome>"; `undefined` → não afirma nada (esconde a grade, sem a linha). Corrigir o JSDoc morto de `toolsEnabled`. | — | R1, R4 |
| T12 | `MembersList`: prop `planTools`/`planName` repassada à matriz. | T11 | R1 |
| T13 | `use-org-access.ts`: DTO e estado ganham `planTools`, `planName` e as flags por membro; mutação `changeFeatureFlags` (otimista, rollback, toast com a mensagem de negócio do backend). | T8, T9 | R5, R6, R10 |
| T14 | `TenantOverviewView`: passa `planTools`, `planName` e `onFeatureFlagChange` ao `MembersList`. | T12, T13 | R1, R6 |
| T15 [P] | `TenantDrillInContent` + `ClienteMembersDrillIn`: descem `overview.plan` até o `MembersList`. Enquanto o overview não chegou, `planTools` é `undefined`. | T12 | R9 |
| T16 | Testes do web: matriz lista só as tools do plano; plano vazio mostra a linha; sem plano lista as 3; toggle na Visão geral persiste e faz rollback na recusa; drill-in filtra igual. **Mutação obrigatória** no filtro do T11 (trocar o predicado por `true`) — o teste tem de morrer. | T14, T15 | verificação |

## Gate

- `pnpm --filter api-app test` e `pnpm --filter web test`.
- `tsc -b` nos dois; `nest build` no api-app.
- Baseline: 2 falhas pré-existentes em `SquadSessionCard.test.tsx` (`68081f87`).
- ⚠️ `eslint` não está instalado neste checkout — o lint não roda sem `pnpm install`.

## Depois de fechar

- Atualizar `feature-flags-tools.md`: a regra 5 muda ("o plano não afeta cliente
  já criado" deixa de ser verdade na escrita) e a regra 1 ganha o recorte do
  plano na matriz.
- Registrar o D4' na spec `org-access-management` (uma linha apontando para cá),
  para quem ler o `@Roles` do `CustomerMembersController` não achar que foi
  descuido.

## Resultado (21/09/2026)

As 16 tasks feitas. Uma **descoberta durante o T15** ampliou o alcance: o
`OperationsPanel` monta a MESMA matriz na seção "Equipe MJV nesse cliente", e
não recebia o plano — como o teto passou a valer para a atribuição MJV
(T6), aquela matriz ofereceria tools que o backend recusa. `planTools` desce
até lá também.

### Verificação

| Gate | Resultado |
|---|---|
| `vitest run` (api-app) | **177 arquivos, 1754 testes, 0 falhas** (antes: 175 / 1713) |
| `vitest run` (web) | **3548 passed**; as únicas 2 falhas são as pré-existentes de `SquadSessionCard.test.tsx` (`68081f87`) |
| `tsc --noEmit` (api-app) | 137 erros, **todos em `*.spec.ts` e pré-existentes** — baseline era 138 |
| `tsc --noEmit -p tsconfig.build.json` | **0** |
| `nest build` | ok |
| `tsc -b` + `vite build` (web) | ok |

### Mutação — porque suíte verde não prova gate

| Mutação | Testes mortos |
|---|---|
| `TOOL_META.filter(...)` → `filter(() => true)` (o recorte pelo plano) | 4 |
| `if (!planTools[flag.name]) throw` → `if (false) throw` (o teto) | 8 |
| remove o `if (!flag.enable) continue` (desligar sempre passa) | 5 |

### Não rodou

`eslint` não está instalado neste checkout (`node_modules/.bin/eslint` ausente)
— falta anterior à mudança.

## Segunda leva (21/09/2026) — teto de leitura

| # | Task | Cobre |
|---|---|---|
| T17 | `resolveUserFeatureFlags` recebe o `GetPlanToolsUseCase` e intersecta as flags com a allowlist do plano do cliente em contexto. `tenantId` entra no input (o teto do `customer-*` é o plano do próprio tenant). | R11, R12 |
| T18 | A intersecção grava `false` explícito e zera os nomes legados; `CustomerNotFoundError` vira "sem teto", capturado por tipo. | R13, R14 |
| T19 | `VerifyCredentialsUseCase`, `FindUserByEmailUseCase` e o `UsersModule` recebem o use case novo. | R11 |
| T20 | `scripts/dev/quem-perde-acesso-pelo-plano.sql` — somente leitura, lista afetados por cliente/plano/tool. | R15 |

### Verificação

- api-app: **177 arquivos, 1763 testes, 0 falhas** (+9 casos).
- `tsc --noEmit`: 137 erros, os mesmos pré-existentes de `*.spec.ts`.
- `tsconfig.build.json` e `nest build`: **0**.
- **Mutação:** tirar o zeramento dos nomes legados mata 1 teste; trocar
  `capadas[tool] = false` por `delete` mata 5.
- **O SQL foi EXECUTADO** no Postgres local (`aira-postgres`), não só escrito:
  passou limpo, mas devolveu 0 linhas **por vazio** — nenhum dos 27 tenants
  locais tem plano. Provei a detecção com um caso sintético dentro de
  `BEGIN … ROLLBACK` (plano "Essencial" só com Personas + usuário com
  `workspaces` e `ai_squad` ligados): a query apontou o usuário e as duas tools.
  Banco conferido intacto depois do rollback.

### Pendente

Rodar o script em **dev, homolog e produção** antes do deploy. Não rodei em
ambiente nenhum além do local.

### Nota sobre a suíte do web nesta leva

A segunda leva não toca o `apps/web`. Mesmo assim a rodada completa acusou
**3** falhas em vez das 2 conhecidas: apareceu
`KnowledgeExplorer.test.tsx > ⋮ da pasta…`. Isolado, o arquivo passa
(21/21) — é a oscilação já conhecida do conjunto, não regressão.

## Terceira leva (21/09/2026) — a porta do mjv-admin

| # | Task | Cobre |
|---|---|---|
| T17 | `overviewPlanTools(overview)` em `features/admin/types/customer-overview.ts`: o mapa camelCase→chave de tool, com os três estados (`undefined` não chegou · `null` sem plano · objeto). `TenantDrillInContent` passa a usá-lo em vez do ternário inline. | DRY |
| T18 | `ClienteMembersDrillIn`: prop `showOperations` (default `true`). A tab nova mostra só usuários + convites; Cobrança/Consumo/Equipe MJV/Auditoria seguem exclusivos do drill-in. | R16 |
| T19 | `components/overview/MjvTenantOverviewView.tsx`: cliente de `useTenant().currentTenantId`, `useCustomerOverview` daquele cliente, `ClienteMembersDrillIn` com `planTools`/`planName`. Sem cliente → `Empty`; cliente escolhido sem linha ainda → skeleton. | R17, R18 |
| T20 | `overview` entra no `TABS_MJV`; `SettingsView` renderiza a tab no ramo do mjv-admin. | R16 |
| T21 | Testes: `MjvTenantOverviewView.test.tsx` (10 casos, sonda nas props do drill-in) + 4 casos em `use-settings-navigation.test.tsx`. **Mutações feitas**: (a) tirar `overview` do `TABS_MJV` → 2 casos morrem; (b) `tenants[0]` no lugar do `find` por `currentTenantId` → 1 caso morre; (c) `planTools={null}` fixo → 2 casos morrem. | verificação |

### Verificação (21/09/2026)

| Gate | Resultado |
|---|---|
| `pnpm --filter web typecheck` | **limpo** |
| `pnpm --filter web test` (áreas tocadas: settings + admin + tenants) | **55 arquivos, 852 testes, 0 falhas** |
| `pnpm --filter web test` (suíte inteira) | 284 arquivos, 3564 testes, **10 falhas em 3 arquivos** — nenhuma nas áreas tocadas |

As 10 falhas da suíte inteira, isoladas: `KnowledgeExplorer.test.tsx` (5) e
`CreateWorkspaceModal.test.tsx` (3) **passam sozinhas** — só estouram o
`testTimeout` sob a carga da suíte completa (o arquivo do Knowledge leva 158s
lá dentro). Restam as **2 pré-existentes** de `SquadSessionCard.test.tsx`
(`68081f87`), que falham isoladas também. Baseline inalterada.

### Dado de dev

`UAT Cliente Teste` (`dcd8469b-…`) recebeu o plano **Padrão**
(`["personas_sinteticas","workspaces"]`) — `planId` era `NULL`, como em **todos**
os 9 tenants do banco dev. Sem plano associado, R2/D5 manda listar as 3 tools, e
o recorte era invisível em dev. Com o plano, os dois overviews devolvem
`aiSquad: false` e a matriz deve mostrar só Espaços e Personas. Os outros 8
tenants seguem sem plano.

## Quarta leva (21/09/2026) — o `tools_enabled` na sidebar do MJV

| # | Task | Cobre |
|---|---|---|
| T22 | `GetPlanToolsUseCase.caps()`: devolve `{ tenantTools, plan }` numa leitura só. O `execute()` vira `(await caps()).plan` — os três caminhos de ESCRITA seguem intactos, sem mudança de assinatura nem de spec. | R19, R20 |
| T23 | `resolveUserFeatureFlags`: `aplicarTetoDoPlano` vira `aplicarTeto` + `aplicarTetos(flags, [...])`. `customer-*` recebe só o plano (R21); `mjv-*` recebe `tools_enabled` **e** plano. | R19–R21 |
| T24 | O `if (!assignment) return {}` passa a valer só para `mjv-member`. Era o curto-circuito que derrubava os dois tetos no caminho NORMAL do mjv-admin. | R22 |
| T25 | `fake-plan-tools.ts`: o dublê ganha `caps` **e** `execute` derivado dele, mais o 3º parâmetro `tenantTools`. Um dublê só com `execute` passaria verde enquanto a leitura estourava em produção. | verificação |
| T26 | Testes: 10 casos novos em `resolve-user-feature-flags.spec.ts`; 1 teste de `verify-credentials` **invertido** (fixava o `{}` que era o defeito) e 1 novo guardando o `mjv-member`. | verificação |

### Verificação (21/09/2026)

| Gate | Resultado |
|---|---|
| `npx nest build` (api-app) | **limpo** |
| `pnpm --filter api-app test` | **177 arquivos, 1772 testes, 0 falhas** (antes: 1754) |
| `tsc --noEmit` (api-app) | 137 erros, **todos** em `__tests__`/`*.spec.ts` — baseline; nenhum em arquivo de produção e nenhum nos tocados |

**Mutações feitas** (os testes morreram nas duas): tirar `tenantTools` da lista de
tetos → 5 casos; voltar o `return {}` incondicional → 6 casos.

**Verificado contra o banco dev**, mjv-admin `diogo.miranda@mjv.com.br`:

| Cliente | `tools_enabled` | plano | AI Squads na sidebar |
|---|---|---|---|
| UAT Cliente Teste | `ai_squad:false` | Padrão | **oculto** (era visível) |
| Febraban2026 | `ai_squad:false` | nenhum | **oculto** (era visível) |
| Horizon | `null` | nenhum | visível — sem teto, correto |

### Descoberta

O **R11 da segunda leva nasceu inerte para o mjv-admin**: o teto do plano também
morria no mesmo `return {}`. Só valia para `mjv-*` COM atribuição, e o banco dev
inteiro tem 4 atribuições. Quem confiar no R11 como já entregue vai medir errado.
