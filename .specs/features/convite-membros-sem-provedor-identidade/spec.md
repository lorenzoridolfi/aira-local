# Convite de membros sem provedor de identidade — Especificação

**Status:** Aprovada — em execução (branch `fix/convite-membros-sem-provedor-identidade`)
**Tipo:** Medium/Large — 1 porta, 1 client, 3 use cases, 3 chamadas quebradas
**Criada:** 2026-08-18
**Serviço:** `apps/api-app`
**Endpoint reportado:** `POST /api/app/admin/customers/{customerId}/members/invite`

---

## Problem Statement

O convite de membros falha para **todo** e-mail não-MJV, devolvendo ao cliente:

```json
[{ "email": "uat@uatmjv.com.br", "status": "error",
   "error": "Falha ao provisionar admin no Keycloak (404): {\"message\":\"Cannot POST /auth/internal/roles/users/provision-admin\",\"error\":\"Not Found\",\"statusCode\":404}" }]
```

São **três defeitos empilhados**, e o 404 é o menos importante dos três.

### 1. O Keycloak não existe mais — a dependência é código morto

A feature `.specs/features/remover-keycloak` foi executada e mergeada em `develop`
(commit `4e9af1ff`). As rotas `/internal/roles/*` do `api-auth` viraram **stub 501**,
preservadas apenas como contrato para uma futura reimplementação
(`apps/api-auth/src/presentation/internal/internal-roles.controller.ts:34-44`):

```ts
@Controller('internal/roles')
@UseGuards(InternalTokenGuard)
export class InternalRolesController {
  @Post('users/provision-admin')
  provisionAdmin(): never { throw new NotImplementedException(ROLES_REIMPL_MESSAGE); }
}
```

A própria SUMMARY daquela entrega já previu esta consequência, textualmente:
*"api-app → api-auth `/internal/roles/*` → 501 (api-app intocada)"* — a `api-app` estava
fora do escopo por decisão D4. Esta spec paga essa dívida.

### 2. O prefixo da URL está errado — por isso vem 404, não 501

`AuthProvisionClient` monta a URL como
`${env.API_AUTH_URL}/internal/roles/users/provision-admin`
(`apps/api-app/src/infrastructure/auth/auth-provision.client.ts:12`).

Em dev/homolog o secret traz `API_AUTH_URL = https://aira-plataform-gateway.mjvmobile.com.br/api/auth`
(`docs/infra/aws-trace-dev-2026-06-17.md:295`). O gateway repassa `/auth` **mantendo o prefixo**
(`apps/api-gateway/src/app.ts:145-147`, `rewritePrefix: '/auth'`), então o container do `api-auth`
recebe `POST /auth/internal/roles/users/provision-admin` — e o `InternalRolesController` está
montado na **raiz** (`@Controller('internal/roles')`, sem prefixo global: `apps/api-auth/src/main.ts`
não chama `setGlobalPrefix`). Daí o `Cannot POST` do Express.

> É o mesmo defeito estrutural já documentado para o readiness do gateway no trace de dev
> (`docs/infra/aws-trace-dev-2026-06-17.md:333`): o container do `api-app` tira `/api/app`
> inteiro, o do `api-auth` tira só `/api`.

**Consertar a URL não resolve nada** — só troca `404 Not Found` por `501 Not Implemented`.
Por isso esta spec **não** trata a URL como a correção; trata como ruído de diagnóstico.

### 3. A arquitetura inverteu — a `api-app` já é a dona dos usuários

Depois da reimplementação da auth, quem guarda usuário, senha e papel é a **própria `api-app`**:

| Fato | Evidência |
|---|---|
| A `api-app` expõe o contrato interno de usuários | `apps/api-app/src/presentation/users/users.controller.ts:27` — `@Controller('internal/users')` com `provision`, `verify-credentials`, `by-email` |
| A senha vive na `api-app`, em argon2id | `apps/api-app/src/infrastructure/users/password.service.ts:11` |
| É o `api-auth` que chama a `api-app` (e não o contrário) | `apps/api-auth/src/domain/ports/app-provision.port.ts` — `IAppUserPort` |
| Membro de cliente **é** uma linha em `User` | `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts` — todo o repositório opera sobre `prisma.user` |
| `keycloakId` é nulável | `apps/api-app/prisma/schema.prisma:54` — `keycloakId String? @unique @map("keycloak_id")` |

Ou seja: `memberRepo.save(member)` **já cria o usuário**. A chamada de provisionamento não
cria nada que a `api-app` não crie sozinha — ela só devolve `keycloakId`, `tempPassword` e
`resetLink`, todos hoje inalcançáveis.

### 4. A mensagem de erro vaza detalhe interno para o cliente

O `error` devolvido carrega o **path interno**, o **status do upstream** e o **corpo bruto** do
serviço interno (`auth-provision.client.ts:29`). O consumidor da API aprende o desenho interno
da plataforma a partir de uma falha.

### Alcance

Três chamadas partem da mesma porta quebrada:

| # | Chamador | Linha | Estado hoje |
|---|---|---|---|
| C1 | `InviteCustomerMembersUseCase` (não-MJV) | `invite-customer-members.usecase.ts:104` | **quebrado, visível ao cliente** — o `error` do print |
| C2 | `InviteCustomerMembersUseCase` (MJV sem cadastro) | `invite-customer-members.usecase.ts:178` | **quebrado, visível ao cliente** |
| C3 | `ProvisionCustomerAdminUseCase` (`POST /admin/customers`) | `provision-customer-admin.usecase.ts:36` | **quebrado** — a criação de cliente com admin falha inteira |
| C4 | `UpdateMjvMemberRoleUseCase` → `AuthRolesClient` | `update-mjv-member-role.usecase.ts:52-61` | **já tolerante** — dentro de `try/catch` e só executa se `findKeycloakId` devolver valor |

---

## Goals

- [ ] `POST /admin/customers/{id}/members/invite` cria o membro **com sucesso** quando não há
      provedor de identidade disponível — que é o estado permanente da plataforma hoje
- [ ] Nenhuma resposta do endpoint carrega path interno, status de upstream ou corpo bruto de
      serviço interno
- [ ] Erro inesperado no endpoint devolve mensagem de instabilidade — e o time é **de fato**
      informado (log estruturado + auditoria), para que a mensagem não seja falsa
- [ ] `POST /admin/customers` (criação de cliente com admin) volta a funcionar
- [ ] O contrato com o `api-auth` permanece de pé para a reimplementação futura (nada é apagado)

## Out of Scope

| Item | Razão |
|---|---|
| Reimplementar `/internal/roles/*` no `api-auth` | É a spec de reimplementação da auth, já listada como follow-up em `remover-keycloak/SUMMARY.md`. Aqui a `api-app` só passa a **tolerar** a ausência |
| Reimplementar `/auth/forgot-password` e `/auth/reset-password` | Hoje são stub 501 (`api-auth/src/presentation/auth/auth.controller.ts:256-263`). Sem eles não há como o convidado definir senha — ver **Consequências conhecidas** |
| Corrigir `API_AUTH_URL` no Secret Manager / alinhar o strip de prefixo do container do `api-auth` | Infra, e **não corrige o defeito** (404 → 501). Fica como follow-up operacional registrado no STATE.md |
| Remover a porta `IUserProvisionPort` e o `AuthProvisionClient` | Decisão D1 do usuário: tolerar em runtime, preservando o contrato |
| Front (`apps/web`) | Nenhum consumidor do endpoint foi encontrado em `apps/web/src` — a chamada é feita fora do repo hoje |
| `api-gateway`, `api-personas` | Não participam do defeito |

---

## Decisões do usuário (travadas)

| # | Decisão | Consequência |
|---|---|---|
| **D1** | **Tolerar em runtime.** A chamada ao provedor continua sendo feita. Quando o provedor **não é identificado**, loga e segue sem provisionar; quando responde 200, usa `keycloakId`/`tempPassword`/`resetLink` normalmente | Contrato preservado para a reimplementação; a feature volta a funcionar sem esperar por ela |
| **D2** | **Não enviar e-mail de convite** quando não houve provisionamento | Sem `tempPassword`/`resetLink` não há o que comunicar; o e-mail fica registrado como não enviado no audit interno |
| **D3** | **Erro por item, mantendo o 400 do controller.** O array por e-mail continua; item com erro inesperado leva a mensagem genérica de instabilidade. Erros de negócio preservam a mensagem específica de hoje | Resultado parcial preservado: 3 convites válidos + 1 com falha continuam devolvendo os 3 criados |
| **D4** | **Cobrir os três pontos** — invite, `provision-customer-admin` e o swap de papel | C4 já é tolerante; entra como verificação, não como mudança de comportamento |

## Decisão OD1 — RESOLVIDA (A)

**OD1 — o que fazer com o convite MJV (C2) quando não há provedor.**

Hoje, para um e-mail `@mjv.com.br` **sem usuário cadastrado**, o fluxo *não grava nada na
`api-app`*: ele delega a criação da conta ao Keycloak e devolve `provisioned_pending` com o aviso
*"Conta criada no Keycloak. O vínculo será registrado no primeiro login do usuário."*
(`invite-customer-members.usecase.ts:176-189`). Sob D1, "desconsiderar o provedor" nesse ramo
deixa **nada feito** — e devolver `provisioned_pending` seria uma mentira ao chamador.

- **Recomendação (A):** criar o usuário MJV **localmente** via `UserRepository`, com
  `appRole: 'mjv-member'` e `keycloakId: null`, e então seguir o caminho normal
  (`MjvAssignment`). É coerente com o fato 3 — a `api-app` é a fonte de verdade de usuários — e
  faz o próximo convite do mesmo e-mail cair no ramo "usuário existe".
- Alternativa (B): manter o ramo intocado e devolver `status: 'error'` com mensagem de negócio
  ("Não é possível convidar usuário MJV ainda não cadastrado"). Mais conservador; o convite MJV
  segue inoperante até a reimplementação da auth.

> **RESOLVIDA em 2026-08-18: OD1 = A.** O usuário escolheu criar o usuário MJV localmente.
> `CPI-05` e `CPI-06` valem como escritos; a task T4 do `tasks.md` está no escopo.

---

## Contrato novo da porta de provisionamento

`IUserProvisionPort.provisionAdminUser` passa a devolver um resultado **discriminado**, em vez de
lançar em qualquer falha (`apps/api-app/src/application/ports/user-provision.port.ts`):

```ts
export type AdminProvisionOutcome =
  | { provisioned: true; keycloakId: string; tempPassword: string; resetLink: string }
  | { provisioned: false; reason: 'provider-unavailable' };
```

Classificação, feita **no client** (`AuthProvisionClient`), não nos use cases:

| Sinal do upstream | Classificação | Efeito |
|---|---|---|
| `404` (rota inexistente), `501` (stub Not Implemented) | provedor **não identificado** | `{ provisioned: false }` |
| `502`, `503`, `504` | provedor **não identificado** | `{ provisioned: false }` |
| Falha de rede / DNS / timeout (`fetch` lança) | provedor **não identificado** | `{ provisioned: false }` |
| `200` | provisionado | `{ provisioned: true, ... }` |
| Qualquer outro (`400`, `401`, `403`, `409`, `500`, resposta ilegível) | **erro inesperado** | **lança** — vira mensagem de instabilidade (CPI-07) |

---

## User Stories

### P1: Convidar membro de cliente sem provedor de identidade ⭐ MVP

**User Story**: Como `mjv-admin`/`customer-admin`, quero convidar um membro e vê-lo criado,
mesmo com o provisionamento de identidade fora do ar, para que o cadastro do cliente não fique
travado por uma dependência que a plataforma nem tem mais.

**Acceptance Criteria**:

1. WHEN o provedor responde `404`, `501`, `502`, `503`, `504` ou a chamada falha por rede
   THEN o convite SHALL prosseguir e devolver `status: 'created'` com `memberId`
2. WHEN o convite prossegue sem provisionamento THEN o membro SHALL ser gravado com
   `keycloakId: null` (a coluna já é nulável — `schema.prisma:54`)
3. WHEN o convite prossegue sem provisionamento THEN **nenhum e-mail** SHALL ser enviado (D2)
4. WHEN o convite prossegue sem provisionamento THEN um evento de auditoria interna SHALL ser
   gravado com `severity: 'warning'` registrando que o convite foi criado sem provisionamento e
   sem e-mail
5. WHEN o provedor responde `200` THEN o comportamento atual SHALL permanecer **idêntico**:
   `assignKeycloakId`, e-mail de convite com senha temporária e link, 2 eventos de auditoria

**Independent Test**: `invite-customer-members.usecase.spec.ts` — com o mock do
`IUserProvisionPort` devolvendo `{ provisioned: false, reason: 'provider-unavailable' }`, o
resultado é `created`, `mailer.sendWelcomeEmail` **não** é chamado e o audit recebe o evento de
warning; com `{ provisioned: true, ... }`, os testes existentes de linha 197/312/323 seguem verdes.

---

### P1: Nenhum detalhe interno na resposta ⭐ MVP

**User Story**: Como responsável pela plataforma, quero que uma falha do endpoint não ensine o
desenho interno a quem chamou.

**Acceptance Criteria**:

1. WHEN qualquer item do lote falha por erro **inesperado** THEN o campo `error` daquele item
   SHALL ser exatamente `Serviço temporariamente instável. O time responsável já foi informado.`
2. WHEN um item falha THEN a resposta SHALL NOT conter path de rota interna, nome de serviço
   interno, status HTTP de upstream, corpo de resposta de upstream ou stack trace
3. WHEN um item falha por regra de **negócio** THEN a mensagem específica de hoje SHALL ser
   preservada — `Usuário já está cadastrado em outro cliente`,
   `E-mail não pertence a usuário interno MJV`, `Usuário MJV já está associado a este cliente`
4. WHEN o lote tem ao menos um item com erro THEN o status HTTP SHALL continuar `400`, e `201`
   quando não há erro (comportamento atual de `customer-members.controller.ts:52-54`)

**Independent Test**: `invite-customer-members.usecase.spec.ts` — o teste de linha 353
("deve retornar status error quando provisionamento KC falha") passa a asserir a mensagem
genérica e a **ausência** das substrings `provision-admin`, `Keycloak`, `api-auth`, `404`, `501`.

---

### P1: O time é de fato informado ⭐ MVP

**User Story**: Como plantonista, quero que a mensagem "o time responsável já foi informado"
corresponda a um registro que eu consiga achar, para que ela não seja uma frase decorativa.

**Acceptance Criteria**:

1. WHEN um erro inesperado ocorre THEN um log estruturado SHALL ser emitido em nível `error`
   com, no mínimo: `event`, `customerId`, `email`, `reason` — e SHALL NOT conter senha, hash,
   token interno ou credencial
2. WHEN um erro inesperado ocorre THEN um evento de auditoria interna SHALL ser gravado com
   `severity: 'error'`, atrelado ao `tenantId` do cliente
3. WHEN o provedor não é identificado (caminho tolerado, CPI-01) THEN o nível SHALL ser `warn`,
   não `error` — é o estado esperado da plataforma hoje, não incidente

**Independent Test**: `invite-customer-members.usecase.spec.ts` — espiar o logger e o
`auditRepo.save`, asserindo nível e presença/ausência de campos.

---

### P2: Criação de cliente com admin volta a funcionar

**User Story**: Como `mjv-admin`, quero criar um cliente com o admin dele, para que o onboarding
não dependa de um provedor removido.

**Acceptance Criteria**:

1. WHEN `ProvisionCustomerAdminUseCase` roda sem provedor identificado THEN o usuário admin
   SHALL ser criado via `userRepo` com `keycloakId: null` e o caso SHALL devolver
   `status: 'created' | 'existing'` sem lançar
2. WHEN não houve provisionamento THEN o e-mail de boas-vindas SHALL NOT ser enviado (D2)
3. WHEN o provedor responde `200` THEN o comportamento atual SHALL permanecer idêntico

> ⚠️ `UserRepository.createForTenant` hoje exige `keycloakId: string`
> (`user.repository.ts:134-140`) e faz `findUnique({ where: { keycloakId } })` **antes** do
> insert. A assinatura precisa aceitar `string | null` e pular o lookup quando `null` — senão o
> Prisma faria lookup por `null` e casaria com qualquer usuário sem provedor.

**Independent Test**: `provision-customer-admin.usecase.spec.ts` — o teste de linha 189
("Keycloak fora do ar") passa a asserir sucesso com `keycloakId: null` e mailer não chamado.

---

### P3: Swap de papel permanece tolerante

**User Story**: Como `mjv-admin`, quero trocar o papel de um membro MJV sem que a ausência do
provedor derrube a operação.

**Acceptance Criteria**:

1. WHEN o membro tem `keycloakId: null` THEN `swapMemberRole` SHALL NOT ser chamado
   (comportamento atual — `update-mjv-member-role.usecase.ts:53-55`)
2. WHEN `swapMemberRole` falha THEN a troca de papel SHALL ser concluída assim mesmo, com
   `logger.warn` (comportamento atual, linhas 57-61)
3. WHEN o log é emitido THEN ele SHALL NOT conter corpo bruto de upstream

**Independent Test**: teste de regressão em `update-mjv-member-role.usecase.spec.ts` — este
ramo é **verificação**, não mudança: se já passa, a task se resume a cobrir o caso.

---

## Requisitos

| ID | Requisito | Verificação |
|----|-----------|-------------|
| **CPI-01** | `IUserProvisionPort.provisionAdminUser` devolve `AdminProvisionOutcome` discriminado; `AuthProvisionClient` classifica `404/501/502/503/504`/falha de rede como `{ provisioned: false }` | `auth-provision.client.spec.ts` — um caso por status classificado, um caso de `fetch` que lança, um caso `200` |
| **CPI-02** | Convite de e-mail não-MJV conclui com `status: 'created'` e `keycloakId: null` quando o provedor não é identificado | `invite-customer-members.usecase.spec.ts` — novo teste "provedor indisponível → membro criado sem keycloakId" |
| **CPI-03** | Nenhum e-mail é enviado quando não houve provisionamento; audit `warning` registra o convite sem provisionamento | mesmo arquivo — asserir `mailer.sendWelcomeEmail` não chamado e o evento no `auditRepo` |
| **CPI-04** | Provedor respondendo `200` mantém comportamento idêntico ao de hoje | testes existentes das linhas 197, 312, 323 e 337 permanecem verdes **sem edição de asserção** |
| **CPI-05** | Convite MJV sem cadastro (OD1=A) cria o usuário localmente com `appRole: 'mjv-member'`, `keycloakId: null`, e segue para `MjvAssignment` | `invite-customer-members.usecase.spec.ts` — o teste da linha 371 muda de `provisioned_pending` para o novo contrato; teste da linha 464 idem |
| **CPI-06** | O `warning` de `provisioned_pending` deixa de citar Keycloak; se OD1=A, o status deixa de ser usado nesse ramo | grep de `Keycloak` em `apps/api-app/src/application/` restrito a nomes de campo histórico (`keycloakId`) |
| **CPI-07** | Erro inesperado em qualquer item devolve exatamente `Serviço temporariamente instável. O time responsável já foi informado.` | `invite-customer-members.usecase.spec.ts` — teste da linha 353 reescrito + asserção de ausência das substrings internas |
| **CPI-08** | Erros de negócio preservam suas mensagens atuais | testes das linhas 410 e 441 permanecem verdes sem edição |
| **CPI-09** | Erro inesperado emite log `error` estruturado e audit `severity: 'critical'`; caminho tolerado emite `warn` ⚠️ **SPEC_DEVIATION (18/08):** a spec pedia `severity: 'error'`, mas `InternalAuditSeverity` é `'info' \| 'warning' \| 'critical'` (`internal-audit.entity.ts:1`) — não existe `'error'`. Usado `'critical'`. | espião de logger + `auditRepo.save` nos testes do use case |
| **CPI-10** | `ProvisionCustomerAdminUseCase` conclui sem provedor, com `keycloakId: null` e sem e-mail | `provision-customer-admin.usecase.spec.ts` — teste da linha 189 reescrito |
| **CPI-11** | `UserRepository.createForTenant` aceita `keycloakId: string \| null` e **pula** o `findUnique` por `keycloakId` quando `null` | teste de repositório: dois usuários com `keycloakId: null` no mesmo tenant não colidem |
| **CPI-12** | Swap de papel segue tolerante e sem vazamento no log | `update-mjv-member-role.usecase.spec.ts` — teste de regressão |
| **CPI-13** | Status HTTP do endpoint inalterado: `201` sem erro, `400` com ao menos um erro | `customer-members.controller.spec.ts` — testes existentes verdes |
| **CPI-14** | Nenhuma resposta do endpoint contém path interno, nome de serviço interno, status de upstream, corpo de upstream ou stack | asserção de substrings proibidas nos testes de erro dos dois use cases |

---

## Consequências conhecidas (documentadas, esperadas)

1. **O convidado é criado, mas não consegue entrar com senha.** `/auth/forgot-password` e
   `/auth/reset-password` são stub `501` (`api-auth/src/presentation/auth/auth.controller.ts:256-263`)
   e não há endpoint de definição de senha na `api-app`. O acesso do convidado depende do
   **login Google** (`POST /auth/google`, funcional) ou da reimplementação da redefinição de senha.
   Esta spec **não** fecha essa lacuna — ela a torna visível em vez de mascará-la com um 404.
2. **Membros novos nascem com `keycloakId: null`.** É o esperado; a coluna já é nulável e o
   `LoginGoogle` popula o campo no primeiro login (é o `sub` do provedor —
   `api-auth/src/domain/ports/app-provision.port.ts`, comentário do `AppUser`).
3. **`API_AUTH_URL` continua errada em dev/homolog.** Depois desta entrega o sintoma some
   (o caminho é tolerado), o que **reduz a pressão** para corrigir o secret. Fica como follow-up
   operacional explícito, não como dívida silenciosa.
4. **O contrato `/internal/roles/*` continua de pé, sem implementação.** Por D1.

## Follow-up (fora desta entrega — registrar no STATE.md)

- Corrigir `API_AUTH_URL` no Secret Manager de dev/homolog **ou** alinhar o strip de prefixo do
  container do `api-auth` para `/api/auth` (mesma correção que destrava o readiness do gateway —
  `docs/infra/aws-trace-dev-2026-06-17.md:333,341`).
- Reimplementar redefinição de senha (`/auth/forgot-password`, `/auth/reset-password`) — sem ela
  o convite por e-mail/senha não fecha o ciclo.
- Reimplementar `/internal/roles/*` no `api-auth`, ou decidir aposentar a porta de vez.

## Gates

```bash
pnpm --filter api-app typecheck
pnpm --filter api-app test
```

- `typecheck` verde — atenção: `createForTenant` mudando de assinatura toca 2 chamadores.
- Suíte da `api-app` verde, **sem** contagem de falha nova.
- Cobertura da `api-app` não regride (base 86,63% unitário — ver
  `project_api_app_cobertura_unitaria_86`).
