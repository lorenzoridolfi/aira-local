# Design — Feature flags do plano na lista de usuários

## O caminho do dado, hoje e depois

```
                      Plan.featureFlags: string[]   (allowlist gravada pelo admin)
                                  │
                   ┌──────────────┴───────────────┐
                   ▼                              ▼
   GetCustomerOverviewUseCase            GetOrganizationOverviewUseCase
   (drill-in MJV, :customerId)           (Visão geral, tenant do token)
                   │                              │
       plan.featureFlags ✅ já existe      plan: { name } ❌ recorta fora
       members[].featureFlags ✅           members[] ❌ sem flags
                   │                              │
                   ▼                              ▼
       TenantDrillInContent                 TenantOverviewView
       → ClienteMembersDrillIn              → MembersList
       → MembersList                        → FeatureToggleMatrix
       → FeatureToggleMatrix                  (read-only, tudo ON: mente)
         (não filtra pelo plano)
```

Depois: os dois ramos entregam `planTools` e as flags do membro até a matriz, e
a matriz filtra `TOOL_META` por `planTools`.

## Componente novo: a allowlist do plano

A regra existe hoje **inline** no `GetCustomerOverviewUseCase` (linhas 100–127):
plano legado, nomes legados de Personas, allowlist. Vira função pura em
`src/domain/shared/plan-tools.ts`:

```ts
/** `null` = cliente sem plano: sem teto, todas as tools. */
export function resolvePlanTools(planFeatureFlags: string[] | null): TenantToolsEnabled
```

Quatro consumidores: os dois use cases de overview e os três de escrita (o
`UpdateCustomerMemberFeatureFlags`, o `UpdateMjvMemberFeatureFlags` e o
`UpdateTenantTools`). A forma de saída é `TenantToolsEnabled` — o mesmo tipo com
que o resto do backend já fala de tool — e o DTO segue expondo em camelCase
(`personasSinteticas`, `workspaces`, `aiSquad`), que é o contrato que o front já
tipa. A tradução acontece no DTO, não no domínio.

## O teto

Um guard só, chamado pelos três use cases de escrita:

```ts
assertToolsWithinPlan(flagsParaLigar, planTools, planName)  // lança ToolNotInPlanError
```

- Só olha o que está **ligando** (`enable: true`). Desligar nunca é barrado (R8).
- Só olha chave que **é tool**: `demo_febraban` e restos de vocabulário antigo
  atravessam intactos. Reescrever o array com a lista de tools apagaria as
  outras flags — o mesmo defeito que o `FeatureToggleMatrix` já evita no front.
- `ToolNotInPlanError` nasce em `domain/customer/` ao lado das outras e vira
  `{ code: 'TOOL_NOT_IN_PLAN', message }` pelo filtro de exceção que o api-app já
  tem. A mensagem nomeia a tool e o plano: o front só repassa (é uma mensagem de
  negócio, e o `mensagemDeNegocio` do `use-org-access` já deixa esse tipo passar
  intacto).

**Onde o plano é buscado:** os três use cases já recebem `customerId` e nenhum
tem o plano em mãos. Cada um ganha `PlanRepository` + `CustomerAccountRepository`
(o `customer.planId` é o elo). Um `GetPlanToolsUseCase` de uma linha evita repetir
o par `findById` → `resolvePlanTools` nos três.

## A rota self-scoped

`PATCH /admin/organization/members/:memberId/feature-flags`, no
`OrganizationController` que já existe. O tenant vem do `@TenantId()`; **não há**
parâmetro de organização, pela mesma razão que o controller inteiro existe
(RN-OAM-002, ver o cabeçalho dele). Reusa o `UpdateCustomerMemberFeatureFlagsUseCase`
sem modificação de assinatura — `customerId` recebe o tenant do token.

`@Roles`: o piso da classe (`mjv-admin`, `mjv-member`, `customer-admin`) já
serve. Para um caller MJV o tenant do token é a própria MJV, o que torna a rota
inerte para ele — o caminho dele continua sendo o `:customerId` do
`CustomerMembersController`.

⚠️ O `@Patch` do `CustomerMembersController` **continua** `@Roles('mjv-admin',
'mjv-member')`. O customer-admin não ganha acesso à rota com `:customerId`: ele
ganha uma rota que não tem esse segmento. É a distinção que o D4' preserva do
desenho original.

## O front

| Peça | Mudança |
|---|---|
| `use-org-access.ts` | `OrgOverviewDto.plan` ganha `featureFlags`; `members[]` ganha `featureFlags`; o estado ganha `planTools: TenantToolsEnabled \| null` (null = sem plano) e `planName`. Mutação nova `changeFeatureFlags(memberId, flags)` no padrão das que já existem (otimista + rollback + toast). |
| `TenantOverviewView` | Passa `planTools`, `planName` e `onFeatureFlagChange` ao `MembersList`. |
| `MembersList` | Prop nova `planTools` repassada à matriz. O `toolsEnabled` fica, e o JSDoc dele é corrigido (ponto aberto 3). |
| `FeatureToggleMatrix` | Props `planTools`/`planName`. `TOOL_META.filter(t => planTools === null \|\| planTools[t.key])`. Lista vazia → a linha do R4 no lugar da grade. |
| `TenantDrillInContent` | Desce `overview.plan` até o `ClienteMembersDrillIn`. |
| `ClienteMembersDrillIn` | Repassa ao `MembersList`. |

**`planTools === null` é "sem plano", não "carregando".** A Visão geral só
renderiza a lista depois de `organizationId` existir (antes é esqueleto ou erro),
então a matriz nunca vê estado intermediário. O drill-in, sim: enquanto
`overview` é `undefined` o `MembersList` já renderiza com `overrideMembers`
`undefined`. Lá o valor passado é `undefined` (≠ `null`) e a matriz trata como
"ainda não sei": esconde a grade sem afirmar "sem plano".

## Riscos

| Risco | Tratamento |
|---|---|
| Cliente cujas flags atuais excedem o plano | O teto é só de escrita; o acesso atual não muda. Ponto aberto 1 da spec — **não** fechado aqui. |
| Plano gravado com vocabulário antigo vira "plano sem nenhuma tool" | R3: `planoLegado()` já resolve, e a função compartilhada carrega a regra em vez de deixá-la em um só use case. |
| Três use cases ganhando duas dependências cada | Todos já são `@Injectable` com repos injetados; o módulo que os declara já provê `PLAN_REPOSITORY` (o `GetCustomerOverviewUseCase` usa). |
| A matriz some inteira e o admin acha que quebrou | R4 — a linha nomeando o plano. |
