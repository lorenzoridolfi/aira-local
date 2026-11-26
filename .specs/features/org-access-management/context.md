# Gestão de Acessos da Organização — Decisões de Área Cinzenta

Registro das escolhas que a spec assume. Cada decisão marca sua origem: **usuário** (definida
explicitamente nesta sessão) ou **assumida** (default do agente, com racional — confirmar com o PO
antes de fechar as tasks correspondentes).

---

## D1 — Customer Admin pode promover membro a Admin

**Origem:** usuário · 04/09/2026

**Decisão:** o `customer-admin` pode atribuir a role `customer-admin` a um `customer-member` da
sua própria organização.

**Contexto:** a RN-GMC-010 de [`gerenciar-membros-cliente`](../gerenciar-membros-cliente/spec.md)
diz "Admin Cliente pode atribuir somente a role `mjv-member`", e a implementação em
`update-customer-member-role.usecase.ts:24` segue essa regra à risca — com um teste fixando o
comportamento (`customer-members.controller.spec.ts:226`, rotulado "bloqueando escalonamento").

O efeito prático é duplamente invertido: o Customer Admin não consegue gerenciar as roles do
próprio time, e consegue conceder uma role **interna da MJV**. A RN-GMC-010 fica substituída pelo
par RN-OAM-006 + RN-OAM-008.

**Consequência para a segurança:** promover a `customer-admin` é escalonamento de privilégio por
definição, e passa a ser intencional. A contenção é o escopo: o alvo tem que ser um membro
`customer-*` da **mesma** organização do caller (RN-OAM-011), e as roles `mjv-*` seguem fechadas
(RN-OAM-008). O teste existente muda de asserção, não é apagado — passa a exigir 403 para
`mjv-admin`/`mjv-member` em vez de para `customer-admin`.

---

## D2 — Organização vem do token, não da URL

**Origem:** assumida

**Decisão:** para perfis `customer-*`, a organização de toda operação de gestão de acesso é
derivada do JWT. O `:customerId` da rota é ignorado para esses perfis, não validado contra o token.

**Alternativa descartada:** comparar `:customerId` com o `x-tenant-id` e devolver 403 na
divergência. Funciona, mas mantém o identificador na superfície: qualquer rota nova no controller
volta a nascer vulnerável, e a proteção depende de alguém lembrar de aplicá-la. Derivar do token
tira o parâmetro do alcance do cliente de uma vez.

**Por que existe a decisão:** hoje o `CustomerMembersController` escopa pelo parâmetro e valida só
role, e o `CustomerScopeGuard` — que existe exatamente para isso — está aplicado apenas a chat e
workspaces. Um `customer-admin` da organização A alcança membros da organização B trocando o id.

**Confirmar com o PO:** se o vazamento entre organizações já ocorreu em ambiente com dados reais,
isso vira incidente e a correção sai desta feature para um hotfix próprio.

---

## D3 — Desabilitar/reabilitar continua exclusivo do mjv-admin

**Origem:** assumida (preserva decisão de 2026-05-29 registrada em `gerenciar-membros-cliente`)

**Decisão:** o Customer Admin não desabilita nem reabilita membros. Para encerrar acesso, usa
remoção (soft delete).

**Racional:** as RN-GMC-008 e RN-GMC-011 já foram decididas em refinamento e não foram reabertas
pelo pedido desta sessão. Hoje o `customer-admin` alcança esses endpoints na prática, porque o
`@Roles` do controller é declarado no nível da classe — o que contraria a regra escrita. A feature
fecha essa brecha em vez de legitimá-la.

**Impacto se o PO discordar:** vira uma linha de `@Roles` por handler e um par de ações na UI.
Baixo custo para reverter.

---

## D4 — Feature flags por membro fora do MVP do Customer Admin

**Origem:** assumida

**Decisão:** o `FeatureToggleMatrix` por membro continua exclusivo do drill-in MJV.

**Racional:** flags por membro derivam do plano contratado, que o Customer Admin não controla.
Expor o toggle sem expor o plano produz uma tela onde o usuário desliga o que não consegue religar.
A US pede visualizar, adicionar/remover e atribuir admin — nada além disso.

> ⚠️ **SUPERADA em 21/09/2026** por `.specs/features/feature-flags-do-plano-na-lista-de-usuarios/`.
> A premissa era "sem expor o plano". A Visão geral passou a expor: a matriz lista só as tools que
> o plano inclui, e o backend recusa ligar o que está fora dele (`TOOL_NOT_IN_PLAN`). O que aparece
> na tela é, por construção, religável. O Customer Admin edita por uma rota **self-scoped**
> (`PATCH /admin/organization/members/:memberId/feature-flags`); o handler com `:customerId` do
> `CustomerMembersController` continua `@Roles('mjv-admin','mjv-member')`.

---

## D5 — Convite de e-mail `@mjv.com.br` não é do Customer Admin

**Origem:** assumida

**Decisão:** o Customer Admin não cria vínculo de consultor MJV na sua organização.

**Racional:** `invite-customer-members.usecase.ts` bifurca por domínio do e-mail: `@mjv.com.br`
vira `MjvAssignment` (vínculo interno), o resto vira membro do cliente. Essa bifurcação é operação
interna — o Customer Admin convidando um consultor decidiria alocação de time da MJV. Um e-mail
`@mjv.com.br` vindo de um caller `customer-admin` é recusado com erro de validação.

**Efeito colateral positivo:** o cálculo de assentos deixa de ter caminho onde o caller escolhe o
que conta como assento.

---

## D6 — Auto-rebaixamento é permitido quando há outro admin

**Origem:** assumida

**Decisão:** o Customer Admin pode rebaixar a si mesmo para `customer-member`, desde que exista
outro `customer-admin` ativo. A sessão perde o acesso à tela na navegação seguinte.

**Racional:** a regra que importa é "a organização nunca fica sem admin ativo" (RN-OAM-007), e ela
já cobre o caso perigoso. Proibir o auto-rebaixamento em cima disso adicionaria uma regra
específica de identidade sem proteger nada — quem quer sair da role tem o direito de sair, e quem
fica assume a gestão.

**Não incluído:** aviso de confirmação específico para o próprio usuário. A confirmação genérica de
troca de role já existe na UI.

---

## D7 — A leitura da própria organização reusa o overview existente

**Origem:** assumida

**Decisão:** a tela do Customer Admin passa a ler de uma variante self-scoped do
`GetCustomerOverviewUseCase`, em vez de um endpoint novo de listagem de membros.

**Racional:** `CustomerOverviewDto` já entrega, num payload só, exatamente o que a tela precisa:
`members` (com `lastAccessAt`, que a listagem de membros não tem), `kpis.membersUsed`,
`kpis.seatsLimit` e `plan`. Um endpoint novo de membros obrigaria a tela a compor duas chamadas e
ainda ficaria sem o último acesso. Detalhamento em [`design.md`](./design.md).

---

## D8 — Consultores MJV não aparecem na lista do Customer Admin

**Origem:** assumida

**Decisão:** a lista do Customer Admin traz apenas membros `customer-*`. Consultores MJV vinculados
à organização por `MjvAssignment` ficam de fora.

**Contexto:** o `GetCustomerOverviewUseCase` monta `members` juntando duas fontes — membros do
cliente e os `mjvAssignment`, estes com `source: 'mjv'`
(`get-customer-overview.usecase.ts:43-59`). O `OrganizationOverviewDto` de C4 filtra para
`source: 'customer'`.

**Racional:** o critério de aceite fala em "usuários da minha organização", e o Customer Admin não
tem nenhuma ação sobre um consultor MJV — não convida (D5), não altera role (RN-OAM-011), não
remove. Listá-los produziria linhas inertes, com o menu de ações vazio, e sugeriria um controle que
não existe. Consultores também não consomem assento
(`invite-customer-members.usecase.ts:70`), então não explicam o número exibido.

**Contra-argumento honesto:** "todos os usuários da organização" pode ser lido como transparência —
o cliente saber quem da MJV tem acesso à conta dele. Se o PO ler assim, a mudança é pequena: manter
`source: 'mjv'` no payload e renderizar essas linhas em modo somente leitura. Não altera nenhuma
regra de negócio desta spec, apenas o filtro em C4 e a coluna de ações.

---

## Achado fora de escopo — `kpis.membersUsed` diverge da regra de assentos

Registrado aqui porque foi descoberto ao desenhar C4 e afeta o painel MJV, não esta feature.

`kpis.membersUsed` é `t._count.users` (`prisma-tenant-usage.repository.ts:68`): contagem crua de
todos os usuários do tenant, sem filtro de status. O bloqueio do convite usa `countActiveByTenant`,
que conta `active` + `pending`. Um tenant com membros removidos ou desabilitados exibe no painel MJV
um número de assentos maior do que o que efetivamente bloqueia o convite.

Esta spec não consome `membersUsed` — o `seats.used` de C4 vem do `countActiveByTenant`, a mesma
função que decide. Corrigir o painel MJV é trabalho próprio.

---

## Pendências para o PO

| # | Pergunta | Bloqueia |
| --- | --- | --- |
| 1 | O vazamento cross-tenant (D2) já aconteceu em ambiente com dados reais de cliente? | Se sim, vira hotfix separado desta feature |
| 2 | D3 confirmado — Customer Admin realmente não desabilita membros, só remove? | Tasks de guarda por handler e ações da UI |
| 3 | D5 confirmado — Customer Admin não convida `@mjv.com.br`? | Validação no use case de convite |
| 4 | D8 — consultores MJV devem aparecer (somente leitura) na lista do Customer Admin? | Filtro do DTO em T8 e coluna de ações em T11 |
