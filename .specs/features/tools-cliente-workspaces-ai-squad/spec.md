# Tools do cliente: Espaços e AI Squads viram revogáveis — Specification

**Escopo:** Large (full stack — `apps/web` + `apps/api-app`, ~20 arquivos de produção)
**Apps:** `apps/web`, `apps/api-app`
**Origem:** port de `aira-squad-mock/apps/web` (branch `ai-squad-admin`, commit `c9c5559`, 16/09)
**Decisões do usuário:** `context.md` (D-1 a D-4)
**Data:** 2026-09-17

---

## Problem Statement

A lista de tools do produto vive em `apps/web/src/features/tenants/tools-meta.tsx` — fonte
única consumida pelo `TenantToolsPanel` (drill-in MJV→cliente), pelo `PlansServicesPanel`
e, depois deste port, pelo `FeatureToggleMatrix` (matriz de permissões do membro). Hoje ela
declara quatro tools, duas delas fantasmas:

| Tool | Hoje na Plataform | No mock (16/09) |
|---|---|---|
| `personas_sinteticas` | revogável | revogável |
| `pesquisa_quali` | revogável | revogável |
| `aira_insights` | `comingSoon` — toggle travado off, sem persistência | **removida** |
| `radar_trends` | `comingSoon` — toggle travado off, sem persistência | **removida** |
| `workspaces` | — | **revogável** |
| `ai_squad` | — | **revogável** |

Espaços e AI Squads são as duas funcionalidades que o cliente de fato usa e que o admin
não consegue revogar. `aira_insights` e `radar_trends` nunca saíram do "em breve".

Sob isso há um defeito mais sério, que o comentário do mock nomeia: **a flag individual e
a chave da tool nunca foram a mesma string.**

| Quem escreve | O que grava hoje |
|---|---|
| `FeatureToggleMatrix` (toggle do membro) | o **label**: `'Personas'`, `'Pesquisa Quali'` |
| `UpdateTenantToolsUseCase` (cascata do cliente) | o **label**: `'Personas'`, `'Pesquisa Quali'` |
| `useCanUseFeature` (quem lê e barra) | a **FeatureKey**: `generate_personas`, `run_quali` |

Quem lê procura `generate_personas`; quem grava gravou `'Personas'`. A leitura não acha,
cai no default-on (`AuthProvider.tsx:433`) e libera. **Revogar Personas ou Quali, no
membro ou no cliente, nunca bloqueou nada na navegação.** O toggle mostra o estado certo
(ele relê o mesmo array que escreveu) — o gate é que nunca viu.

Há ainda dois defeitos menores no caminho:

- **`FeatureToggleMatrix.toggle()` reescreve o array inteiro** a partir da sua própria
  lista (`FeatureToggleMatrix.tsx:76-85`). O array guarda também flags que não são tool —
  `demo_febraban` — e cada clique na matriz **apagava** essas outras entradas.
- **`?? DEFAULT_TOOLS_ENABLED` é tudo-ou-nada**: `tools_enabled` gravado antes de uma tool
  existir não é `null`, é um objeto sem a chave nova. O fallback de objeto inteiro não
  dispara e a tool nova lê `undefined` — nem ligada nem desligada.

## Goals

- [ ] **G1** — Espaços e AI Squads são tools revogáveis de ponta a ponta: o admin desliga
      no cliente (ou no membro) e a navegação do usuário reflete isso.
- [ ] **G2** — `aira_insights` e `radar_trends` saem da lista de tools. O *breakdown de
      consumo* com esses nomes (`ai_tokens_breakdown`) **permanece intocado** — é outro eixo.
- [ ] **G3** — Uma string só por tool: a chave da tool **é** o nome da feature flag
      individual, gravada igual pelo toggle do membro e pela cascata do cliente, e lida
      com esse mesmo nome pelo `useCanUseFeature`.
- [ ] **G4** — Revogação já gravada com o vocabulário antigo continua valendo depois do
      deploy: `{ name: 'Personas', enable: false }` segue bloqueando (D-2).
- [ ] **G5** — Clicar num toggle da matriz não apaga nenhuma outra flag do membro.
- [ ] **G6** — Tool ausente do JSON gravado vale **ligada**, chave a chave, no front e no back.
- [ ] **G7** — `mjv-*` sem cliente selecionado não é barrado pelas tools do cliente (D-4).
- [ ] **G8** — Zero regressão: salvar tools do cliente, cascata para members e assignments,
      auditoria, planos e o drill-in seguem como hoje.

## Requisitos

### Web — `apps/web`

| ID | Requisito | Verificação |
|---|---|---|
| W1 | `TenantToolsEnabled` = `personas_sinteticas`, `pesquisa_quali`, `workspaces`, `ai_squad` | `tsc -b` |
| W2 | `TOOL_META` sem `comingSoon`; 4 entradas, labels de `GLOSSARY.ESPACOS` / `GLOSSARY.AI_SQUADS`, ícones `Box` e `Astroid` (os mesmos da sidebar) | `TenantToolsPanel.test.tsx` |
| W3 | `resolveToolsEnabled(stored)` devolve as 4 chaves: ausente ⇒ `true`, chave que não é tool ⇒ descartada | teste unitário novo de `tools-meta` |
| W4 | `FeatureToggleMatrix` renderiza a partir de `TOOL_META` — 4 cards, sem cards disabled de "em breve" | `FeatureToggleMatrix.test.tsx` |
| W5 | O toggle grava a flag com a **chave** da tool (`personas_sinteticas`), não com o label | `FeatureToggleMatrix.test.tsx` |
| W6 | `toggle()` preserva as demais entradas do array — inclusive `demo_febraban` | `FeatureToggleMatrix.test.tsx` (caso explícito) |
| W7 | `FeatureToggleMatrix.isEnabled` honra o nome legado: `{ name: 'Personas', enable: false }` exibe Personas **desligada** (D-2) | `FeatureToggleMatrix.test.tsx` |
| W8 | `TenantToolsPanel` e `PlansServicesPanel` sem ramo `comingSoon`; toggles livres nas 4 tools | `TenantToolsPanel.test.tsx`, `PlansServicesPanel.test.tsx` |
| W9 | `TenantAssignmentsPanel` usa `resolveToolsEnabled` | `MembersList.acoes.test.tsx` |
| W10 | `FeatureKey` = `workspaces`, `personas_sinteticas`, `pesquisa_quali`, `ai_squad`, `create_workspace`, `demo_febraban` | `tsc -b` |
| W11 | `useCanUseFeature`: para as tools do cliente, `mjv-*` com `currentTenantId === null` devolve `true` mesmo com `false` explícito | `useCanUseFeature.test.tsx` |
| W12 | `useCanUseFeature`: chave que **não** é tool (`create_workspace`) segue barrando `mjv-*` sem cliente | `useCanUseFeature.test.tsx` |
| W13 | `useCanUseFeature` lê o alias legado: `featureFlags['Personas'] === false` barra `personas_sinteticas` (D-2) | `useCanUseFeature.test.tsx` |
| W14 | `AppSidebarMVP` e `AppSidebarDemoFebraban`: chaves novas + Espaços e AI Squads **desabilitados com tooltip** quando revogados, nunca escondidos (D-3) | `AppSidebarMVP.test.tsx`, `AppSidebarDemoFebraban.test.tsx` |
| W15 | `DEFAULT_PLANS` (P/M/G) com `workspaces: true, ai_squad: true` nos três; `normalizeTools` migra as chaves | `plans-services-storage.test.ts` |
| W16 | `CustomerOverview.plan.featureFlags` = `personasSinteticas`, `pesquisaQuali`, `workspaces`, `aiSquad` | `tsc -b` |
| W17 | Todo consumidor de `useCanUseFeature` está dentro do `TenantProvider` — app e testes (D-4) | suíte `pnpm test` verde + inspeção de `App.tsx` |

### Backend — `apps/api-app`

| ID | Requisito | Verificação |
|---|---|---|
| B1 | `domain/shared/tenant-tools.types.ts` = as 4 chaves novas | `tsc` |
| B2 | `UpdateTenantToolsSchema` (zod) aceita e exige as 4 chaves novas | `update-tenant-tools.usecase.spec.ts` + teste de DTO |
| B3 | `TOOL_TO_FEATURE` vira identidade — a flag individual recebe a **chave** da tool, para as 4 | `update-tenant-tools.usecase.spec.ts` |
| B4 | A cascata cobre `workspaces` e `ai_squad` (hoje só duas tools cascateiam) | `update-tenant-tools.usecase.spec.ts` |
| B5 | `computeChangedFeatures`: tool ausente em `prev` vale `true` **chave a chave** (não só `prev === null`) | `update-tenant-tools.usecase.spec.ts` |
| B6 | Ao gravar a chave nova, a entrada legada correspondente é **removida** do array do membro/assignment — não sobram duas verdades (D-2) | `update-tenant-tools.usecase.spec.ts` |
| B7 | `toEffectiveFeatureFlags` resolve o alias legado: `'Personas'` alimenta `personas_sinteticas`; a chave nova, se presente, **vence** | `feature-flags.spec.ts` |
| B8 | `get-customer-overview` → `plan.featureFlags` = `personasSinteticas`, `pesquisaQuali`, `workspaces`, `aiSquad` | `get-customer-overview.usecase.spec.ts` |
| B9 | `aiTokensBreakdown` (`aira_insights`, `radar_trends`) **não muda** | specs de tenant-usage seguem verdes sem edição |

### Operação

| ID | Requisito | Verificação |
|---|---|---|
| O1 | Runbook de backfill em `.specs/features/tools-cliente-workspaces-ai-squad/RUNBOOK.md` cobrindo as **quatro** gravações do vocabulário antigo — `users.feature_flags`, `mjv_customer_assignments.feature_flags`, `tenants.tools_enabled` (JSON) e `plans.feature_flags` (`String[]`) — com contagem antes/depois e `dry-run` primeiro | revisão do documento; **não executado** nesta entrega |
| O2 | O runbook diz explicitamente que o alias de leitura (B7/W7/W13) só sai **depois** de rodar nos três ambientes | revisão do documento |

## Out of Scope

- **Executar o backfill** em dev/homolog/prod (D-2 — é runbook, e a execução é decisão à parte).
- **Reescrever `plans.feature_flags` em código.** O array (`String[]`) é montado pelo
  `PlansServicesPanel` a partir das chaves de `tools`, então planos novos já nascem com o
  vocabulário novo; os antigos ficam para o backfill (O1).
- **Portar o `AppSidebar.tsx` do mock** ou renomear `AppSidebarMVP.tsx` (D-3).
- O **breakdown de consumo** `ai_tokens_breakdown` e a tabela `tenant_usage`, que seguem
  com `aira_insights` / `radar_trends` (G2).
- `DEFAULT_ON` / `defaultOffFeatureFlags` do backend (`domain/shared/feature-flags.ts`):
  todo `@mjv.com.br` continua nascendo com `workspaces: false` na baseline. Quem cobre
  isso é o escape do front (W11). Mexer na baseline é outra discussão.
- Qualquer tela nova (`HomeView` do mock gateia AI Squad; a Plataform não tem esse gate e
  não ganha um aqui).

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| R-1 | `useCanUseFeature` passa a chamar `useTenant()`, que **lança** fora do provider (`TenantProvider.tsx:88`). Em `App.tsx` o `AuthProvider` (l. 58) está por fora do `TenantProvider` (l. 61) | W17: auditar app e testes antes de tocar no hook; a suíte inteira é o gate |
| R-2 | Deploy do web sem o backend ⇒ 400 no salvar tools (zod) | D-1: full stack, e o web **não** vai para homolog antes do api-app |
| R-3 | Deploy sem o alias de leitura devolve acesso a quem teve Personas revogada | W7/W13/B7 são requisito, não melhoria |
| R-4 | Duas verdades no array (`'Personas'` e `personas_sinteticas` divergindo) | B6: a escrita da chave nova remove a legada |
| R-5 | `tsc -b` do web é o que o pipeline roda — erro "de baseline" derruba o build | rodar `pnpm -C apps/web exec tsc -b` e comparar com o baseline do worktree limpo |
