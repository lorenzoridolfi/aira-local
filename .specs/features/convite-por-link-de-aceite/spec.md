# Convite por Link de Aceite — Specification

> **CLA** · Épico: Administração de Membros do Cliente · Perfis: `customer-admin`, `mjv-admin`, `mjv-member`
> Escopo: **Large** (`apps/api-app` + `apps/web`) · Branch: `feat/invite` · Criada: 2026-09-10
> Decisões de área cinzenta travadas em [`context.md`](./context.md) — leia antes de implementar.
> Arquitetura, contratos e pontos a medir em [`design.md`](./design.md).
> Quebra em 30 tasks, com dependências e portões, em [`tasks.md`](./tasks.md).
>
> **Relação com specs existentes:**
> - Continua [`org-access-management`](../org-access-management/spec.md) (mergeada em `14d5dc48`), que
>   entregou a superfície do customer-admin. As RN-OAM seguem válidas, **exceto** a RN-OAM-010, cuja
>   definição de assentos usados é substituída pela RN-CLA-005.
> - Paga a dívida deixada por [`convite-membros-sem-provedor-identidade`](../convite-membros-sem-provedor-identidade/spec.md):
>   as duas "consequências conhecidas" daquela spec (convidado criado sem conseguir entrar; nenhum
>   e-mail enviado) são exatamente o que esta entrega fecha.
> - Substitui o desenho de convite de [`convidar-membro-cliente`](../convidar-membro-cliente/spec.md)
>   (senha temporária + link de redefinição) por link de aceite. As RN-CMC-004 a RN-CMC-007 daquela
>   spec deixam de valer para o ramo de cliente.

## Problem Statement

O `customer-admin` tem hoje um botão "Convidar" que **não convida ninguém de verdade**.

O fluxo atual cria uma linha em `User` com `status='pending'`, sem senha, e para aí. O envio do
e-mail está atrás de `provision.provisioned` (`invite-customer-members.usecase.ts:183`), e o
provedor por trás dessa flag — `POST /internal/roles/users/provision-admin` na `api-auth` — é um
stub `501` (`internal-roles.controller.ts:34`). A decisão D2 de
`convite-membros-sem-provedor-identidade` foi explícita: sem provisionamento, **não enviar e-mail**.
Logo o caminho corrente é sempre o `else` da linha 185, que apenas audita um `warning`.

O resultado, hoje, em produção:

1. O convidado **nunca recebe e-mail**.
2. Mesmo se recebesse, **não teria como definir senha** — `/auth/forgot-password` e
   `/auth/reset-password` são `NotImplementedException` (`api-auth/.../auth.controller.ts:256-264`).
3. O assento fica ocupado por um usuário que não consegue entrar, **para sempre** — não há validade,
   e a única forma de liberar é remover o membro.
4. O admin não pode reenviar (não há o que reenviar) nem revogar (só existe soft delete do membro).

Não existe tabela de convites (`grep -i invit` no `schema.prisma` → zero), nem token, nem validade,
nem scheduler na `api-app`. "Convite pendente" é um adjetivo na coluna `status` de `User`.

## Goals

- [ ] O `customer-admin` convida informando **e-mail e perfil**, dentro dos assentos livres
- [ ] O convidado recebe e-mail com **link de aceite válido por 7 dias**
- [ ] O convidado define nome e senha pelo link, e só então o usuário passa a existir
- [ ] O admin vê os convites pendentes com a validade restante, e pode **reenviar** ou **revogar**
- [ ] Assentos esgotados bloqueiam o convite com mensagem e caminho de upgrade
- [ ] Convite vencido **libera o assento** sem nenhuma ação humana ou job
- [ ] Nenhuma mudança de comportamento no vínculo de consultor MJV (`@mjv.com.br`)

## Out of Scope

Ver a tabela completa em [`context.md`](./context.md#fora-de-escopo-com-motivo). Em resumo:
reimplementação de `forgot-password`/`reset-password`, tela de Cobrança para o customer-admin,
convite de `@mjv.com.br` pelo cliente, job de housekeeping de expirados, e ligar o KPI
`pendingInvites` do painel MJV a dado real (hoje é mock — `tenant-usage.mock.ts:132`).

---

## Regras de Negócio

| Código | Regra |
| --- | --- |
| RN-CLA-001 | O convite é entidade própria (`invitations`), independente de `User`. O registro em `User` é criado **apenas** no aceite (D1). |
| RN-CLA-002 | O convite captura e-mail e perfil. Perfil aceito: `customer-member` ("User") ou `customer-admin` ("Admin"). Ausente, o padrão é `customer-member`. |
| RN-CLA-003 | O nome não é capturado no convite — o convidado o informa no aceite (D7). |
| RN-CLA-004 | A validade é de **7 dias** contados da criação ou do último reenvio. |
| RN-CLA-005 | **Assentos usados = usuários `active` + convites `pending` não expirados.** Convite expirado, revogado ou aceito não ocupa assento. *(Substitui a RN-OAM-010.)* |
| RN-CLA-006 | Expirado é derivado de `expires_at <= now()`. Não há job nem coluna materializada de expiração (D3). |
| RN-CLA-007 | Convite que faria a organização ultrapassar os assentos do plano é recusado **por inteiro**, com `SEATS_LIMIT_EXCEEDED` — preservando o comportamento de lote atual (`invite-customer-members.usecase.ts:71`). |
| RN-CLA-008 | `seatsLimit` nulo (organização sem plano) significa sem limite — comportamento atual preservado. |
| RN-CLA-009 | O token é gerado com aleatoriedade criptográfica, entregue **somente** no link do e-mail, e persistido apenas como hash. O valor em claro nunca é gravado nem logado. |
| RN-CLA-010 | O token é de **uso único**: consumido no aceite bem-sucedido. |
| RN-CLA-011 | Reenviar **rotaciona o token** e reinicia os 7 dias. O token anterior deixa de valer imediatamente (D8 do context). |
| RN-CLA-012 | Revogar encerra o convite e libera o assento imediatamente. Não é reversível — reabrir acesso exige convite novo. |
| RN-CLA-013 | Convidar um e-mail que já é usuário da organização, ou que já tem convite `pending` não expirado nela, devolve `duplicate`. O admin usa **Reenviar** na listagem — o botão Convidar não reenvia. |
| RN-CLA-014 | Convidar um e-mail que pertence a usuário de **outra** organização é recusado, preservando a mensagem atual `Usuário já está cadastrado em outro cliente`. |
| RN-CLA-015 | O aceite cria o `User` com o perfil gravado no convite, senha em argon2id, `status='active'` e `keycloakId: null`. |
| RN-CLA-016 | O aceite **revalida o assento** e é recusado quando não há assento livre (D11). |
| RN-CLA-017 | O aceite não emite sessão. Concluído, o convidado é levado ao login (D10). |
| RN-CLA-018 | A senha do aceite é validada **no backend** com a política vigente: mínimo 8 caracteres, ao menos 1 maiúscula e 1 número — espelhando `apps/web/src/lib/password-strength.ts`. |
| RN-CLA-019 | Token inexistente, expirado, revogado ou já consumido produzem **a mesma resposta**, sem revelar qual dos quatro (D9). |
| RN-CLA-020 | As rotas públicas de convite têm rate limit por IP e por token, no padrão da `api-auth` (`@nestjs/throttler` com guard só nas rotas sensíveis). |
| RN-CLA-021 | Criar, reenviar, revogar e aceitar convite geram evento de auditoria interna. Falha de envio de e-mail não reverte o convite. |
| RN-CLA-022 | E-mail `@mjv.com.br` **não** gera convite: o ramo `handleMjvInvite` (`MjvAssignment`) permanece idêntico (D5). |
| RN-CLA-023 | O `customer-admin` não convida `@mjv.com.br` — recusa preservada de `org-access-management` (D5 daquela spec). |
| RN-CLA-024 | Reenviar e revogar são permitidos ao `customer-admin` na própria organização e aos perfis MJV pelo escopo da rota, nas mesmas condições do `@ManagedCustomerId()` (RN-OAM-002). |
| RN-CLA-025 | Assentos esgotados desabilitam a ação de convidar, com o motivo visível e caminho de contato para ampliar o plano (D4). |
| RN-CLA-026 | Nenhuma resposta das rotas de convite carrega rota interna, nome de serviço interno, status de upstream, corpo de upstream ou stack — herda a NFR-OAM-002 e o `SERVICE_UNSTABLE_MESSAGE`. |

---

## User Stories

### CLA-US-01 — Convidar por e-mail e perfil ⭐ MVP

**História:** Como `customer-admin`, quero convidar um usuário informando e-mail e perfil, para
ampliar meu time sem depender de cadastro auto-serviço.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` e há assento livre WHEN convido um e-mail válido com perfil
   "User" ou "Admin" THEN um convite é criado com `status='pending'`, `expires_at = now + 7 dias`, e
   o item volta com `status: 'invited'`.
2. WHEN não informo o perfil THEN o convite é criado como `customer-member`.
3. WHEN convido sem informar nome THEN o convite é aceito — nome não é campo do convite (RN-CLA-003).
4. WHEN o e-mail já é usuário da minha organização, ou já tem convite pendente não expirado nela,
   THEN o item volta com `status: 'duplicate'` e nada é criado.
5. WHEN o e-mail pertence a usuário de outra organização THEN o item volta com erro e a mensagem
   `Usuário já está cadastrado em outro cliente`.
6. WHEN o lote faria ultrapassar os assentos do plano THEN o lote é recusado por inteiro com
   `SEATS_LIMIT_EXCEEDED` e **nenhum** convite é criado.
7. WHEN `seatsLimit` é nulo THEN nenhum limite é aplicado.
8. WHEN sou `customer-admin` e convido um `@mjv.com.br` THEN o item é recusado com a mensagem atual
   de operação interna.
9. WHEN o convite é criado THEN o registro em `User` **não** é criado.

**Rastreia:** RN-CLA-001 a 008, 013, 014, 023
**Independent Test:** `invite-customer-members.usecase.spec.ts` — convite de e-mail novo devolve
`invited`, `invitationRepo.save` é chamado e `memberRepo.save` **não** é.

---

### CLA-US-02 — Receber o e-mail com link de aceite ⭐ MVP

**História:** Como convidado, quero receber um e-mail com um link que me leve a criar meu acesso,
válido por tempo suficiente para eu agir.

**Acceptance Criteria:**

1. WHEN um convite é criado THEN o sistema SHALL buscar o template do cenário
   `onboarding.invite.accept` no locale `pt-BR` e enviar via `SesMailerService`.
2. THEN o corpo SHALL ter substituídas as variáveis `{{link_aceite}}`, `{{validade_dias}}`,
   `{{nome_cliente}}` e `{{nome_quem_convidou}}`.
3. THEN `{{link_aceite}}` SHALL apontar para a URL pública do app com o token em claro, montada a
   partir de configuração — nunca de string literal no código.
4. WHEN o cenário não existe no banco THEN o default de `SCENARIO_DEFAULTS` é usado, nos três locales.
5. WHEN o envio falha THEN o convite **permanece criado** e a auditoria registra a falha; o item do
   lote não vira erro por causa do e-mail.
6. WHEN o token é persistido THEN apenas o **hash** vai ao banco; o valor em claro não é gravado nem
   aparece em log.

**Rastreia:** RN-CLA-009, 021, 026
**Independent Test:** mock do mailer recebe `bodyHtml` contendo o link e sem nenhuma das substrings
`{{`; a linha salva em `invitations` não contém o token em claro.

---

### CLA-US-03 — Aceitar o convite definindo nome e senha ⭐ MVP

**História:** Como convidado, quero abrir o link, informar meu nome e criar minha senha, e então
entrar na plataforma.

**Acceptance Criteria:**

1. WHEN abro `GET /app/invitations/:token` com token válido THEN recebo os dados para a tela:
   e-mail do convite, nome da organização e perfil — **sem** nenhum dado sensível da organização.
2. WHEN envio `POST /app/invitations/:token/accept` com nome e senha válidos THEN um `User` é criado
   com o perfil do convite, `status='active'`, senha em argon2id e `keycloakId: null`; o convite passa
   a `accepted` e o token é consumido.
3. WHEN reenvio o mesmo token depois de aceitar THEN a operação é recusada (uso único, RN-CLA-010).
4. WHEN a senha não atende à política (≥8 caracteres, 1 maiúscula, 1 número) THEN a operação é
   recusada com erro de validação — **decidido no backend**, não só na tela.
5. WHEN o token é inexistente, expirado, revogado ou já consumido THEN a resposta é **a mesma** nos
   quatro casos, orientando solicitar novo convite ao administrador da organização (RN-CLA-019).
6. WHEN não há assento livre na organização no momento do aceite THEN o aceite é recusado com
   mensagem que orienta procurar o administrador, e o evento é auditado (RN-CLA-016 / D11).
7. WHEN o aceite conclui THEN nenhuma sessão é emitida e a tela leva ao login com mensagem de
   sucesso (RN-CLA-017).
8. WHEN excedo o limite de tentativas nas rotas públicas THEN recebo resposta de rate limit
   (RN-CLA-020).
9. WHEN o aceite conclui THEN o novo usuário aparece na lista de usuários da organização e sai da
   listagem de pendentes.

**Rastreia:** RN-CLA-010, 015 a 020
**Independent Test:** `accept-invitation.usecase.spec.ts` — casos: sucesso; token expirado; token
revogado; token consumido; senha fraca; assento esgotado. Os quatro primeiros asserem **a mesma**
mensagem.

---

### CLA-US-04 — Listar convites pendentes, reenviar e revogar ⭐ MVP

**História:** Como `customer-admin`, quero ver os convites que ainda não foram aceitos e poder
reenviar ou cancelar cada um.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` WHEN abro a Visão geral THEN vejo, **em seção própria abaixo dos
   usuários**, os convites `pending` não expirados da minha organização, com e-mail, perfil e
   validade restante.
2. WHEN a organização não tem convite pendente THEN a seção não polui a tela (estado vazio discreto
   ou seção ausente).
3. WHEN reenvio um convite THEN um novo token é gerado, a validade volta a 7 dias, um novo e-mail é
   enviado, e o token anterior deixa de funcionar.
4. WHEN revogo um convite THEN ele sai da listagem, o assento é liberado e o link deixa de funcionar.
5. WHEN revogo ou reenvio THEN a listagem e o indicador de assentos refletem o resultado sem recarga
   de página.
6. WHEN a operação falha por regra de negócio THEN a mensagem do backend chega acionável à tela;
   falha inesperada usa a mensagem genérica de indisponibilidade.
7. WHEN tento reenviar ou revogar um convite de outra organização THEN a operação é recusada.

**Rastreia:** RN-CLA-011, 012, 024, 026
**Independent Test:** teste de componente da seção — reenviar chama a mutação e mostra a validade
reiniciada; revogar remove a linha e decrementa os assentos usados.

---

### CLA-US-05 — Bloqueio quando os assentos estão esgotados ⭐ MVP

**História:** Como `customer-admin`, quero entender por que não consigo convidar e o que fazer a
respeito, em vez de encontrar um botão que falha.

**Acceptance Criteria:**

1. WHEN assentos usados >= limite do plano THEN a ação de convidar aparece indisponível, com o motivo
   explicado no próprio lugar do clique.
2. THEN a mensagem SHALL oferecer caminho de contato para ampliar o plano (D4) e SHALL indicar a
   alternativa imediata de liberar assento removendo usuário ou revogando convite.
3. WHEN a organização está pausada THEN o motivo exibido continua sendo o atual
   (`Reative o cliente para convidar usuários`), sem ser substituído pela mensagem de assentos.
4. WHEN um convite é revogado ou expira e volta a haver assento THEN a ação de convidar volta a ficar
   disponível sem recarga de página.
5. WHEN o backend recusa por `SEATS_LIMIT_EXCEEDED` mesmo assim THEN a mensagem do backend chega à
   tela — o bloqueio na UI é conveniência, nunca a única barreira (NFR-OAM-003).

**Rastreia:** RN-CLA-025, 007
**Independent Test:** teste de componente com `seatsUsed === seatsLimit` — ação indisponível, motivo
e caminho de contato presentes.

---

### CLA-US-06 — Convite expira em 7 dias e libera o assento ⭐ MVP

**História:** Como `customer-admin`, quero que um convite não aceito deixe de consumir meu assento,
para que um endereço errado não custe uma licença para sempre.

**Acceptance Criteria:**

1. WHEN `expires_at <= now()` THEN o convite não é contado nos assentos usados.
2. WHEN `expires_at <= now()` THEN o convite não aparece na listagem de pendentes.
3. WHEN `expires_at <= now()` THEN o link recusa o aceite (RN-CLA-019).
4. WHEN o convite expira THEN o assento fica livre **sem** intervenção humana e **sem** job agendado.
5. WHEN convido novamente um e-mail cujo convite expirou THEN um convite novo é criado — não é
   `duplicate` (RN-CLA-013 vale para pendente **não expirado**).

**Rastreia:** RN-CLA-004, 005, 006
**Independent Test:** teste do repositório e do use case com clock injetado — `expires_at` no passado
não entra na contagem nem na listagem, e o mesmo e-mail pode ser convidado de novo.

---

### CLA-US-07 — Convites visíveis no drill-in MJV

**História:** Como `mjv-admin`, quero ver e gerenciar os convites que crio pelo drill-in do cliente,
para não perder o rastro do que enviei.

**Acceptance Criteria:**

1. GIVEN que sou `mjv-admin` no drill-in de um cliente WHEN abro a tela THEN vejo a mesma seção de
   convites pendentes daquele cliente, com reenviar e revogar.
2. WHEN convido pelo drill-in um e-mail não-MJV THEN o fluxo é o mesmo da CLA-US-01 (convite, não
   `User pending`).
3. WHEN convido pelo drill-in um `@mjv.com.br` THEN o comportamento é **idêntico ao atual**:
   `MjvAssignment`, e-mail do cenário `onboarding.invite.mjv_member`, sem convite (RN-CLA-022).
4. WHEN sou `mjv-member` THEN opero nos clientes do meu escopo, com o comportamento atual preservado.

**Rastreia:** RN-CLA-022, 024, D12
**Independent Test:** `customer-members.controller.spec.ts` — os testes do ramo MJV permanecem verdes
**sem edição de asserção**; teste novo cobre a listagem por `:customerId`.

---

### CLA-US-08 — Convites legados deixam de ocupar assento

**História:** Como responsável pela plataforma, quero que os usuários pendentes criados pelo fluxo
antigo — que nunca vão conseguir entrar — parem de consumir assentos dos clientes.

**Acceptance Criteria:**

1. WHEN a migration roda THEN cada `User` com `status='pending'` gera uma `Invitation` já expirada,
   preservando e-mail, organização e perfil.
2. THEN o `User` pending correspondente é removido.
3. THEN os assentos ocupados por eles ficam livres.
4. WHEN a migration roda em base sem `User` pending THEN nada acontece e ela conclui.
5. WHEN a migration roda THEN nenhum usuário `active`, `disabled` ou `removed` é tocado.

**Rastreia:** RN-CLA-005, D6
**Independent Test:** teste de migration/repositório — base com 2 pending + 3 active resulta em 2
`invitations` expiradas, 0 pending e os 3 active intactos.

---

## Edge Cases

| Caso | Comportamento esperado |
| --- | --- |
| Plano rebaixado entre o convite e o aceite | Aceite recusado com mensagem acionável e evento auditado (D11). É a consequência aceita da decisão de preservar o teto contratual. |
| Convite pendente para e-mail que depois é convidado por outra organização | O convite da segunda organização é recusado se o e-mail já for **usuário** de outra (RN-CLA-014). Dois convites pendentes em organizações distintas para um e-mail sem usuário são permitidos; o primeiro aceite cria o usuário e o segundo cai na recusa de "já cadastrado em outro cliente". |
| Convite para o perfil `customer-admin` aceito quando a organização não tem outro admin | Permitido — a regra de "último admin ativo" restringe rebaixar/remover, não criar. |
| Convite revogado e o mesmo e-mail convidado de novo | Permitido: o revogado não conta como pendente (RN-CLA-013). |
| Reenvio repetido em sequência | Cada reenvio rotaciona o token e reinicia os 7 dias. Sujeito ao rate limit da rota autenticada; sem cooldown de negócio nesta entrega. |
| Organização pausada no momento do aceite | Fora do escopo desta entrega: o aceite avalia token e assento. O bloqueio de acesso de organização pausada é responsabilidade do login, comportamento atual. |
| `seatsLimit` nulo com convites pendentes | Sem limite; a tela mostra usados sem denominador, como hoje. |
| Token com formato inválido na URL | Mesma resposta única da RN-CLA-019 — sem 404 distinto que revele formato válido. |
| Convidado abre o link já autenticado como outro usuário | A rota é pública e não depende de sessão; o aceite não altera a sessão corrente (D10). |
| Lote com um item duplicado e outros válidos | O limite de assentos é avaliado sobre o lote inteiro antes de qualquer criação; itens duplicados voltam individualmente e os válidos são criados. |

---

## Non-Functional Requirements

| Código | Requisito |
| --- | --- |
| NFR-CLA-001 | O token tem entropia de origem criptográfica e é comparado por hash. O valor em claro existe apenas no link do e-mail — nunca em banco, log ou resposta de listagem. |
| NFR-CLA-002 | As rotas públicas de convite têm rate limit por IP e por token, no padrão já estabelecido na `api-auth` (`ThrottlerModule.forRoot` + `@UseGuards(ThrottlerGuard)` apenas nas rotas sensíveis, sem guard global). |
| NFR-CLA-003 | A política de senha é decidida no backend; a validação na tela é conveniência. A regra é única na plataforma — divergir de `password-strength.ts` é defeito. |
| NFR-CLA-004 | Nenhuma resposta carrega rota interna, nome de serviço interno, status de upstream, corpo de upstream ou stack (herda NFR-OAM-002 / `SERVICE_UNSTABLE_MESSAGE`). |
| NFR-CLA-005 | A URL pública do app vem de configuração validada no boot, com default de desenvolvimento — no padrão de `apps/api-app/src/config/env.ts`. Nenhuma URL de ambiente fica literal no código. |
| NFR-CLA-006 | A expiração é determinística sob teste: o tempo é injetado, nunca lido direto de `Date.now()` dentro da regra. |
| NFR-CLA-007 | Nenhuma tela renderiza dados de `MOCK_*` (herda NFR-OAM-004). |
| NFR-CLA-008 | A cobertura unitária da `api-app` não regride (base 86,63%). |

---

## Contratos afetados

### Resposta do convite — muda para os dois consumidores

`InviteResultStatus` ganha `'invited'` para o ramo de cliente, em lugar de `'created'`.
`'provisioned_pending'` deixa de ser produzido. Os tipos precisam acompanhar em:

- `apps/web/src/features/settings/hooks/use-org-access.ts:42-46` (`InviteResultItem`)
- `apps/web/src/features/tenants/hooks/use-customer-members.ts` (mesmo tipo, drill-in MJV)

### Rotas novas

| Método | Rota | Auth | Perfil |
| --- | --- | --- | --- |
| `GET` | `/app/admin/organization/invitations` | sessão | `customer-admin` (self-scoped) |
| `GET` | `/app/admin/customers/:customerId/invitations` | sessão | `mjv-admin`, `mjv-member`, `customer-admin` via `@ManagedCustomerId()` |
| `POST` | `/app/admin/customers/:customerId/invitations/:id/resend` | sessão | idem |
| `DELETE` | `/app/admin/customers/:customerId/invitations/:id` | sessão | idem |
| `GET` | `/app/invitations/:token` | **pública** | — |
| `POST` | `/app/invitations/:token/accept` | **pública** | — |

> A rota pública precisa ficar alcançável pela superfície externa do gateway. O bloqueio existente
> cobre `/app/internal/*` (`api-gateway/src/app.ts:72`) e **não** afeta `/app/invitations/*`, mas isso
> deve ser verificado na entrega, não presumido.

### DTO de convite

`InviteMembersSchema` (`invite-members.dto.ts`) — `name` deixa de ser obrigatório para o ramo de
cliente (D7). O ramo MJV continua precisando de nome; a validação passa a ser condicional ou o nome
passa a ser opcional com o fallback atual (`email.split('@')[0]`) no ramo MJV.

### Cenário de e-mail novo

```
scenarioId: 'onboarding.invite.accept'
locales: pt-BR, en, es
variáveis: {{link_aceite}}, {{validade_dias}}, {{nome_cliente}}, {{nome_quem_convidou}}
```

Registrar em `scenario-defaults.ts`, `seed.ts` e na declaração de variáveis do editor
(`apps/web/src/features/settings/lib/email-scenarios.ts`). Os cenários
`onboarding.invite.customer_member`, `...customer_admin` e `...mjv_member` ficam **intocados** (D8).

---

## Traceability

| Requisito | User Story | Verificação |
| --- | --- | --- |
| RN-CLA-001 | CLA-US-01 | Use case de convite salva `Invitation` e não `User` |
| RN-CLA-002 | CLA-US-01 | Convite com perfil Admin resulta em `role='customer-admin'` |
| RN-CLA-003 | CLA-US-01, 03 | DTO aceita convite sem nome; aceite exige nome |
| RN-CLA-004 | CLA-US-02, 06 | `expires_at` = criação + 7d; reenvio reinicia |
| RN-CLA-005 | CLA-US-01, 04, 06, 08 | Contagem de assentos com pendente, expirado, revogado e aceito |
| RN-CLA-006 | CLA-US-06 | Teste com clock injetado |
| RN-CLA-007 | CLA-US-01 | Lote acima do limite recusado por inteiro, nada criado |
| RN-CLA-008 | CLA-US-01 | `seatsLimit` nulo não aplica limite |
| RN-CLA-009 | CLA-US-02 | Linha salva não contém token em claro; log não contém token |
| RN-CLA-010 | CLA-US-03 | Segundo aceite com o mesmo token é recusado |
| RN-CLA-011 | CLA-US-04 | Reenvio invalida o token anterior |
| RN-CLA-012 | CLA-US-04 | Revogação libera assento e invalida o link |
| RN-CLA-013 | CLA-US-01, 06 | `duplicate` para pendente válido; permitido para expirado/revogado |
| RN-CLA-014 | CLA-US-01 | Mensagem de outra organização preservada |
| RN-CLA-015 | CLA-US-03 | `User` criado com perfil, argon2id, `active`, `keycloakId: null` |
| RN-CLA-016 | CLA-US-03 | Aceite sem assento é recusado e auditado |
| RN-CLA-017 | CLA-US-03 | Resposta do aceite não contém token de sessão nem `Set-Cookie` |
| RN-CLA-018 | CLA-US-03 | Senha fraca recusada no backend |
| RN-CLA-019 | CLA-US-03, 06 | Quatro causas de falha, uma única mensagem |
| RN-CLA-020 | CLA-US-03 | Teste de rate limit nas rotas públicas |
| RN-CLA-021 | CLA-US-01, 02, 04 | Eventos de auditoria por criar/reenviar/revogar/aceitar; falha de e-mail não reverte |
| RN-CLA-022 | CLA-US-07 | Testes do ramo MJV verdes sem edição de asserção |
| RN-CLA-023 | CLA-US-01 | `customer-admin` convidando `@mjv.com.br` é recusado |
| RN-CLA-024 | CLA-US-04, 07 | Reenvio/revogação cross-tenant recusados |
| RN-CLA-025 | CLA-US-05 | Componente com assentos esgotados mostra motivo e caminho de contato |
| RN-CLA-026 | todas | Asserção de substrings proibidas nas respostas de erro |
| NFR-CLA-001..008 | — | Ver a seção de NFR; cada uma tem verificação própria na entrega |

---

## Success Criteria

- [ ] Convite de e-mail novo: o convidado recebe e-mail, abre o link, define nome e senha, entra pelo
      login e aparece na lista de usuários da organização
- [ ] Nenhum `User` é criado antes do aceite
- [ ] Convite pendente ocupa assento; revogado, expirado e aceito não
- [ ] Reenviar invalida o link anterior e reinicia os 7 dias
- [ ] Token expirado, revogado, consumido e inexistente produzem a mesma mensagem
- [ ] Assentos esgotados: ação indisponível, com motivo e caminho de contato
- [ ] Drill-in MJV: convite de `@mjv.com.br` inalterado; convite de e-mail de cliente segue o fluxo novo
- [ ] Migration libera os assentos dos pendentes legados
- [ ] Nenhuma resposta contém rota interna, status de upstream ou stack

## Gates

```bash
pnpm --filter api-app typecheck
pnpm --filter api-app test
pnpm --filter web typecheck
pnpm --filter web test
```

- `typecheck` verde nos dois apps — atenção: a mudança de `InviteResultStatus` toca os dois hooks do front.
- Suítes verdes, **sem** contagem de falha nova.
- Cobertura unitária da `api-app` não regride (base 86,63%).
- Verificação manual do front conforme o portão da skill `aira-front` (substitui o CI).
