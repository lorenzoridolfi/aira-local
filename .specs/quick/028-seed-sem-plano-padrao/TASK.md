# 028 — Seed sem plano padrão: todo ambiente nasce com as três tools mortas

**Data:** 2026-09-28
**Modo:** quick (1 arquivo de código, um assunto)
**Status:** Done

## Problema

Logado como `mjv-admin`, selecionando o cliente **MJV Technology & Innovation** e
tentando abrir **Squad Studio**, a rota redireciona para `/` com o toast
**"AI Squads desativados pelo admin"** — enquanto o drill-in do cliente mostra a
tool AI Squads **ligada**.

Os dois estão certos, e olham para níveis diferentes.

### A cadeia

1. `mjv-admin` com cliente selecionado cai no ramo `mjv-*` de
   `resolve-user-feature-flags.ts:247`.
2. `GetPlanToolsUseCase.caps()` acha o tenant, mas `customer.planId` é `NULL` →
   `plan: null` (`get-plan-tools.usecase.ts:74`).
3. `contextoDoCliente` traduz isso para `TETO_ZERO`
   (`resolve-user-feature-flags.ts:161` + `:96`) — as três tools em `false`.
4. `fixarNoPlano` **crava** o valor do plano: para `mjv-*` com cliente o plano não
   é teto, é o VALOR (D-9). `ai_squad` sai `false`.
5. `RequireFeature feature="ai_squad"` (`App.tsx:150`) barra a rota e dispara
   `COPY.revoked.aiSquad` (`copy.ts:133`).

### Por que o admin mostrava "liberada"

O `TenantToolsPanel` exibe o `tools_enabled` do cliente, que estava `NULL` →
`resolveToolsEnabled` cai no `DEFAULT_TOOLS_ENABLED` (as três `true`,
`tools-meta.tsx:62`). Esse é o **nível 1**, que deixou de decidir a leitura para
`mjv-*` na D-9 (24/09/2026). Painel e produto discordam e o admin não tem onde
perceber.

### A causa raiz

Não era dado corrompido deste ambiente. Estado do banco antes da correção:

```
 name                                 | slug         | plan_id | plano
 mjv.com.br                           | mjv          |         |
 MJV Technology & Innovation          | mjv-internal |         |
 Tenant de desenvolvimento (fallback) | dev-fallback |         |
 UAT Cliente Teste                    | uat-cliente  |         |
```

`SELECT count(*) FROM plans` = **0**. Nenhum tenant tinha plano e nenhum plano
existia para apontar. O `seed.ts` cria tenants sem `planId` e nunca semeou um
plano; o tenant que o time de fato usa (`mjv.com.br`) nem passa pelo seed — nasce
no primeiro login SSO, de `tenantFromEmail` → `tenant.upsert({ create: { name,
slug } })` (`user.repository.ts:56`), que também não tem `planId`.

Somado à D-1 de `sidebar-menus-pelo-plano` (24/09/2026), que transformou "sem
plano" de *sem teto* em `TETO_ZERO`, **todo ambiente recém-semeado nasce morto** no
instante em que alguém seleciona um cliente.

## O que entra

- **SPP-01** `plans` ganha uma linha semeada, `Padrão (dev)`, UUID fixo
  (`DEV_PLAN_ID`), com `feature_flags: ['personas_sinteticas', 'workspaces',
  'ai_squad']` — os três nomes atuais, sem alias legado (`aira_insights`/
  `radar_trends` marcariam o plano como legado em `resolvePlanTools`).
- **SPP-02** O upsert do plano vem **antes** dos tenants: `plan_id` é FK para ele.
- **SPP-03** `update` do upsert reafirma **só** as tools. `seats`/`tokens`/
  `storageGb` ficam no `create`, para não desfazer ajuste feito no ambiente.
- **SPP-04** Todo tenant **sem plano** (`where: { planId: null }`) passa a apontar
  para ele — não só os dois que o seed cria. Sem isso, `mjv.com.br`, que é onde o
  time entra, seguiria quebrado.
- **SPP-05** `where: { planId: null }` é o que torna o vínculo idempotente **e**
  não destrutivo: quem já tem plano não é tocado, então rodar o seed de novo nunca
  sobrescreve a escolha feita no drill-in.

## Onde

| Arquivo | Verbo |
|---|---|
| `apps/api-app/prisma/seed.ts` | editar — constante `DEV_PLAN_ID` + `plan.upsert` + `tenant.updateMany` |

Nenhuma migration, nenhuma env nova, nenhum contrato de API, nenhum arquivo de
`src/` tocado.

## Fora

- **A causa continua viva em produção.** Cliente criado pelo produto sem plano cai
  no mesmo `TETO_ZERO`, e o `create` de `user.repository.ts:56` nunca atribui
  plano. O seed cobre o ambiente local; não é correção do buraco.
- **O painel que engana.** O `TenantToolsPanel` seguir mostrando `tools_enabled`
  como se decidisse é o que fez o diagnóstico custar caro. Registrado como todo.
- Sanear `tools_enabled` divergente: fora do assunto.

## Verificação

- [x] `npx prisma db seed` roda limpo — `Linked 4 planless tenants to the dev plan.`
- [x] Roda **de novo** sem duplicar — `Linked 0 planless tenants to the dev plan.`
- [x] `SELECT count(*) FROM plans` = 1; os 4 tenants com `plano = Padrão (dev)`
- [x] `tsc --noEmit --strict prisma/seed.ts` → exit 0
- [x] Caminho de leitura REAL (script que importa o `resolvePlanTools` de produção
      e roda contra o banco): `ai_squad efetivo p/ mjv-admin = true` nos três
      tenants selecionáveis

⚠️ `pnpm --filter api-app typecheck` falha com **142 erros pré-existentes**, todos
em `src/**/__tests__/*` (`Cannot find namespace 'vi'`, `Object is possibly
'undefined'`). Nenhum cita `seed.ts` — e não poderia: o `tsconfig.json` do api-app
tem `include: ["src/**/*"]`, então `prisma/seed.ts` **não é coberto pelo
typecheck**. Daí a checagem avulsa acima.
