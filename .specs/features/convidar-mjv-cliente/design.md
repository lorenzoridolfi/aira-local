# Convidar Usuário MJV para Cliente — Design

**Spec**: `.specs/features/convidar-mjv-cliente/spec.md`
**Status**: Draft

---

## Architecture Overview

A feature é um **fork interno** ao `InviteCustomerMembersUseCase` existente: quando o e-mail
termina com `@mjv.com.br`, o use case desvia do fluxo `CustomerMember` e entra no fluxo MJV.
Nenhuma nova rota, nenhum novo controller, nenhum novo módulo é criado — apenas extensões nas
camadas de domínio, aplicação e infraestrutura já existentes.

```mermaid
sequenceDiagram
    participant FE as Frontend (use-customer-members)
    participant UC as InviteCustomerMembersUseCase
    participant MjvRepo as MjvMemberRepository
    participant AssignRepo as MjvAssignmentRepository
    participant Auth as IUserProvisionPort
    participant Mail as IMailerService

    FE->>UC: POST /invite { members: [{email, name}] }

    alt email ends with @mjv.com.br
        UC->>MjvRepo: findByEmail(email)

        alt user NOT in users table
            UC->>Auth: provisionAdminUser(email, name, 'mjv-member')
            UC->>Mail: sendWelcomeEmail(onboarding.invite.mjv_member)
            UC-->>FE: { status: 'provisioned_pending' }

        else user found, role not MJV
            UC-->>FE: { status: 'error', error: '...' }

        else user found, role is MJV
            UC->>AssignRepo: existsAssignment(mjvUser.id, customerId)

            alt already assigned
                UC-->>FE: { status: 'already_assigned' }

            else not assigned
                UC->>AssignRepo: save(MjvAssignment)
                UC->>Mail: sendWelcomeEmail(onboarding.invite.mjv_member)
                UC-->>FE: { status: 'assigned' }
            end
        end

    else regular email
        Note over UC: fluxo existente inalterado
    end
```

---

## Code Reuse Analysis

### Componentes reutilizados

| Componente | Local | Como é usado |
|---|---|---|
| `InviteCustomerMembersUseCase` | `application/customer-member/invite-customer-members.usecase.ts` | Estendido com fork @mjv.com.br |
| `MjvAssignment.create()` | `domain/mjv-assignment/mjv-assignment.entity.ts` | Chamado diretamente no fluxo MJV |
| `MjvAssignmentRepository` | `domain/mjv-assignment/mjv-assignment.repository.ts` | `existsAssignment` + `save` já existem |
| `PrismaMjvAssignmentRepository` | `infrastructure/persistence/prisma-mjv-assignment.repository.ts` | Nenhuma mudança — já tem os dois métodos |
| `IUserProvisionPort` / `AuthProvisionClient` | `infrastructure/auth/auth-provision.client.ts` | Mesmo `provisionAdminUser` chamado para MJV com role `'mjv-member'` |
| `GetMessageUseCase` | `application/email-template/get-message.usecase.ts` | Mesmo mecanismo de template; novo cenário `onboarding.invite.mjv_member` |
| `IMailerService` / `SesMailerService` | `infrastructure/mailer/ses-mailer.service.ts` | Mesmo `sendWelcomeEmail` |
| `SCENARIO_DEFAULTS` | `application/email-template/scenario-defaults.ts` | Novo cenário adicionado |
| `InternalAudit.create()` | `domain/internal-audit/internal-audit.entity.ts` | Auditoria para falha de e-mail MJV |
| `PersistenceModule` | `infrastructure/persistence/persistence.module.ts` | Já exporta `MJV_MEMBER_REPOSITORY` e `MJV_ASSIGNMENT_REPOSITORY` |
| `useCustomerMembers` | `apps/web/src/features/tenants/hooks/use-customer-members.ts` | Extendido: novos statuses no handler de resultado |

### Pontos de não-reuso (o que é novo)

| Adição | Motivo |
|---|---|
| `MjvMemberRepository.findByEmail` | Método inexistente; único gap real de infraestrutura |
| Template `onboarding.invite.mjv_member` em `SCENARIO_DEFAULTS` | Cenário novo sem senha temporária |
| Statuses `assigned`, `already_assigned`, `provisioned_pending` no tipo frontend | Extensão de tipo existente |

### Pontos de integração

| Sistema | Como conecta |
|---|---|
| `PersistenceModule` | Já exporta os dois tokens MJV — `CustomerMembersModule` só declara nos providers |
| Keycloak / api-auth | `provisionAdminUser(email, name, 'mjv-member')` — mesma assinatura, role diferente |
| SES / Mailer | Mesmo `sendWelcomeEmail` — template sem `{{senha_temporaria}}` nem `{{link_redefinir_senha}}` |

---

## Components

### 1. `MjvMemberRepository` (port) — novo método

- **Purpose**: Lookup de usuário MJV por e-mail para obter seu `users.id`
- **Location**: `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`
- **Interface nova**:
  ```typescript
  findByEmail(email: string): Promise<MjvMemberProps | null>;
  ```
- **Reuses**: interface existente, padrão `MjvMemberProps`

### 2. `PrismaMjvMemberRepository` — implementação de `findByEmail`

- **Purpose**: Busca na tabela `users` por e-mail e `appRole` MJV
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts`
- **Implementação**:
  ```typescript
  async findByEmail(email: string): Promise<MjvMemberProps | null> {
    const row = await this.prisma.user.findFirst({
      where: { email, appRole: { in: ['mjv-admin', 'mjv-member'] } },
    });
    if (!row) return null;
    return { id: row.id, email: row.email, name: row.name, appRole: row.appRole,
              status: row.status, createdAt: row.createdAt, lastAccessAt: row.lastAccessAt ?? null };
  }
  ```
- **Reuses**: mesmo mapper `MjvMemberProps` já usado em `findById`

### 3. `InviteCustomerMembersUseCase` — fork MJV

- **Purpose**: Detectar @mjv.com.br e redirecionar para fluxo MJV
- **Location**: `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`
- **Novas injeções** (adicionadas ao construtor):
  ```typescript
  @Inject(MJV_MEMBER_REPOSITORY) private readonly mjvMemberRepo: MjvMemberRepository,
  @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
  ```
- **Novo método privado** `handleMjvInvite(item, customerId, actor)`:
  - Responsabilidade única: processar 1 item @mjv.com.br
  - Retorna `InviteResult`
  - Detalhes no diagrama de sequência acima
- **Lógica de detecção**:
  ```typescript
  const isMjvEmail = item.email.toLowerCase().endsWith('@mjv.com.br');
  if (isMjvEmail) return this.handleMjvInvite(item, input.customerId, actor);
  ```
  - Inserida **após** o check de `seatsLimit` (que é pulado para MJV) e **antes** do `existsByEmail`
  - A verificação cross-tenant (`findByEmailGlobally`) também é ignorada para MJV

- **Reuses**: `GetMessageUseCase`, `IMailerService`, `IUserProvisionPort`, `InternalAudit.create()`

### 4. `SCENARIO_DEFAULTS` — novo cenário MJV

- **Purpose**: Template de e-mail de notificação MJV sem senha temporária
- **Location**: `apps/api-app/src/application/email-template/scenario-defaults.ts`
- **Novo cenário**:
  ```
  'onboarding.invite.mjv_member':
    variáveis: {{nome_convidado}}, {{nome_cliente}}, {{link_plataforma}}
    sem {{senha_temporaria}} nem {{link_redefinir_senha}}
  ```
- **Reuses**: estrutura `ScenarioDefaults` já existente, padrão pt-BR/en/es

### 5. `CustomerMembersModule` — wiring dos providers MJV

- **Purpose**: Tornar os repositórios MJV disponíveis para o use case
- **Location**: `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts`
- **Mudança mínima**: adicionar `MJV_MEMBER_REPOSITORY` e `MJV_ASSIGNMENT_REPOSITORY` à lista `providers` (tokens já exportados pelo `PersistenceModule` que o módulo já importa)
  ```typescript
  import { MJV_MEMBER_REPOSITORY } from '../../../domain/mjv-assignment/mjv-member.repository';
  import { MJV_ASSIGNMENT_REPOSITORY } from '../../../domain/mjv-assignment/mjv-assignment.repository';
  import { PrismaMjvMemberRepository } from '../../../infrastructure/persistence/prisma-mjv-member.repository';
  import { PrismaMjvAssignmentRepository } from '../../../infrastructure/persistence/prisma-mjv-assignment.repository';
  // providers:
  { provide: MJV_MEMBER_REPOSITORY, useClass: PrismaMjvMemberRepository },
  { provide: MJV_ASSIGNMENT_REPOSITORY, useClass: PrismaMjvAssignmentRepository },
  ```
  > **Nota**: Embora `PersistenceModule` exporte os tokens, NestJS exige que o provider seja
  > declarado (ou importado o módulo que o provê). `PersistenceModule` já está nos `imports` →
  > alternativa limpa: apenas adicionar `MJV_MEMBER_REPOSITORY` e `MJV_ASSIGNMENT_REPOSITORY`
  > no array `imports: [PersistenceModule]` já importado resolve via export. Validar no compile.

### 6. `useCustomerMembers` — novos statuses no handler de invite

- **Purpose**: Exibir feedback correto por status MJV na UI
- **Location**: `apps/web/src/features/tenants/hooks/use-customer-members.ts`
- **Mudanças**:
  1. Expandir tipo `InviteResultItem`:
     ```typescript
     interface InviteResultItem {
       email: string;
       status: 'created' | 'duplicate' | 'error' | 'assigned' | 'already_assigned' | 'provisioned_pending';
       error?: string;
       warning?: string;
     }
     ```
  2. No handler de resultados (após o `apiFetch`), adicionar tratamento para os novos statuses:
     ```typescript
     results.forEach((r) => {
       if (r.status === 'error') toast.error(`${r.email}: ${r.error ?? 'Erro ao convidar'}`);
       else if (r.status === 'assigned') toast.success(`${r.email} vinculado ao cliente com sucesso.`);
       else if (r.status === 'already_assigned') toast.info(`${r.email} já estava vinculado a este cliente.`);
       else if (r.status === 'provisioned_pending') toast.warning(
         `Conta criada no Keycloak. ${r.email} receberá um e-mail de acesso. O vínculo ao cliente será registrado no primeiro login.`,
       );
       // 'created' e 'duplicate': comportamento existente (nenhum toast positivo, só erros são notificados)
     });
     ```
- **Reuses**: `toast` (sonner), `apiFetch`, padrão existente de tratamento de erros

---

## Data Models

### `InviteResult` — extensão do tipo existente

```typescript
// api-app (application layer)
export type InviteResultStatus =
  | 'created'
  | 'duplicate'
  | 'error'
  | 'assigned'
  | 'already_assigned'
  | 'provisioned_pending';

export interface InviteResult {
  email: string;
  status: InviteResultStatus;
  memberId?: string;   // só para 'created'
  warning?: string;    // só para 'provisioned_pending'
  error?: string;      // só para 'error'
}
```

### Template de e-mail MJV — variáveis

```
onboarding.invite.mjv_member (pt-BR):
  subject: "Você foi vinculado a um cliente na plataforma Aira"
  variáveis:
    {{nome_convidado}} — name do item de convite
    {{nome_cliente}}   — customer.name
    {{link_plataforma}} — URL da plataforma (configurável via env ou hardcoded no default)
  SEM {{senha_temporaria}} e SEM {{link_redefinir_senha}}
```

---

## Error Handling Strategy

| Cenário | Tratamento | O que o usuário vê |
|---|---|---|
| Provisão KC falha para MJV | `catch` na chamada → `{ status: 'error', error: mensagem }` | Toast de erro com e-mail |
| E-mail MJV falha no envio | `inner try/catch` → `InternalAudit` `severity: 'warning'` | Nenhum erro na UI (comportamento da feature CMC para e-mail) |
| User em `users` com role não-MJV | Retorna `{ status: 'error', error: 'E-mail não pertence a usuário interno MJV' }` | Toast de erro |
| Cliente não existe | `NotFoundError` → 404 (comportamento existente) | Toast de erro genérico |
| e-mail @mjv.com.br como membro regular já existia | Ignorado — o fluxo MJV não checa `customer_members` | Fluxo MJV toma o controle |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| Detecção de domínio MJV | `email.toLowerCase().endsWith('@mjv.com.br')` | Simples, sem regex, lowercase previne bypass por capitalização |
| Posição do fork no use case | Após `customer` lookup, antes de `existsByEmail` e `findByEmailGlobally` | MJV ignora cap de assentos E ignora cross-tenant — ambas as checagens são puladas |
| Método privado `handleMjvInvite` | Extrai lógica MJV em método separado no use case | Mantém `execute()` legível sem duplicar a assinatura do loop |
| Providers MJV no módulo | Reusar registros do `PersistenceModule` já importado | Zero duplicação — `PersistenceModule` já exporta os tokens; basta que os providers sejam acessíveis |
| `provisioned_pending` não cria `mjv_customer_assignment` | O FK `mjvUserId` precisa de um `users.id` válido | Criação prematura exigiria tenantId do tenant MJV (desconhecido no contexto do convite de cliente) |
| Toast `warning` para `provisioned_pending` | `toast.warning` (sonner) — cor âmbar/laranja | Distingue visualmente de sucesso (verde) e erro (vermelho); comunica "ok mas atenção" |

---

## Arquivos Impactados (resumo)

| # | Arquivo | Tipo de mudança |
|---|---|---|
| 1 | `domain/mjv-assignment/mjv-member.repository.ts` | +`findByEmail` na interface |
| 2 | `infrastructure/persistence/prisma-mjv-member.repository.ts` | +implementação `findByEmail` |
| 3 | `application/email-template/scenario-defaults.ts` | +cenário `onboarding.invite.mjv_member` |
| 4 | `application/customer-member/invite-customer-members.usecase.ts` | fork MJV + novas injeções |
| 5 | `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` | +5 casos de teste MJV |
| 6 | `presentation/admin/customer-members/customer-members.module.ts` | +2 providers MJV |
| 7 | `apps/web/src/features/tenants/hooks/use-customer-members.ts` | +3 statuses MJV no handler |
