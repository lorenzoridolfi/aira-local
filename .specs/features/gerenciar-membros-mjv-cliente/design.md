# Design — Gerenciar Membros MJV Associados ao Cliente (US-004)

## Decisões de Arquitetura

### D-GMMC-01 — Novo model Prisma: MjvCustomerAssignment
Não existe nenhuma tabela de associação entre membros MJV e clientes (tenants). Criamos um novo model:

```prisma
model MjvCustomerAssignment {
  id         String   @id @default(uuid())
  mjvUserId  String
  customerId String
  assignedAt DateTime @default(now())

  mjvUser    User     @relation("MjvAssignments", fields: [mjvUserId], references: [id])
  customer   Tenant   @relation("MjvAssignments", fields: [customerId], references: [id])

  @@unique([mjvUserId, customerId])   // garante idempotência do POST
  @@map("mjv_customer_assignments")
}
```

`User` e `Tenant` ganham a back-relation `mjvAssignments MjvCustomerAssignment[] @relation("MjvAssignments")`.

### D-GMMC-02 — MjvMember é uma view filtrada sobre User
Membros MJV são `User` com `appRole IN ('mjv-admin', 'mjv-member')`. Não é criado um domain entity separado — `MjvMemberRepository` queries diretamente `prisma.user` com esse filtro.

### D-GMMC-03 — Adição é idempotente via @@unique
O endpoint `POST /admin/customers/:customerId/mjv-members` usa `upsert` (ou `createIfNotExists`) na constraint `[mjvUserId, customerId]`. Se já existe, retorna 200 sem erro.

### D-GMMC-04 — Escopo da lista do Membro MJV (GMMC-US-03)
Pendência de refinamento resolvida para MVP: o Membro MJV visualiza **todos os membros MJV da plataforma** (não filtrado por clientes atendidos). Simplifica a implementação sem query complexa. Revisável na Onda 4 (US-005).

### D-GMMC-05 — Guard por método via @Roles()
O mesmo `@Roles()` decorator introduzido em US-002 é reutilizado aqui:
- Mutações (`POST`): `['mjv-admin']`
- Leituras por customer (`GET /mjv-members` de um customer): `['mjv-admin']`
- Listagem global (`GET /admin/mjv-members`): `['mjv-admin', 'mjv-member']`

---

## Diagrama de Fluxo

```
GET  /admin/customers/:customerId/mjv-members
POST /admin/customers/:customerId/mjv-members
GET  /admin/mjv-members
          │
          ▼
   [AdminRoleGuard]  ← X-App-Role + @Roles()
          │
          ▼
   [MjvAssignmentsController]
          │
   ┌──────┴───────────────────────────┐
   ▼                                  ▼
ListMjvMembersByCustomerUseCase    AddMjvMemberToCustomerUseCase
ListMjvMembersUseCase
          │
   ┌──────┴──────────────┐
   ▼                     ▼
[IMjvAssignmentRepository]   [IMjvMemberRepository]
          │                           │
          ▼                           ▼
   prisma.mjvCustomerAssignment    prisma.user (filtrado por appRole)
```

---

## Backend — Estrutura de Arquivos

```
apps/api-app/src/
├── domain/mjv-assignment/
│   ├── mjv-assignment.entity.ts
│   ├── mjv-assignment.repository.ts       ← IMjvAssignmentRepository
│   ├── mjv-member.repository.ts           ← IMjvMemberRepository
│   ├── mjv-assignment.errors.ts
│   └── index.ts
│
├── application/mjv-assignment/
│   ├── list-mjv-members-by-customer.usecase.ts   ← GMMC-US-01
│   ├── add-mjv-member-to-customer.usecase.ts      ← GMMC-US-02
│   ├── list-mjv-members.usecase.ts                ← GMMC-US-03
│   └── index.ts
│
├── infrastructure/persistence/
│   ├── prisma-mjv-assignment.repository.ts
│   └── prisma-mjv-member.repository.ts
│
└── presentation/admin/mjv-assignments/
    ├── mjv-assignments.controller.ts
    ├── mjv-assignments.module.ts
    └── dto/
        └── add-mjv-member.dto.ts
```

---

## Domain

### MjvAssignmentProps

```typescript
interface MjvAssignmentProps {
  id: string;
  mjvUserId: string;
  customerId: string;
  assignedAt: Date;
}
```

### MjvMemberProps (projeção de User)

```typescript
interface MjvMemberProps {
  id: string;
  email: string;
  name: string;
  appRole: 'mjv-admin' | 'mjv-member';
  createdAt: Date;
}
```

### IMjvAssignmentRepository

```typescript
interface IMjvAssignmentRepository {
  findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]>
  save(assignment: MjvAssignment): Promise<void>
  existsAssignment(mjvUserId: string, customerId: string): Promise<boolean>
}

// MjvAssignmentWithMember inclui os dados do User (join via include)
interface MjvAssignmentWithMember extends MjvAssignmentProps {
  mjvUser: MjvMemberProps
}
```

### IMjvMemberRepository

```typescript
interface IMjvMemberRepository {
  findAll(): Promise<MjvMemberProps[]>
  findById(id: string): Promise<MjvMemberProps | null>
}
```

### Erros de domínio (mjv-assignment.errors.ts)

| Classe | Code | HTTP |
|---|---|---|
| `MjvMemberNotFoundError` | `MJV_MEMBER_NOT_FOUND` | 404 |
| `CustomerForAssignmentNotFoundError` | `CUSTOMER_NOT_FOUND` | 404 |

---

## Application — Use Cases

### ListMjvMembersByCustomerUseCase

```typescript
input: { customerId: string }
output: MjvAssignmentWithMember[]
```

Lógica: verifica que `customerId` existe, retorna assignments com join de User

### AddMjvMemberToCustomerUseCase

```typescript
input: { customerId: string; mjvUserId: string }
output: MjvAssignmentProps
```

Lógica:
1. Verificar que `customerId` existe → `CustomerForAssignmentNotFoundError`
2. Verificar que `mjvUserId` é User com `appRole IN ('mjv-admin', 'mjv-member')` → `MjvMemberNotFoundError`
3. Checar `existsAssignment` → se já existe, retornar assignment existente (idempotente)
4. Criar e salvar `MjvAssignment`

### ListMjvMembersUseCase

```typescript
input: void
output: MjvMemberProps[]
```

Lógica: `findAll()` — todos os Users com appRole mjv-*

---

## Presentation — API Endpoints

| Método | Rota | Use Case | Roles |
|---|---|---|---|
| `GET` | `/admin/customers/:customerId/mjv-members` | `ListMjvMembersByCustomerUseCase` | `mjv-admin` |
| `POST` | `/admin/customers/:customerId/mjv-members` | `AddMjvMemberToCustomerUseCase` | `mjv-admin` |
| `GET` | `/admin/mjv-members` | `ListMjvMembersUseCase` | `mjv-admin`, `mjv-member` |

### DTOs (Zod)

**AddMjvMemberDto:**
```typescript
z.object({
  mjvUserId: z.string().uuid()
})
```

---

## Infraestrutura — Prisma

### Migration necessária

Nome: `add-mjv-customer-assignments`

```prisma
// Novo model
model MjvCustomerAssignment {
  id         String   @id @default(uuid())
  mjvUserId  String
  customerId String
  assignedAt DateTime @default(now())

  mjvUser    User     @relation("MjvAssignments", fields: [mjvUserId], references: [id])
  customer   Tenant   @relation("MjvAssignments", fields: [customerId], references: [id])

  @@unique([mjvUserId, customerId])
  @@map("mjv_customer_assignments")
}

// Additions to existing models
model User {
  // ... existing fields
  mjvAssignments MjvCustomerAssignment[] @relation("MjvAssignments")
}

model Tenant {
  // ... existing fields
  mjvAssignments MjvCustomerAssignment[] @relation("MjvAssignments")
}
```

### PrismaMjvAssignmentRepository

```typescript
findAllByCustomer(customerId):
  prisma.mjvCustomerAssignment.findMany({
    where: { customerId },
    include: { mjvUser: true }
  })

save(assignment):
  prisma.mjvCustomerAssignment.upsert({
    where: { mjvUserId_customerId: { mjvUserId, customerId } },
    create: { ...assignment.toProps() },
    update: {}   // se já existe, nada muda
  })
```

### PrismaMjvMemberRepository

```typescript
findAll():
  prisma.user.findMany({
    where: { appRole: { in: ['mjv-admin', 'mjv-member'] } }
  })

findById(id):
  prisma.user.findFirst({
    where: { id, appRole: { in: ['mjv-admin', 'mjv-member'] } }
  })
```

---

## Frontend

### Hook: useMjvAssignments(customerId)

```
apps/web/src/features/tenants/hooks/use-mjv-assignments.ts
```

Métodos: `mjvMembers` (lista de assignments), `addMjvMember(mjvUserId)`

### Hook: useMjvMembers()

```
apps/web/src/features/admin/hooks/use-mjv-members.ts
```

Métodos: `mjvMembers` (lista global de membros MJV)

### Componentes afetados

| Componente | Mudança |
|---|---|
| `ClienteMembersDrillIn` (variant `'operational'`) | Wire `OperationsPanel` para `GET /admin/customers/:customerId/mjv-members` |
| Novo seletor no `OperationsPanel` | Selecionar e adicionar membro MJV via `POST /admin/customers/:customerId/mjv-members` |

---

## Pontos Pendentes (registrados, não bloqueadores para MVP)

- Escopo da lista do Membro MJV: todos vs. apenas clientes atendidos — resolvido como "todos" para MVP; revisitar em US-005
- Remoção de membro MJV de uma conta está fora de escopo desta onda (Out of Scope na spec)
- A variant `'operational'` do `ClienteMembersDrillIn` pode precisar de refinamento visual conforme US-005
