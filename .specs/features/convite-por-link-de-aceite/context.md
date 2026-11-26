# Convite por Link de Aceite — Decisões de área cinzenta

**Data:** 2026-09-10 · **Interlocutor:** Lucas Henriques · **Branch:** `feat/invite`

Estas decisões foram tomadas antes da spec, contra o estado real de `develop` + `feat/invite`.
Cada uma fecha uma bifurcação que mudaria materialmente o desenho.

---

## Contexto do levantamento

A história pedida ("customer-admin convida por e-mail, link de aceite com 7 dias, listagem de
pendentes com reenviar/revogar, bloqueio por assentos") chega **depois** de
[`org-access-management`](../org-access-management/spec.md) (commit `14d5dc48`, mergeado), que já
entregou a superfície do customer-admin: rota self-scoped, lista de membros, convite, troca de
role, remoção e indicador de assentos.

O que **não** existe, verificado por leitura de código:

| Lacuna | Evidência |
| --- | --- |
| Convite não é entidade — sem token, sem validade, sem reenvio/revogação | `grep -i invit apps/api-app/prisma/schema.prisma` → zero. "Pendente" é `User.status='pending'` (`customer-member.entity.ts:40`) |
| Nenhum e-mail de convite é enviado hoje | O envio está atrás de `provision.provisioned` (`invite-customer-members.usecase.ts:183`), e `AuthProvisionClient` chama `/internal/roles/users/provision-admin`, que é stub 501 (`api-auth/.../internal-roles.controller.ts:34`). Decisão D2 de [`convite-membros-sem-provedor-identidade`](../convite-membros-sem-provedor-identidade/spec.md): sem provisionamento, **não envia e-mail** |
| Convidado não tem como definir senha | `/auth/forgot-password` e `/auth/reset-password` são `NotImplementedException` (`api-auth/.../auth.controller.ts:256-264`). A `api-app` tem `PasswordService` (argon2id) mas exposto só em `internal/users`, atrás de `InternalTokenGuard` |
| Não há scheduler na `api-app` | `grep -E 'Cron\|@nestjs/schedule\|EventBridge' apps/api-app/src` → zero |
| O modal descarta a role | `MembersList.tsx:468` monta `items` só com `name` e `email`; o campo `role` do DTO (`invite-members.dto.ts:8`) nunca é preenchido pela UI |
| CTA de upgrade não tem destino | `customer-admin` só vê as tabs `profile` e `overview` (`use-settings-navigation.ts:47-50`) — sem tela de Cobrança |
| Não há env com a URL pública do app | Única ocorrência é a string literal `'https://app.aira.com.br'` (`invite-customer-members.usecase.ts:309`) |
| Não há política de senha no backend | `password.service.ts` só faz hash/verify. A regra (≥8, 1 maiúscula, 1 número) existe apenas no front (`apps/web/src/lib/password-strength.ts:1-4`) |

---

## Decisões travadas

### D1 — Convite é entidade própria; o `User` nasce só no aceite

Tabela `invitations` com `token_hash`, `expires_at`, `role`, `invited_by`, `status`. O registro em
`User` é criado **apenas** quando o convidado define a senha.

**Por quê:** a história diz "convidado clica no link, define senha e **perfil é provisionado**" —
provisionar no aceite, não no convite. Hoje o convite cria um usuário sem senha, que não consegue
entrar e não pode ser revogado a não ser por soft delete.

**Consequência:** o cálculo de assentos deixa de ser `countActiveByTenant` puro (que hoje conta
`active` + `pending` de `User`) e passa a somar convites pendentes não expirados. A lista de
pendentes lê de outra fonte que a lista de membros. O contrato de resposta do endpoint de convite
muda (`created` → `invited`), o que toca os dois consumidores no front.

### D2 — O aceite é uma rota pública na `api-app`

`GET /app/invitations/:token` (valida) e `POST /app/invitations/:token/accept` (define senha).

**Por quê:** a `api-app` já é a fonte de verdade de usuário e senha — `PasswordService` com
argon2id, `internal/users/provision`, `verify-credentials`. Reimplementar `/auth/reset-password` na
`api-auth` puxaria a spec de reimplementação da auth para dentro desta entrega, e ainda exigiria
que a `api-auth` escrevesse senha na `api-app` por porta interna.

**Consequência:** a `api-app` passa a ter rota pública (sem sessão), o que exige rate limit próprio
— ver D8. Os stubs 501 de `forgot-password`/`reset-password` continuam de pé; esta entrega não os
fecha, apenas deixa de depender deles.

### D3 — Expiração é derivada, sem job

Expirado é `expires_at <= now()`. A contagem de assentos e a listagem filtram por isso; o aceite
recusa token vencido.

**Por quê:** não há scheduler na `api-app`. Um cron novo traria `@nestjs/schedule` e, com múltiplas
instâncias do container, rodaria N vezes sem lock. A regra derivada libera o assento no instante do
vencimento e é determinística no teste (clock injetado).

**Consequência:** não existe linha com `status='expired'` no banco — o estado é calculado. Um job de
housekeeping para materializar o estado fica como follow-up, não como requisito.

### D4 — Bloqueio por assentos aponta para contato comercial

Mensagem "assentos esgotados" com CTA de contato (link externo/mailto), não uma tela de plano.

**Por quê:** o `customer-admin` não tem tela de Cobrança (`use-settings-navigation.ts:43-50`,
comentário explícito: *"Cobrança ainda não é parte do escopo"*). Um CTA para uma tela que não existe
seria um botão morto, e apontar para rota MJV vazaria superfície.

### D5 — O ramo customer-member do endpoint compartilhado migra; o ramo MJV fica intocado

`POST /admin/customers/:customerId/members/invite` continua sendo a porta única. E-mail
`@mjv.com.br` segue criando `MjvAssignment` (não é convite); qualquer outro e-mail passa a criar
`Invitation`.

**Por quê:** o endpoint é compartilhado pelo drill-in MJV (`use-customer-members.ts:86`) e pela
Visão geral do customer-admin (`use-org-access.ts:137`). Dois endpoints de convite significariam
duas maneiras de convidar e a dívida do `User pending` de pé no caminho MJV.

**Consequência:** o contrato de resposta muda para os dois consumidores; os tipos
`InviteResultItem` em ambos os hooks e os testes do drill-in acompanham.

### D6 — Migration faz backfill dos `User pending` legados

Cada `User` com `status='pending'` gera uma `Invitation` já expirada e o `User` pending é removido.

**Por quê:** essas linhas foram criadas pelo fluxo antigo, não têm senha nem token, ocupam assento e
nunca vão conseguir entrar. Deixá-las produziria dois estados de "pendente" na mesma tela, e os
legados não poderiam ser reenviados nem revogados.

**Consequência:** assentos são liberados no deploy. Quem havia sido convidado precisa de convite
novo — o rastro de quem era fica preservado na `Invitation` expirada.

### D7 — O nome é informado pelo convidado, no aceite

O modal captura **e-mail + perfil**. A tela de aceite pede **nome + senha**.

**Por quê:** é o que a história descreve ("modal de convite captura e-mail e perfil"). Com o `User`
criado só no aceite (D1), não há onde guardar um nome adiantado a não ser na própria `Invitation`, e
o dado nasce melhor quando a pessoa escreve o próprio nome.

**Consequência:** a listagem de pendentes identifica por e-mail, sem nome. O DTO de convite perde a
obrigatoriedade de `name` (hoje `z.string().min(1)`) para o ramo de cliente.

### D8 — Cenário de e-mail novo, sem tocar nos existentes

Novo `onboarding.invite.accept` com `{{link_aceite}}`, `{{validade_dias}}`, `{{nome_cliente}}`,
`{{nome_quem_convidou}}`, nos três locales.

**Por quê:** os cenários `onboarding.invite.customer_member` e `...customer_admin` são construídos
sobre `{{senha_temporaria}}` + `{{link_redefinir_senha}}`, com o texto *"o link de redefinição expira
em 30 minutos"* (`scenario-defaults.ts:112-120`) — incompatíveis com link de aceite de 7 dias. E são
**editáveis pelo mjv-admin**: linhas já customizadas no banco continuariam com `{{senha_temporaria}}`,
que passaria a renderizar vazio. `...customer_admin` e `...mjv_member` seguem em uso por
`ProvisionCustomerAdminUseCase` e pelo ramo MJV.

### D9 — Política de senha existente + rate limit na rota pública

Validação espelha `password-strength.ts` (≥8 caracteres, 1 maiúscula, 1 número) **no backend**, que é
a barreira real. Token comparado por hash, uso único, resposta genérica para inválido/expirado/
revogado/consumido, e rate limit por IP e por token.

**Por quê:** duas políticas de senha divergentes fariam a pessoa passar no aceite e falhar ao trocar
depois. O rate limit segue o padrão já estabelecido na `api-auth` — `@nestjs/throttler` com
`ThrottlerModule.forRoot` e `@UseGuards(ThrottlerGuard)` só nas rotas sensíveis
(`api-auth/src/app.module.ts:26-31`), sem guard global. A `api-app` ainda não tem a dependência.

**Consequência:** o convidado recebe uma mensagem única para as quatro causas de falha — não sabe se
o convite expirou, foi revogado ou já foi usado. É a decisão explícita de não revelar qual dos
casos; a mensagem compensa sendo acionável ("solicite um novo convite ao administrador da sua
organização").

### D10 — Sem autologin: o aceite redireciona para o login

`POST /accept` cria o usuário e grava a senha; a sessão vem do login normal na `api-auth`.

**Por quê:** emitir sessão numa rota pública exigiria replicar na `api-app` o contrato de sessão que
hoje é da `api-auth` (cookies, refresh). O login já funciona e já tem rate limit.

### D11 — O aceite revalida o assento e é recusado quando não há

⚠️ **Decisão contrária à recomendação.** Recomendei honrar o convite mesmo estourando o limite (o
assento foi reservado no convite; recusar no aceite pune o convidado por uma decisão da
organização). O usuário escolheu preservar o teto contratual em todo momento.

**Consequência aceita:** existe um caminho em que o convidado recebe um link válido que falha por
motivo alheio a ele — plano rebaixado entre o convite e o aceite. Mitigação exigida na spec: a
mensagem diz o que houve e orienta procurar o administrador da organização, e o evento é auditado
para o admin conseguir diagnosticar.

### D12 — A seção de pendentes entra também no drill-in MJV

Mesmo componente, duas fontes: `/organization/invitations` (self-scoped) e
`/customers/:customerId/invitations` (MJV).

**Por quê:** por D5 o mjv-admin também passa a criar convites com token. Sem a seção na tela dele, ele
convidaria e o convite desapareceria da sua visão — sem poder reenviar nem revogar.

---

## Fora de escopo (com motivo)

| Item | Motivo |
| --- | --- |
| Reimplementar `/auth/forgot-password` e `/auth/reset-password` | Spec própria de reimplementação da auth. D2 apenas deixa de depender deles |
| Reimplementar `/internal/roles/*` na `api-auth` | D1 de `convite-membros-sem-provedor-identidade` mantém a porta tolerada, contrato preservado |
| Tela de Cobrança / troca de plano para customer-admin | D4 — o plano é lido, nunca escrito |
| Convite de `@mjv.com.br` pelo customer-admin | Vínculo MJV é operação interna (D5 de `org-access-management`) |
| Job de housekeeping marcando convites expirados | D3 — a regra é derivada; materializar o estado é follow-up |
| KPI `pendingInvites` do overview MJV com dado real | Hoje é alimentado por mock determinístico (`tenant-usage.mock.ts:132`), não por consulta. Ligá-lo à `invitations` é follow-up natural, fora desta entrega |
| Convite em lote com rollback total | Comportamento parcial por item é o padrão atual da use case |

## Follow-ups a registrar no STATE.md

- Popular `pending_invites` do `tenant_usage` a partir da tabela `invitations` (hoje mock).
- Job de housekeeping para materializar `status='expired'` (D3).
- Reimplementar redefinição de senha, reusando o mecanismo de token desta entrega (D2).
- `API_AUTH_URL` errada em dev/homolog — follow-up operacional herdado de
  `convite-membros-sem-provedor-identidade`.
