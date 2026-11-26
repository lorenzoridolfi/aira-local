# SUMMARY — Convite de membros sem provedor de identidade

**Branch:** `fix/convite-membros-sem-provedor-identidade` · **Status:** concluído (pré-MR)
**Data:** 2026-08-18 · **OD1 = A** (usuário MJV criado localmente)

## Gates

| Gate | Antes (develop) | Depois | Veredito |
|---|---|---|---|
| `pnpm test` | 148 arquivos / **1294** testes, 0 falhas | 149 / **1328**, 0 falhas | ✅ +34 testes, nenhuma deleção silenciosa |
| `npx tsc --noEmit` | **157** erros | **146** erros | ✅ 0 erros novos; 11 pré-existentes resolvidos |
| `pnpm lint` | quebrado no repo inteiro (ESLint 9 sem flat config) | idem | ⚪ fora do gate, pré-existente |

> A baseline de `tsc` foi medida num **worktree limpo de `develop`**, não por memória: o
> `tsc` do api-app nunca esteve verde, e sem a comparação não dava para separar erro novo de
> herança. A primeira rodada acusou **164** — os 7 novos foram todos fechados.

## Tasks

| Task | Requisitos | Estado |
|---|---|---|
| T1 porta discriminada | CPI-01 | ✅ |
| T2 client classifica + spec novo (15 testes) | CPI-01, CPI-14 | ✅ |
| T3 `createForTenant` com `keycloakId` nulo | CPI-11 | ✅ |
| T4 `createMjvUser` | CPI-05 | ✅ |
| T5 mensagem + classificação de erro | CPI-07/08/09/14 | ✅ |
| T6 convite não-MJV tolerante | CPI-02/03/04 | ✅ |
| T7 convite MJV (OD1=A) | CPI-05, CPI-06 | ✅ |
| T8 `provision-customer-admin` + `adminWarning` | CPI-10, CPI-14 | ✅ |
| T9 regressão do swap | CPI-12 | ✅ (sem mudança de produção) |
| T10 status HTTP + varredura de vazamento | CPI-13, CPI-14 | ✅ |
| T11 TESTING.md + follow-ups | — | ✅ |

## Desvios e achados durante a execução

1. **SPEC_DEVIATION — `severity: 'error'` não existe.** A spec (CPI-09) pedia auditoria com
   `severity: 'error'`, mas `InternalAuditSeverity` é `'info' | 'warning' | 'critical'`
   (`internal-audit.entity.ts:1`). Usado **`'critical'`**. A spec foi corrigida.
2. **Quarto ponto de vazamento, não previsto na spec original.**
   `customers.controller.ts:131` devolvia `adminWarning: err.message` — mesmo vazamento do
   convite, em outro endpoint. Entrou na T8.
3. **T9 confirmou a hipótese: o ramo já era tolerante.** Os 3 testes passaram de primeira,
   sem tocar produção. O que faltava era a prova — o repo in-memory fixava `findKeycloakId`
   em `null`, então o caminho do swap nunca era exercitado.
4. **11 erros de `tsc` pré-existentes caíram de brinde**: `InMemoryMjvAssignmentRepository`
   não implementava `findByUserAndCustomer` (TS2420), e os testes reescritos trocaram
   `results[0].x` por `results[0]?.x`.

## Consequência aceita (não fechada por esta entrega)

O membro convidado é criado, mas **não consegue entrar com senha**:
`/auth/forgot-password` e `/auth/reset-password` são stub 501
(`api-auth/src/presentation/auth/auth.controller.ts:256-263`) e não há endpoint de definição
de senha na api-app. O acesso depende do **login Google**, que funciona. Esta entrega torna a
lacuna visível em vez de mascará-la com um 404.

## Follow-up (fora desta entrega)

- Corrigir `API_AUTH_URL` no Secret Manager de dev/homolog **ou** alinhar o strip de prefixo
  do container do api-auth para `/api/auth` — mesma correção que destrava o readiness do
  gateway (`docs/infra/aws-trace-dev-2026-06-17.md:333,341`). Depois desta entrega o sintoma
  some, o que **reduz a pressão** para corrigir: por isso fica registrado.
- Reimplementar redefinição de senha no api-auth.
- Decidir o destino de `/internal/roles/*`: reimplementar ou aposentar a porta.

## Commits

```
ce635ae2 docs: spec do convite sem provedor de identidade + contagem real do api-app
1d19085f test(api-app): cobre swap de papel sem provedor de identidade
ee6c8c51 fix(api-app): criação de cliente com admin tolera ausência de provedor
28f184ee fix(api-app): convite não falha quando não há provedor de identidade
6036cd08 fix(api-app): UserRepository aceita usuário sem provedor de identidade
67f99042 refactor(api-app): porta de provisionamento devolve resultado discriminado
```

## UAT sugerido

`POST /api/app/admin/customers/{id}/members/invite` com `uat@uatmjv.com.br` deve devolver
**201** e `status: "created"` — não mais o 400 com o 404 do Keycloak. O membro aparece em
`GET /members` com `keycloakId` nulo e **sem e-mail de convite** (o audit interno registra o
motivo). O acesso do convidado é pelo login Google.
