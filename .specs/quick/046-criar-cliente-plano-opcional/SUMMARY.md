# 046 — Resumo

**Branch:** `fix/web-criar-cliente-plano-opcional` · **Data:** 2026-11-10

## O que foi feito

| Arquivo | Mudança |
|---|---|
| `features/tenants/components/CreateTenantModal.tsx` | Sentinela `NO_PLAN = 'none'` + item **"Sem plano"** no select; rótulo Plano sem `*`; select não fica mais desabilitado com catálogo vazio; `canSubmit` sem `selectedPlan`; `plan_id: selectedPlan?.id` (sai o fallback `activePlans[0]`/`'p'`, que gravava plano sem o admin escolher) |
| `features/tenants/types.ts` | `CreateTenantInput.plan_id` opcional |
| `CreateTenantModal.test.tsx` | Caso novo: escolhe "Sem plano" → botão habilita → `onCreate` com `plan_id: undefined`, `is_trial: false` |

Backend intocado: o `POST /app/admin/customers` nunca exigiu plano.

## Verificação

| Portão | Resultado |
|---|---|
| `vitest run CreateTenantModal.test.tsx TenantsProvider.test.tsx` | ✅ 36/36 |
| `tsc --noEmit -p tsconfig.json` (web) | ✅ exit 0 |
| UAT no navegador | ⏳ não feito (extensão do Chrome desconectada) |

## Notas

- Default ao abrir segue trial / 1º plano ativo; "Sem plano" é escolha explícita.
- Cliente sem plano nasce sem tool (D-1); atribuir em Editar cliente.
