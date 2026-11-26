# Design — Gerenciar Membros do Cliente (US-002)

## Decisões de Arquitetura

### D-MC-01 — CustomerMember é uma projeção do model User
O model `User` do Prisma (`users`) já tem `tenantId`, `email`, `name`, `appRole`, `disabledAt`.
A entidade `CustomerMember` mapeia registros `User` onde `tenantId = customerId` e `appRole IN ('customer-admin', 'customer-member')`.
Nenhum novo model Prisma para essa entidade — o repositório opera diretamente sobre `users`.

### D-MC-02 — User.keycloakId torna-se nullable + campo status adicionado
Membros convidados não têm conta Keycloak ainda. Mudanças no schema `User`:
- `keycloakId String @unique` → `keycloakId String? @unique`
- Novo campo: `status String @default("active")` — valores: `active | pending | disabled | removed`

`disabledAt` permanece para rastrear timestamp do evento. A ativação Keycloak é responsabilidade do `api-auth` (fora de escopo desta onda).

### D-MC-03 — Convite múltiplo usa processamento parcial
Conforme pendência de refinamento resolvida para MVP: membros válidos são registrados mesmo que outros do batch falhem. Response retorna lista com `{ email, status: 'created' | 'duplicate' | 'error', memberId? }` por item.

### D-MC-04 — Roles aceitas por perfil
- `mjv-admin`: pode atribuir `customer-admin`, `customer-member`, `mjv-member`
- `customer-admin`: pode atribuir apenas `mjv-member` (RN-GMC-010 — conforme spec)

O check de role do caller é feito no use case (`UpdateCustomerMemberRoleUseCase`), recebendo `callerRole` como input. Não usa guard — usa lógica de domínio.

### D-MC-05 — AdminRoleGuard estendido com @Roles() por método
Adicionamos `@Roles(...roles)` usando NestJS `Reflector`. O guard lê o decorator de método; se ausente, cai no default `['mjv-admin']`. Endpoints de gestão de membros aceitam `['mjv-admin', 'customer-admin']`.

---

## Diagrama de Fluxo

```
POST /admin/customers/:customerId/members/invite
GET  /admin/customers/:customerId/members
PATCH /admin/customers/:customerId/members/:memberId/role
DELETE /admin/customers/:customerId/members/:memberId
PATCH /admin/customers/:customerId/members/:memberId/disable
PATCH /admin/customers/:customerId/members/:memberId/enable
          │
          ▼
   [AdminRoleGuard]  ← X-App-Role header + @Roles() decorator
          │
          ▼
   [CustomerMembersController]
          │
   ┌──────┼────────────────────────────────────┐
   │      │                                    │
   ▼      ▼                                    ▼
InviteCustomerMembersUseCase    RemoveCustomerMemberUseCase
ListCustomerMembersUseCase      DisableCustomerMemberUseCase
UpdateCustomerMemberRoleUseCase EnableCustomerMemberUseCase
          │
          ▼
   [ICustomerMemberRepository]
          │
          ▼
   [PrismaCustomerMemberRepository]  → prisma.user.*
```

---

## Backend — Estrutura de Arquivos

```
apps/api-app/src/
├── domain/customer-member/
│   ├── customer-member.entity.ts
│   ├── customer-member.repository.ts      ← ICustomerMemberRepository
│   ├── customer-member.errors.ts
│   └── index.ts
│
├── application/customer-member/
│   ├── invite-customer-members.usecase.ts
│   ├── list-customer-members.usecase.ts
│   ├── update-customer-member-role.usecase.ts
│   ├── remove-customer-member.usecase.ts
│   ├── disable-customer-member.usecase.ts
│   └── index.ts
│
├── infrastructure/persistence/
│   └── prisma-customer-member.repository.ts
│
└── presentation/admin/customer-members/
    ├── customer-members.controller.ts
    ├── customer-members.module.ts
    └── dto/
        ├── invite-members.dto.ts
        └── update-member-role.dto.ts
```

### Mudança compartilhada: @Roles() decorator

```
presentation/admin/guards/
├── admin-role.guard.ts    ← atualizar para ler @Roles()
└── roles.decorator.ts     ← novo
```

---

## Domain

### CustomerMemberProps

```typescript
interface CustomerMemberProps {
  id: string;
  tenantId: string;        // = customerId
  email: string;
  name: string;
  appRole: string;
  status: 'active' | 'pending' | 'disabled' | 'removed';
  keycloakId: string | null;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
```

### ICustomerMemberRepository

```typescript
interface ICustomerMemberRepository {
  findAllByTenant(tenantId: string): Promise<CustomerMember[]>
  findById(id: string, tenantId: string): Promise<CustomerMember | null>
  existsByEmail(email: string, tenantId: string): Promise<boolean>
  save(member: CustomerMember): Promise<void>
}
```

### Erros de domínio (customer-member.errors.ts)

| Classe | Code | HTTP |
|---|---|---|
| `MemberNotFoundError` | `MEMBER_NOT_FOUND` | 404 |
| `MemberEmailDuplicateError` | `MEMBER_EMAIL_DUPLICATE` | 409 |
| `MemberEmailInvalidError` | `MEMBER_EMAIL_INVALID` | 422 |
| `MemberRoleForbiddenError` | `MEMBER_ROLE_FORBIDDEN` | 403 |
| `MemberNotInTenantError` | `MEMBER_NOT_IN_TENANT` | 403 |

---

## Application — Use Cases

### InviteCustomerMembersUseCase

```typescript
input: {
  customerId: string
  members: Array<{ name: string; email: string; role?: string }>
  callerRole: string   // role do caller para validação
}
output: Array<{
  email: string
  status: 'created' | 'duplicate' | 'error'
  memberId?: string
  error?: string
}>
```

Lógica:
1. Verificar que customerId existe (via `ICustomerAccountRepository`)
2. Para cada membro no batch: validar email, checar duplicata, criar `CustomerMember` com `status: 'pending'`
3. Salvar com `keycloakId: null` — não lança erro em duplicata, registra no response

### ListCustomerMembersUseCase

```typescript
input: { customerId: string }
output: CustomerMemberProps[]
```

### UpdateCustomerMemberRoleUseCase

```typescript
input: {
  customerId: string
  memberId: string
  role: string
  callerRole: string   // 'mjv-admin' ou 'customer-admin'
}
output: CustomerMemberProps
```

Lógica: se `callerRole === 'customer-admin'` e `role !== 'mjv-member'` → lança `MemberRoleForbiddenError`

### RemoveCustomerMemberUseCase

```typescript
input: { customerId: string; memberId: string }
output: void   // idempotente — já removido não lança erro
```

Lógica: seta `status: 'removed'`, `disabledAt: new Date()` — idempotente se já `removed`

### DisableCustomerMemberUseCase

```typescript
input: { customerId: string; memberId: string }
output: CustomerMemberProps   // idempotente
```

Lógica: valida existência + tenant; se `status !== 'disabled'`, seta `status: 'disabled'` e `disabledAt`. Permissão `mjv-admin` é garantida no guard (`@Roles('mjv-admin')`), não no use case.

### EnableCustomerMemberUseCase

```typescript
input: { customerId: string; memberId: string }
output: CustomerMemberProps   // idempotente
```

Lógica: valida existência + tenant; se `status === 'disabled'`, seta `status: 'active'` e `disabledAt: null`. Idempotente para outros status. Permissão `mjv-admin` garantida no guard.

---

## Presentation — API Endpoints

| Método | Rota | Use Case | Roles |
|---|---|---|---|
| `GET` | `/admin/customers/:customerId/members` | `ListCustomerMembersUseCase` | `mjv-admin`, `customer-admin` |
| `POST` | `/admin/customers/:customerId/members/invite` | `InviteCustomerMembersUseCase` | `mjv-admin`, `customer-admin` |
| `PATCH` | `/admin/customers/:customerId/members/:memberId/role` | `UpdateCustomerMemberRoleUseCase` | `mjv-admin`, `customer-admin` |
| `DELETE` | `/admin/customers/:customerId/members/:memberId` | `RemoveCustomerMemberUseCase` | `mjv-admin`, `customer-admin` |
| `PATCH` | `/admin/customers/:customerId/members/:memberId/disable` | `DisableCustomerMemberUseCase` | `mjv-admin` |
| `PATCH` | `/admin/customers/:customerId/members/:memberId/enable` | `EnableCustomerMemberUseCase` | `mjv-admin` |

### DTOs (Zod)

**InviteMembersDto:**
```typescript
z.object({
  members: z.array(z.object({
    name: z.string().min(1),
    email: z.string().email(),
    role: z.enum(['customer-admin', 'customer-member', 'mjv-member']).optional()
  })).min(1)
})
```

**UpdateMemberRoleDto:**
```typescript
z.object({
  role: z.enum(['customer-admin', 'customer-member', 'mjv-member'])
})
```

---

## Infraestrutura — Prisma

### Migration necessária

```prisma
// schema.prisma — User model changes
model User {
  id          String    @id @default(uuid())
  tenantId    String
  keycloakId  String?   @unique   // era String @unique
  email       String
  name        String
  appRole     String
  status      String    @default("active")   // novo campo
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt
  disabledAt  DateTime?
  // ... relações existentes
}
```

Nome da migration: `extend-user-invite-status`

### PrismaCustomerMemberRepository

Queries sobre `prisma.user`:
- `findAllByTenant`: `findMany({ where: { tenantId, status: { not: 'removed' } } })`
- `findById`: `findUnique({ where: { id } })` + check `tenantId`
- `save`: `upsert({ where: { id }, create: {...}, update: {...} })`
- `existsByEmail`: `count({ where: { tenantId, email } })`

---

## Frontend

### Hook: useCustomerMembers(customerId)

```
apps/web/src/features/tenants/hooks/use-customer-members.ts
```

Métodos: `members`, `invite(batch)`, `updateRole(memberId, role)`, `remove(memberId)`, `disable(memberId)`, `enable(memberId)`

### Componentes afetados

| Componente | Mudança |
|---|---|
| `BulkInviteMembersModal` | Wiring para `POST /admin/customers/:customerId/members/invite` |
| `MembersList` (em `ClienteMembersDrillIn`) | Wiring para listar + `onChangeRole`/`onRemove`/`onDeactivate`/`onReactivate` (persistência otimista, revert em erro) |
| `ClienteMembersDrillIn` | Repassa callbacks do hook só para `source === 'customer'` (variante `commercial` = mjv-admin) |
| `use-tenants.ts` | `member_count` calculado a partir de `members.length` |

---

## Pontos Pendentes (registrados, não bloqueadores para MVP)

- Fluxo Keycloak para ativação de membros `pending` — responsabilidade do api-auth (Onda futura)
- Role `mjv-member` atribuível por `customer-admin` (RN-GMC-010) parece inconsistente — aguarda confirmação
- **E-mail de reativação** (`permissions.account.reactivated` / `.mjv_member`): a UI já comunica o envio no toast, mas o `EnableCustomerMemberUseCase` ainda não dispara o e-mail — pendente para a camada de notificação/api-auth (Onda futura). Ver `docs/planning/email-templates-automaticos.md` §4.2.

### Resolvidos (Decisão 2026-05-29)
- Reabilitação de membro `disabled`: implementada via `PATCH .../enable` (`EnableCustomerMemberUseCase`).
- Desabilitar/reabilitar são **exclusivos do `mjv-admin`** — endpoints `disable`/`enable` usam `@Roles('mjv-admin')`.
- Diferença `disabled` × `removed`: `disabled` é reversível (enable → `active`); `removed` é soft delete sem reabilitação.
