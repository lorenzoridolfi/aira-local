# Gerenciar Conta do Cliente — Tasks

## Status Legend
- `[ ]` Pendente
- `[~]` Em andamento
- `[x]` Concluída
- `[!]` Bloqueada

## Dependências

```
⚠️ BLOQUEADOR EXTERNO: US-007 T01 (migration add-plans) deve rodar antes
   pois a migration deste feature adiciona planId FK para Tenant → Plan.

T01 (schema: extend Tenant) ────────────────────────────────────────────────┐
T02 (domain: CustomerAccount) ──────────────────────────────────────────────┤
                                                                             ↓
                        T03 (use cases + T04 unit tests) ──→ T05 (infra) ──→ T06 (presentation)
                                                                             │
                                                                       T07 (frontend)
                                                                       T08 (integration tests)
```

`AdminRoleGuard` reutilizado de US-007 T06 — deve estar disponível.

`[P]` = pode rodar em paralelo com tarefas do mesmo nível

---

## T01 — Prisma Schema: extend Tenant + User `[P com T02, após US-007 T01]`

**Status:** `[x]` (executado junto com US-007 T01)

**O que:** Adicionar campos administrativos ao model `Tenant` existente e campo `disabledAt` ao `User`.

**Onde:** `apps/api-app/prisma/schema.prisma`

**Depende de:** US-007 T01 (migration add-plans executada — Plan model disponível)

**Implementar:**

Modificar o model `Tenant` (adicionar campos novos, não remover nada existente):
```prisma
model Tenant {
  // ... campos existentes preservados ...
  status     String    @default("trial")
  planId     String?   @map("plan_id") @db.Uuid
  disabledAt DateTime? @map("disabled_at")
  // ... relações existentes preservadas ...
  plan       Plan?     @relation(fields: [planId], references: [id])
}
```

Modificar o model `User`:
```prisma
model User {
  // ... campos existentes preservados ...
  disabledAt DateTime? @map("disabled_at")
}
```

> Verificar que a relação `Plan.tenants Tenant[]` já está presente (adicionada em US-007 T01).

**Pronto quando:**
- [ ] `pnpm --filter api-app prisma migrate dev --name extend-tenant-customer-fields` executa sem erro
- [ ] `pnpm --filter api-app prisma generate` gera tipos atualizados

**Gate:** `pnpm --filter api-app prisma validate`

---

## T02 — Domain Layer: CustomerAccount `[P com T01]`

**Status:** `[x]`

**O que:** Criar entidade `CustomerAccount`, interface de repositório e erros tipados.

**Onde:** `apps/api-app/src/domain/customer/`

**Depende de:** —

**Reutiliza:** Padrão de `domain/upload/upload.entity.ts` + `domain/email-template/email-scenario.entity.ts`

**Arquivos a criar:**

### `domain/customer/customer-account.entity.ts`
Conforme `design.md`:
- `CustomerStatus = 'trial' | 'active' | 'disabled'`
- `static create({ name })` → valida nome, gera slug, status inicial `'trial'`
- `assignPlan(planId)` → seta planId + status `'active'`
- `disable()` → seta status `'disabled'` + disabledAt
- `static slugify(name)` → normalização NFD, lowercase, hífens

### `domain/customer/customer-account.repository.ts`
```typescript
export interface CustomerAccountRepository {
  findAll(): Promise<CustomerAccount[]>;
  findById(id: string): Promise<CustomerAccount | null>;
  existsBySlug(slug: string): Promise<boolean>;
  save(customer: CustomerAccount): Promise<void>;
  disableWithUsers(customerId: string): Promise<void>;
}
export const CUSTOMER_ACCOUNT_REPOSITORY = Symbol('CustomerAccountRepository');
```

### `domain/customer/customer-account.errors.ts`
```typescript
export class CustomerNotFoundError extends DomainError {
  readonly code = 'CUSTOMER_NOT_FOUND'; readonly httpStatus = 404;
  constructor() { super('Conta de cliente não encontrada'); }
}
export class CustomerNameRequiredError extends DomainError {
  readonly code = 'CUSTOMER_NAME_REQUIRED'; readonly httpStatus = 422;
  constructor() { super('Nome do cliente é obrigatório'); }
}
export class CustomerAlreadyDisabledError extends DomainError {
  readonly code = 'CUSTOMER_ALREADY_DISABLED'; readonly httpStatus = 409;
  constructor() { super('Cliente já está desabilitado'); }
}
```

### `domain/customer/index.ts`
Re-exportar tudo.

**Pronto quando:**
- [ ] Arquivos criados sem erros de TypeScript
- [ ] `pnpm --filter api-app typecheck` passa

**Gate:** `pnpm --filter api-app typecheck`

---

## T03 — Application: 4 Use Cases `[após T02, junto com T04]`

**Status:** `[x]`

**O que:** Implementar os 4 use cases de gestão de conta.

**Onde:** `apps/api-app/src/application/customer/`

**Depende de:** T02 (entities + interfaces), US-007 T02 (PlanRepository interface para `assign-plan`)

**Arquivos a criar:**

### `create-customer.usecase.ts`
```typescript
// Input: { name: string }
// Output: { id: string; slug: string }
// 1. CustomerAccount.create({ name })  → lança CustomerNameRequiredError se vazio
// 2. repo.existsBySlug(slug) → se existir, sufixo sequencial "-2", "-3"...
// 3. repo.save(customer)
// 4. return { id, slug }
```

### `list-customers.usecase.ts`
```typescript
// Output: Array<{ id, name, slug, status, planId, createdAt }>
// 1. repo.findAll()
// 2. return customers.map(c => c.toProps())
```

### `assign-plan.usecase.ts`
```typescript
// Input: { customerId: string; planId: string }
// 1. customerRepo.findById(customerId) → CustomerNotFoundError se null
// 2. planRepo.findById(planId) → PlanNotFoundError se null (importar de US-007)
// 3. customer.assignPlan(planId)
// 4. customerRepo.save(customer)
// 5. return customer.toProps()
```

### `disable-customer.usecase.ts`
```typescript
// Input: { customerId: string }
// 1. repo.findById(customerId) → CustomerNotFoundError se null
// 2. Se customer.status === 'disabled': retornar customer.toProps() (idempotente)
// 3. customer.disable()
// 4. repo.disableWithUsers(customerId) — transação Prisma
// 5. return customer.toProps()
```

### `index.ts`
Re-exportar os 4 use cases.

**Pronto quando:**
- [ ] 4 use cases criados e compilam
- [ ] Lógica alinhada com ACs do spec

**Gate:** `pnpm --filter api-app typecheck`

---

## T04 — Unit Tests `[junto com T03]`

**Status:** `[x]`

**O que:** Testes unitários para os 4 use cases com repositórios in-memory.

**Onde:** `apps/api-app/src/application/customer/__tests__/`

**Depende de:** T02 (interfaces para criar fakes)

**Cobertura:**

| Use Case | Happy Path | Erros |
|---|---|---|
| `CreateCustomerUseCase` | cria com nome válido; slug gerado; slug duplicado gera sufixo | nome vazio |
| `ListCustomersUseCase` | lista vazia; lista com clientes | — |
| `AssignPlanUseCase` | associa plano → status vira `active` | cliente não encontrado; plano não encontrado |
| `DisableCustomerUseCase` | desabilita → status `disabled`; idempotente (já desabilitado) | cliente não encontrado |

**Pronto quando:**
- [ ] Todos os testes passam: `pnpm --filter api-app test`

**Gate:** `pnpm --filter api-app test`

---

## T05 — Infrastructure: PrismaCustomerRepository `[após T01+T02]`

**Status:** `[x]`

**O que:** Implementar `PrismaCustomerRepository` e registrar no `PersistenceModule`.

**Onde:** `apps/api-app/src/infrastructure/persistence/`

**Depende de:** T01 (Prisma types), T02 (CustomerAccountRepository interface)

**Reutiliza:** Padrão de `prisma-workspace.repository.ts`

**Arquivos a criar/modificar:**

### `prisma-customer.repository.ts`
Conforme `design.md`:
- `findAll()`: `prisma.tenant.findMany()` → `CustomerAccount.reconstitute()`
- `findById(id)`: `prisma.tenant.findUnique()`
- `existsBySlug(slug)`: `prisma.tenant.findUnique({ where: { slug }, select: { id: true } })`
- `save(customer)`: `prisma.tenant.upsert()`
- `disableWithUsers(customerId)`: `prisma.$transaction([UPDATE tenant, UPDATE users])`

### `persistence.module.ts` (modificar)
```typescript
{ provide: CUSTOMER_ACCOUNT_REPOSITORY, useClass: PrismaCustomerRepository },
// + exportar CUSTOMER_ACCOUNT_REPOSITORY
```

**Pronto quando:**
- [ ] Repositório implementa interface sem erros TS
- [ ] `PersistenceModule` exporta o token

**Gate:** `pnpm --filter api-app typecheck`

---

## T06 — Presentation: Controller + Module `[após T03+T05, reutiliza AdminRoleGuard de US-007]`

**Status:** `[x]`

**O que:** DTOs Zod, controller REST, módulo e registro no `AppModule`.

**Onde:** `apps/api-app/src/presentation/admin/customers/`

**Depende de:** T03 (use cases), T05 (PersistenceModule), US-007 T06 (AdminRoleGuard)

**Reutiliza:** `presentation/admin/guards/admin-role.guard.ts`

**Arquivos a criar:**

### `dto/create-customer.dto.ts`
```typescript
export const CreateCustomerSchema = z.object({
  name: z.string().min(1).max(200),
});
```

### `dto/assign-plan.dto.ts`
```typescript
export const AssignPlanSchema = z.object({
  planId: z.string().uuid(),
});
```

### `customers.controller.ts`
```typescript
@Controller('admin/customers')
@UseGuards(AdminRoleGuard)
export class CustomersController {
  @Get()          // → listCustomers.execute()
  @Post()         // → createCustomer.execute()
  @Post(':id/plan')    // → assignPlan.execute()
  @Patch(':id/disable')  // → disableCustomer.execute()
}
```

HTTP codes:
- `GET /admin/customers` → 200
- `POST /admin/customers` → 201
- `POST /admin/customers/:id/plan` → 200
- `PATCH /admin/customers/:id/disable` → 200

### `customers.module.ts`
```typescript
@Module({
  imports: [PersistenceModule],
  controllers: [CustomersController],
  providers: [CreateCustomerUseCase, ListCustomersUseCase, AssignPlanUseCase, DisableCustomerUseCase],
  // AssignPlanUseCase precisa de PLAN_REPOSITORY — importar PlansModule ou re-exportar do PersistenceModule
})
```

### `app.module.ts` (modificar)
Adicionar `CustomersModule` ao array de `imports`.

**Pronto quando:**
- [ ] `GET /admin/customers` → 200 `[]`
- [ ] `POST /admin/customers` com `{ name: "Acme" }` → 201 `{ id, slug: "acme" }`
- [ ] `PATCH /admin/customers/:id/disable` → 200, `status: "disabled"`
- [ ] `pnpm --filter api-app build` passa

**Gate:** `pnpm --filter api-app build`

---

## T07 — Frontend: useTenants + componentes `[após T06]`

**Status:** `[x]`

**O que:** Substituir mock de tenants/clientes por chamadas à API real.

**Onde:** `apps/web/src/features/tenants/`

**Depende de:** T06 (endpoints funcionando)

**Arquivos a modificar:**

### `hooks/use-tenants.ts`
Substituir in-memory store + localStorage por:
```typescript
// GET  /api/app/admin/customers → lista clientes
// POST /api/app/admin/customers → criar
// POST /api/app/admin/customers/:id/plan → associar plano
// PATCH /api/app/admin/customers/:id/disable → desabilitar
```
Usar `apiFetch` de `lib/api.ts` e `useMutation` de `hooks/use-mutation.ts`.

### `components/CreateTenantModal.tsx`
Substituir mock `createTenant()` por chamada ao hook real.

### `components/TenantStatusActions.tsx`
Substituir mock `disableTenant()` por chamada ao endpoint real.

### `features/settings/components/SettingsAside.tsx`
Substituir `MOCK_TENANTS` por lista do hook `useTenants()`.

**Pronto quando:**
- [ ] Criar cliente na UI → aparece na lista após refresh
- [ ] Desabilitar cliente → status muda para "disabled" após refresh
- [ ] Nenhuma escrita em localStorage para clientes
- [ ] Console sem erros de rede relacionados a clientes

**Gate:** Inspeção visual no browser — Network tab mostra `GET /api/app/admin/customers` ao abrir Settings.

---

## T08 — Integration Tests `[após T06]`

**Status:** `[ ]` ⚠️ Requer banco de dados em execução (`docker compose up`)

**O que:** Testes de integração HTTP para os endpoints de clientes.

**Onde:** `apps/api-app/test/integration/customers/`

**Depende de:** T06 (controller registrado), US-007 T09 (setup de integração já existente)

**Cobertura:**

| ID | Cenário | Esperado |
|---|---|---|
| GCC-IT01 | `GET /admin/customers` → 200 `[]` inicial | 200 |
| GCC-IT02 | `POST /admin/customers` com `{ name: "Acme" }` → 201 `{ id, slug: "acme" }` | 201 |
| GCC-IT03 | `POST /admin/customers` com nome vazio → 422 | 422 |
| GCC-IT04 | `POST /admin/customers` slug duplicado → slug com sufixo `-2` | 201 |
| GCC-IT05 | `GET /admin/customers` após criar → retorna 1 item com `status: "trial"` | 200 |
| GCC-IT06 | `POST /admin/customers/:id/plan` com planId válido → 200, `status: "active"` | 200 |
| GCC-IT07 | `POST /admin/customers/:id/plan` com planId inexistente → 404 | 404 |
| GCC-IT08 | `PATCH /admin/customers/:id/disable` → 200, `status: "disabled"` | 200 |
| GCC-IT09 | `PATCH /admin/customers/:id/disable` (já desabilitado) → 200 idempotente | 200 |
| GCC-IT10 | `PATCH /admin/customers/:id/disable` cliente inexistente → 404 | 404 |
| GCC-IT11 | Request sem `X-App-Role` → 403 | 403 |

**Pronto quando:**
- [ ] Todos os 11 casos cobertos e passando

**Gate:** `pnpm --filter api-app test:integration`

---

## Ordem de Execução Recomendada

```
Pré-requisito: US-007 T01 migration executada

Fase 1 [paralelo]: T01 + T02
Fase 2 [paralelo]: T03+T04 + T05
Fase 3 [sequencial]: T06
Fase 4 [paralelo]: T07 + T08
```

## Gate Final

```bash
pnpm --filter api-app prisma migrate dev --name extend-tenant-customer-fields
pnpm --filter api-app test              # unit tests passando
pnpm --filter api-app test:integration  # integration tests passando
pnpm --filter api-app build             # zero erros de compilação
```
