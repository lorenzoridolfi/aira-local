# 028 — Resumo

**Commit:** `28f11b5a` — `feat(seed): semeia plano padrão de dev e vincula tenants sem plano`
**Branch:** `feat/squad_studio_crud`
**Data:** 2026-09-28

## O que foi feito

Um arquivo de código: `apps/api-app/prisma/seed.ts` (+60 linhas, nada removido).

| Peça | O quê |
|---|---|
| `DEV_PLAN_ID` | UUID fixo `00000000-…-0000000000a1`, no bloco de constantes junto de `MJV_TENANT_ID`/`DEV_TENANT_ID`, com o comentário que explica por que a linha existe |
| `prisma.plan.upsert` | `Padrão (dev)`, `feature_flags: ['personas_sinteticas','workspaces','ai_squad']`. Antes dos tenants (FK). `update` reafirma só as tools |
| `prisma.tenant.updateMany` | `where: { planId: null }` → `planId: DEV_PLAN_ID`, com log da contagem |

## Verificação executada

| Portão | Resultado |
|---|---|
| `npx prisma db seed` (1ª vez) | ✅ `Linked 4 planless tenants to the dev plan.` |
| `npx prisma db seed` (2ª vez) | ✅ `Linked 0 planless tenants to the dev plan.` — idempotente |
| `SELECT count(*) FROM plans` | ✅ 1 |
| `JOIN tenants × plans` | ✅ os 4 tenants com `Padrão (dev)` e as 3 flags |
| `tsc --noEmit --strict prisma/seed.ts` | ✅ exit 0 |
| Caminho de leitura real | ✅ script importando o `resolvePlanTools` de produção contra o banco: `ai_squad efetivo p/ mjv-admin = true` em `mjv-internal`, `mjv` e `uat-cliente` |

Antes → depois, no banco:

```
 name                                 | slug         | plano (antes) | plano (depois)
 mjv.com.br                           | mjv          | (nenhum)      | Padrão (dev)
 MJV Technology & Innovation          | mjv-internal | (nenhum)      | Padrão (dev)
 Tenant de desenvolvimento (fallback) | dev-fallback | (nenhum)      | Padrão (dev)
 UAT Cliente Teste                    | uat-cliente  | (nenhum)      | Padrão (dev)
```

## Portão que NÃO passou, e por quê

`pnpm --filter api-app typecheck` falha com **142 erros**, todos em
`src/**/__tests__/*` (`Cannot find namespace 'vi'`, `Object is possibly
'undefined'`). É a **base conhecida**, já registrada nos todos de STATE.md
("`typecheck` está VERMELHO na base — 142 erros, todos em arquivos de teste"), e
nenhum erro cita `seed.ts`.

E não poderia citar: o `tsconfig.json` do api-app tem `include: ["src/**/*"]`, então
`prisma/seed.ts` **não é coberto pelo typecheck do pacote** — nem antes nem depois
desta mudança. Foi por isso que rodei o `tsc` avulso sobre o arquivo.

## O que ficou de fora (registrado em STATE.md)

1. **A causa segue viva fora do lab.** Nada no produto atribui plano na criação do
   cliente: `Tenant.planId` é opcional no schema, e o tenant que nasce no login SSO
   (`user.repository.ts:56` e `:121`) nunca recebe um. Decisão de produto — plano
   obrigatório na criação, default no schema, ou rever a D-1.
2. **O painel que desmente o produto.** O `TenantToolsPanel` mostra `tools_enabled`,
   nível que a D-9 aposentou para `mjv-*`. Foi ele que mandou o diagnóstico para o
   lado errado.

Lição registrada: **L-PLANOZERO** — inverter o default de uma leitura
("ausente = tudo" → "ausente = nada") é mudança de dado, não só de regra.
