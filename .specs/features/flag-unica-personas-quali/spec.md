# Flag única para Personas e Pesquisa Quali — Specification

**Escopo:** Large (full stack — ~12 arquivos de produção no web, 5 no api-app)
**Apps:** `apps/web`, `apps/api-app`
**Decisões do usuário:** `context.md` (D-1 a D-3)
**Design:** dispensado — mesmas formas das duas entregas anteriores; a única
novidade semântica (o OR do alias) está descrita aqui na §Mecânica
**Data:** 2026-09-18

---

## Problem Statement

`personas_sinteticas` e `pesquisa_quali` são duas tools separadas que, na prática,
governam **um grupo só** no menu — "Personas Sintéticas" — e um fluxo contínuo
(gerar personas → rodar pesquisa com elas). Separá-las permite estados que não
fazem sentido de produto e dobra o trabalho do admin.

O que existe hoje, em **dois eixos independentes** de gate:

| Eixo | Hook | Onde gateia |
|---|---|---|
| Membro | `useCanUseFeature` | sidebar (as duas entradas), rotas (dois `RequireFeature`) |
| Cliente | `useTenantToolEnabled` | botões dentro de `HomePersonasView` e `HomeQualiView` |

A fusão precisa cobrir **os dois** — o segundo não estava no mapa das entregas
anteriores e só apareceu agora.

E os dados: **o backfill da entrega anterior nunca rodou**, então o banco ainda
tem `'Personas'` e `'Pesquisa Quali'` (os rótulos) em `users.feature_flags` e
`mjv_customer_assignments.feature_flags`, e `pesquisa_quali` em
`tenants.tools_enabled` e `plans.feature_flags`. São **três** vocabulários a
converter numa chave só (D-3).

## Goals

- [ ] **G1** — Uma tool só, `personas_sinteticas`, rotulada "Personas Sintéticas";
      `pesquisa_quali` deixa de existir como tool.
- [ ] **G2** — Revogada, o **grupo inteiro** "Personas Sintéticas" some do sidebar
      (as duas sidebars), e `/personas*` **e** `/quali*` ficam inalcançáveis.
- [ ] **G3** — Ninguém perde acesso no deploy: quem tem qualquer uma das duas
      hoje continua entrando (D-2).
- [ ] **G4** — O gate de **cliente** (`useTenantToolEnabled`) acompanha: os botões
      do `HomeQualiView` passam a ler a chave unificada.
- [ ] **G5** — Um runbook só, mirando o vocabulário final (D-3).
- [ ] **G6** — Zero regressão com a flag ligada: sidebar, rotas, telas e o painel
      do admin seguem como hoje.

## Mecânica do OR

O alias de leitura deixa de ser 1-para-1 e passa a **agregar**: vários nomes
antigos alimentam uma chave, e o resultado é o OR entre os que existirem.

```
'Personas'        ─┐
'Pesquisa Quali'  ─┼─► personas_sinteticas  (OR dos presentes)
'pesquisa_quali'  ─┘
```

**Precedência:** um valor explícito da própria chave `personas_sinteticas` entra
no OR como mais um termo — não vence sozinho. Isto é uma **mudança** em relação
à regra da entrega anterior ("a chave nova vence o legado"), e é deliberada: com
OR, "vencer" não faz sentido — `personas_sinteticas: false` + `pesquisa_quali: true`
tem de resultar `true`, senão quem só tinha Quali perderia o acesso (G3).

Vale nos dois lados (`toEffectiveFeatureFlags` no api-app, `isEnabled` /
`useCanUseFeature` no web) e também em `resolveToolsEnabled`, que lê o
`tools_enabled` do cliente.

## Requisitos

### Web — `apps/web`

| ID | Requisito | Verificação |
|---|---|---|
| W1 | `TenantToolsEnabled` = `personas_sinteticas`, `workspaces`, `ai_squad` | `tsc -b` |
| W2 | `TOOL_META` com 3 entradas; a primeira rotulada "Personas Sintéticas", ícone `Users` | `TenantToolsPanel.test.tsx` |
| W3 | `resolveToolsEnabled` aplica o OR: `{personas_sinteticas:false, pesquisa_quali:true}` ⇒ `true` | `tools-meta.test.tsx` |
| W4 | `FeatureKey` sem `pesquisa_quali`; `DEFAULT_ON` e `CLIENT_TOOLS` acompanham | `tsc -b` |
| W5 | `useCanUseFeature('personas_sinteticas')` faz OR entre a chave e os três nomes legados | `useCanUseFeature.test.tsx` |
| W6 | `FeatureToggleMatrix`: 3 cards; `isEnabled` com o mesmo OR | `FeatureToggleMatrix.test.tsx` |
| W7 | `App.tsx`: **um** `RequireFeature` cobre `/personas*` e `/quali*` — os dois blocos, com os `RequirePhase` aninhados | `App.routes.test.tsx` |
| W8 | `AppSidebarMVP`: o grupo "Personas Sintéticas" some inteiro com a flag false; com ela true, os **dois** itens aparecem | `AppSidebarMVP.test.tsx` |
| W9 | `AppSidebarDemoFebraban`: idem | `AppSidebarDemoFebraban.test.tsx` |
| W10 | `HomeQualiView` lê `useTenantToolEnabled('personas_sinteticas')` (G4) | `tsc -b` + teste da tela se existir |
| W11 | `DEFAULT_PLANS`: P, M e G com `personas_sinteticas: true`; `normalizeTools` aplica o OR sobre o gravado | `plans-services-storage.test.ts` |
| W12 | `PlansProvider.planoParaTools`: a tool vale se **qualquer** das chaves antigas estiver na allowlist do plano | `PlansProvider.test.tsx` |
| W13 | `CustomerOverview.plan.featureFlags` sem `pesquisaQuali` | `tsc -b` |
| W14 | `COPY.revoked`: uma mensagem só para a área ("Personas Sintéticas desativadas pelo admin"); `personas` e `quali` saem | `grep` |
| W15 | `MemberAuditPanel` mantém `pesquisa_quali`, `run_quali`, `generate_personas` e `'Pesquisa Quali'` nos rótulos — é histórico | `MemberAuditPanel.test.tsx` |

### Backend — `apps/api-app`

| ID | Requisito | Verificação |
|---|---|---|
| B1 | `TenantToolsEnabled` do domínio = as 3 chaves | `tsc` |
| B2 | `UpdateTenantToolsSchema` (zod) = as 3 chaves | specs do DTO/controller |
| B3 | `TOOLS` da cascata = as 3; `pesquisa_quali` sai | `update-tenant-tools.usecase.spec.ts` |
| B4 | Ao gravar `personas_sinteticas`, **as três** entradas legadas saem do array do membro e do assignment | `update-tenant-tools.usecase.spec.ts` |
| B5 | `toEffectiveFeatureFlags` aplica o OR descrito na §Mecânica | `feature-flags.spec.ts` |
| B6 | `get-customer-overview` → `plan.featureFlags` sem `pesquisaQuali`; a ponte do plano legado considera as chaves antigas | `get-customer-overview.usecase.spec.ts` |
| B7 | `tenant_usage.ai_tokens_breakdown` **não muda** — `personas_sinteticas` e `pesquisa_quali` seguem sendo contadores de consumo separados, que é outro eixo | specs de tenant-usage verdes sem edição |

### Operação

| ID | Requisito | Verificação |
|---|---|---|
| O1 | O `RUNBOOK.md` de `tools-cliente-workspaces-ai-squad` é **reescrito** para o vocabulário final, cobrindo as 4 gravações e o OR (D-3) | revisão do documento |
| O2 | O runbook lista quantos clientes/membros têm as duas flags **divergentes** — é o número de quem ganha acesso no deploy | revisão do documento |

## Out of Scope

- **Executar** o backfill.
- **Separar de novo** o que o consumo já separa: `ai_tokens_breakdown` continua
  medindo Personas e Quali em contadores distintos (B7).
- **Rever os planos P/M.** A fusão faz o P perder seu diferenciador (ver `context.md`,
  D-2); decidir o que colocar no lugar é produto, não esta entrega.
- **Rotas `/quali/:entrevistaId/research`** ganham o mesmo gate das demais, sem
  tratamento especial.

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| R-1 | O OR **amplia** acesso em silêncio (G3 é o objetivo, mas é ampliação) | O2: o runbook quantifica quantos são, antes do deploy |
| R-2 | A regra de precedência **muda** em relação à entrega anterior ("chave nova vence") e o código antigo ficou com testes afirmando aquilo | W5 e B5 reescrevem esses testes; a §Mecânica explica por que mudou |
| R-3 | Terceiro vocabulário em duas entregas: a ponte de leitura vira três nomes | O runbook fecha os três de uma vez, e o passo de remoção da ponte passa a ser único |
| R-4 | `useTenantToolEnabled` (eixo cliente) é fácil de esquecer — não estava no mapa das entregas anteriores | W10 é requisito próprio, com o `tsc -b` pegando o que escapar |
