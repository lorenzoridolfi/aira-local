# Context — decisões do usuário

Capturado em 2026-08-18, durante a fase Specify. Origem: reporte do erro em
`POST /api/app/admin/customers/4e1a42c2-e07c-47c3-9eb3-9ecf05bf8358/members/invite`.

## Regras dadas pelo usuário (verbatim)

> "Regra: quando não identificar o keycloak, desconsidere-o."

> "quando ocorrer um novo erro nesse endpoint, deve retornar mensagem de instabilidade no
> serviço e que o time responsável já fora informado."

## Gray areas levantadas e resolvidas

| # | Pergunta | Resposta | Vira |
|---|---|---|---|
| 1 | "Desconsiderar o Keycloak" = remover a chamada, ou tolerar a falha em runtime? | **Tolerar em runtime** — a chamada continua; falha classificada como "provedor não identificado" é ignorada e o fluxo segue | D1 · CPI-01 |
| 2 | O e-mail de convite depende de `{{senha_temporaria}}` e `{{link_redefinir_senha}}`, que deixam de existir | **Não enviar e-mail** quando não houve provisionamento; registrar no audit interno | D2 · CPI-03 |
| 3 | Formato da resposta de erro | **Por item, mantendo o 400** do controller; mensagem genérica só para erro inesperado, mensagens de negócio preservadas | D3 · CPI-07, CPI-08, CPI-13 |
| 4 | Abrangência — só o invite ou também os outros dois pontos quebrados? | **Os três**: invite, `provision-customer-admin` e o swap de papel | D4 · CPI-10, CPI-12 |

### Nota sobre a pergunta 4

A seleção veio com as três opções marcadas, incluindo a mutuamente exclusiva
"só o endpoint de invite". Resolvido pela **união** — as duas opções afirmativas foram
marcadas explicitamente, então a spec cobre os três pontos. `provision-customer-admin` está
quebrado pelo mesmo motivo e pelo mesmo caminho de código; o swap de papel **já é tolerante**
e entra como verificação de regressão, não como mudança de comportamento. Se a intenção era
restringir ao invite, basta cortar CPI-10, CPI-11 e CPI-12 antes de aprovar.

## Decisão OD1 — resolvida em 2026-08-18: **A**

**OD1** — convite de e-mail `@mjv.com.br` sem usuário cadastrado. Hoje esse ramo não grava nada
na `api-app`: delega a criação ao Keycloak e devolve `provisioned_pending`. Sob D1, ignorar o
provedor deixaria *nada feito* com uma resposta que afirma o contrário.
**Escolhida (A): criar o usuário MJV localmente** no `UserRepository`, com `appRole: 'mjv-member'`
e `keycloakId: null`, seguindo depois para o `MjvAssignment`. Custo revelado no planejamento: o
`MjvMemberRepository` não tem método de criação, então A exige um `createMjvUser` novo no
`UserRepository` (task T4).

## Redação da mensagem (aira-ux-writing)

`Serviço temporariamente instável. O time responsável já foi informado.`

Sentence case, sem CAPSLOCK, PT-BR. O verbo foi normalizado de "já fora informado" (mais-que-perfeito,
estranho em microcopy) para "já foi informado". A frase só é verdadeira porque CPI-09 exige o log
`error` estruturado e o evento de auditoria — sem eles, a mensagem seria decorativa.
