# Tasks — Gerenciar Membros MJV Associados ao Cliente (US-004)

**Status geral:** `[x] Concluído`  
**Gate global:** `pnpm --filter api-app test` → 100% pass

> **Pré-requisito:** T-MC-00 (guard `@Roles()`) de US-002 deve estar concluído antes desta feature.

---

## Fase 1 — Infraestrutura

### T-GMMC-01 — Prisma migration: MjvCustomerAssignment model
**Status:** `[x]`  
**Depends on:** T-MC-00 (de US-002)

**What:** Criar model `MjvCustomerAssignment` e adicionar back-relations em `User` e `Tenant`.

**Where:** `apps/api-app/prisma/schema.prisma`

**Schema changes:**
```prisma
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

// Adicionar em User:
mjvAssignments MjvCustomerAssignment[] @relation("MjvAssignments")

// Adicionar em Tenant:
mjvAssignments MjvCustomerAssignment[] @relation("MjvAssignments")
```

**Migration:** `pnpm --filter api-app prisma migrate dev --name add-mjv-customer-assignments`

**Done when:** `prisma migrate status` mostra migration aplicada; build sem erros de tipo

**Tests:** N/A  
**Gate:** `pnpm --filter api-app prisma migrate status`

---

## Fase 2 — Domínio

### T-GMMC-02 — MjvAssignment entity + MjvMember projection + errors
**Status:** `[x]`  
**Depends on:** T-GMMC-01

**What:** Entidade `MjvAssignment`, tipo `MjvMemberProps` (projeção de User), erros de domínio.

**Where:**
- `apps/api-app/src/domain/mjv-assignment/mjv-assignment.entity.ts`
- `apps/api-app/src/domain/mjv-assignment/mjv-member.types.ts` (interface MjvMemberProps)
- `apps/api-app/src/domain/mjv-assignment/mjv-assignment.errors.ts`
- `apps/api-app/src/domain/mjv-assignment/index.ts`

**Reuses:** Padrão de entity de Onda 1 (construtor privado, `static create()`, `static reconstitute()`)

**MjvAssignmentProps:**
```typescript
{ id: string; mjvUserId: string; customerId: string; assignedAt: Date }
```

**MjvMemberProps (não é entity — é DTO de saída):**
```typescript
{ id: string; email: string; name: string; appRole: 'mjv-admin' | 'mjv-member'; createdAt: Date }
```

**Erros:**
- `MjvMemberNotFoundError` (404, `MJV_MEMBER_NOT_FOUND`)
- `CustomerForAssignmentNotFoundError` (404, `CUSTOMER_NOT_FOUND`)

**Done when:** `MjvAssignment.create({...})` e `MjvAssignment.reconstitute({...})` funcionam

**Tests:** `src/domain/mjv-assignment/__tests__/mjv-assignment.entity.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-GMMC-03 — IMjvAssignmentRepository + IMjvMemberRepository interfaces
**Status:** `[x]`  
**Depends on:** T-GMMC-02

**What:** Duas interfaces de repositório e seus tokens de injeção.

**Where:**
- `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts`
- `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`

**IMjvAssignmentRepository:**
```typescript
export const MJV_ASSIGNMENT_REPOSITORY = Symbol('MjvAssignmentRepository');
interface IMjvAssignmentRepository {
  findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]>
  save(assignment: MjvAssignment): Promise<void>
  existsAssignment(mjvUserId: string, customerId: string): Promise<boolean>
}

interface MjvAssignmentWithMember extends MjvAssignmentProps {
  mjvUser: MjvMemberProps
}
```

**IMjvMemberRepository:**
```typescript
export const MJV_MEMBER_REPOSITORY = Symbol('MjvMemberRepository');
interface IMjvMemberRepository {
  findAll(): Promise<MjvMemberProps[]>
  findById(id: string): Promise<MjvMemberProps | null>
}
```

**Done when:** Interfaces exportadas no `index.ts`

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

## Fase 3 — Infraestrutura [Paralelos após T-GMMC-03]

### T-GMMC-04 [P] — PrismaMjvAssignmentRepository
**Status:** `[x]`  
**Depends on:** T-GMMC-03

**What:** Implementar `IMjvAssignmentRepository` usando `prisma.mjvCustomerAssignment`.

**Where:** `apps/api-app/src/infrastructure/persistence/prisma-mjv-assignment.repository.ts`

**Queries:**
```typescript
findAllByCustomer(customerId):
  prisma.mjvCustomerAssignment.findMany({
    where: { customerId },
    include: { mjvUser: true }
  })

save(assignment):
  prisma.mjvCustomerAssignment.upsert({
    where: { mjvUserId_customerId: { mjvUserId: assignment.mjvUserId, customerId: assignment.customerId } },
    create: { id: assignment.id, mjvUserId: assignment.mjvUserId, customerId: assignment.customerId, assignedAt: assignment.assignedAt },
    update: {}
  })

existsAssignment(mjvUserId, customerId):
  prisma.mjvCustomerAssignment.count({ where: { mjvUserId, customerId } }) > 0
```

**Done when:** Implementa todos os métodos sem erros de tipo

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

### T-GMMC-05 [P] — PrismaMjvMemberRepository
**Status:** `[x]`  
**Depends on:** T-GMMC-03

**What:** Implementar `IMjvMemberRepository` filtrando `User` por `appRole`.

**Where:** `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts`

**Queries:**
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

**Done when:** Implementa os 2 métodos sem erros de tipo

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

### T-GMMC-06 — Registrar repositórios no PersistenceModule
**Status:** `[x]`  
**Depends on:** T-GMMC-04, T-GMMC-05

**What:** Adicionar `PrismaMjvAssignmentRepository` e `PrismaMjvMemberRepository` ao `providers` e `exports` do `PersistenceModule`.

**Where:** Localizar com `grep -r "PersistenceModule" apps/api-app/src --include="*.ts" -l`

**Reuses:** Padrão de registro dos repositórios de Onda 1

**Done when:** `MJV_ASSIGNMENT_REPOSITORY` e `MJV_MEMBER_REPOSITORY` exportados

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

## Fase 4 — Use Cases [Paralelos após T-GMMC-06]

### T-GMMC-07 [P] — ListMjvMembersByCustomerUseCase
**Status:** `[x]`  
**Depends on:** T-GMMC-06

**What:** Listar membros MJV associados a um cliente (GMMC-US-01).

**Where:** `apps/api-app/src/application/mjv-assignment/list-mjv-members-by-customer.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string }
output: MjvAssignmentWithMember[]
```

**Lógica:** Verificar que `customerId` existe → `CustomerForAssignmentNotFoundError`; retornar assignments com dados do user

**Done when:**
- Retorna lista vazia quando não há assignments
- Lança `CustomerForAssignmentNotFoundError` para customer inexistente

**Tests:** `src/application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-GMMC-08 [P] — AddMjvMemberToCustomerUseCase
**Status:** `[x]`  
**Depends on:** T-GMMC-06

**What:** Associar membro MJV a um cliente. Idempotente (GMMC-US-02).

**Where:** `apps/api-app/src/application/mjv-assignment/add-mjv-member-to-customer.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string; mjvUserId: string }
output: MjvAssignmentProps
```

**Lógica:**
1. Verificar `customerId` existe → `CustomerForAssignmentNotFoundError`
2. Verificar `mjvUserId` é User com `appRole IN ('mjv-admin', 'mjv-member')` → `MjvMemberNotFoundError`
3. Se `existsAssignment` → retornar sem criar (idempotente)
4. Criar `MjvAssignment` e salvar

**Done when:**
- Segundo POST com mesmo par retorna sem erro
- Customer inexistente → 404
- User sem role MJV → 404

**Tests:** `src/application/mjv-assignment/__tests__/add-mjv-member-to-customer.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-GMMC-09 [P] — ListMjvMembersUseCase
**Status:** `[x]`  
**Depends on:** T-GMMC-06

**What:** Listar todos os membros MJV da plataforma (GMMC-US-03).

**Where:** `apps/api-app/src/application/mjv-assignment/list-mjv-members.usecase.ts`

**Input/Output:**
```typescript
input: void
output: MjvMemberProps[]
```

**Done when:** Retorna lista dos Users com appRole mjv-*; retorna vazio quando não há nenhum

**Tests:** `src/application/mjv-assignment/__tests__/list-mjv-members.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-GMMC-10 — index.ts da camada application
**Status:** `[x]`  
**Depends on:** T-GMMC-07, T-GMMC-08, T-GMMC-09

**What:** Criar barrel `apps/api-app/src/application/mjv-assignment/index.ts`.

**Gate:** `pnpm --filter api-app build`

---

## Fase 5 — Presentation

### T-GMMC-11 — MjvAssignmentsController + DTOs + Module + registro no AppModule
**Status:** `[x]`  
**Depends on:** T-GMMC-10

**What:** Controller com 3 endpoints, DTOs Zod, Module, registro no AppModule.

**Where:**
- `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`
- `apps/api-app/src/presentation/admin/mjv-assignments/dto/add-mjv-member.dto.ts`
- `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.module.ts`

**Endpoints:**
```
GET  /admin/customers/:customerId/mjv-members       @Roles('mjv-admin')
POST /admin/customers/:customerId/mjv-members       @Roles('mjv-admin')
GET  /admin/mjv-members                             @Roles('mjv-admin','mjv-member')
```

**AddMjvMemberDto:**
```typescript
z.object({ mjvUserId: z.string().uuid() })
```

**Reuses:** Padrão `CustomersController` + `@Roles()` decorator (T-MC-00)

**Done when:** Build compila; module registrado no AppModule; endpoints acessíveis

**Tests:** `src/presentation/admin/mjv-assignments/__tests__/mjv-assignments.controller.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

## Fase 6 — Frontend [Paralelos após T-GMMC-11]

### T-GMMC-12 [P] — Frontend: useMjvAssignments hook
**Status:** `[x]`  
**Depends on:** T-GMMC-11

**What:** Hook que consome `GET/POST /admin/customers/:customerId/mjv-members`.

**Where:** `apps/web/src/features/tenants/hooks/use-mjv-assignments.ts`

**Interface:**
```typescript
useMjvAssignments(customerId: string) → {
  mjvMembers: MjvAssignmentWithMemberDto[]
  isLoading: boolean
  addMjvMember(mjvUserId: string): Promise<void>
}
```

**Done when:** Hook exportado; tipagens corretas

**Tests:** N/A  
**Gate:** `pnpm --filter web build`

---

### T-GMMC-13 [P] — Frontend: useMjvMembers hook + wire OperationsPanel
**Status:** `[x]`  
**Depends on:** T-GMMC-11

**What:** Hook global de membros MJV + conectar ao `OperationsPanel` (variant `'operational'` do `ClienteMembersDrillIn`).

**Where:**
- `apps/web/src/features/admin/hooks/use-mjv-members.ts`
- Localizar `OperationsPanel` com `grep -r "OperationsPanel\|operational" apps/web/src --include="*.tsx" -l`

**Done when:** `OperationsPanel` lista membros MJV do cliente via `useMjvAssignments`; selector para adicionar novo membro via `addMjvMember`

**Tests:** N/A  
**Gate:** `pnpm --filter web build`

---

## Rastreabilidade de Requisitos

| Task | Requisito | Story |
|---|---|---|
| T-GMMC-07 | GMMC-01 | GMMC-US-01 |
| T-GMMC-08 | GMMC-02, GMMC-04 | GMMC-US-02 |
| T-GMMC-09 | GMMC-03 | GMMC-US-03 |

---

## Ordem de Execução Recomendada

```
[PRÉ-REQUISITO: T-MC-00 de US-002]
    │
T-GMMC-01 (migration)
    │
T-GMMC-02 → T-GMMC-03 (domain)
    │
┌───┴───┐
T-GMMC-04  T-GMMC-05  [P]
└───┬───┘
    │
T-GMMC-06 (persistence module)
    │
┌───┼──────┐
T-GMMC-07 T-GMMC-08 T-GMMC-09  [P]
└───┴──────┘
    │
T-GMMC-10 (barrel)
    │
T-GMMC-11 (presentation + AppModule)
    │
┌───┴───┐
T-GMMC-12  T-GMMC-13  [P frontend]
```
