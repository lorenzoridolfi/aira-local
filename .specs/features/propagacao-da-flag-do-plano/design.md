# Propagação da feature flag do plano — Design

**Spec:** `spec.md` · **Context:** `context.md`
**Data:** 2026-09-22

---

## Visão geral

```
PATCH /admin/plans/:id  (PlansController, @Roles('mjv-admin'))
        │
        ▼
UpdatePlanUseCase
   1. plan = planRepo.findById(id)                 ← estado ANTES
   2. antes  = resolvePlanTools(plan.featureFlags) ← 3 booleanos
   3. plan.update(fields); depois = resolvePlanTools(plan.featureFlags)
   4. mudancas = diffPlanTools(antes, depois)      ← [{tool, enable}]   (domain, puro)
   5. mudancas.length === 0
        ├─ sim → planRepo.save(plan)                              (caminho de hoje)
        └─ não → planPropagationRepo.savePlanAndPropagate(plan, mudancas)   ← 1 transação
   6. auditRepo.save(evento) por tenant            ← FORA da transação, silencioso
   7. devolve { ...plan, propagacao: { tenants, members, assignments } }
```

```
POST /admin/plans/:id/impact   (read-only)
        │
        ▼
GetPlanImpactUseCase
   antes  = resolvePlanTools(plano salvo)
   depois = resolvePlanTools(body.featureFlags)
   para cada tool em diffPlanTools(antes, depois):
     planPropagationRepo.countAffected(planId, tool, direcao) → { tenants, usuarios }
```

## Camadas e arquivos

| Camada | Arquivo | Ação |
|---|---|---|
| domain/shared | `plan-tools.ts` | **+ `diffPlanTools(antes, depois)`** — puro, ao lado de `resolvePlanTools` |
| domain/plan | `plan-propagation.repository.ts` | **novo** — porta `PlanPropagationRepository` + símbolo |
| application/plan | `update-plan.usecase.ts` | **altera** — calcula o diff e delega |
| application/plan | `propagate-plan-tools.usecase.ts` | **novo** — orquestra propagação + auditoria |
| application/plan | `get-plan-impact.usecase.ts` | **novo** — o preview de PV1 |
| infrastructure/persistence | `prisma-plan-propagation.repository.ts` | **novo** — a transação única |
| infrastructure/persistence | `persistence.module.ts` | **altera** — registra o provider |
| presentation/admin/plans | `plans.controller.ts` | **altera** — ator no `PATCH`, rota `/impact` |
| presentation/admin/plans | `dto/plan-impact.dto.ts` | **novo** — schema zod do corpo |
| presentation/admin/plans | `plans.module.ts` | **altera** — novos use cases |
| apps/web | `providers/PlansProvider.tsx` | **altera** — método `fetchImpact` |
| apps/web | `features/settings/components/PlansServicesPanel.tsx` | **altera** — confirmação |
| raiz | `feature-flags-tools.md` | **altera** — regra 5 (G7) |

## Decisão de desenho central: onde mora a transação

O repo **não** tem padrão de transação atravessando repositórios — não existe `tx` sendo
passado de um repositório para outro em lugar nenhum do `api-app`. O que existe é transação
**dentro** de um método de repositório:

- `PrismaCustomerRepository.disableWithUsers` → `prisma.$transaction([...])` (forma array)
- `PrismaService.withTenant` → `$transaction` interativo, com `SET LOCAL app.tenant_id`

Portanto a transação de **AT1** mora num método único de um repositório novo, e não numa
orquestração de três repositórios existentes:

```ts
// domain/plan/plan-propagation.repository.ts
export interface ToolChange {
  tool: 'personas_sinteticas' | 'workspaces' | 'ai_squad';
  enable: boolean;
}

export interface PropagationSummary {
  tenants: number;
  members: number;
  assignments: number;
}

export interface PlanPropagationRepository {
  /** Grava o plano E propaga as mudanças a todos os tenants dele, atomicamente (AT1). */
  savePlanAndPropagate(plan: Plan, changes: ToolChange[]): Promise<PropagationSummary>;

  /** Só leitura: quantos tenants/usuários uma mudança atingiria (PV1–PV4). */
  countAffected(planId: string, change: ToolChange): Promise<{ tenants: number; usuarios: number }>;

  /** Ids dos tenants do plano — a auditoria por tenant (AT3) precisa deles. */
  findTenantIdsByPlan(planId: string): Promise<string[]>;
}
```

**Por que um repositório novo e não `CustomerAccountRepository.findByPlanId` + loop:** o loop
de ORM não é transacional (é o precedente que D-3 rejeitou) e faz N+1 escritas por tenant. A
operação aqui é de conjunto — "todos os tenants deste plano" — e é a unidade natural de uma
porta própria.

## A transação, por dentro

Uma transação interativa, quatro escritas de conjunto:

```ts
async savePlanAndPropagate(plan, changes) {
  const desligar  = changes.filter((c) => !c.enable).map((c) => c.tool);
  const ligar     = changes.filter((c) =>  c.enable).map((c) => c.tool);
  const legados   = changes.flatMap((c) => legacyNamesFor(c.tool));   // UF3

  return this.prisma.$transaction(async (tx) => {
    // 1. o plano (AT1: mesma transação)
    await tx.plan.update({ where: { id: plan.id }, data: { ...campos } });

    // 2. tenants.tools_enabled  — TE1/TE2/TE3
    // 3. users.feature_flags    — UF1..UF7, WHERE tenant_id IN (SELECT ...) AND app_role NOT LIKE 'mjv-%'
    // 4. mjv_customer_assignments.feature_flags — UF8
  });
}
```

**As escritas 2–4 são SQL cru** (`tx.$executeRaw`), e não read-modify-write em loop, por R-2:
o alvo é o conjunto inteiro numa instrução. A técnica de jsonb já está escrita e revisada na
migration `20260922000000_backfill_sanitize_flags_by_plan` — esta implementação a **adapta**,
com duas diferenças que importam:

| | Migration do backfill | Aqui |
|---|---|---|
| De onde vem a lista de tools | recalcula a regra do plano **em SQL** | recebe do TypeScript, já resolvida (**A-2**, R-3) |
| Direção | só desliga (D-1 do backfill) | desliga **e** liga (D-1 daqui) |
| Legados | grava `false` se presentes | **remove** a entrada (UF3, igual ao precedente do `UpdateTenantToolsUseCase`) |

O SQL desta entrega **não contém** `aira_insights`, `radar_trends` nem os aliases de Personas
como regra de decisão — só como valores a remover, vindos de `legacyNamesFor`. Se
`resolvePlanTools` mudar, esta implementação continua correta.

### Plano B — ❌ NÃO NECESSÁRIO (T0, 2026-09-22)

T0 mediu: `airaadmin` é **owner** de `users`, sem `FORCE ROW LEVEL SECURITY`, e uma leitura sem
`app.tenant_id` devolve 24 linhas de 8 tenants distintos. O RLS está inerte para a role da
aplicação e a transação única atravessa N tenants. O que segue fica registrado apenas como
contingência, caso **R-1b** se materialize em outro ambiente.

<details>
<summary>Plano B (se o RLS de `users` for efetivo em algum ambiente)</summary>

Uma transação não pode carregar dois `app.tenant_id`. Se T0 mostrar que o RLS é aplicado à
role da aplicação, D-3 como desenhada é impossível e as saídas são, em ordem de preferência:

1. **`SET LOCAL app.bypass`/role dedicada** — só se já houver precedente; não há hoje.
2. **Uma transação por tenant** (`withTenant`), atomicidade **por tenant** e não global.
   Isso **contraria D-3** e volta ao usuário como decisão, não como conserto silencioso.
3. Adicionar `FORCE`/policy nova — mudança de postura de segurança, fora do escopo desta spec.

</details>

### AT5 — a guarda que torna a falha do RLS barulhenta

```sql
SELECT row_security_active('users');   -- primeira instrução da transação; true ⇒ lança
```

`row_security_active(tabela)` responde se a policy está ativa **para o usuário e o ambiente
correntes** — é a pergunta que interessa, e não uma inferência sobre ela.

⚠️ **A primeira formulação deste requisito estava errada e vale registrar o porquê.** Era
*"contar as linhas alvo antes, comparar com as afetadas pelo `UPDATE`, abortar na divergência"*.
Não funciona: o RLS filtra **leitura e escrita igualmente**. Com a policy ativa, a contagem viria
0, o `UPDATE` viria 0, os dois bateriam — e a guarda daria OK enquanto a propagação não gravava
nada. Uma guarda que compara dois valores igualmente corrompidos não é guarda.

Sem AT5, o pior desfecho de **R-1b** é silencioso: o admin revoga uma tool, vê "salvo", e
ninguém perde acesso.

## `diffPlanTools` — o coração

```ts
// domain/shared/plan-tools.ts
export function diffPlanTools(antes: TenantToolsEnabled, depois: TenantToolsEnabled): ToolChange[] {
  return TOOL_KEYS
    .filter((tool) => antes[tool] !== depois[tool])
    .map((tool) => ({ tool, enable: depois[tool] }));
}
```

Três linhas porque toda a dificuldade está em **quem chama**: os dois lados têm de vir de
`resolvePlanTools` (DF1). Passar o `string[]` cru aqui seria o defeito que DF2/DF3 descrevem.

⚠️ `resolvePlanTools(null)` devolve as três `true` (sem teto). Um plano cujo `featureFlags`
deixe de ser `null` para `[]` gera diff de **três revogações** — correto, e vale um teste
explícito (T1).

## `UpdatePlanUseCase` — o ponto de atenção

Hoje: `plan.update(fields)` muta a entidade **antes** do `save`. O estado "antes" precisa ser
capturado **antes** do `update`, num array copiado — não numa referência para
`plan.featureFlags`, que a mutação altera. É o mesmo erro de aliasing que o
`computeChangedFeatures` evita guardando `prev` antes do `customer.updateTools(next)`.

## Auditoria (AT3)

Fora da transação, depois do commit, silenciosa — `try/catch` vazio, como em
`UpdateTenantToolsUseCase.recordAudit`:

```
event:    'Tools do plano propagadas'
severity: 'info'
actor:    req.user.name            (padrão do customers.controller)
actorRole:req.user.roles.find(r => r.startsWith('mjv-'))
detail:   `${plan.name}: ${changes.map(c => `${c.tool}=${c.enable}`).join(', ')}`
tenantId: <id do tenant>           ← um evento por tenant
```

## Front — o fluxo de confirmação

`PlansServicesPanel.handleSubmit`, ramo `isEditMode`:

```
1. featureFlags = tools marcadas                       (já existe)
2. revogadas = tools do plano salvo que saíram          ← comparação local, sem rede
3. revogadas.length === 0 → PATCH direto                (FE3)
4. senão → fetchImpact(planId, featureFlags)
     ├─ ok    → confirmação com os números              (FE2)
     └─ falha → confirmação SEM números, dizendo que a contagem falhou   (FE5)
5. confirmar → PATCH  ·  cancelar → nada, diálogo aberto (FE4)
```

O passo 2 é local de propósito: decidir *se* confirma não pode depender da rede. A rede só
enriquece o texto.

Componente: `AlertDialog` do `@aira/ui`, já importado no arquivo (linhas 12–21) e já usado ali
para a exclusão de plano — mesma linguagem visual, sem componente novo.

## Testes — mapa

| Camada | Arquivo | Cobre |
|---|---|---|
| domain | `domain/__tests__/plan-tools.spec.ts` (existente) | DF1–DF3, `null`→`[]` |
| application | `application/plan/__tests__/update-plan.usecase.spec.ts` | DF4, DF5, aliasing, AT4 |
| application | `application/plan/__tests__/propagate-plan-tools.usecase.spec.ts` | AT3, resumo |
| application | `application/plan/__tests__/get-plan-impact.usecase.spec.ts` | PV1–PV3 |
| infrastructure | `test/integration/plan-propagation.spec.ts` | TE1–TE4, UF1–UF8, AT1, AT2 (banco real) |
| presentation | `presentation/__tests__/plans.controller.spec.ts` | PV4, PV5 |
| e2e | `test/e2e/plan-propagation.e2e.spec.ts` | G1, G3 com N>1 tenants |
| web | `PlansServicesPanel` spec | FE1–FE6 |

⚠️ TE/UF exigem **banco real**: são semântica de `jsonb`, e um fake de repositório provaria
apenas que o fake concorda com o teste. `pnpm test:integration` do `api-app` já roda com
Postgres (`vitest.integration.config.ts`, singleFork, 30s).

## Gate de verificação

```bash
cd apps/api-app && pnpm test               # unit  — baseline: 176 arquivos / 1742 testes
cd apps/api-app && pnpm test:integration   # integration
cd apps/api-app && pnpm test:e2e           # e2e
cd apps/web     && pnpm test               # jsdom — baseline instável sob carga; isolar o arquivo
pnpm typecheck                             # ⚠ o pipeline do front roda `tsc -b`, não --noEmit
pnpm lint
```
