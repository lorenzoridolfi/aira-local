# Tasks — Gerenciar Membros do Cliente (US-002)

**Status geral:** `[x] Concluído`  
**Gate global:** `pnpm --filter api-app test` → 100% pass

> Nota: T-MC-00 (infra de roles) é **compartilhado** com US-004. Execute uma vez apenas.

---

## Fase 1 — Infraestrutura Compartilhada

### T-MC-00 — @Roles() decorator + update AdminRoleGuard
**Status:** `[x]`  
**[SHARED]** Utilizado por US-002 e US-004. Execute antes de qualquer controller.

**What:** Criar `@Roles(...roles)` usando `SetMetadata` do NestJS e atualizar `AdminRoleGuard` para ler roles por método via `Reflector`. Se sem decorator, mantém default `['mjv-admin']`.

**Where:**
- Criar: `apps/api-app/src/presentation/admin/guards/roles.decorator.ts`
- Atualizar: arquivo do `AdminRoleGuard` (localizar com `grep -r "AdminRoleGuard" apps/api-app/src --include="*.ts" -l`)

**Depends on:** —  
**Reuses:** Padrão NestJS `Reflector` + `SetMetadata`

**Done when:**
- `@Roles('mjv-admin', 'customer-admin')` aplicado a um método substitui o default do guard
- Sem `@Roles()`, guard continua exigindo `mjv-admin` (comportamento atual preservado)

**Tests:** Sem teste unitário separado — coberto pelos controller tests das features

**Gate:** `pnpm --filter api-app test`

---

### T-MC-01 — Prisma migration: User.keycloakId nullable + User.status
**Status:** `[x]`  
**Depends on:** T-MC-00 (pode rodar em paralelo)

**What:** Alterar `schema.prisma` — `User.keycloakId` de `String @unique` para `String? @unique`; adicionar `status String @default("active")`.

**Where:** `apps/api-app/prisma/schema.prisma`

**Migration:** `pnpm --filter api-app prisma migrate dev --name extend-user-invite-status`

**Done when:**
- `prisma migrate status` mostra migração aplicada
- Build do projeto compila sem erros de tipo

**Tests:** N/A (schema change)  
**Gate:** `pnpm --filter api-app prisma migrate status`

---

## Fase 2 — Domínio

### T-MC-02 — CustomerMember entity + errors
**Status:** `[x]`  
**Depends on:** T-MC-01

**What:** Criar entidade `CustomerMember` e arquivo de erros de domínio.

**Where:**
- `apps/api-app/src/domain/customer-member/customer-member.entity.ts`
- `apps/api-app/src/domain/customer-member/customer-member.errors.ts`
- `apps/api-app/src/domain/customer-member/index.ts`

**Reuses:** Padrão de `CustomerAccount` entity (construtor privado, `static create()`, `static reconstitute()`, `toProps()`, getters)

**Props:**
```typescript
{ id, tenantId, email, name, appRole, status, keycloakId: string|null, disabledAt: Date|null, createdAt, updatedAt }
```

**Erros:**
- `MemberNotFoundError` (404, `MEMBER_NOT_FOUND`)
- `MemberEmailDuplicateError` (409, `MEMBER_EMAIL_DUPLICATE`)
- `MemberEmailInvalidError` (422, `MEMBER_EMAIL_INVALID`)
- `MemberRoleForbiddenError` (403, `MEMBER_ROLE_FORBIDDEN`)
- `MemberNotInTenantError` (403, `MEMBER_NOT_IN_TENANT`)

**Done when:** `CustomerMember.create({...})` e `CustomerMember.reconstitute({...})` funcionam; erros têm code e httpStatus corretos

**Tests:** `src/domain/customer-member/__tests__/customer-member.entity.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-03 — ICustomerMemberRepository interface
**Status:** `[x]`  
**Depends on:** T-MC-02

**What:** Criar interface e token de injeção.

**Where:** `apps/api-app/src/domain/customer-member/customer-member.repository.ts`

**Interface:**
```typescript
export const CUSTOMER_MEMBER_REPOSITORY = Symbol('CustomerMemberRepository');
interface ICustomerMemberRepository {
  findAllByTenant(tenantId: string): Promise<CustomerMember[]>
  findById(id: string, tenantId: string): Promise<CustomerMember | null>
  existsByEmail(email: string, tenantId: string): Promise<boolean>
  save(member: CustomerMember): Promise<void>
}
```

**Reuses:** Padrão de `CUSTOMER_ACCOUNT_REPOSITORY` symbol em `customer-account.repository.ts`

**Done when:** Interface exportada no `index.ts` do módulo domain

**Tests:** N/A (interface pura)  
**Gate:** `pnpm --filter api-app build` sem erros de tipo

---

## Fase 3 — Infraestrutura

### T-MC-04 — PrismaCustomerMemberRepository
**Status:** `[x]`  
**Depends on:** T-MC-03

**What:** Implementar `ICustomerMemberRepository` usando `prisma.user`.

**Where:** `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts`

**Reuses:** Padrão de `PrismaCustomerRepository` (upsert, reconstitute, `@Injectable()`)

**Queries:**
- `findAllByTenant`: `prisma.user.findMany({ where: { tenantId, status: { not: 'removed' } } })`
- `findById`: `prisma.user.findFirst({ where: { id, tenantId } })`
- `existsByEmail`: `prisma.user.count({ where: { tenantId, email } }) > 0`
- `save`: `prisma.user.upsert({ where: { id }, create: {...}, update: {...} })`

**Done when:** Implementa todos os métodos da interface sem erros de tipo

**Tests:** N/A (sem teste isolado — coberto pelos use case tests com in-memory repo)  
**Gate:** `pnpm --filter api-app build`

---

### T-MC-05 — Registrar CUSTOMER_MEMBER_REPOSITORY no PersistenceModule
**Status:** `[x]`  
**Depends on:** T-MC-04

**What:** Adicionar `PrismaCustomerMemberRepository` no `providers` e `exports` do `PersistenceModule`.

**Where:** Localizar com `grep -r "PersistenceModule" apps/api-app/src --include="*.ts" -l`

**Reuses:** Padrão de registro de `PrismaCustomerRepository` no mesmo módulo

**Done when:** `CUSTOMER_MEMBER_REPOSITORY` exportado do `PersistenceModule`

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

## Fase 4 — Use Cases [Paralelos após T-MC-05]

### T-MC-06 [P] — InviteCustomerMembersUseCase
**Status:** `[x]`  
**Depends on:** T-MC-05

**What:** Criar membros em batch. Processamento parcial: membros válidos são criados mesmo que outros falhem.

**Where:** `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string; members: Array<{ name: string; email: string; role?: string }>; callerRole: string }
output: Array<{ email: string; status: 'created' | 'duplicate' | 'error'; memberId?: string; error?: string }>
```

**Lógica:**
1. Verificar que `customerId` existe via `ICustomerAccountRepository`
2. Para cada membro: validar email, checar `existsByEmail`, criar `CustomerMember` com `status: 'pending'`, `keycloakId: null`
3. Retornar resultado por item

**Reuses:** `ICustomerMemberRepository` (CUSTOMER_MEMBER_REPOSITORY), `ICustomerAccountRepository` (CUSTOMER_ACCOUNT_REPOSITORY)

**Done when:** Batch com 2 membros (1 válido, 1 duplicado) retorna `[{status:'created'}, {status:'duplicate'}]`

**Tests:** `src/application/customer-member/__tests__/invite-customer-members.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-07 [P] — ListCustomerMembersUseCase
**Status:** `[x]`  
**Depends on:** T-MC-05

**What:** Listar membros de um tenant.

**Where:** `apps/api-app/src/application/customer-member/list-customer-members.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string }
output: CustomerMemberProps[]
```

**Done when:** Retorna array vazio para tenant sem membros; retorna membros do tenant correto

**Tests:** `src/application/customer-member/__tests__/list-customer-members.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-08 [P] — UpdateCustomerMemberRoleUseCase
**Status:** `[x]`  
**Depends on:** T-MC-05

**What:** Editar role de membro. Admin Cliente só pode atribuir `mjv-member` (RN-GMC-010).

**Where:** `apps/api-app/src/application/customer-member/update-customer-member-role.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string; memberId: string; role: string; callerRole: string }
output: CustomerMemberProps
```

**Lógica:** Se `callerRole === 'customer-admin'` e `role !== 'mjv-member'` → lança `MemberRoleForbiddenError`

**Done when:** 
- `mjv-admin` pode atribuir qualquer role
- `customer-admin` com role ≠ `mjv-member` lança `MemberRoleForbiddenError`
- Membro inexistente lança `MemberNotFoundError`

**Tests:** `src/application/customer-member/__tests__/update-customer-member-role.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-09 [P] — RemoveCustomerMemberUseCase
**Status:** `[x]`  
**Depends on:** T-MC-05

**What:** Soft-delete — seta `status: 'removed'` e `disabledAt`. Idempotente.

**Where:** `apps/api-app/src/application/customer-member/remove-customer-member.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string; memberId: string }
output: void
```

**Done when:**
- Membro tem `status: 'removed'` após execute
- Segunda chamada não lança erro (idempotente)
- Membro inexistente lança `MemberNotFoundError`

**Tests:** `src/application/customer-member/__tests__/remove-customer-member.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-10 [P] — DisableCustomerMemberUseCase
**Status:** `[x]`  
**Depends on:** T-MC-05

**What:** Desabilitar membro (sem remover). Seta `status: 'disabled'`. Idempotente.

**Where:** `apps/api-app/src/application/customer-member/disable-customer-member.usecase.ts`

**Input/Output:**
```typescript
input: { customerId: string; memberId: string }
output: CustomerMemberProps
```

**Done when:**
- Membro tem `status: 'disabled'` após execute
- Segunda chamada é idempotente
- Membro de outro tenant lança `MemberNotInTenantError`

**Tests:** `src/application/customer-member/__tests__/disable-customer-member.usecase.spec.ts`  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-11 — index.ts da camada application
**Status:** `[x]`  
**Depends on:** T-MC-06, T-MC-07, T-MC-08, T-MC-09, T-MC-10

**What:** Criar barrel `apps/api-app/src/application/customer-member/index.ts` exportando todos os use cases.

**Gate:** `pnpm --filter api-app build`

---

## Fase 5 — Presentation

### T-MC-12 — CustomerMembersController + DTOs + Module
**Status:** `[x]`  
**Depends on:** T-MC-11

**What:** Controller com os 5 endpoints. DTOs Zod. Module que importa PersistenceModule.

**Where:**
- `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts`
- `apps/api-app/src/presentation/admin/customer-members/dto/invite-members.dto.ts`
- `apps/api-app/src/presentation/admin/customer-members/dto/update-member-role.dto.ts`
- `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts`

**Endpoints:**
```
GET    /admin/customers/:customerId/members              @Roles('mjv-admin','customer-admin')
POST   /admin/customers/:customerId/members/invite       @Roles('mjv-admin','customer-admin')
PATCH  /admin/customers/:customerId/members/:id/role     @Roles('mjv-admin','customer-admin')
DELETE /admin/customers/:customerId/members/:id          @Roles('mjv-admin','customer-admin')
PATCH  /admin/customers/:customerId/members/:id/disable  @Roles('customer-admin')
```

**Reuses:** Padrão `CustomersController` (Zod safeParse inline, lança `ValidationError`, `@UseGuards(AdminRoleGuard)`)

**Done when:** Build compila; controller exportado no module

**Tests:** `src/presentation/admin/customer-members/__tests__/customer-members.controller.spec.ts` (unit — mocks dos use cases via `vi.fn()`)  
**Gate:** `pnpm --filter api-app test`

---

### T-MC-13 — Registrar CustomerMembersModule no AppModule
**Status:** `[x]`  
**Depends on:** T-MC-12

**What:** Adicionar `CustomerMembersModule` ao array de imports do `AppModule`.

**Where:** Localizar AppModule com `grep -r "class AppModule" apps/api-app/src --include="*.ts" -l`

**Done when:** `pnpm --filter api-app build` sem erros; endpoints respondem com 401/403 sem header correto

**Tests:** N/A  
**Gate:** `pnpm --filter api-app build`

---

## Fase 6 — Frontend [Paralelos após T-MC-13]

### T-MC-14 [P] — Frontend: useCustomerMembers hook
**Status:** `[x]`  
**Depends on:** T-MC-13

**What:** Criar hook React que consome os endpoints de customer-members.

**Where:** `apps/web/src/features/tenants/hooks/use-customer-members.ts`

**Interface do hook:**
```typescript
useCustomerMembers(customerId: string) → {
  members: CustomerMemberDto[]
  isLoading: boolean
  invite(batch: InviteItem[]): Promise<InviteResult[]>
  updateRole(memberId: string, role: string): Promise<void>
  remove(memberId: string): Promise<void>
  disable(memberId: string): Promise<void>
}
```

**Reuses:** Padrão de `use-tenants.ts` (fetch, mutações, estado local)

**Done when:** Hook exportado; tipagens corretas; sem erros de compilação TS

**Tests:** N/A (hook sem lógica de negócio — testado via integração de UI)  
**Gate:** `pnpm --filter web build` (ou equivalente)

---

### T-MC-15 [P] — Frontend: wire BulkInviteMembersModal
**Status:** `[x]`  
**Depends on:** T-MC-14

**What:** Conectar `BulkInviteMembersModal` ao `useCustomerMembers(customerId).invite()`.

**Where:** `apps/web/src/features/tenants/components/BulkInviteMembersModal.tsx`

**Reuses:** `useCustomerMembers` hook (T-MC-14)

**Done when:** Modal submete para `POST /admin/customers/:id/members/invite`; exibe feedback por item (criado/duplicado/erro)

**Tests:** N/A  
**Gate:** `pnpm --filter web build`

---

### T-MC-16 [P] — Frontend: wire MembersList
**Status:** `[x]`  
**Depends on:** T-MC-14

**What:** Conectar listagem de membros no `ClienteMembersDrillIn` ao `useCustomerMembers(customerId).members`.

**Where:** Localizar `MembersList` em `apps/web/src/features/tenants/` ou `features/admin/`

**Done when:** Lista exibe membros retornados pelo backend; member_count em `use-tenants.ts` reflete `members.length`

**Tests:** N/A  
**Gate:** `pnpm --filter web build`

---

## Rastreabilidade de Requisitos

| Task | Requisito | Story |
|---|---|---|
| T-MC-06 | GMC-01, GMC-02 | GMC-US-01, GMC-US-02 |
| T-MC-07 | — | GMC-US-01 (lista) |
| T-MC-08 | GMC-03 | GMC-US-03 |
| T-MC-09 | GMC-04 | GMC-US-04 |
| T-MC-10 | GMC-05 | GMC-US-05 |
| T-MC-12 | GMC-06 | GMC-US-03, GMC-US-05 |

---

## Ordem de Execução Recomendada

```
T-MC-00 (guard)
    │
T-MC-01 (migration)
    │
T-MC-02 → T-MC-03 (domain)
    │
T-MC-04 → T-MC-05 (infra)
    │
┌───┼────┬────┬────┐
T-MC-06 T-MC-07 T-MC-08 T-MC-09 T-MC-10  [P]
└───┴────┴────┴────┘
    │
T-MC-11 (barrel)
    │
T-MC-12 → T-MC-13 (presentation)
    │
┌───┼────┐
T-MC-14 T-MC-15 T-MC-16  [P frontend]
```

---

## Fase 7 — Onda 2.1: persistência das ações + disable/enable mjv-admin (Decisão 2026-05-29)

> Correção: as ações de role/remover/desabilitar no `MembersList` só mutavam
> estado local (não persistiam). Wiring real + nova capacidade de reabilitar.
> Decisão de produto: **desabilitar e reabilitar são exclusivos do `mjv-admin`**
> (RN-GMC-008 alterada, RN-GMC-011 adicionada).

### T-MC-17 — Wiring de persistência: role + remover na UI
**Status:** `[x]`
**What:** `use-customer-members` ganha `updateRole`/`remove`; `MembersList` recebe `onChangeRole`/`onRemove` (otimista + revert); `ClienteMembersDrillIn` repassa (source customer).
**Where:** `use-customer-members.ts`, `ClienteMembersDrillIn.tsx`, `MembersList.tsx`
**Tests:** `use-customer-members.test.tsx` (PATCH role, DELETE, erro)
**Gate:** `pnpm --filter web test`

### T-MC-18 — EnableCustomerMemberUseCase + disable/enable mjv-admin only
**Status:** `[x]`
**What:** Entity `enable()`; `EnableCustomerMemberUseCase` (idempotente); controller: `disable` muda para `@Roles('mjv-admin')` e novo `PATCH .../enable` `@Roles('mjv-admin')`; registrar no module.
**Where:** `customer-member.entity.ts`, `enable-customer-member.usecase.ts`, `customer-members.controller.ts`, `customer-members.module.ts`, barrel
**Tests:** `enable-customer-member.usecase.spec.ts`, `customer-members.controller.spec.ts` (disable + enable)
**Gate:** `pnpm --filter api-app test`

### T-MC-19 — Wiring de disable/enable na UI
**Status:** `[x]`
**What:** `use-customer-members` ganha `disable`/`enable`; `MembersList` recebe `onDeactivate`/`onReactivate` (no `handleToggleStatus`, otimista + revert); `ClienteMembersDrillIn` repassa (source customer = variante commercial = mjv-admin).
**Where:** `use-customer-members.ts`, `ClienteMembersDrillIn.tsx`, `MembersList.tsx`
**Tests:** `use-customer-members.test.tsx` (PATCH disable/enable)
**Gate:** `pnpm --filter web test`

### Rastreabilidade (Fase 7)
| Task | Requisito | Story |
|---|---|---|
| T-MC-17 | GMC-02, GMC-04 | GMC-US-03, GMC-US-04 |
| T-MC-18 | GMC-05, RN-GMC-008, RN-GMC-011 | GMC-US-05 |
| T-MC-19 | GMC-05 | GMC-US-05 |
