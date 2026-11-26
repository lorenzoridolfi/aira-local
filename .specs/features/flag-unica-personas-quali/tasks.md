# Flag única para Personas e Pesquisa Quali — Tasks

**Spec:** `spec.md` · **Decisões:** `context.md`
**Branch:** `feat/tools-cliente-workspaces-ai-squad` (terceira entrega na mesma)
**Data:** 2026-09-18

---

## Gate

| Comando | Quando |
|---|---|
| `pnpm exec vitest run <arquivo>` | por tarefa |
| `cd apps/web && pnpm test` + `pnpm exec tsc -b` | fecho |
| `cd apps/api-app && pnpm test` | fecho |

Baseline: web `tsc -b` **0 erros**, `pnpm test` **2 falhas pré-existentes**
(`SquadSessionCard.test.tsx`); api-app **0 falhas**.

⚠ **Rodar a suíte sozinha.** Na entrega anterior, rodar `tsc -b`/`lint` em
paralelo produziu 47 timeouts que pareciam regressão e não eram.

---

## T1 — A ponte de leitura vira agregadora (OR) [P]

**O quê:** o alias deixa de ser 1-para-1 e passa a somar vários nomes numa chave.
**Onde:** `apps/web/src/features/tenants/feature-flag-alias.ts`,
`apps/api-app/src/domain/shared/feature-flags.ts`
**Feito quando:**
- [ ] O mapa passa a ser `chave → [nomes antigos]`: `personas_sinteticas` ⇐
      `'Personas'`, `'Pesquisa Quali'`, `pesquisa_quali`
- [ ] Helper de leitura que faz o **OR** entre a chave e os legados presentes
- [ ] A precedência muda: a chave própria é **mais um termo do OR**, não vencedora
      (§Mecânica da spec). Comentar por quê — o código anterior dizia o contrário
- [ ] Ausência total ⇒ `undefined` (quem decide o default é o chamador)
**Testes:** `feature-flags.spec.ts` (api-app) + teste novo do módulo do web
**Gate:** os dois apps

---

## T2 — `tools-meta`: 3 tools e o OR no `resolveToolsEnabled`

**Onde:** `apps/web/src/features/tenants/tools-meta.tsx`, `features/tenants/types.ts`
**Depende de:** T1
**Feito quando:**
- [ ] `TenantToolsEnabled` com 3 chaves (W1)
- [ ] `TOOL_META` com 3 entradas; a primeira com label "Personas Sintéticas" (W2)
- [ ] `resolveToolsEnabled` aplica o OR sobre o gravado (W3)
- [ ] `tools-meta.test.tsx`: caso `{personas_sinteticas:false, pesquisa_quali:true}` ⇒ `true`
**Testes:** `tools-meta.test.tsx`, `TenantToolsPanel.test.tsx`

---

## T3 — `AuthProvider` e o `FeatureToggleMatrix`

**Onde:** `apps/web/src/providers/AuthProvider.tsx`,
`features/settings/components/member-accordion/FeatureToggleMatrix.tsx`
**Depende de:** T1, T2
**Feito quando:**
- [ ] `FeatureKey` sem `pesquisa_quali`; `DEFAULT_ON` e `CLIENT_TOOLS` acompanham (W4)
- [ ] `useCanUseFeature` usa o OR (W5)
- [ ] Matrix com 3 cards; `isEnabled` com o mesmo OR (W6)
- [ ] Os testes que afirmavam "a chave da tool vence o nome legado" são
      **reescritos** — a regra mudou de propósito (R-2)
**Testes:** `useCanUseFeature.test.tsx`, `AuthProvider.feature-flags.test.tsx`, `FeatureToggleMatrix.test.tsx`

---

## T4 — Rotas: um guard para as duas áreas

**Onde:** `apps/web/src/App.tsx`
**Depende de:** T3
**Feito quando:**
- [ ] Um `RequireFeature feature="personas_sinteticas"` cobre `/personas*` **e**
      `/quali*`, com os `RequirePhase` aninhados dentro, na ordem atual (W7)
- [ ] A mensagem vem do `COPY.revoked` unificado (W14)
- [ ] `App.routes.test.tsx` cobre as duas áreas caindo com a mesma flag
**Testes:** `App.routes.test.tsx`

---

## T5 — Sidebars: o grupo inteiro por uma flag

**Onde:** `apps/web/src/components/shared/AppSidebarMVP.tsx`,
`components/shared/AppSidebarDemoFebraban.tsx`
**Depende de:** T3
**Feito quando:**
- [ ] Um `canUsePersonas` no lugar de `canGeneratePersonas` + `canRunQuali`
- [ ] Flag false ⇒ o grupo "Personas Sintéticas" não renderiza, rótulo incluído (W8, W9)
- [ ] Flag true ⇒ os **dois** itens aparecem; não há mais estado "só um"
- [ ] Os testes de "só Personas some / só Quali some" saem: o estado não existe mais
**Testes:** `AppSidebarMVP.test.tsx`, `AppSidebarDemoFebraban.test.tsx`

---

## T6 — Telas, planos e copy [P]

**Onde:** `features/synthetic-users/components/HomeQualiView.tsx`,
`features/settings/lib/plans-services-storage.ts`, `providers/PlansProvider.tsx`,
`features/admin/types/customer-overview.ts`, `lib/ui/copy.ts`
**Depende de:** T2
**Feito quando:**
- [ ] `HomeQualiView` lê `useTenantToolEnabled('personas_sinteticas')` — o eixo de
      CLIENTE, que não estava no mapa das entregas anteriores (W10, R-4)
- [ ] `DEFAULT_PLANS` e `normalizeTools` com o OR (W11)
- [ ] `planoParaTools`: a tool vale se qualquer chave antiga estiver na allowlist (W12)
- [ ] `customer-overview.ts` sem `pesquisaQuali` (W13)
- [ ] `COPY.revoked` com uma mensagem só para a área; `personas` e `quali` saem (W14)
- [ ] `MemberAuditPanel` **mantém** os rótulos antigos — é histórico (W15)
**Testes:** `plans-services-storage.test.ts`, `PlansProvider.test.tsx`, `MemberAuditPanel.test.tsx`

---

## T7 — Backend: contrato e cascata

**Onde:** `apps/api-app/src/domain/shared/tenant-tools.types.ts`,
`presentation/admin/customers/dto/update-tenant-tools.dto.ts`,
`application/customer/update-tenant-tools.usecase.ts`,
`application/customer/get-customer-overview.usecase.ts`
**Depende de:** T1
**Feito quando:**
- [ ] Domínio e zod com as 3 chaves (B1, B2)
- [ ] `TOOLS` da cascata com as 3 (B3)
- [ ] Ao gravar a chave, **as três** entradas legadas saem do array (B4)
- [ ] `plan.featureFlags` sem `pesquisaQuali`; a ponte do plano legado considera
      as chaves antigas (B6)
- [ ] `ai_tokens_breakdown` **intocado** (B7)
**Testes:** `update-tenant-tools.usecase.spec.ts`, `get-customer-overview.usecase.spec.ts`, `customers.controller.spec.ts`

---

## T8 — Reescrever o runbook

**Onde:** `.specs/features/tools-cliente-workspaces-ai-squad/RUNBOOK.md`
**Depende de:** T1–T7
**Feito quando:**
- [ ] Mira o vocabulário **final**: `'Personas'`, `'Pesquisa Quali'` e
      `pesquisa_quali` → `personas_sinteticas`, numa passada (O1)
- [ ] O UPDATE do `feature_flags` **agrega com OR** e deixa UMA entrada, não três
- [ ] `tenants.tools_enabled` e `plans.feature_flags` idem
- [ ] SQL que conta os **divergentes** (uma ligada, outra desligada) — é quem ganha
      acesso no deploy (O2)
- [ ] Nomes de tabela/coluna reconferidos no `schema.prisma`
- [ ] Um aviso no topo de que o runbook foi reescrito e por quê
- [ ] **Não executar**

---

## T9 — Fecho

**Depende de:** T1–T8
**Feito quando:**
- [ ] `apps/web`: `pnpm exec tsc -b` 0 erros; `pnpm test` só as 2 pré-existentes
      — **suíte rodada sozinha**
- [ ] `apps/api-app`: `pnpm test` 0 falhas
- [ ] `grep -rn "pesquisa_quali" apps/web/src apps/api-app/src` só devolve:
      breakdown de consumo, rótulos de auditoria e as pontes de leitura
- [ ] UAT: revogar a tool ⇒ o grupo some do menu **e** `/personas` e `/quali`
      voltam para `/` com aviso
- [ ] UAT: cliente com só Quali ligada hoje **continua entrando** depois do deploy
- [ ] `SUMMARY.md`

---

## Paralelismo

```
T1 ─┬─► T2 ─┬─► T3 ─┬─► T4
    │       │       └─► T5
    │       └─► T6
    └─────────► T7
                      └─► T8 ─► T9
```
