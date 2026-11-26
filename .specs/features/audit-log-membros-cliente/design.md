# Audit Log Membros Cliente — Design

**Spec**: `.specs/features/audit-log-membros-cliente/spec.md`  
**Status**: Draft

---

## Architecture Overview

```
[mjv-admin abre drill-in de cliente]
        │
        ▼
[AuditSection (OperationsPanel.tsx)]
  tenantId prop (já presente no OperationsPanel)
        │
        ▼ lazy (só quando accordion abre)
[useCustomerAuditEventsPaginated(customerId, open)]
  GET /app/admin/customers/:customerId/audit-events?page=N&limit=10
        │
        ▼
[CustomersController — @Get(':customerId/audit-events')]
        │
        ▼
[GetCustomerAuditUseCase]
  ┌─────┴──────────────────────────────────┐
  │                                        │
  ▼                                        ▼
[MjvAssignmentRepository]          [InternalAuditRepository]
findAllByCustomer(customerId)       findByActors(names[], page, limit)
  → [mjvUser.name, ...]                    │
  → actorNames[]                           ▼
        │                    PrismaInternalAuditRepository
        └──────────────────► WHERE actor IN (actorNames)
                             AND actorRole LIKE 'mjv-%'
                             ORDER BY createdAt DESC
```

---

## Decisões de Design

### Por que apenas `InternalAudit` (e não `AuditEvent`)?

| Fonte | Status Prisma | Tem filtro por cliente? | Decisão |
|---|---|---|---|
| `InternalAudit` | ✅ Prisma real | via `actor ∈ mjv-assignments` | **Incluído** |
| `AuditEvent` | ❌ Apenas mock (sem model Prisma) | via `tenantId` | **Excluído do MVP** — follow-up quando o model existir |

A `AuditSection` do cliente usa o shape de `InternalAuditEvent` (com `severity`, `event`, `actor`, `actorRole`, `detail`) — confirmado pelos tipos em `tenant-detail-mock-data.ts`. O endpoint retorna o mesmo shape que `GET /admin/internals/audit-events`.

### Por que filtrar por `actor` (nome) e não por ID?

`InternalAudit` não tem campo `actorId`. O `actor` é um display name (ex: `"Bruno Lima (MJV)"`). O `MjvAssignmentWithMember` já traz `mjvUser.name`. Esse campo é a única chave de join disponível sem migração de schema.

**Risco**: colisão de nomes. Mitigação: em produção os nomes dos MJV members tendem a ser únicos; se surgir colisão, adicionar `actorId` ao `InternalAudit` como melhoria futura (fora do escopo desta feature).

### Filtragem de customer members

Os `CustomerMember` (usuários do cliente) não são actors em `InternalAudit`. Eventos de login ou ações dos membros do cliente não aparecem nessa tabela. O escopo desta feature cobre apenas MJV members atribuídos. Eventos de customer members (caso apareçam em `AuditEvent`) serão incluídos quando `AuditEvent` ganhar model Prisma.

---

## Code Reuse Analysis

| Componente existente | Localização | Reuso |
|---|---|---|
| `useInternalAuditPaginated` | `apps/web/src/features/admin/hooks/use-internal-audit.ts` | Copiar exato padrão: `open`, `fetchPage`, `loadMore`, `reqIdRef` |
| `AuditSectionInternal` | `apps/web/src/features/tenants/components/OperationsPanel.tsx` | Copiar structure: IntersectionObserver sentinel + infinite scroll |
| `AuditSectionView` | idem | Reutilizar diretamente — aceita `events: AuditEvent[]`, `loading`, `error` |
| `GetInternalAuditUseCase` | `apps/api-app/src/application/internal-audit/get-internal-audit.usecase.ts` | Copiar padrão: injeção de repo, mapeamento para `InternalAuditEvent[]` |
| `PrismaInternalAuditRepository.findPaginated` | `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts` | Base para `findByActors`: mesma estrutura `[findMany + count]` com `where` diferente |
| `ListAuditEventsSchema` | `apps/api-app/src/presentation/admin/audit-events/dto/list-audit-events.dto.ts` | Reutilizar ou criar `ListCustomerAuditSchema` com mesmo shape (page + limit) |
| `MjvAssignmentRepository.findAllByCustomer` | `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts` | Usar exatamente como está — já traz `mjvUser.name` |
| `CustomersController` | `apps/api-app/src/presentation/admin/customers/customers.controller.ts` | Adicionar handler `@Get(':customerId/audit-events')` nele |
| `CustomersModule` | `apps/api-app/src/presentation/admin/customers/customers.module.ts` | Registrar `GetCustomerAuditUseCase` em providers |

---

## Components

### 1. `InternalAuditRepository` — extensão de interface (domain)

- **Purpose**: Adiciona método de filtragem por lista de atores
- **Location**: `apps/api-app/src/domain/internal-audit/internal-audit.repository.ts`
- **Interfaces**:
  - `findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit>`
- **Dependencies**: nenhuma nova
- **Reuses**: Interface `PaginatedInternalAudit` já existente

### 2. `PrismaInternalAuditRepository` — nova query

- **Purpose**: Implementa `findByActors` usando Prisma `actor IN (...)` 
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts`
- **Interfaces**:
  ```typescript
  async findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit>
  // WHERE actor IN actors AND actorRole LIKE 'mjv-%'
  // ORDER BY createdAt DESC, SKIP/TAKE paginado
  ```
- **Dependencies**: `PrismaService`
- **Reuses**: `toProps()` privado já existente; padrão `[findMany + count]` de `findPaginated`

### 3. `MockInternalAuditRepository` — nova query (test)

- **Purpose**: Implementa `findByActors` em memória para specs/e2e
- **Location**: `apps/api-app/src/application/internal-audit/get-internal-audit.usecase.ts` (arquivo de mock)
- **Interfaces**: mesma assinatura de `findByActors`
- **Reuses**: `this.store` + `.filter(e => actors.includes(e.actor))`

### 4. `GetCustomerAuditUseCase`

- **Purpose**: Orquestra: busca assignments → extrai nomes → consulta internal audit filtrado
- **Location**: `apps/api-app/src/application/customer/get-customer-audit.usecase.ts`
- **Interfaces**:
  ```typescript
  input:  { customerId: string; page: number; limit: number }
  output: { items: InternalAuditEvent[]; total: number; page: number; limit: number }
  ```
- **Dependencies**: `MJV_ASSIGNMENT_REPOSITORY`, `INTERNAL_AUDIT_REPOSITORY`
- **Reuses**: `InternalAuditEvent` type de `internal-audit.ts`; padrão de `GetInternalAuditUseCase`

**Fluxo interno**:
```
1. assignments = await mjvAssignmentRepo.findAllByCustomer(customerId)
2. actorNames = assignments.map(a => a.mjvUser.name)
3. if (actorNames.length === 0) return { items: [], total: 0, page, limit }
4. paginated = await internalAuditRepo.findByActors(actorNames, page, limit)
5. items = paginated.items.map(e => ({ id, timestamp, event, actor, actorRole, detail?, severity }))
6. return { items, total: paginated.total, page, limit }
```

### 5. `CustomersController` — novo handler

- **Purpose**: Endpoint `GET :customerId/audit-events`
- **Location**: `apps/api-app/src/presentation/admin/customers/customers.controller.ts`
- **Interfaces**:
  ```
  @Get(':customerId/audit-events')
  @Roles('mjv-admin', 'mjv-member')
  async customerAuditEvents(@Param('customerId') customerId: string, @Query() query)
  ```
- **Dependencies**: `GetCustomerAuditUseCase`
- **Reuses**: Padrão Zod de validação de `page`/`limit` (igual ao handler `/overview`)

### 6. `useCustomerAuditEventsPaginated` (frontend hook)

- **Purpose**: Paginated fetch dos eventos de auditoria de um cliente específico
- **Location**: `apps/web/src/features/admin/hooks/use-customer-audit.ts` *(novo arquivo)*
- **Interfaces**:
  ```typescript
  function useCustomerAuditEventsPaginated(
    customerId: string,
    open: boolean,
    pageSize?: number,  // default 10
  ): PaginatedInternalAudit
  ```
- **Dependencies**: `useAuth`, `apiFetch`
- **Reuses**: Clone exato de `useInternalAuditPaginated` com URL `/app/admin/customers/${customerId}/audit-events`

### 7. `AuditSection` em `OperationsPanel.tsx` — update

- **Purpose**: Substituir mock por hook real, receber `tenantId`
- **Location**: `apps/web/src/features/tenants/components/OperationsPanel.tsx`
- **Mudanças**:
  - `AuditSection` recebe `tenantId: string` e `open: boolean`
  - Chama `useCustomerAuditEventsPaginated(tenantId, open)` em vez de usar `MOCK_AUDIT_EVENTS`
  - Adiciona IntersectionObserver sentinel (igual a `AuditSectionInternal`)
  - `OperationsPanel` passa `tenantId` e `auditOpen` para `AuditSection`
- **Reuses**: `AuditSectionView` (component presentacional) — sem mudança

---

## Data Models

### `InternalAuditRepository` (extensão)

```typescript
interface InternalAuditRepository {
  save(event: InternalAudit): Promise<void>;
  findPaginated(page: number, limit: number): Promise<PaginatedInternalAudit>;
  // NOVO:
  findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit>;
}
```

### `GetCustomerAuditInput / Output`

```typescript
interface GetCustomerAuditInput {
  customerId: string;
  page: number;
  limit: number;
}

interface GetCustomerAuditOutput {
  items: InternalAuditEvent[];  // mesmo shape de GetInternalAuditOutput
  total: number;
  page: number;
  limit: number;
}
```

### DTO de validação (Zod)

```typescript
// apps/api-app/src/presentation/admin/customers/dto/list-customer-audit.dto.ts
const ListCustomerAuditSchema = z.object({
  page:  z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
```

---

## Error Handling Strategy

| Cenário | Handling | Impacto no usuário |
|---|---|---|
| `customerId` não encontrado (nenhum assignment) | Use case retorna `{ items: [], total: 0 }` (não 404) | Lista vazia — "Nenhum evento de auditoria registrado." |
| `customerId` inválido / malformed | Zod valida `customerId` como string non-empty no DTO | 400 |
| `page`/`limit` inválidos | Zod rejeita | 400 |
| Erro no Prisma | Exceção propagada → NestJS retorna 500 | Mensagem "Erro ao carregar auditoria." no frontend |
| Fetch erro no frontend | `error` state no hook → `AuditSectionView` exibe mensagem de erro | Mensagem de erro inline |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| Endpoint separado vs query param em `/audit-events` | Endpoint separado `:customerId/audit-events` | Segue convenção REST já usada em `:customerId/overview` e `:customerId/members` |
| Novo arquivo de hook vs estender `use-global-audit.ts` | Novo arquivo `use-customer-audit.ts` | Evita acoplamento: global audit e customer audit têm URLs e shapes distintos |
| Roles do endpoint | `mjv-admin` e `mjv-member` | `mjv-member` pode ver drill-in de seus clientes atribuídos; alinhado com `/overview` |
| Sem deduplicação na v1 | N/A | Fonte única (InternalAudit) → não há eventos duplicados a deduplicar |
| `actorNames` vazio → retorna vazio (não erro) | return `{ items: [], total: 0 }` | Cliente sem MJV members atribuídos é estado válido |

---

## Arquivos a criar/modificar

| Arquivo | Tipo | Ação |
|---|---|---|
| `apps/api-app/src/domain/internal-audit/internal-audit.repository.ts` | backend | Adicionar `findByActors` à interface |
| `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts` | backend | Implementar `findByActors` |
| `apps/api-app/src/application/internal-audit/get-internal-audit.usecase.ts` | backend | Adicionar `findByActors` ao mock (para specs) |
| `apps/api-app/src/application/customer/get-customer-audit.usecase.ts` | backend | **Novo** use case |
| `apps/api-app/src/presentation/admin/customers/dto/list-customer-audit.dto.ts` | backend | **Novo** DTO Zod |
| `apps/api-app/src/presentation/admin/customers/customers.controller.ts` | backend | Adicionar handler + injetar use case |
| `apps/api-app/src/presentation/admin/customers/customers.module.ts` | backend | Registrar `GetCustomerAuditUseCase` |
| `apps/web/src/features/admin/hooks/use-customer-audit.ts` | frontend | **Novo** hook |
| `apps/web/src/features/tenants/components/OperationsPanel.tsx` | frontend | Atualizar `AuditSection` + `OperationsPanel` |
