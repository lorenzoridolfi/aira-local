# Alterar Role Interno MJV — Design

**Spec**: `.specs/features/alterar-role-interno-mjv/spec.md`
**Status**: Draft

---

## Architecture Overview

```
[MembersList ícone clicável]
    │ click
    ▼
[InternalMembersDrillIn.onChangeRole]
    │ PATCH /app/admin/members/internals/:id/role
    ▼
[api-gateway → api-app]
    │
    ▼
[MjvAssignmentsController.updateMemberRole]
    │
    ▼
[UpdateMjvMemberRoleUseCase]
    ├──→ MjvMemberRepository.findById()      → 404 se não MJV
    ├──→ MjvMemberRepository.countByRole()   → 422 se último admin
    ├──→ MjvMemberRepository.updateRole()    → persiste role
    └──→ InternalAuditRepository.save()      → fire-and-forget
```

---

## Code Reuse Analysis

| Componente existente | Localização | Como reaproveitar |
|---|---|---|
| `PrismaInternalAuditRepository.save()` | `infrastructure/persistence/prisma-internal-audit.repository.ts` | Injetar `INTERNAL_AUDIT_REPOSITORY` no `MjvAssignmentsModule` |
| `InternalAudit.create()` | `domain/internal-audit/internal-audit.entity.ts` | Usar diretamente no use case |
| `INTERNAL_AUDIT_REPOSITORY` export | `persistence.module.ts` (já exporta) | Já disponível, só adicionar ao módulo |
| `MjvMemberNotFoundError` | `domain/mjv-assignment/mjv-assignment.errors.ts` | Reusar para 404 |
| `UpdateCustomerMemberRoleUseCase` | `application/customer-member/` | Mesmo padrão: find → validate → update |
| `UpdateMemberRoleSchema` (customer) | `presentation/admin/customer-members/dto/` | Mesmo padrão de DTO Zod |
| `handleSetRole` / `handleToggleRole` | `MembersList.tsx` | Lógica de toggle já existe; só precisamos passar `onChangeRole` e habilitar `canChangeRole` |
| `useFilteredFetch` / padrão de hook | `features/admin/hooks/` | Novo hook segue padrão fire-and-forget com `fetch` direto |

---

## Components

### T1 — Extensões do domínio MJV

- **Purpose**: Contrato para as novas operações + erro de negócio
- **Location**: `src/domain/mjv-assignment/`
- **Interfaces adicionadas a `MjvMemberRepository`**:
  - `updateRole(id: string, role: string): Promise<MjvMemberProps>`
  - `countByRole(role: string): Promise<number>`
- **Erro novo**: `LastMjvAdminError` (422, code `'LAST_MJV_ADMIN'`) em `mjv-assignment.errors.ts`

### T2 — PrismaMjvMemberRepository (novas implementações)

- **Purpose**: Persistir `updateRole` e contar por role
- **Location**: `src/infrastructure/persistence/prisma-mjv-member.repository.ts`
- `updateRole`: `prisma.user.update({ where: { id }, data: { appRole: role } })` + retorna props
- `countByRole`: `prisma.user.count({ where: { appRole: role } })`

### T3 — UpdateMjvMemberRoleUseCase

- **Purpose**: Orquestrar alteração de role com validações + audit
- **Location**: `src/application/mjv-assignment/update-mjv-member-role.usecase.ts`
- **Input**: `{ memberId, role, actorName? }`
- **Flow**:
  1. `repo.findById(memberId)` → `MjvMemberNotFoundError` se null
  2. Se `role === 'mjv-member'` e role atual é `mjv-admin`: `countByRole('mjv-admin')` → `LastMjvAdminError` se count === 1
  3. `repo.updateRole(memberId, role)` → `MjvMemberProps` atualizado
  4. Fire-and-forget: `InternalAudit.create(...)` + `auditRepo.save(event)` em try/catch (falha silenciosa)
  5. Retornar `MjvMemberProps`

### T4 — DTO + Controller + Module

- **Purpose**: Expor endpoint HTTP + wiring NestJS
- **DTO**: `UpdateInternalMemberRoleSchema = z.object({ role: z.enum(['mjv-admin','mjv-member']), actorName: z.string().optional() })`
- **Endpoint**: `PATCH admin/members/internals/:memberId/role` em `MjvAssignmentsController`
- **Module**: `MjvAssignmentsModule` importa `PersistenceModule` (já importa) e adiciona `UpdateMjvMemberRoleUseCase`

### T5 — members-permissions.ts

- **Purpose**: Habilitar toggle de role no variant `operational`
- **Change**: `canChangeRole: false → true` (uma linha)

### T6 — use-update-internal-member-role.ts

- **Purpose**: Hook de mutação frontend para PATCH role
- **Location**: `src/features/admin/hooks/use-update-internal-member-role.ts`
- **Interface**: `useUpdateInternalMemberRole(): { mutate(memberId, role, actorName): Promise<void>, loading: boolean }`
- **Padrão**: `fetch` direto com URL `/app/admin/members/internals/:memberId/role`, PATCH
- **Error handling**: lança erro em não-2xx; chamador faz toast + rollback

### T7 — MembersList role badge como button

- **Purpose**: Tornar ícone Crown/User clicável quando `canChangeRole && onToggleRole`
- **Change em `renderRoleBadge`**: aceita `onToggle?: () => void` e `loading?: boolean`; quando `onToggle` definido, renderiza `<Button>` (size icon-xs, data-no-row-toggle) ao invés de `<span>`
- **Props novas em `MembersListProps`**: `onToggleRole?: (memberId: string, role: Member['role']) => void`; `roleToggleLoading?: string | null` (id do membro em loading)
- **Backward compat**: sem `onToggleRole`, comportamento atual inalterado

### T8 — InternalMembersDrillIn wiring

- **Purpose**: Conectar hook ao componente, passar `onChangeRole` e `onToggleRole`
- **Changes**:
  - Importar `useUpdateInternalMemberRole` e `useAuth`
  - `const { mutate, loading: roleLoading } = useUpdateInternalMemberRole()`
  - `onChangeRole` → chama `mutate` com `actorName = user?.name`; em erro faz toast
  - Passa `onChangeRole`, `onToggleRole` e `roleToggleLoading` para `MembersList`

---

## Data Models

Sem alterações no schema Prisma — `InternalAudit` e `User` já existem com todos os campos necessários.

---

## Error Handling Strategy

| Cenário | Handling | HTTP |
|---|---|---|
| memberId não existe / não é MJV | `MjvMemberNotFoundError` → filtro global | 404 |
| role inválida | `ValidationError` do parse Zod | 422 |
| único mjv-admin tentando rebaixar | `LastMjvAdminError` | 422 |
| não-mjv-admin chamando | `RolesGuard` | 403 |
| falha ao salvar audit | catch silencioso (fire-and-forget) | 200 |
| request frontend falha | toast.error + rollback otimista | — |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| Audit fire-and-forget | try/catch isolado no use case | Falha de log não deve bloquear operação principal |
| actor sem header gateway | actorName opcional no body | Não requer mudança de infra; frontend provê via useAuth |
| countByRole no repositório | método dedicado | Não carrega `data` desnecessariamente |
| roleToggleLoading como memberId string | `string \| null` | Permite feedback visual apenas no ícone do membro em loading |
