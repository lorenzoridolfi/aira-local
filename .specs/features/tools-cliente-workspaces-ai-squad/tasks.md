# Tools do cliente: Espaços e AI Squads — Tasks

**Spec:** `spec.md` · **Design:** `design.md` · **Decisões:** `context.md`
**Data:** 2026-09-17

Referência do mock: `/Users/user/Projetos/Aira/aira-squad-mock/apps/web` (branch
`ai-squad-admin`, commit `c9c5559`). O `apps/api-app` do mock é só `dist/` e está
**velho** — não serve de referência para nada do backend (D-1).

---

## Gate por tarefa

| App | Comando |
|---|---|
| `apps/web` | `cd apps/web && pnpm test` **e** `cd apps/web && pnpm exec tsc -b` |
| `apps/api-app` | `cd apps/api-app && pnpm test` |

O `tsc -b` do web é o que o pipeline roda (não `--noEmit`): comparar a contagem de erros
com o baseline de um worktree limpo antes de chamar de regressão.

---

## T0 — Baseline e auditoria de provider (BLOQUEIA T7)

**O quê:** registrar o baseline verde e mapear todo consumidor de `useCanUseFeature`
quanto ao `TenantProvider`.
**Onde:** leitura apenas; anotar em `SUMMARY.md`.
**Depende de:** —
**Feito quando:**
- [ ] `cd apps/web && pnpm test` e `pnpm exec tsc -b` rodados no worktree limpo; contagens anotadas
- [ ] `cd apps/api-app && pnpm test` rodado; contagem anotada
- [ ] Lista dos consumidores de `useCanUseFeature` (diretos e via `useIsDemoFebraban`) com, para cada um, o provider que o envolve
- [ ] Verificado se a árvore de `PrintableDeliverable` (`features/aira-squad/components/readout-print.tsx`, `createRoot` próprio) alcança algum deles
- [ ] Lista dos **testes** que montam esses componentes sem `TenantProvider` no wrapper

**Atenção:** um `vi.mock('@/providers/AuthProvider')` no teste esconde o defeito. A
auditoria olha o **wrapper de render**, não o resultado verde.

---

## T1 — `tools-meta.tsx`: lista nova + `resolveToolsEnabled` [P]

**O quê:** trocar a lista das 4 tools, remover `comingSoon` do `ToolMeta` e adicionar
`resolveToolsEnabled`.
**Onde:** `apps/web/src/features/tenants/tools-meta.tsx`, `apps/web/src/features/tenants/types.ts`
**Reusa:** `GLOSSARY.ESPACOS` / `GLOSSARY.AI_SQUADS` (`lib/ui/glossary.ts`), `Astroid`
(`components/icons/astroid.tsx`) — ambos já existem na Plataform.
**Referência:** o arquivo do mock pode ser copiado quase literal.
**Feito quando:**
- [ ] `TenantToolsEnabled` = `personas_sinteticas`, `pesquisa_quali`, `workspaces`, `ai_squad` (W1)
- [ ] `TOOL_META` com 4 entradas e sem `comingSoon`; comentário do topo cita o par no api-app (W2)
- [ ] `resolveToolsEnabled` implementado conforme §3 do design (W3)
- [ ] Teste unitário novo de `resolveToolsEnabled`: chave ausente ⇒ `true`; `aira_insights` gravado ⇒ descartado; `false` gravado ⇒ preservado
**Testes:** `apps/web/src/features/tenants/tools-meta.test.ts` (novo)
**Gate:** web

---

## T2 — `TenantToolsPanel` e `PlansServicesPanel` sem `comingSoon`

**O quê:** remover o ramo `comingSoon` dos dois painéis; `TenantToolsPanel` passa a usar
`resolveToolsEnabled`.
**Onde:** `apps/web/src/features/tenants/components/TenantToolsPanel.tsx`,
`apps/web/src/features/settings/components/PlansServicesPanel.tsx`
**Depende de:** T1
**Feito quando:**
- [ ] Nenhuma referência a `comingSoon` sobra nos dois arquivos (W8)
- [ ] `TenantToolsPanel` usa `resolveToolsEnabled(tenant.tools_enabled)`
- [ ] `TenantToolsPanel.test.tsx` atualizado: 4 toggles livres, Espaços e AI Squads presentes
- [ ] `PlansServicesPanel.test.tsx` atualizado — **existe só na Plataform**, o mock não tem; escrever à mão
**Testes:** `TenantToolsPanel.test.tsx`, `PlansServicesPanel.test.tsx`
**Gate:** web

---

## T3 — `plans-services-storage`: planos e `normalizeTools`

**O quê:** trocar as chaves nos `DEFAULT_PLANS` e em `normalizeTools`.
**Onde:** `apps/web/src/features/settings/lib/plans-services-storage.ts`
**Depende de:** T1
**Feito quando:**
- [ ] P, M e G com `workspaces: true, ai_squad: true` (W15)
- [ ] `normalizeTools` lê `workspaces` / `ai_squad` no lugar de `aira_insights` / `radar_trends`
- [ ] `plans-services-storage.test.ts` atualizado — **existe só na Plataform**; incluir caso de plano gravado em `localStorage` com as chaves antigas
**Testes:** `plans-services-storage.test.ts`
**Gate:** web

---

## T4 — `FeatureToggleMatrix`: lista do `TOOL_META`, chave da tool, toggle não-destrutivo

**O quê:** eliminar `FEATURES` / `DISABLED_FEATURES` locais e o campo `toolKey`; renderizar
a partir de `TOOL_META`; gravar a flag com a **chave**; preservar as demais flags; ler o
nome legado.
**Onde:** `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx`
**Depende de:** T1
**Referência:** o arquivo do mock, **mais** o alias de leitura (§2 do design), que o mock
não tem.
**Feito quando:**
- [ ] Renderiza `TOOL_META`; nenhum card "em breve" sobra (W4)
- [ ] `toggle(key)` grava `{ name: <chave da tool> }` (W5)
- [ ] `toggle` altera **só** a entrada tocada e mantém as demais, inclusive `demo_febraban` (W6)
- [ ] `isEnabled` cai no `LEGACY_FLAG_ALIAS` quando a chave nova não está no array; a chave nova **vence** o alias (W7)
- [ ] `FeatureToggleMatrix.test.tsx` cobre: as 4 tools; grava pela chave; `demo_febraban` sobrevive a um clique; `{name:'Personas',enable:false}` exibe desligado; chave nova `true` + legado `false` ⇒ ligado
**Testes:** `FeatureToggleMatrix.test.tsx`
**Gate:** web

---

## T5 — `TenantAssignmentsPanel` usa `resolveToolsEnabled` [P]

**O quê:** trocar `?? DEFAULT_TOOLS_ENABLED` por `resolveToolsEnabled` e remover o ramo
`comingSoon`.
**Onde:** `apps/web/src/features/settings/components/member-accordion/TenantAssignmentsPanel.tsx`
**Depende de:** T1
**Feito quando:**
- [ ] `effectiveTools = resolveToolsEnabled(toolsEnabled)` (W9)
- [ ] `globallyOn = effectiveTools[key]` — sem `comingSoon`
- [ ] `MembersList.acoes.test.tsx` segue verde (ou ajustado se citava as tools antigas)
**Testes:** `MembersList.acoes.test.tsx`, `MembersList.test.tsx`
**Gate:** web

---

## T6 — `customer-overview.ts`: `plan.featureFlags` [P]

**O quê:** trocar `airaInsights` / `radarTrends` por `workspaces` / `aiSquad` **apenas** em
`plan.featureFlags`.
**Onde:** `apps/web/src/features/admin/types/customer-overview.ts`
**Depende de:** —
**Feito quando:**
- [ ] `plan.featureFlags` com as 4 chaves novas (W16)
- [ ] `kpis.aiTokensBreakdown` **intocado**, com `airaInsights` / `radarTrends` (G2)
**Gate:** web (`tsc -b`)

---

## T7 — `AuthProvider`: `FeatureKey`, `CLIENT_TOOLS` e o escape do MJV

**O quê:** renomear as `FeatureKey`, adicionar `ai_squad`, atualizar `DEFAULT_ON`, criar
`CLIENT_TOOLS` e o escape para `mjv-*` sem cliente; ler o alias legado.
**Onde:** `apps/web/src/providers/AuthProvider.tsx`
**Depende de:** T0 (a auditoria), T1
**Feito quando:**
- [ ] `FeatureKey` conforme W10
- [ ] `useTenant()` chamado **antes** do `if (!user) return false` — ordem de hooks
- [ ] Escape aplicado só a `CLIENT_TOOLS` + `appRole.startsWith('mjv-')` + `currentTenantId === null` (W11)
- [ ] `create_workspace` segue barrando `mjv-*` sem cliente (W12)
- [ ] Leitura do alias legado (W13)
- [ ] `useCanUseFeature.test.tsx` atualizado — a versão do mock já traz os casos novos; acrescentar o do alias legado
- [ ] Todos os wrappers de teste listados em T0 corrigidos para incluir `TenantProvider`
**Testes:** `useCanUseFeature.test.tsx`, `AuthProvider.feature-flags.test.tsx`, e os wrappers de T0
**Gate:** web — **a suíte inteira**, não só os arquivos tocados (R-1)

---

## T8 — Sidebars: chaves novas + gate de Espaços e AI Squads

**O quê:** trocar as chaves e acrescentar `canUseWorkspaces` / `canUseAiSquad`, com
`disabled` + tooltip explicando, seguindo o padrão já usado em Personas e Quali.
**Onde:** `apps/web/src/components/shared/AppSidebarMVP.tsx`,
`apps/web/src/components/shared/AppSidebarDemoFebraban.tsx`
**Depende de:** T7
**Feito quando:**
- [ ] `personas_sinteticas` / `pesquisa_quali` no lugar de `generate_personas` / `run_quali` nos dois arquivos
- [ ] Espaços gateado **nos dois ramos** — colapsado (~l. 200) e expandido (W14)
- [ ] "Squads de trabalho" (~l. 469) gateado por `canUseAiSquad`
- [ ] `AppSidebarDemoFebraban` ganha `canUseAiSquad`
- [ ] Revogada, a entrada fica **desabilitada com o motivo no tooltip** — nunca escondida (D-3)
- [ ] `AppSidebarMVP.test.tsx` e `AppSidebarDemoFebraban.test.tsx` cobrem os dois estados de Espaços e AI Squads
**Testes:** `AppSidebarMVP.test.tsx`, `AppSidebarDemoFebraban.test.tsx`
**Gate:** web

---

## T9 — Backend: contrato das tools [P]

**O quê:** as 4 chaves novas no domínio e no zod.
**Onde:** `apps/api-app/src/domain/shared/tenant-tools.types.ts`,
`apps/api-app/src/presentation/admin/customers/dto/update-tenant-tools.dto.ts`
**Depende de:** —
**Feito quando:**
- [ ] `TenantToolsEnabled` do domínio com as 4 chaves novas (B1)
- [ ] `UpdateTenantToolsSchema` idem (B2)
- [ ] `prisma-customer.repository.spec.ts` e `customer-account.entity.spec.ts` atualizados nas fixtures
**Testes:** os specs acima
**Gate:** api-app

---

## T10 — Backend: cascata pela chave da tool

**O quê:** `TOOL_TO_FEATURE` vira identidade nas 4 tools; a escrita da chave nova remove a
legada; `prev` ausente vale `true` chave a chave.
**Onde:** `apps/api-app/src/application/customer/update-tenant-tools.usecase.ts`
**Depende de:** T9
**Feito quando:**
- [ ] A flag gravada é a **chave** da tool, não o label (B3)
- [ ] `workspaces` e `ai_squad` cascateiam (B4)
- [ ] `computeChangedFeatures` usa `prev?.[tool] ?? true` (B5)
- [ ] Ao gravar `personas_sinteticas`, a entrada `'Personas'` é **removida** do array do membro e do assignment (B6) — exige um método na entidade ou limpeza explícita
- [ ] `update-tenant-tools.usecase.spec.ts` cobre: as 4 tools cascateiam; grava pela chave; remove a legada; `prev` sem a chave nova não acusa mudança falsa
**Testes:** `application/customer/__tests__/update-tenant-tools.usecase.spec.ts`
**Gate:** api-app

---

## T11 — Backend: alias legado em `toEffectiveFeatureFlags` [P]

**O quê:** ao montar o mapa plano, o nome legado alimenta a chave nova; a chave nova vence.
**Onde:** `apps/api-app/src/domain/shared/feature-flags.ts`
**Depende de:** —
**Feito quando:**
- [ ] `{ name: 'Personas', enable: false }` produz `personas_sinteticas: false` (B7)
- [ ] Array com **as duas** (`'Personas': false` e `personas_sinteticas: true`) ⇒ `true`
- [ ] `DEFAULT_ON` / `defaultOffFeatureFlags` **não mudam** (fora de escopo, spec §Out of Scope)
- [ ] Spec novo ou ampliado para `feature-flags.ts`
**Testes:** `domain/shared/__tests__/feature-flags.spec.ts`
**Gate:** api-app

---

## T12 — Backend: `get-customer-overview` [P]

**O quê:** `plan.featureFlags` com as chaves novas; `aiTokensBreakdown` intocado.
**Onde:** `apps/api-app/src/application/customer/get-customer-overview.usecase.ts`
**Depende de:** T9
**Feito quando:**
- [ ] `plan.featureFlags` = `personasSinteticas`, `pesquisaQuali`, `workspaces`, `aiSquad` (B8)
- [ ] `aiTokensBreakdown` segue lendo `breakdown.aira_insights` / `breakdown.radar_trends` (B9)
- [ ] `get-customer-overview.usecase.spec.ts` atualizado
- [ ] O DTO de saída (`presentation/admin/customers/dto/customer-overview.dto.ts`) acompanha
**Testes:** `application/customer/__tests__/get-customer-overview.usecase.spec.ts`
**Gate:** api-app

---

## T13 — Runbook de backfill (documento, não execução)

**O quê:** escrever o runbook que migra os dados gravados.
**Onde:** `.specs/features/tools-cliente-workspaces-ai-squad/RUNBOOK.md`
**Depende de:** T10, T11
**Feito quando:**
- [ ] SQL de **contagem** (quantas linhas têm o vocabulário antigo) nas **quatro** gravações, com os nomes reais do `schema.prisma`:
      `users.feature_flags` (JSON, é onde mora o membro do cliente), `mjv_customer_assignments.feature_flags` (JSON),
      `tenants.tools_enabled` (JSON) e `plans.feature_flags` (**`String[]`**, com `aira_insights` / `radar_trends` nas linhas antigas)
- [ ] SQL de reescrita, com `dry-run` (SELECT do resultado) antes do UPDATE
- [ ] Ordem: dev → homolog → prod, com contagem antes/depois em cada um (O1)
- [ ] Diz explicitamente que o alias de leitura (T4/T7/T11) só sai **depois** dos três ambientes (O2)
- [ ] **Não executar** nada nesta entrega

---

## T14 — Verificação de ponta a ponta

**O quê:** provar o comportamento no app rodando, não só na suíte.
**Depende de:** T1-T13
**Feito quando:**
- [ ] `cd apps/web && pnpm test` e `pnpm exec tsc -b` — comparados com o baseline de T0
- [ ] `cd apps/api-app && pnpm test` — comparado com o baseline de T0
- [ ] Salvar tools do cliente no drill-in não dá 400 e persiste as 4 chaves
- [ ] Revogar AI Squads no cliente ⇒ a entrada "Squads de trabalho" fica desabilitada com tooltip para um usuário daquele cliente
- [ ] Revogar Personas num membro ⇒ a entrada Personas fica desabilitada para ele — **o caso que nunca funcionou**
- [ ] `mjv-admin` sem cliente selecionado vê Espaços **habilitado**
- [ ] Um membro com `demo_febraban` gravado clica num toggle da matriz e a flag sobrevive

---

## Paralelismo

```
T0 ─┐
T1 ─┼─► T2, T3, T4, T5   (T1 primeiro; depois os quatro em paralelo)
    └─► T7 ─► T8          (T7 exige T0)
T6  ─ independente
T9 ─┬─► T10
    └─► T12
T11 ─ independente
                 └─► T13 ─► T14
```

`[P]` marca o que pode ir em paralelo dentro do seu nível: T1/T6/T9/T11 abrem; T2/T3/T4/T5
depois de T1; T10/T12 depois de T9.
