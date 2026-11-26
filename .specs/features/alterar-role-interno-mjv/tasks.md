# Alterar Role Interno MJV — Tasks

**Design**: `.specs/features/alterar-role-interno-mjv/design.md`
**Status**: Done

---

## Execution Plan

### Phase 1 — Domain Foundation (Sequential)

```
T1
```

### Phase 2 — Core Implementation (Parallel após T1)

```
T1 ──┬──→ T2 [P] (infra)
     ├──→ T3 [P] (use case)
     └──→ (sem dep) T5 [P], T6 [P], T7 [P]
```

### Phase 3 — Wiring Backend (Sequential após T2 + T3)

```
T2 + T3 ──→ T4
```

### Phase 4 — Wiring Frontend (Sequential após T4 + T5 + T6 + T7)

```
T4 + T5 + T6 + T7 ──→ T8
```

---

## Task Breakdown

### T1: Extensões de domínio MJV (interface + erro)

**What**: Adicionar `updateRole()` + `countByRole()` à interface `MjvMemberRepository` e criar `LastMjvAdminError`
**Where**:
  - `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`
  - `apps/api-app/src/domain/mjv-assignment/mjv-assignment.errors.ts`
**Depends on**: None
**Reuses**: `MjvMemberNotFoundError` como modelo de erro de domínio
**Requirement**: ROLMJV-01, ROLMJV-05

**Done when**:
- [ ] `MjvMemberRepository` tem: `updateRole(id: string, role: string): Promise<MjvMemberProps>` e `countByRole(role: string): Promise<number>`
- [ ] `LastMjvAdminError` existe em `mjv-assignment.errors.ts` com `code = 'LAST_MJV_ADMIN'` e `httpStatus = 422`
- [ ] TypeScript compila sem erros: `cd apps/api-app && pnpm typecheck`

**Tests**: none (interface + erro — sem lógica executável)
**Gate**: build (`cd apps/api-app && pnpm typecheck`)

**Commit**: `feat(api-app): add updateRole + countByRole to MjvMemberRepository and LastMjvAdminError`

---

### T2: PrismaMjvMemberRepository — updateRole + countByRole [P]

**What**: Implementar `updateRole()` e `countByRole()` em `PrismaMjvMemberRepository` com testes unitários
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts`
**Depends on**: T1
**Reuses**: Padrão de `findById()` existente no mesmo arquivo; `PrismaService` já injetado

**Done when**:
- [ ] `updateRole(id, role)`: `prisma.user.update({ where: { id }, data: { appRole: role } })` retorna `MjvMemberProps`
- [ ] `countByRole(role)`: `prisma.user.count({ where: { appRole: role } })` retorna `number`
- [ ] Teste unitário cobre: happy path updateRole, happy path countByRole
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest --reporter=verbose 2>&1 | grep -E "PASS|FAIL|prisma-mjv-member"`

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): implement updateRole and countByRole in PrismaMjvMemberRepository`

---

### T3: UpdateMjvMemberRoleUseCase [P]

**What**: Criar use case com validações (404, 422 último admin) e registro de auditoria fire-and-forget
**Where**: `apps/api-app/src/application/mjv-assignment/update-mjv-member-role.usecase.ts`
          `apps/api-app/src/application/mjv-assignment/__tests__/update-mjv-member-role.usecase.spec.ts`
          `apps/api-app/src/application/mjv-assignment/index.ts` (re-export)
**Depends on**: T1
**Reuses**: Padrão de `UpdateCustomerMemberRoleUseCase`; `InternalAudit.create()` da entidade de domínio

**Done when**:
- [ ] Use case injeta `MJV_MEMBER_REPOSITORY` + `INTERNAL_AUDIT_REPOSITORY`
- [ ] Input: `{ memberId: string, role: 'mjv-admin' | 'mjv-member', actorName?: string }`
- [ ] Lança `MjvMemberNotFoundError` se `findById` retornar null (ROLMJV-03)
- [ ] Lança `LastMjvAdminError` se rebaixando único `mjv-admin` ativo (ROLMJV-05)
- [ ] Chama `updateRole(memberId, role)` e retorna `MjvMemberProps` atualizado (ROLMJV-06)
- [ ] Salva `InternalAudit` em try/catch isolado — falha não propaga (ROLMJV-07, ROLMJV-08)
  - `event = 'Alteração de role'`, `severity = 'warning'`
  - `actor = actorName ?? 'mjv-admin'`
  - `detail = 'de <anteriorRole> para <novaRole> para [<name>]'`
- [ ] `index.ts` re-exporta `UpdateMjvMemberRoleUseCase`
- [ ] Testes unitários cobrem: happy path, MjvMemberNotFoundError, LastMjvAdminError, falha silenciosa de audit
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add UpdateMjvMemberRoleUseCase with audit logging`

---

### T4: DTO + PATCH endpoint + module wiring

**What**: DTO Zod, endpoint `PATCH admin/members/internals/:memberId/role`, e wiring do use case no módulo
**Where**:
  - `apps/api-app/src/presentation/admin/mjv-assignments/dto/update-internal-member-role.dto.ts` (novo)
  - `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts` (adicionar endpoint)
  - `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.module.ts` (adicionar provider)
**Depends on**: T2, T3
**Reuses**: `UpdateMemberRoleSchema` (customer) como modelo de DTO; padrão de `listInternalMembers` no mesmo controller

**Done when**:
- [ ] `UpdateInternalMemberRoleSchema = z.object({ role: z.enum(['mjv-admin','mjv-member']), actorName: z.string().optional() })`
- [ ] `PATCH admin/members/internals/:memberId/role` no controller: parse DTO → chama use case → retorna 200 com `MjvMemberProps` (ROLMJV-01, ROLMJV-02)
- [ ] `MjvAssignmentsModule` providers incluem `UpdateMjvMemberRoleUseCase` (ROLMJV-04 via RolesGuard já existente)
- [ ] `INTERNAL_AUDIT_REPOSITORY` disponível no módulo (já vem do `PersistenceModule` importado)
- [ ] Testes unitários do controller cobrem: happy path 200, 404 via MjvMemberNotFoundError, 422 via LastMjvAdminError, 422 via ValidationError (role inválida)
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest`

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add PATCH /admin/members/internals/:memberId/role endpoint`

---

### T5: Habilitar canChangeRole no variant operational [P]

**What**: Mudar `canChangeRole: false → true` em `permissionsForVariant('operational')`
**Where**: `apps/web/src/features/settings/lib/members-permissions.ts`
**Depends on**: None
**Reuses**: N/A (mudança de constante)
**Requirement**: ROLMJV-09

**Done when**:
- [ ] `case 'operational': actions.canChangeRole = true`
- [ ] Comentário `"mjv-admin singleton §5.1"` removido/atualizado (regra agora é no backend)
- [ ] TypeScript compila: `cd apps/web && pnpm typecheck`

**Tests**: none (mudança trivial de constante; comportamento é validado em T8)
**Gate**: build (`cd apps/web && pnpm typecheck`)

**Commit**: `feat(web): enable canChangeRole for operational variant`

---

### T6: Hook use-update-internal-member-role [P]

**What**: Criar hook de mutação para `PATCH /app/admin/members/internals/:memberId/role`
**Where**: `apps/web/src/features/admin/hooks/use-update-internal-member-role.ts`
          `apps/web/src/features/admin/hooks/use-update-internal-member-role.test.ts`
**Depends on**: None
**Reuses**: Padrão de `fetch` direto + `useState(loading)` de outros hooks em `features/admin/hooks/`

**Done when**:
- [ ] Exporta `useUpdateInternalMemberRole(): { mutate(memberId, role, actorName?): Promise<void>, loading: boolean }`
- [ ] `mutate` faz `PATCH /app/admin/members/internals/${memberId}/role` com `{ role, actorName }`
- [ ] `loading` é `true` enquanto o request está pendente
- [ ] Lança o erro original em resposta não-2xx (chamador faz toast + rollback)
- [ ] Teste unitário cobre: loading state, sucesso, erro (com vi.stubGlobal para fetch)
- [ ] Gate passa: `cd apps/web && pnpm test`

**Tests**: unit (Vitest jsdom)
**Gate**: quick (`cd apps/web && pnpm test`)

**Commit**: `feat(web): add useUpdateInternalMemberRole mutation hook`

---

### T7: MembersList — role badge como button clicável [P]

**What**: Tornar ícone de role um `<Button>` (icon-xs) quando `canChangeRole` e `onToggleRole` definidos
**Where**: `apps/web/src/features/settings/components/MembersList.tsx`
**Depends on**: None
**Reuses**: `renderRoleBadge` existente; padrão `data-no-row-toggle` para não abrir accordion
**Requirement**: ROLMJV-10, ROLMJV-11, ROLMJV-12

**Done when**:
- [ ] `MembersListProps` recebe `onToggleRole?: (memberId: string, role: Member['role']) => void` e `roleToggleLoading?: string | null`
- [ ] `renderRoleBadge` aceita `onToggle?: () => void` e `isLoading?: boolean`
- [ ] Quando `onToggle` definido: renderiza `<Button size="icon-xs" variant="ghost" data-no-row-toggle disabled={isLoading}>` ao invés de `<span>`; cursor pointer e título de tooltip indica ação de toggle
- [ ] Quando `onToggle` undefined: comportamento atual inalterado (sem regressão para customer/mjv-member)
- [ ] No render da tabela: passa `onToggle={() => handleToggleRole(m.id, m.role)}` e `isLoading={roleToggleLoading === m.id}` somente quando `actions.canChangeRole && onToggleRole`
- [ ] Testes existentes (`MembersList.test.tsx`) ainda passam + novo teste cobre o botão de role
- [ ] Gate passa: `cd apps/web && pnpm test`

**Tests**: unit (Vitest jsdom)
**Gate**: quick (`cd apps/web && pnpm test`)

**Commit**: `feat(web): make role badge clickable button when canChangeRole is enabled`

---

### T8: InternalMembersDrillIn — wiring onChangeRole + onToggleRole

**What**: Conectar hook de mutação ao `InternalMembersDrillIn` e passar callbacks ao `MembersList`
**Where**: `apps/web/src/features/settings/components/InternalMembersDrillIn.tsx`
**Depends on**: T4, T5, T6, T7
**Reuses**: `useAuth` (já importado em `MembersList`, importar aqui para `actorName`); `useUpdateInternalMemberRole`
**Requirement**: ROLMJV-07, ROLMJV-08, ROLMJV-09, ROLMJV-10, ROLMJV-11, ROLMJV-12

**Done when**:
- [ ] Importa `useUpdateInternalMemberRole` e `useAuth`
- [ ] `const { mutate: updateRole, loading: roleLoading } = useUpdateInternalMemberRole()`
- [ ] `const { user } = useAuth()`
- [ ] `onChangeRole` callback: chama `mutate(id, role, user?.name ?? undefined)`, em erro faz `toast.error('Não foi possível alterar a role')`; o rollback otimista é tratado pelo `MembersList` existente (`handleSetRole` já faz rollback quando `onChangeRole` lança)
- [ ] `roleToggleLoading` passado para `MembersList` via prop
- [ ] `MembersList` recebe `onChangeRole` (para dropdown) + `onToggleRole` (para ícone) + `roleToggleLoading`
- [ ] Testes existentes do `InternalMembersDrillIn.test.tsx` ainda passam
- [ ] Typecheck sem erros: `cd apps/web && pnpm typecheck`
- [ ] Gate completo: `pnpm test && pnpm typecheck && pnpm lint` passam

**Tests**: unit (Vitest jsdom) — testes de smoke no InternalMembersDrillIn
**Gate**: build (`pnpm test && pnpm typecheck && pnpm lint`)

**Commit**: `feat(web): wire role toggle in InternalMembersDrillIn with audit-enabled backend`

---

## Parallel Execution Map

```
Phase 1 (Sequential):
  T1

Phase 2 (Parallel — todos dependem de T1 exceto T5/T6/T7):
  T1 ──→ T2 [P]   (infra — unit parallel-safe)
  T1 ──→ T3 [P]   (application — unit parallel-safe)
  ∅  ──→ T5 [P]   (1 linha — sem deps)
  ∅  ──→ T6 [P]   (hook — unit parallel-safe)
  ∅  ──→ T7 [P]   (UI — unit parallel-safe)

Phase 3 (Sequential):
  T2 + T3 ──→ T4  (presentation — needs impl done)

Phase 4 (Sequential):
  T4 + T5 + T6 + T7 ──→ T8  (wiring final)
```

---

## Validações Pré-Aprovação

### Check 1: Granularidade

| Task | Escopo | Status |
|------|--------|--------|
| T1: interface + erro | 2 arquivos de domínio (tipos apenas) | ✅ Coeso |
| T2: updateRole + countByRole | 1 arquivo infra + 1 spec | ✅ Granular |
| T3: use case | 1 use case + 1 spec + 1 re-export | ✅ Granular |
| T4: DTO + controller + module | 3 arquivos de presentation (cohesivos) | ✅ Coeso |
| T5: flag boolean | 1 arquivo, 1 linha | ✅ Trivial |
| T6: hook de mutação | 1 hook + 1 test | ✅ Granular |
| T7: role badge button | 1 componente + 1 test | ✅ Granular |
| T8: wiring final | 1 componente de integração | ✅ Granular |

### Check 2: Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagrama | Status |
|------|-------------------|----------|--------|
| T1 | None | T1 primeiro | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T1 | T1 → T3 | ✅ Match |
| T4 | T2, T3 | T2+T3 → T4 | ✅ Match |
| T5 | None | ∅ → T5 | ✅ Match |
| T6 | None | ∅ → T6 | ✅ Match |
| T7 | None | ∅ → T7 | ✅ Match |
| T8 | T4, T5, T6, T7 | todos → T8 | ✅ Match |

### Check 3: Test Co-location

| Task | Camada | Matrix requer | Task diz | Status |
|------|--------|---------------|----------|--------|
| T1 | domain (interface/tipos) | unit | none (sem lógica) | ✅ OK |
| T2 | infrastructure | unit | unit | ✅ OK |
| T3 | application | unit | unit | ✅ OK |
| T4 | presentation | unit | unit | ✅ OK |
| T5 | web (constante) | none | none | ✅ OK |
| T6 | web hooks | unit | unit | ✅ OK |
| T7 | web components | unit | unit | ✅ OK |
| T8 | web components (wiring) | unit | unit + build | ✅ OK |
