# Convidar Membro do Cliente — Design

**Spec**: `.specs/features/convidar-membro-cliente/spec.md`
**Status**: Draft

---

## Architecture Overview

A feature é um **enriquecimento do use case existente** `InviteCustomerMembersUseCase`. Não cria novos
endpoints, não altera o contrato HTTP — só adiciona as etapas de provisionamento Keycloak, envio de
e-mail e auditoria ao fluxo já existente. O frontend ganha uma única condição adicional para desabilitar
o botão de convite.

```mermaid
sequenceDiagram
    participant UI as MembersList (web)
    participant Hook as useCustomerMembers
    participant Ctrl as CustomerMembersController
    participant UC as InviteCustomerMembersUseCase
    participant KC as AuthProvisionClient (api-auth)
    participant DB as PrismaDB
    participant Mailer as SesMailerService

    UI->>UI: botão desabilitado se memberCount >= seatsLimit
    UI->>Hook: onInvite(items)
    Hook->>Ctrl: POST /admin/customers/:id/members/invite
    Ctrl->>UC: execute({ customerId, members, callerRole, actorName })

    UC->>DB: findById(customerId) [inclui plan.seats]
    UC->>DB: countActiveByTenant(customerId)
    alt count + batch > seatsLimit
        UC-->>Ctrl: throw SeatLimitExceededError (422)
    end

    loop para cada item
        UC->>DB: existsByEmail(email, customerId)
        alt duplicado
            UC-->>UC: { status: 'duplicate' }
        else
            UC->>KC: provisionAdminUser(email, name, 'customer-member')
            KC-->>UC: { keycloakId, tempPassword, resetLink }
            UC->>DB: CustomerMember.create + assignKeycloakId → memberRepo.save
            UC->>DB: auditRepo.save('Membro convidado')
            UC->>DB: getMessage('onboarding.invite.customer_member')
            UC->>Mailer: sendWelcomeEmail(to, subject, bodyHtml)
            UC->>DB: auditRepo.save('E-mail enviado' | 'Falha no envio')
        end
    end

    UC-->>Ctrl: InviteResult[]
    Hook->>Hook: invalidate() → re-fetch membros
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Componente | Localização | Como reusar |
|---|---|---|
| `InviteCustomerMembersUseCase` | `application/customer-member/invite-customer-members.usecase.ts` | Estender — adicionar deps e etapas ao `execute()` |
| `CustomerMember` entity | `domain/customer-member/customer-member.entity.ts` | Adicionar método `assignKeycloakId` |
| `PrismaCustomerMemberRepository` | `infrastructure/persistence/prisma-customer-member.repository.ts` | Adicionar `countActiveByTenant` |
| `PrismaCustomerRepository` | `infrastructure/persistence/prisma-customer.repository.ts` | Estender `findById` para incluir `plan.seats` → `seatsLimit` |
| `AuthProvisionClient` | `infrastructure/auth/auth-provision.client.ts` | Injetar via `USER_PROVISION_PORT` (mesmo padrão de `CustomersModule`) |
| `GetMessageUseCase` | `application/email-template/get-message.usecase.ts` | Injetar diretamente como use case (provider do módulo) |
| `SesMailerService` / `MailerModule` | `infrastructure/mailer/` | Importar `MailerModule` no `CustomerMembersModule` |
| `InternalAudit` entity | `domain/internal-audit/internal-audit.entity.ts` | Mesmo padrão de `CreateCustomerUseCase` |
| `INTERNAL_AUDIT_REPOSITORY` | `infrastructure/persistence/persistence.module.ts` (já exportado) | Injetar via token no use case |
| `SCENARIO_DEFAULTS` | `application/email-template/scenario-defaults.ts` | Adicionar `onboarding.invite.customer_member` |
| `MemberEmailDuplicateError` | `domain/customer-member/customer-member.errors.ts` | Já existe — lançar em vez de retornar `{ status: 'duplicate' }` em batch com um único item |
| `createForTenant` / `CustomerMembersModule` | `presentation/admin/customer-members/customer-members.module.ts` | Atualizar imports/providers |

### Integration Points

| Sistema | Método | Já existe? |
|---|---|---|
| api-auth (`POST /internal/roles/users/provision-admin`) | `AuthProvisionClient.provisionAdminUser(email, name, role)` | ✓ |
| Keycloak (interno à api-auth) | Abstração via `AuthProvisionClient` | ✓ |
| SES SMTP | `SesMailerService.sendWelcomeEmail({ to, subject, bodyHtml })` | ✓ |
| Email templates DB | `GetMessageUseCase.execute({ scenarioId, locale })` | ✓ |
| Auditoria DB | `InternalAuditRepository.save(event)` | ✓ |

---

## Components

### 1. `CustomerMember` entity — novo método `assignKeycloakId`

- **Purpose**: Permitir setar o `keycloakId` após provisionamento externo (o KC é chamado antes do save).
- **Location**: `apps/api-app/src/domain/customer-member/customer-member.entity.ts`
- **Interface nova**:
  ```typescript
  assignKeycloakId(keycloakId: string): void
  ```
- **Motivo**: O `create()` não pode receber `keycloakId` porque o id só existe após a chamada à api-auth,
  que acontece depois da criação da entidade. Setter explícito é mais limpo do que recriar a entidade.
- **Reuses**: Padrão dos outros setters (`updateRole`, `disable`, `enable`).

---

### 2. `CustomerMemberRepository` — novo método `countActiveByTenant`

- **Purpose**: Contar membros ativos (status `active` ou `pending`) do tenant para verificar o cap de assentos.
- **Location**: `apps/api-app/src/domain/customer-member/customer-member.repository.ts` (interface) + `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts` (impl)
- **Interface nova**:
  ```typescript
  countActiveByTenant(tenantId: string): Promise<number>
  ```
- **Implementação Prisma**:
  ```typescript
  // prisma-customer-member.repository.ts
  async countActiveByTenant(tenantId: string): Promise<number> {
    return this.prisma.user.count({
      where: { tenantId, status: { in: ['active', 'pending'] } },
    });
  }
  ```
- **Reuses**: Mesma tabela/modelo `User` já usada em `findAllByTenant`.

---

### 3. `PrismaCustomerRepository.findById` — estender com plan join

- **Purpose**: Incluir `seatsLimit` (de `plan.seats`) no resultado do `findById`, como já ocorre no `findAll`.
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-customer.repository.ts`
- **Mudança**: Adicionar `include: { plan: { select: { seats: true } } }` ao `findUnique` e mapear `seatsLimit: row.plan?.seats ?? null` no `CustomerAccount.reconstitute`.
- **Impacto**: Todos os callers de `findById` passam a ter `customer.seatsLimit` disponível (era `undefined`; agora pode ser `number | null`). Não é breaking — callers que não usam o campo ignoram.
- **Motivo preferido sobre `findByIdWithPlan`**: Evita duplicação da lógica de reconstitute; um único método de lookup consistente.

---

### 4. `SeatLimitExceededError` — novo erro de domínio

- **Purpose**: Sinalizar que o batch de convite ultrapassa o cap de assentos do plano.
- **Location**: `apps/api-app/src/domain/customer-member/customer-member.errors.ts`
- **Interface**:
  ```typescript
  export class SeatLimitExceededError extends DomainError {
    readonly code = 'SEATS_LIMIT_EXCEEDED';
    readonly httpStatus = 422;
    constructor() { super('Limite de assentos do plano atingido'); }
  }
  ```
- **Reuses**: Padrão dos outros `DomainError` nesse arquivo.

---

### 5. `InviteCustomerMembersUseCase` — reescrever `execute()`

- **Purpose**: Orquestrar o fluxo completo de convite (cap check → KC → DB → email → audit).
- **Location**: `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`
- **Novas dependências injetadas**:
  ```typescript
  @Inject(USER_PROVISION_PORT)     private readonly authProvision: IUserProvisionPort
  @Inject(MAILER_SERVICE)          private readonly mailer: IMailerService
  @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository
  private readonly getMessage: GetMessageUseCase  // injeção direta por classe
  ```
- **Input atualizado**:
  ```typescript
  export interface InviteCustomerMembersInput {
    customerId: string;
    members: InviteItem[];
    callerRole: string;
    actorName?: string;   // novo — para auditoria
  }
  ```
- **Lógica do `execute()`**:
  ```
  1. customer = findById(customerId) → NotFoundError se null
  2. activeCount = countActiveByTenant(customerId)
  3. Se seatsLimit != null E (activeCount + members.length) > seatsLimit → throw SeatLimitExceededError
  4. Para cada item:
     a. existsByEmail → { status: 'duplicate', error: 'E-mail já cadastrado nesta conta' }
     b. try:
        - provision = authProvision.provisionAdminUser(email, name, 'customer-member')
        - member = CustomerMember.create({...}); member.assignKeycloakId(provision.keycloakId)
        - memberRepo.save(member)
        - auditRepo.save(InternalAudit { event: 'Membro convidado', severity: 'info', actor: actorName, detail: email })
        - template = getMessage({ scenarioId: 'onboarding.invite.customer_member', locale: 'pt-BR' })
        - body = substituirVariaveis(template.bodyHtml, { nome_convidado, nome_cliente, senha_temporaria, link_redefinir_senha })
        - mailer.sendWelcomeEmail({ to: email, subject: template.subject, bodyHtml: body })
        - auditRepo.save(InternalAudit { event: 'E-mail de convite enviado', severity: 'info', detail: email })
        - results.push({ email, status: 'created', memberId: member.id })
       catch (emailError):
        - auditRepo.save(InternalAudit { event: 'Falha no envio de convite', severity: 'error', detail: emailError.message })
        - results.push({ email, status: 'created', memberId: member.id })  // membro foi criado mesmo se email falhou
       catch (err):
        - results.push({ email, status: 'error', error: err.message })
  5. return results
  ```
- **Reuses**: Padrão idêntico ao `CreateCustomerUseCase` para auditoria e e-mail.

---

### 6. `SCENARIO_DEFAULTS` — novo cenário `onboarding.invite.customer_member`

- **Purpose**: Template padrão de e-mail de convite para membros (não-admin) do cliente.
- **Location**: `apps/api-app/src/application/email-template/scenario-defaults.ts`
- **Variáveis**: `{{nome_convidado}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}`
- **Design do template**: Mesmo visual do `onboarding.invite.customer_admin`, com copy adaptado para
  membro (sem mencionar "administrador").

---

### 7. `CustomerMembersModule` — atualizar wiring

- **Purpose**: Fornecer as novas dependências ao `InviteCustomerMembersUseCase`.
- **Location**: `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts`
- **Mudanças**:
  ```typescript
  imports: [PersistenceModule, MailerModule],
  providers: [
    ...existingProviders,
    GetMessageUseCase,
    { provide: USER_PROVISION_PORT, useClass: AuthProvisionClient },
  ]
  ```
- **Reuses**: Exatamente o mesmo padrão do `CustomersModule`.

---

### 8. `CustomerMembersController` — passar `actorName`

- **Purpose**: Propagar o nome do ator autenticado para o use case (para auditoria).
- **Location**: `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts`
- **Mudança mínima**:
  ```typescript
  const actorName = (req as Request & { user?: { name?: string } }).user?.name;
  return this.inviteMembers.execute({ customerId, members: parsed.data.members, callerRole, actorName });
  ```
- **Reuses**: Padrão idêntico ao `CustomersController` (D-ALC-01).

---

### 9. `ClienteMembersDrillIn` — botão desabilitado por cap de assentos

- **Purpose**: Desabilitar o botão "Convidar" quando os assentos estão esgotados.
- **Location**: `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`
- **Mudança**:
  ```typescript
  const seatsFull = !hideSeatsCap
    && tenant.seats_limit != null
    && customerMembers.length >= tenant.seats_limit;

  const inviteDisabledReason = tenant.status === 'pausado'
    ? 'Reative o cliente para convidar usuários'
    : seatsFull
    ? `Limite de ${tenant.seats_limit} assentos atingido`
    : undefined;
  ```
- **Reuses**: `hideSeatsCap` já propagado; `customerMembers` já disponível do hook.

---

## Data Models

### `InviteCustomerMembersInput` (atualizado)

```typescript
export interface InviteCustomerMembersInput {
  customerId: string;
  members: InviteItem[];
  callerRole: string;
  actorName?: string;   // novo
}
```

### `InviteResult` (sem mudança)

```typescript
export interface InviteResult {
  email: string;
  status: 'created' | 'duplicate' | 'error';
  memberId?: string;
  error?: string;
}
```

---

## Error Handling Strategy

| Cenário | Tratamento | O usuário vê |
|---|---|---|
| `activeCount + batch > seatsLimit` | `SeatLimitExceededError` → 422 | Mensagem de erro no modal |
| E-mail duplicado | `{ status: 'duplicate' }` no resultado | Item com erro no modal |
| Falha no api-auth (KC) | `{ status: 'error', error }` no resultado | Item com erro; membro NÃO criado |
| Falha no `save` do membro | `{ status: 'error', error }` no resultado | Item com erro |
| Falha no envio de e-mail | Membro criado; auditoria `severity: 'error'` | Membro aparece na lista, sem toast de e-mail |
| Cliente não encontrado | `NotFoundError` → 404 | Mensagem de erro genérica |

---

## Tech Decisions

| Decisão | Escolha | Motivo |
|---|---|---|
| Seats cap: onde validar | Backend (use case) + Frontend (botão) | Backend é autoritativo; frontend dá feedback imediato sem requisição |
| Extend `findById` vs novo método | Estender `findById` | Evita duplicar reconstitute; pattern consistente com `findAll` |
| Keycloak antes ou depois do save no DB | KC primeiro, depois save | Se KC falha → membro não entra no DB. Se DB falha → KC tem usuário órfão, mas `createOrFindUser` é idempotente |
| `assignKeycloakId` setter vs `create` com keycloakId | Setter pós-criação | KC só existe depois do `create`; evita criar com estado inválido |
| Falha de e-mail não reverte criação | Membro criado + audit error | Alinhado com `CreateCustomerUseCase` (D-CWE-01); usuário existe no KC e pode fazer login |
| Cenário de e-mail | `onboarding.invite.customer_member` (novo) | Diferente do admin; permite template customizado por perfil |
| Substituição de variáveis | `.replace()` simples com `{{var}}` | Padrão já em uso em `CreateCustomerUseCase` |

---

## Files Changed (resumo)

### Backend (api-app)

| Arquivo | Tipo |
|---|---|
| `domain/customer-member/customer-member.entity.ts` | Adicionar `assignKeycloakId()` |
| `domain/customer-member/customer-member.repository.ts` | Adicionar `countActiveByTenant` à interface |
| `domain/customer-member/customer-member.errors.ts` | Adicionar `SeatLimitExceededError` |
| `infrastructure/persistence/prisma-customer-member.repository.ts` | Implementar `countActiveByTenant` |
| `infrastructure/persistence/prisma-customer.repository.ts` | Estender `findById` com plan join |
| `application/email-template/scenario-defaults.ts` | Adicionar `onboarding.invite.customer_member` |
| `application/customer-member/invite-customer-members.usecase.ts` | Reescrever `execute()` com novas deps |
| `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` | Atualizar testes |
| `presentation/admin/customer-members/customer-members.controller.ts` | Passar `actorName` |
| `presentation/admin/customer-members/customer-members.module.ts` | Wiring: MailerModule + novas deps |

### Frontend (web)

| Arquivo | Tipo |
|---|---|
| `features/settings/components/ClienteMembersDrillIn.tsx` | Adicionar `seatsFull` ao `inviteDisabledReason` |
