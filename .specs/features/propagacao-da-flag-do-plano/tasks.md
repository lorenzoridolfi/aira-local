# Propagação da feature flag do plano — Tasks

**Spec:** `spec.md` · **Context:** `context.md` · **Design:** `design.md`
**Status:** In Progress — aprovada em 2026-09-22 · **T0–T10 ✅** · **D-5 (T13–T15) ✅** · **T12 ✅** · falta **T11** (e2e)
**Data:** 2026-09-22

---

## Execution Plan

### Fase 0: Verificação bloqueante

```
T0  (mede o RLS — decide se D-3 é implementável)
```

Nenhuma tarefa de escrita começa antes de T0. Se T0 falhar, volta ao usuário (plano B do `design.md`).

### Fase 1: Domínio (paralelo)

```
T0 ──┬→ T1  diffPlanTools
     └→ T2  porta PlanPropagationRepository
```

### Fase 2: Persistência (sequencial — banco real)

```
T2 → T3  savePlanAndPropagate (transação + jsonb)
     T3 → T4  countAffected + findTenantIdsByPlan
```

### Fase 3: Aplicação (paralelo após T1+T4)

```
        ┌→ T5  PropagatePlanToolsUseCase
T1,T4 ──┼→ T6  GetPlanImpactUseCase
        └
T1,T5 ───→ T7  UpdatePlanUseCase (diff + delegação)
```

### Fase 4: Apresentação (sequencial)

```
T5,T6,T7 → T8  plans.controller + DTO + módulo
```

### Fase 5: Front (paralelo após T8)

```
T8 ──┬→ T9   PlansProvider.fetchImpact
     └
T9 ───→ T10  confirmação no PlansServicesPanel
```

### Fase 6: Fechamento (sequencial)

```
T8,T10 → T11  e2e com N>1 tenants  →  T12  feature-flags-tools.md
```

---

## Task Breakdown

### T0: Medir se o RLS de `users` é efetivo para a role da aplicação

**What:** responder Q-1 do `context.md` com medição, não inferência.
**Where:** nenhum arquivo de produção — o resultado é registrado em `context.md` (Q-1) e em `.specs/project/STATE.md`.
**Depends on:** None
**Reuses:** acesso ao RDS dev via `DATABASE_URL` do secret `dev/aira/app` (o `PG_HOST` de lá é `localhost` — usar a `DATABASE_URL`).

**Como medir** (contra o banco de dev, somente leitura):

```sql
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner, current_user AS conectado_como
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relname IN ('users','tenants','mjv_customer_assignments');
```

**Done when:**
- [x] Sabe-se, com saída de query colada em `context.md`, se `users` aplica RLS à role que a aplicação usa.
- [x] A resposta cobre as **três** tabelas alvo, não só `users`.
- [x] Confirmado se `current_user` é o `relowner` (dono contorna RLS sem `FORCE`).
- [x] Q-1 marcada como respondida; se a resposta for "o RLS é efetivo", **parar** e levar o plano B ao usuário.

**Resultado (2026-09-22):** o RLS de `users` está **inerte** para a role da aplicação.
`airaadmin` é owner, `relforcerowsecurity = False`, e `tenants`/`mjv_customer_assignments` nem
têm RLS habilitado. Prova empírica: sem `app.tenant_id`, uma leitura devolve **24 linhas de 8
tenants distintos** (seria 0 com RLS efetivo). **D-3 confirmada; plano B descartado.**

Dois subprodutos:
- **R-1b + AT5** — a medição vale só para dev. Em ambiente onde a role não seja dona, o RLS
  **filtra** em vez de recusar: a propagação gravaria 0 linhas e retornaria sucesso. Nasceu daí
  o requisito **AT5** (conferir escrito × esperado, abortar na divergência), incorporado à T3.
- **Q-2 parcial** — maior plano de dev: `Padrão`, **1 tenant / 5 usuários**. Volume irrelevante;
  R-2 segue sem poder ser julgado em dev.

**Tests:** none
**Gate:** none

---

### T1: `diffPlanTools` no domínio

**What:** função pura que compara duas `TenantToolsEnabled` e devolve as tools que mudaram.
**Where:** `apps/api-app/src/domain/shared/plan-tools.ts` (+ testes em `apps/api-app/src/domain/shared/__tests__/plan-tools.spec.ts` — o caminho registrado aqui na primeira versão, `domain/__tests__/`, não existe)
**Depends on:** T0
**Reuses:** `TOOL_KEYS` e `resolvePlanTools` do mesmo arquivo.
**Requisitos:** DF1, DF2, DF3

**Done when:**
- [x] `diffPlanTools(antes, depois): ToolChange[]` exportada, sem I/O.
- [x] `ToolChange` exportado — ficou em `domain/shared/tenant-tools.types.ts`, ao lado de `TenantToolsEnabled`, junto com `ToolKey`. A porta de T2 o importa de lá, em vez de declarar o seu.
- [x] Teste: plano ganha `ai_squad` → `[{ai_squad,true}]`.
- [x] Teste: plano perde `workspaces` → `[{workspaces,false}]`.
- [x] Teste **DF2**: adicionar `aira_insights` a `['personas_sinteticas']` → liga `workspaces` **e** `ai_squad` (parametrizado com `radar_trends`).
- [x] Teste **DF3**: trocar `Personas` por `pesquisa_quali` → diff **vazio**.
- [x] Teste: `null` → `[]` produz **três** revogações (`resolvePlanTools(null)` é sem teto).
- [x] Teste: arrays iguais → `[]`.
- [x] Gate: `cd apps/api-app && pnpm test -- plan-tools` → **33 passed / 2 arquivos**.

**Fora do previsto:** `TOOL_KEYS` deixou de ser privada em `plan-tools.ts` (a cascata de T3 e T5
precisa dela). Existem **3 cópias** dessa lista no `api-app` — `plan-tools.ts`,
`resolve-user-feature-flags.ts` e `update-tenant-tools.usecase.ts`. Unificá-las é refatoração
fora desta spec; registrado em *Deferred* da `spec.md`.

**Tests:** unit
**Gate:** quick

---

### T2: Porta `PlanPropagationRepository` [P]

**What:** a interface do repositório de propagação + símbolo de injeção.
**Where:** `apps/api-app/src/domain/plan/plan-propagation.repository.ts`
**Depends on:** T0
**Reuses:** padrão de porta de `plan.repository.ts` (`export const X_REPOSITORY = Symbol(...)`).
**Requisitos:** AT1, AT4, PV1

**Done when:**
- [x] `PlanPropagationRepository` com `savePlanAndPropagate`, `countAffected`, `findTenantIdsByPlan`.
- [x] `PropagationSummary` (`{ tenants, members, assignments }`) exportado; `AffectedCount` (`{ tenants, usuarios }`) junto, para o preview.
- [x] `PLAN_PROPAGATION_REPOSITORY` exportado.
- [x] Reexportado em `domain/plan/index.ts`, seguindo o que já está lá.
- [x] Sem import de Prisma — é domínio (só `Plan` e `ToolChange`).
- [x] `pnpm typecheck`: **137 erros, exatamente os mesmos 137 do baseline** — `comm` dos dois conjuntos dá 0 novos e 0 sumidos. O repo é nunca-verde; o que importa é o conjunto, não o total.
- [x] `eslint` limpo nos 4 arquivos.

**Tests:** none (interface)
**Gate:** build

---

### T3: `savePlanAndPropagate` — a transação única

**What:** implementação Prisma que grava o plano e propaga às três colunas de todos os tenants do plano, atomicamente.
**Where:** `apps/api-app/src/infrastructure/persistence/prisma-plan-propagation.repository.ts` (+ registro em `persistence.module.ts`)
**Depends on:** T2
**Reuses:** técnica de `jsonb` da migration `20260922000000_backfill_sanitize_flags_by_plan`; `$transaction` de `PrismaCustomerRepository.disableWithUsers`; `legacyNamesFor` de `domain/shared/feature-flags.ts`.
**Requisitos:** TE1–TE4, UF1–UF8, AT1, AT2, **AT5**

**Done when:**
- [x] Uma única `prisma.$transaction` interativa cobre a escrita do plano **e** as três colunas (AT1).
- [x] As tools vêm do parâmetro `changes` — o SQL **não** reimplementa `resolvePlanTools` (A-2, R-3).
- [x] `tools_enabled`: chave alterada recebe o valor; demais preservadas (TE1).
- [x] `tools_enabled` NULL + alguma revogação → materializa as 3 chaves (TE2).
- [x] `tools_enabled` NULL + só concessões → continua NULL (TE3).
- [x] `users`: filtro `app_role NOT LIKE 'mjv-%'` (UF7); **sem** filtro de `status` (UF6).
- [x] Entrada da tool substituída ou inserida com valor explícito (UF1, UF2).
- [x] Nomes legados **removidos** do array, não gravados `false` (UF3).
- [x] Entradas que não são tool preservadas (UF4).
- [x] SQL `NULL` e JSON `null` tratados como `[]` sem abortar (UF5).
- [x] Todo `UPDATE` tem `IS DISTINCT FROM`: linha conforme não é tocada (AT2).
- [x] **AT5** — a **primeira** instrução da transação é `SELECT row_security_active('users')`; `true` lança antes de qualquer escrita. ⚠️ A formulação original desta tarefa (contar antes × linhas afetadas) era **inválida**: o RLS filtra leitura e escrita igualmente, os dois viriam 0 e a guarda passaria sem gravar nada.
- [x] Teste de AT5: ~~com `FORCE ROW LEVEL SECURITY` ligado na tabela dentro do teste, a propagação **lança** em vez de gravar 0 linhas; e o `FORCE` é desligado no teardown.
- [x] Devolve `PropagationSummary` com as contagens reais de linhas afetadas.
- [x] Teste de integração (ficou em `test/integration/admin/plan-propagation.spec.ts`, junto do `tenant-tools-cascade`) com **banco real**, um caso por requisito acima, mais: rollback ao forçar erro no meio (AT1) e 2 tenants no mesmo plano.
- [x] Gate: `npx vitest run -c vitest.integration.config.ts test/integration/admin/plan-propagation.spec.ts` → **30 passed**.

**Como o teste de AT5 ficou, e por quê.** O plano era ligar `FORCE ROW LEVEL SECURITY` dentro do teste. **Não funciona e era perigoso:** o papel do Postgres local é `rolsuper=true rolbypassrls=true`, então `row_security_active` devolve `false` mesmo com `FORCE` — e um teardown falho deixaria `FORCE` preso em `users`, quebrando a suíte de integração inteira para todo mundo. Ficou assim: **unitário** com transação dublê (`prisma-plan-propagation.repository.spec.ts`, 5 testes) prova que a guarda dispara, que dispara **antes** da primeira escrita e que é fail-closed quando a checagem não responde; o **integração** fixa o baseline (`row_security_active('users') = false`), para avisar se o banco de teste mudar de postura.

**Mutações dirigidas** (aplicadas e revertidas de cópia) confirmam que os testes mordem:

| Mutação | Testes que quebraram |
|---|---|
| `COALESCE(...,true)` → `false` (ausência deixa de valer ligada) | 4 |
| remover o filtro que apaga os nomes legados (UF3) | 2 |
| `cardinality(desligar)` → `cardinality(chaves)` (TE3 deixa de valer) | 1 |

**Tests:** integration
**Gate:** full

---

### T4: `countAffected` e `findTenantIdsByPlan`

**What:** as duas leituras que faltam na porta — a contagem do preview e os ids para a auditoria.
**Where:** mesmo arquivo de T3 (+ testes no mesmo spec de integração)
**Depends on:** T3
**Reuses:** a agregação por OR de `toEffectiveFeatureFlags` (mesma semântica, em SQL de leitura).
**Requisitos:** PV2, PV3, AT3

**Done when:**
- [x] `countAffected(planId, change)` devolve `{ tenants, usuarios }`.
- [x] `revoga`: conta só quem tem a tool **efetivamente ligada** hoje, agregando os nomes legados por OR (PV2).
- [x] `concede`: conta quem está desligado hoje (PV3).
- [x] Ausência de chave conta como **ligada** — ⚠️ pela regra do **front**, não pela do backend. O `DEFAULT_ON` do `useCanUseFeature` (`AuthProvider.tsx:441`) inclui as **três** tools; o do `toEffectiveFeatureFlags` só tem `workspaces`. A pergunta da confirmação é "quem perde acesso", e acesso é o que a tela concede — então vale a do front. Documentado no método.
- [x] Nenhuma escrita: os métodos só leem (PV4) — teste compara `featureFlags` **e** `updatedAt` antes/depois.
- [x] `findTenantIdsByPlan` devolve todos os tenants do plano, inclusive `disabled` (TE4).
- [x] Testes de integração: JSON `null`, SQL `NULL`, chave ausente, alias ligado com chave desligada, todos os aliases em `false`.
- [x] Gate: 30 passed no arquivo de integração; suíte unitária do `api-app` **181 arquivos / 1893 testes, 0 falhas**; `tsc` 137 = baseline, 0 novos.

**Fora do previsto:** T4 foi implementada junto com T3 e no mesmo commit. Fechar T3 sozinha
deixaria um `countAffected` que só lança `não implementado` no repositório, e commitar stub que
lança é pior do que a tarefa a mais.

**Tests:** integration
**Gate:** full

---

### T5: `PropagatePlanToolsUseCase` [P]

**What:** use case que chama a propagação e registra a auditoria por tenant.
**Where:** `apps/api-app/src/application/plan/propagate-plan-tools.usecase.ts` (+ `__tests__/`)
**Depends on:** T1, T4
**Reuses:** `UpdateTenantToolsUseCase.recordAudit` — mesmo formato, mesmo `try/catch` silencioso; `InternalAudit.create`.
**Requisitos:** AT3, AT4

**Done when:**
- [x] Recebe `{ plan, changes, actorName?, actorRole? }` e devolve `PropagationSummary`.
- [x] Chama `savePlanAndPropagate` **uma** vez.
- [x] Um evento `internal_audit` por tenant de `findTenantIdsByPlan`, `tenantId` preenchido (AT3).
- [x] Auditoria **depois** do commit e silenciosa: teste em que `auditRepo.save` rejeita e o use case ainda resolve com o resumo (A-3).
- [x] `detail` nomeia o plano e as tools alteradas com o novo valor.
- [x] Testes com fakes de repositório (padrão de `application/plan/__tests__/fake-plan-tools.ts`).
- [x] Gate: `cd apps/api-app && pnpm test -- propagate-plan-tools`

**Verificado:** 8 testes. Cobrem o evento por tenant, o detalhe com o valor novo, o ator
(e o default `mjv-admin`), e os **dois** desvios silenciosos — falha ao salvar a auditoria **e**
falha ao ler os tenants dela. Mais o inverso: falha na propagação sobe e não audita nada.

**Tests:** unit
**Gate:** quick

---

### T6: `GetPlanImpactUseCase` [P]

**What:** use case read-only do preview.
**Where:** `apps/api-app/src/application/plan/get-plan-impact.usecase.ts` (+ `__tests__/`)
**Depends on:** T1, T4
**Reuses:** `resolvePlanTools`, `diffPlanTools` (T1), `countAffected` (T4), `PlanRepository.findById`.
**Requisitos:** PV1, PV2, PV3

**Done when:**
- [x] `execute({ planId, featureFlags })` devolve `[{ tool, direcao, tenants, usuarios }]`.
- [x] Diff calculado com `resolvePlanTools` dos dois lados (DF1).
- [x] Diff vazio → `[]`, e **nenhuma** chamada a `countAffected`.
- [x] `PlanNotFoundError` quando o plano não existe.
- [x] Nenhuma escrita em repositório nenhum — provado por fake que falha o teste se `save` for chamado.
- [x] Gate: `cd apps/api-app && pnpm test -- get-plan-impact`

**Verificado:** 9 testes, incluindo os dois casos que justificam o diff sobre tools resolvidas —
alias trocado não gera impacto; tirar `aira_insights` revoga as **duas** tools que ele ligava.

**Tests:** unit
**Gate:** quick

---

### T7: `UpdatePlanUseCase` calcula o diff e delega

**What:** o `PATCH` passa a propagar quando `featureFlags` muda.
**Where:** `apps/api-app/src/application/plan/update-plan.usecase.ts` (+ `__tests__/update-plan.usecase.spec.ts`)
**Depends on:** T1, T5
**Reuses:** `PlanRepository.save` para o caminho sem propagação.
**Requisitos:** DF4, DF5, AT4

**Done when:**
- [x] O estado "antes" é capturado **antes** de `plan.update(fields)`, em cópia — não em referência ao array da entidade (o aliasing que o `design.md` aponta).
- [x] Diff vazio → `planRepo.save(plan)`, sem propagação e sem auditoria de cascata (DF5).
- [x] Diff não-vazio → `PropagatePlanToolsUseCase`, e `planRepo.save` **não** é chamado em duplicata (a transação já grava o plano).
- [x] `PATCH` sem `featureFlags` no corpo não propaga (DF4) — teste alterando só `name`.
- [x] Retorno ganha `propagacao: PropagationSummary | null` (AT4).
- [x] `actorName`/`actorRole` atravessam até a auditoria.
- [x] Teste de aliasing explícito: editar `featureFlags` e verificar que o diff **não** é vazio.
- [x] Gate: `cd apps/api-app && pnpm test -- update-plan`

**Verificado:** 12 testes. O de aliasing é o que importa: mover `const antes` para **depois** do
`plan.update(fields)` quebra **7 dos 12** — sem ele o diff sairia sempre vazio e a feature seria
um no-op silencioso, com todo o resto ainda verde. (Na prática a entidade protege duas vezes:
`get featureFlags()` devolve cópia e `applyIdentityFields` substitui o array em vez de mutá-lo.
Depender disso seria depender de dois detalhes internos ao mesmo tempo.)

**Tests:** unit
**Gate:** quick

---

### T8: Rota `/impact`, ator no `PATCH` e wiring do módulo

**What:** expõe o preview e passa o ator ao `PATCH`.
**Where:** `apps/api-app/src/presentation/admin/plans/plans.controller.ts`, `dto/plan-impact.dto.ts`, `plans.module.ts` (+ `presentation/__tests__/plans.controller.spec.ts`)
**Depends on:** T5, T6, T7
**Reuses:** extração de ator do `customers.controller.ts` (`user?.name`, `roles.find(r => r.startsWith('mjv-'))`); padrão `Schema.safeParse` + `ValidationError`.
**Requisitos:** PV1, PV4, PV5, AT3

**Done when:**
- [x] `POST /admin/plans/:id/impact` com `PlanImpactSchema` (`{ featureFlags: string[] }`), `@HttpCode(200)`.
- [x] A rota herda `@Roles('mjv-admin')` do controller (PV5) — teste que um papel não-admin é recusado.
- [x] Corpo inválido → `ValidationError`, mesma forma das outras rotas.
- [x] `PATCH` extrai `actorName`/`actorRole` e repassa.
- [x] `plans.module.ts` registra `PropagatePlanToolsUseCase` e `GetPlanImpactUseCase`; `persistence.module.ts` exporta o provider de T3.
- [x] A aplicação sobe: `pnpm build` limpo **e** `createTestApp()` (AppModule inteiro) resolve a DI — `pnpm build` sozinho não provaria, porque DI falha em runtime.
- [x] Gate: `pnpm test -- plans.controller` → **36 passed** nos dois specs.

**Verificado no conjunto (T5–T8):** suíte unitária do `api-app` **184 arquivos / 1934 testes,
0 falhas**; integração com o AppModule real **37 passed**; `tsc` **137 = baseline, 0 novos**;
`eslint` 0 erros (só o warning de `import type` que todo o diretório `plan/` já tem — converter
quebraria o metadata de DI do Nest).

**Tests:** unit
**Gate:** full

---

### T9: `fetchImpact` no `PlansProvider`

**What:** o cliente HTTP do preview.
**Where:** `apps/web/src/providers/PlansProvider.tsx`
**Depends on:** T8
**Reuses:** o cliente HTTP e o tratamento de erro já usados por `updatePlan` no mesmo arquivo.
**Requisitos:** FE1, FE5

**Done when:**
- [x] `fetchImpact(planId, featureFlags)` exposto pelo contexto e tipado.
- [x] Erro **propaga** — nunca é convertido em lista vazia (FE5 depende disso para distinguir "ninguém perde" de "não consegui contar").
- [x] Tipo do retorno exportado junto de `UpdatePlanInput`.
- [x] Sem `any`; `pnpm typecheck` limpo.
- [x] Gate: `cd apps/web && pnpm test -- PlansProvider`

**Fora do previsto, e aprovado pelo usuário:** `updatePlan` passou a **lançar** quando o
servidor recusa. Antes era `if (res.ok) startLoad()` — falha silenciosa. Isso já era ruim e a
feature piorava: o backend agora recusa por motivos reais (teto do plano, rollback da transação,
guarda de RLS), e a tela fechava afirmando que a revogação em massa deu certo. `createPlan` tem
o mesmo defeito (devolve `undefined`), **não** corrigido aqui — é o fluxo de criação, outro
assunto. Registrado em *Deferred*.

**Tests:** unit
**Gate:** quick

---

### T10: Confirmação no diálogo de editar plano

**What:** o `AlertDialog` que mostra quem perde acesso antes do `PATCH`.
**Where:** `apps/web/src/features/settings/components/PlansServicesPanel.tsx` (+ spec)
**Depends on:** T9
**Reuses:** `AlertDialog` do `@aira/ui`, já importado no arquivo e já usado ali para excluir plano.
**Requisitos:** FE1–FE6

**Done when:**
- [x] A decisão de confirmar é **local** (compara `tools` com `initialPlan.tools`), sem depender da rede.
- [x] Alguma tool desmarcada → busca o impacto e abre a confirmação (FE1).
- [x] Texto nomeia cada tool revogada com contagem, plural/singular corretos (FE2).
- [x] Só concessões → salva direto, sem confirmação e **sem** chamar `/impact` (FE3).
- [x] Cancelar não envia o `PATCH` e mantém o diálogo de edição com o preenchido (FE4).
- [x] Falha no `/impact` → confirmação **sem** números, dizendo que a contagem não pôde ser obtida; nunca "0 afetados" (FE5).
- [x] Modo criação não chama `/impact` nem confirma (FE6).
- [x] Testes cobrem os seis; o de FE5 rejeita o `fetchImpact`.
- [x] Gate: `pnpm --filter web test` → **336 de 337 arquivos, 4255 passed**. A única falha é `SquadSessionCard.test.tsx` (2 de 25), **pré-existente**: medida idêntica com e sem esta branch, revertendo os 7 arquivos de cópia. `pnpm --filter web typecheck` **limpo**.

**Desvio do `design.md`, deliberado.** O design dizia "`AlertDialog` do `@aira/ui`, já importado
no arquivo". Errado: `useConfirm` (`src/hooks/use-confirm.tsx`) é a abstração que o projeto já
tem para confirmação assíncrona, está montada no `App.tsx` e é usada pelo vizinho da mesma
feature (`MembersList.tsx:305`). Meu fluxo precisa **aguardar** a resposta dentro do
`handleSubmit`, que é exatamente o formato dela. Criar um `AlertDialog` novo seria a segunda cópia.

**Efeito colateral que quase passou:** `useConfirm` **lança** fora do `ConfirmProvider`, e os 27
testes existentes do `CreatePlanModal` renderizam sem provider. Quebraram todos. Resolvido com
mock na fronteira do hook (padrão do `LibraryView.test.tsx`), com holder mutável para controlar
a resposta e inspecionar o texto.

**Mutação dirigida:** fazer o `catch` do `onFetchImpact` devolver `true` (falha de rede pula a
confirmação) quebra o teste de FE5 — a guarda tem quem a defenda.

**Tests:** unit
**Gate:** quick

---

### T13: `planPropagationChanges` — a reafirmação do teto negativo (D-5)

**What:** função pura, ao lado de `diffPlanTools`, que soma ao delta as tools que o plano não cobre.
**Where:** `apps/api-app/src/domain/shared/plan-tools.ts` (+ `__tests__/plan-tools.spec.ts`)
**Depends on:** T1
**Reuses:** `TOOL_KEYS` e a forma de `diffPlanTools` — que fica **intacta**, porque o preview
da D-4 continua sendo o delta.
**Requisitos:** DF4, DF6

**Done when:**
- [x] `planPropagationChanges(antes, depois)` exportada: `{ t : depois[t] = false } ∪ { t : antes[t] ≠ depois[t] }`.
- [x] `diffPlanTools` **não** foi alterada — `GetPlanImpactUseCase` segue no delta.
- [x] Teste: plano sem `ai_squad`, antes = depois → `[{ai_squad,false}]` (o defeito relatado).
- [x] Teste: plano que cobre as três, antes = depois → `[]`.
- [x] Teste: plano sem tool nenhuma → as três `false`; plano `null` (sem teto) → `[]`.
- [x] Teste: revogação nova entra **uma** vez só (os dois termos da união a trazem).
- [x] Teste: é superconjunto de `diffPlanTools` em qualquer par.
- [x] Gate: `pnpm test -- plan-tools` → **49 passed / 3 arquivos**.

**Tests:** unit
**Gate:** quick

---

### T14: `UpdatePlanUseCase` usa a reafirmação; auditoria só quando escreve

**What:** trocar a fonte das mudanças e impedir que o histórico de cada cliente vire log de save.
**Where:** `apps/api-app/src/application/plan/update-plan.usecase.ts`,
`propagate-plan-tools.usecase.ts` (+ os dois `__tests__/`)
**Depends on:** T13
**Reuses:** o `PropagationSummary` que a propagação já devolvia — as contagens reais de linhas.
**Requisitos:** DF4, DF5, DF7, G4

**Done when:**
- [x] `UpdatePlanUseCase` chama `planPropagationChanges` no lugar de `diffPlanTools`.
- [x] `PropagatePlanToolsUseCase` só audita quando `tenants + members + assignments > 0`.
- [x] Teste: `PATCH` sem `featureFlags` num plano incompleto **reafirma** (DF4 na forma nova).
- [x] Teste: plano que cobre as três tools continua caindo em `planRepo.save`, sem propagar.
- [x] Teste: resumo zerado ⇒ nenhum evento **e** nenhuma leitura de `findTenantIdsByPlan`.
- [x] Teste: o corte é no **total**, não em `tenants` — só a atribuição MJV mexida já audita.
- [x] Os 3 testes do bloco "sem mudança de tool" foram reescritos para a D-5: o plano de
      exemplo passou a cobrir as três tools, que é o único caso que ainda não propaga.
- [x] Gate: `pnpm test -- update-plan propagate-plan-tools` → **23 passed**.

**Tests:** unit
**Gate:** quick

---

### T15: A reafirmação contra banco real

**What:** provar, no Postgres, que um save que não muda nada corrige quem divergiu.
**Where:** `apps/api-app/test/integration/admin/plan-propagation.spec.ts`
**Depends on:** T14
**Reuses:** o seed do próprio arquivo — `T2` já nasce com as três tools `true` e o plano alvo
já tem um caso de override individual (`uNaoTool`, `workspaces: false`).
**Requisitos:** DF6, G2, G4

**Done when:**
- [x] Caso central: plano **já** sem `ai_squad`, antes = depois, e o tenant + usuários +
      atribuição MJV saem com `ai_squad: false`.
- [x] A assimetria medida onde importa: `uNaoTool` mantém `workspaces: false` (o plano **cobre**
      `workspaces`; reafirmar os dois lados mataria o override a cada save).
- [x] Segunda reafirmação afeta **zero** linhas — é o que sustenta G4 e DF7.
- [x] Gate: `npx vitest run -c vitest.integration.config.ts test/integration/admin/plan-propagation.spec.ts` → **35 passed**.

**Verificado no conjunto (T13–T15):** suíte unitária do `api-app` **184 arquivos / 1948 testes,
0 falhas**; `tsc` **137 erros = baseline, 0 novos**; `eslint` 0 erros nos arquivos tocados (só
os 2 warnings de `import type` que o diretório `plan/` inteiro já tem — converter quebraria o
metadata de DI do Nest).

**Tests:** unit + integration
**Gate:** full

---

### T11: E2E com N>1 tenants no mesmo plano

**What:** a prova de G1 e G3 que dev não consegue dar (dev tem 1 tenant com plano).
**Where:** `apps/api-app/test/e2e/plan-propagation.e2e.spec.ts`
**Depends on:** T8, T10
**Reuses:** `globalSetup` de banco do `vitest.e2e.config.ts`.
**Requisitos:** G1, G2, G3

**Done when:**
- [ ] Cenário com **≥2** tenants no mesmo plano, cada um com ≥2 usuários e ≥1 atribuição MJV.
- [ ] Um terceiro tenant em **outro** plano e um **sem** plano: nenhum dos dois é tocado.
- [ ] Revogar uma tool no `PATCH` reflete nas três colunas dos dois tenants (G1).
- [ ] Uma tool não alterada permanece como estava, inclusive um override individual `false` num membro de tool que o plano cobre (G2).
- [ ] Falha forçada no meio deixa **tudo** como antes, inclusive `plans.feature_flags` (G3).
- [ ] **D-5** — um dos dois tenants começa divergente numa tool que o plano **não** cobre; um
      `PATCH` que não mexe em tool nenhuma o alinha, e o outro tenant (conforme) não é tocado.
- [ ] Gate: `cd apps/api-app && pnpm test:e2e`

**Tests:** e2e
**Gate:** full

---

### T12: Atualizar `feature-flags-tools.md`

**What:** a documentação deixa de registrar o buraco que esta entrega fecha.
**Where:** `feature-flags-tools.md` (raiz), regra 5
**Depends on:** T11
**Reuses:** —
**Requisitos:** G7

**Done when:**
- [x] O ⚠️ *"Trocar o plano de um cliente ainda não sanea as flags gravadas"* é reescrito: editar as flags **do plano** propaga; **trocar o plano de um cliente** ainda não (continua verdadeiro — é o *Deferred*).
- [x] A regra 5 descreve o terceiro papel do plano: template, teto e **gatilho de propagação**.
- [x] A direção do diff (D-1) está escrita, com a consequência de a concessão sobrepor override individual.
- [x] Referência a esta spec e à irmã (`sanitizacao-flags-pelo-plano`).
- [x] A regra 6 ganha a nota de que segue só na UI e que o `PATCH` a obedece cegamente (R-4).
- [x] **D-5** — a assimetria (reafirma o que o plano não cobre, delta no que ele cobre) está na regra 5, com o porquê de a contagem da confirmação seguir no delta.

**Feita fora de ordem, e de propósito.** O `Depends on` dizia T11, mas a D-5 reescreveu a regra
5 inteira: deixar o documento descrevendo a direção antiga até a e2e sair manteria no ar, por
tempo indeterminado, a única descrição do comportamento que o time lê.

**Tests:** none
**Gate:** none

---

## Check 1 — Granularidade

| T | Entregável único? | Arquivos | OK |
|---|---|---|---|
| T0 | medição, zero código | 0 | ✅ |
| T1 | uma função pura | 1 + spec | ✅ |
| T2 | uma interface | 1 | ✅ |
| T3 | um método de repositório | 1 + spec | ✅ |
| T4 | dois métodos de leitura do mesmo repositório | 1 + spec | ✅ |
| T5 | um use case | 1 + spec | ✅ |
| T6 | um use case | 1 + spec | ✅ |
| T7 | alteração de um use case | 1 + spec | ✅ |
| T8 | uma rota + wiring | 3 + spec | ✅ |
| T9 | um método de client | 1 | ✅ |
| T10 | uma confirmação de UI | 1 + spec | ✅ |
| T11 | um arquivo e2e | 1 | ✅ |
| T12 | um documento | 1 | ✅ |

T4 carrega dois métodos porque partilham o mesmo arquivo, a mesma conexão e o mesmo spec de integração — separá-los criaria duas tarefas que se tocam na mesma linha.

## Check 2 — Diagrama × `Depends on`

| T | `Depends on` | No diagrama | OK |
|---|---|---|---|
| T0 | None | Fase 0, raiz | ✅ |
| T1 | T0 | T0 → T1 | ✅ |
| T2 | T0 | T0 → T2 | ✅ |
| T3 | T2 | T2 → T3 | ✅ |
| T4 | T3 | T3 → T4 | ✅ |
| T5 | T1, T4 | T1,T4 → T5 | ✅ |
| T6 | T1, T4 | T1,T4 → T6 | ✅ |
| T7 | T1, T5 | T1,T5 → T7 | ✅ |
| T8 | T5, T6, T7 | → T8 | ✅ |
| T9 | T8 | T8 → T9 | ✅ |
| T10 | T9 | T9 → T10 | ✅ |
| T11 | T8, T10 | T8,T10 → T11 | ✅ |
| T12 | T11 | T11 → T12 | ✅ |

## Check 3 — Co-locação de testes (`.specs/codebase/TESTING.md`)

| T | Camada | Tipo exigido | `Tests` | OK |
|---|---|---|---|---|
| T0 | nenhuma | none | none | ✅ |
| T1 | domain | unit | unit | ✅ |
| T2 | domain (interface) | none | none | ✅ |
| T3 | infrastructure (jsonb, transação) | integration | integration | ✅ |
| T4 | infrastructure (leitura SQL) | integration | integration | ✅ |
| T5 | application | unit | unit | ✅ |
| T6 | application | unit | unit | ✅ |
| T7 | application | unit | unit | ✅ |
| T8 | presentation | unit | unit | ✅ |
| T9 | web (provider) | unit | unit | ✅ |
| T10 | web (componente) | unit | unit | ✅ |
| T11 | e2e | e2e | e2e | ✅ |
| T12 | doc | none | none | ✅ |

⚠️ **Paralelismo:** o `[P]` de T2 é seguro (sem teste). T5 e T6 rodam em paralelo entre si, mas
os gates do `api-app` e do `web` **não** são paralelo-seguros sob carga: `chat.controller.spec.ts`
e `workspaces.controller.spec.ts` estouram `Hook timed out in 30000ms` com processos
concorrentes. Rodar os gates **em série**, mesmo com as tarefas paralelas.

## Baselines a medir antes de começar

Repo nunca-verde: comparar por **conjunto de IDs**, não por total.

```bash
cd apps/api-app && pnpm test               # esperado ~176 arquivos / 1742 testes (17/09)
cd apps/web     && pnpm test               # ~256 arquivos / 2886 testes (12/08), oscila sob carga
pnpm typecheck                             # anotar a contagem de erros de baseline
```
