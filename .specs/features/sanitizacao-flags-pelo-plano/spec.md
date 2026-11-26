# Sanitização das feature flags pelo teto do plano — Specification

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Escopo:** Medium (1 migration SQL + 1 script de dry-run + runbook)
**Apps:** `apps/api-app` (migration Prisma) · `scripts/dev` (dry-run)
**Decisões do usuário:** D-1 a D-4 (abaixo)
**Design:** inline — a transformação espelha o `aplicarTeto` de `resolve-user-feature-flags.ts`
**Data:** 2026-09-22

---

## Problem Statement

Desde 21/09/2026 o `resolveUserFeatureFlags` intersecta as flags efetivas com a
allowlist do plano do cliente. Isso é um teto de **leitura**: o dado persistido
segue dizendo que o usuário tem a tool, e só o caminho de leitura mascara. O
`assertToolsWithinPlan` fecha a **escrita** nova, mas não retroage.

Resultado: `users.feature_flags`, `mjv_customer_assignments.feature_flags` e
`tenants.tools_enabled` guardam concessões que o contrato do cliente não cobre.
Qualquer consumidor que leia essas colunas sem passar pelo `resolveUserFeatureFlags`
— relatório, export, painel administrativo, uma integração futura — enxerga acesso
que o produto já nega.

Esta entrega é o **backfill** que alinha o dado persistido ao teto que a leitura já
aplica.

O script `scripts/dev/quem-perde-acesso-pelo-plano.sql` é o diagnóstico que
antecede isto — ele **só lê**, e nunca teve o papel de sanitizar.

## Decisões

| ID | Decisão | Consequência |
|---|---|---|
| **D-1** | **Só capar o excesso.** Nunca ligar uma tool que o plano cobre e está desligada. | O backfill não concede acesso a ninguém e não apaga override individual deliberado (admin que desligou AI Squads para um membro). Espelha a regra já escrita em `plan-tools.ts`: *"o teto barra ganhar acesso, não perder"*. |
| **D-2** | Alvo de execução: **homolog**. | Dev é no-op comprovado (ver *Estado de dev*). Produção fica para decisão à parte. |
| **D-3** | Escopo: as **três** colunas — `users.feature_flags`, `tenants.tools_enabled`, `mjv_customer_assignments.feature_flags`. | O teto do plano vale para os três na leitura; deixar uma de fora mantém a divergência. |
| **D-4** | Entrega como **migration Prisma versionada**. | Segue o precedente `20260614000000_backfill_workspace_feature_flag`; roda uma vez por ambiente, com rastro no histórico. |

## Goals

- [ ] **G1** — Nenhuma tool fora do plano permanece ligada nas três colunas.
- [ ] **G2** — Nenhum acesso é **concedido**: toda escrita só troca `true`→`false` (D-1).
- [ ] **G3** — Idempotente: rodar duas vezes não muda nada na segunda.
- [ ] **G4** — Cliente **sem plano** fica intocado — sem plano é sem teto (`resolvePlanTools(null)`), não teto zero.
- [ ] **G5** — Comutativo com o backfill de vocabulário (`tools-cliente-workspaces-ai-squad/RUNBOOK.md`, ainda não executado): rodar antes ou depois dele dá o mesmo resultado.
- [ ] **G6** — Zero mudança de comportamento observável: o que o usuário vê no produto já é o estado pós-backfill, porque a leitura já capa.

## O teto, reproduzido

Fonte da verdade: `apps/api-app/src/domain/shared/plan-tools.ts`. O SQL **duplica**
essa regra — se ela mudar, esta migration passa a mentir (mesma advertência do
script de diagnóstico).

```
sem plano (plan_id NULL, plano inexistente, ou plans.feature_flags NULL) → SEM TETO
legado      = 'aira_insights' ∈ flags OR 'radar_trends' ∈ flags
personas    = qualquer de ('personas_sinteticas','Personas','Pesquisa Quali','pesquisa_quali') ∈ flags
workspaces  = legado OR 'workspaces' ∈ flags
ai_squad    = legado OR 'ai_squad'   ∈ flags
```

> ⚠ `plans.feature_flags IS NULL` é **sem teto**, não "nada liberado". O script de
> diagnóstico usa `= ANY(p.feature_flags)`, que devolve NULL nesse caso e o trata
> como negativa — divergência conhecida, registrada em *Riscos*.

## Requisitos

### Regra de escrita — arrays (`users`, `mjv_customer_assignments`)

| ID | Requisito | Verificação |
|---|---|---|
| A1 | Tool fora do plano: a entrada `{name:<tool>, enable:false}` **existe** ao final — substituída se havia, inserida se não | harness T1, T2 |
| A2 | Grava `false` explícito, **nunca remove a chave**: ausência vale *ligada* (`DEFAULT_ON` do `toEffectiveFeatureFlags` liga `workspaces`; o `useCanUseFeature` do front idem) | harness T2 |
| A3 | Nomes legados da tool capada (`Personas`, `Pesquisa Quali`, `pesquisa_quali`) são desligados **se já existirem** na linha | harness T3 |
| A4 | Nome legado **ausente não é criado** — divergência deliberada do `aplicarTeto`, que opera em mapa efêmero; aqui criar ressuscitaria vocabulário que o backfill de vocabulário existe para eliminar (G5) | harness T3 |
| A5 | Entradas que não são tool (`demo_febraban`, `create_workspace`, restos) atravessam **intactas** | harness T4 |
| A6 | `feature_flags` que não é array (SQL `NULL` **e** o JSON `null`) é tratado como `[]` sem abortar | harness T5 |
| A7 | `users` com `app_role LIKE 'mjv-%'` ficam **fora**: as flags próprias do consultor não respondem ao plano de cliente nenhum (a leitura usa as da atribuição) | harness T6 |
| A8 | Usuários de **todos** os status são sanitizados, inclusive `removed` | harness T7 |

### Regra de escrita — objeto (`tenants.tools_enabled`)

| ID | Requisito | Verificação |
|---|---|---|
| O1 | Tool fora do plano vira `false` na chave correspondente; as demais chaves ficam como estão | harness T8 |
| O2 | `tools_enabled` NULL **com** algo a capar é materializado com as 3 chaves — cobertas `true`, capadas `false` | harness T9 |
| O3 | `tools_enabled` NULL **sem** nada a capar continua NULL — materializar seria inventar um teto | harness T10 |
| O4 | Objeto parcial nunca é gravado: chave ausente é lida como tool capada para `mjv-*` (`aplicarTeto` trata `undefined` como negativa) | harness T9 |

### Segurança da operação

| ID | Requisito | Verificação |
|---|---|---|
| S1 | Nenhum `UPDATE` toca linha que já está conforme (`IS DISTINCT FROM`) — contagem de linhas afetadas é o próprio relatório | harness T11 |
| S2 | Rodar a migration duas vezes seguidas: a segunda afeta **0 linhas** (G3) | harness T11 |
| S3 | Nenhuma escrita liga uma flag (G2) | harness T12 — varredura do antes/depois |
| S4 | Tenant sem plano: 0 linhas afetadas (G4) | harness T13 |
| S5 | Dry-run read-only imprime o que mudaria, por tenant e por coluna, antes de qualquer execução | `scripts/dev/sanitizar-flags-pelo-plano-dry-run.py` |

## Out of Scope

- **Executar em produção** (D-2 — decisão à parte, depois de homolog).
- **Normalizar o vocabulário legado** (fundir `Personas`/`Pesquisa Quali` numa entrada só): é o
  `tools-cliente-workspaces-ai-squad/RUNBOOK.md`, outro backfill, ainda não executado.
- **`plans.feature_flags`**: é a fonte do teto, não o alvo dele.
- **Audit log** (`internal_audit`): histórico não se reescreve.
- **Corrigir o `COALESCE` do script de diagnóstico** (defeito latente com o JSON `null` —
  ver *Riscos*); é conserto de outro arquivo, entra em quick mode à parte.

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| 1 | A regra do plano está duplicada em SQL; se `plan-tools.ts` mudar, a migration mente | Comentário no topo da migration apontando a fonte; a migration roda uma vez e fica congelada no histórico |
| 2 | Escrita em massa em homolog sem possibilidade de dry-run local | S5: dry-run read-only obrigatório antes, com contagem por tenant |
| 3 | Divergência `plans.feature_flags IS NULL` entre migration (sem teto) e script de diagnóstico (nada liberado) | A migration segue o **código**; o diagnóstico é que está errado, e o dry-run expõe a diferença se houver plano nessa condição |
| 4 | Backfill de vocabulário rodando depois pode reintroduzir `true` por OR | G5/A3: a tool capada e **todos** os aliases presentes saem `false` juntos, então o OR do outro backfill agrega `false` |

## Estado de dev (medido em 2026-09-22)

Levantado antes de projetar, contra `airadb`:

- **1 de 10** tenants tem `plan_id` (`UAT Cliente Teste`); os outros 9 são sem teto (G4).
- **1** plano cadastrado: `Padrão` → `['personas_sinteticas','workspaces','ai_squad']` — cobre tudo.
- `tools_enabled` do `UAT Cliente Teste` já é `true` nas 3 chaves.
- Os **4** usuários no escopo têm as 3 flags `true` — dentro do plano.
- `mjv_customer_assignments`: 4 linhas, `feature_flags` NULL, nenhuma em cliente com plano.
- `users.feature_flags`: 17 array, 5 SQL `NULL`, **2 JSON `null`** (motivo de A6).

**Conclusão: em dev a migration é no-op.** Isso é o cenário de controle de S1/S3,
não evidência de que homolog esteja são.
