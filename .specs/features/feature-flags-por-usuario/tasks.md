# Feature Flags por Usuário — Tasks

**Design**: `.specs/features/feature-flags-por-usuario/design.md`
**Status**: Draft

---

## Execution Plan

### Fase 1 — Fundação [Paralelo]

```
T1 [P] ──┐
          ├──→ Fase 2
T2 [P] ──┘
```

### Fase 2 — Domain Entities [Paralelo após T1]

```
T1 complete, então:
  ├── T3 [P]  ──┐
  └── T4 [P]  ──┴──→ Fase 3
```

### Fase 3 — Repositories [Paralelo após T2 + T3 + T4]

```
T2 + T3 complete → T5 [P] ──┐
T2 + T4 complete → T6 [P] ──┴──→ Fase 4
```

### Fase 4 — Use Cases [Paralelo após T3+T5 / T4+T6]

```
T3 + T5 complete → T7 [P] ──┐
T4 + T6 complete → T8 [P] ──┴──→ Fase 5
```

### Fase 5 — Endpoints [Paralelo após T7 / T8]

```
T7 complete → T9 [P] ──┐
T8 complete → T10 [P] ──┴──→ Fase 6
```

### Fase 6 — Integration Tests [Sequencial após T9 + T10]

```
T9 + T10 complete → T11
```

### Fase 7 — Frontend Tipos [Independente de backend]

```
T12
```

### Fase 8 — Frontend Hooks + Componente [Paralelo após T12]

```
T12 complete, então:
  ├── T13 [P]  ──┐
  ├── T14 [P]  ──┤
  └── T15 [P]  ──┴──→ Fase 9
```

### Fase 9 — Frontend Wiring [Sequencial]

```
T13 + T14 + T15 complete → T16 → T17 [P]
                                   T18 [P]
```

---

## Task Breakdown

### T1: Criar tipo compartilhado FeatureFlag (backend) [P]

**What**: Criar arquivo `domain/shared/feature-flag.types.ts` com a interface `FeatureFlag`
**Where**: `apps/api-app/src/domain/shared/feature-flag.types.ts` (novo)
**Depends on**: None
**Reuses**: Padrão de types do domínio existente
**Requirement**: FF-01, FF-03

**Done when**:
- [ ] Interface `FeatureFlag { name: string; enable: boolean }` exportada
- [ ] Arquivo compila sem erros TypeScript
- [ ] `pnpm typecheck` no api-app passa

**Tests**: none (tipo simples, sem lógica)
**Gate**: quick (`cd apps/api-app && pnpm typecheck`)

**Commit**: `feat(api-app): add FeatureFlag shared type`

---

### T2: Prisma schema + migration para feature_flags [P]

**What**: Adicionar campo `featureFlags Json?` em `User` e `MjvCustomerAssignment` no schema e gerar migration
**Where**:
  - `apps/api-app/prisma/schema.prisma` (modificar)
  - `apps/api-app/prisma/migrations/<timestamp>_add_feature_flags/migration.sql` (gerado)
**Depends on**: None
**Reuses**: Padrão `address Json? @map("address")` já em uso no model `Tenant`
**Requirement**: FF-02, FF-04

**Done when**:
- [ ] `featureFlags Json? @map("feature_flags")` adicionado em `User`
- [ ] `featureFlags Json? @map("feature_flags")` adicionado em `MjvCustomerAssignment`
- [ ] Migration gerada via `prisma migrate dev --create-only --name add_feature_flags`
- [ ] SQL da migration contém dois `ALTER TABLE ... ADD COLUMN feature_flags jsonb`
- [ ] `prisma generate` executa sem erros
- [ ] `pnpm typecheck` passa (Prisma client regenerado)

**Tests**: none (DDL + schema)
**Gate**: quick (`cd apps/api-app && pnpm typecheck`)

**Commit**: `feat(api-app): add feature_flags jsonb columns to users and mjv_customer_assignments`

---

### T3: Atualizar CustomerMember entity [P]

**What**: Adicionar `featureFlags: FeatureFlag[] | null` a `CustomerMemberProps` e método `updateFeatureFlags()` na entity
**Where**: `apps/api-app/src/domain/customer-member/customer-member.entity.ts` (modificar)
**Depends on**: T1
**Reuses**: Padrão `disable()` / `enable()` existente na mesma entity
**Requirement**: FF-01, FF-05

**Done when**:
- [ ] `featureFlags: FeatureFlag[] | null` adicionado à interface `CustomerMemberProps`
- [ ] `featureFlags` adicionado ao constructor interno e `toProps()`
- [ ] `static create()` inicializa `featureFlags: null`
- [ ] `static reconstitute()` aceita `featureFlags` de `CustomerMemberProps`
- [ ] Método `updateFeatureFlags(flags: FeatureFlag[]): void` implementado (seta campo + `updatedAt`)
- [ ] Test unitário em `src/domain/__tests__/customer-member.spec.ts` atualizado/criado cobrindo:
  - `create()` inicializa `featureFlags` como null
  - `updateFeatureFlags()` persiste as flags e atualiza `updatedAt`
  - `reconstitute()` restaura `featureFlags` corretamente
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add featureFlags to CustomerMember entity`

---

### T4: Atualizar MjvAssignment entity + repository interface [P]

**What**: Adicionar `featureFlags` a `MjvAssignmentProps`, método `updateFeatureFlags()` na entity e método `findByUserAndCustomer` na interface do repositório
**Where**:
  - `apps/api-app/src/domain/mjv-assignment/mjv-assignment.entity.ts` (modificar)
  - `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts` (modificar)
**Depends on**: T1
**Reuses**: Padrão `CustomerMember` entity (T3) como referência
**Requirement**: FF-03, FF-06

**Done when**:
- [ ] `featureFlags: FeatureFlag[] | null` adicionado a `MjvAssignmentProps`
- [ ] `MjvAssignmentWithMember` agora inclui `featureFlags` via herança de `MjvAssignmentProps`
- [ ] `static create()` inicializa `featureFlags: null`
- [ ] Método `updateFeatureFlags(flags: FeatureFlag[]): void` implementado
- [ ] `MjvAssignmentRepository` interface tem `findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null>`
- [ ] Test unitário em `src/domain/__tests__/mjv-assignment.spec.ts` criado/atualizado cobrindo:
  - `create()` inicializa `featureFlags` como null
  - `updateFeatureFlags()` persiste as flags
  - `reconstitute()` restaura `featureFlags`
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add featureFlags to MjvAssignment entity and repository interface`

---

### T5: Atualizar PrismaCustomerMemberRepository [P]

**What**: Atualizar `findAllByTenant`, `findById` e `save` para ler e persistir `featureFlags`
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts` (modificar)
**Depends on**: T2 (campo existe no schema), T3 (entity aceita featureFlags)
**Reuses**: Padrão de reconstitution existente no mesmo arquivo; `Json` cast via `as FeatureFlag[]`
**Requirement**: FF-01, FF-05

**Done when**:
- [ ] `findAllByTenant`: inclui `featureFlags: (r.featureFlags as FeatureFlag[] | null) ?? null` na reconstitution
- [ ] `findById`: idem
- [ ] `save`: inclui `featureFlags: p.featureFlags` no campo `update` do upsert
- [ ] Test unitário em `src/infrastructure/__tests__/prisma-customer-member.repository.spec.ts` atualizado cobrindo:
  - `findAllByTenant` mapeia `featureFlags` do resultado Prisma
  - `save` inclui `featureFlags` no update
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): persist and read featureFlags in PrismaCustomerMemberRepository`

---

### T6: Atualizar PrismaMjvAssignmentRepository [P]

**What**: Atualizar `findAllByCustomer` e `save` para incluir `featureFlags`; adicionar `findByUserAndCustomer`
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-assignment.repository.ts` (modificar)
**Depends on**: T2 (campo existe no schema), T4 (entity + interface atualizados)
**Reuses**: Padrão `existsAssignment` para query por chave composta
**Requirement**: FF-03, FF-06

**Done when**:
- [ ] `findAllByCustomer`: inclui `featureFlags` no resultado mapeado (`MjvAssignmentWithMember`)
- [ ] `save`: inclui `featureFlags: p.featureFlags` no campo `update` do upsert
- [ ] `findByUserAndCustomer` implementado usando `prisma.mjvCustomerAssignment.findFirst({ where: { mjvUserId, customerId } })`; retorna `MjvAssignment | null`
- [ ] Test unitário em `src/infrastructure/__tests__/prisma-mjv-assignment.repository.spec.ts` criado/atualizado
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): persist and read featureFlags in PrismaMjvAssignmentRepository`

---

### T7: Criar UpdateCustomerMemberFeatureFlagsUseCase [P]

**What**: Implementar use case que busca o membro, chama `updateFeatureFlags()` e salva
**Where**:
  - `apps/api-app/src/application/customer-member/update-customer-member-feature-flags.usecase.ts` (novo)
  - `apps/api-app/src/application/customer-member/index.ts` (adicionar export)
**Depends on**: T3 (entity com updateFeatureFlags), T5 (repository persiste featureFlags)
**Reuses**: `DisableCustomerMemberUseCase` como modelo estrutural
**Requirement**: FF-01

**Done when**:
- [ ] Input: `{ customerId: string; memberId: string; flags: FeatureFlag[] }`
- [ ] Busca membro via `repo.findById(memberId, customerId)`; lança `MemberNotFoundError` se null
- [ ] Verifica `member.tenantId === customerId`; lança `MemberNotInTenantError` se diferente
- [ ] Chama `member.updateFeatureFlags(flags)` e `repo.save(member)`
- [ ] Retorna `member.toProps()`
- [ ] Exportado em `index.ts`
- [ ] Test unitário em `src/application/__tests__/update-customer-member-feature-flags.spec.ts`:
  - Happy path: flags salvas, retorna props atualizados
  - `MemberNotFoundError` quando membro não existe
  - `MemberNotInTenantError` quando tenant não bate
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add UpdateCustomerMemberFeatureFlagsUseCase`

---

### T8: Criar UpdateMjvMemberFeatureFlagsUseCase [P]

**What**: Implementar use case que busca o assignment, chama `updateFeatureFlags()` e salva
**Where**:
  - `apps/api-app/src/application/mjv-assignment/update-mjv-member-feature-flags.usecase.ts` (novo)
  - `apps/api-app/src/application/mjv-assignment/index.ts` (adicionar export)
**Depends on**: T4 (entity com updateFeatureFlags), T6 (repository com findByUserAndCustomer)
**Reuses**: `AddMjvMemberToCustomerUseCase` como modelo estrutural
**Requirement**: FF-03

**Done when**:
- [ ] Input: `{ customerId: string; mjvUserId: string; flags: FeatureFlag[] }`
- [ ] Busca assignment via `repo.findByUserAndCustomer(mjvUserId, customerId)`; lança `NotFoundError` se null
- [ ] Chama `assignment.updateFeatureFlags(flags)` e `repo.save(assignment)`
- [ ] Retorna `assignment.toProps()`
- [ ] Exportado em `index.ts`
- [ ] Test unitário em `src/application/__tests__/update-mjv-member-feature-flags.spec.ts`:
  - Happy path: flags salvas
  - `NotFoundError` quando assignment não existe
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add UpdateMjvMemberFeatureFlagsUseCase`

---

### T9: Endpoint PATCH customer feature-flags + DTO + módulo [P]

**What**: Adicionar `PATCH :customerId/members/:memberId/feature-flags` no `CustomerMembersController`, criar DTO de validação e registrar use case no módulo
**Where**:
  - `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts` (modificar)
  - `apps/api-app/src/presentation/admin/customer-members/dto/update-feature-flags.dto.ts` (novo)
  - `apps/api-app/src/presentation/admin/customer-members/customer-members.module.ts` (modificar)
**Depends on**: T7
**Reuses**: Padrão `@Patch(':customerId/members/:memberId/disable')` + `UpdateMemberRoleSchema` existentes
**Requirement**: FF-01

**Done when**:
- [ ] `UpdateFeatureFlagsSchema` (Zod): `{ flags: z.array(z.object({ name: z.string().min(1), enable: z.boolean() })).min(1) }`
- [ ] Controller tem `@Patch(':customerId/members/:memberId/feature-flags')` com `@HttpCode(200)`
- [ ] Controller valida body com `UpdateFeatureFlagsSchema.safeParse`; lança `ValidationError` se inválido
- [ ] Controller delega a `UpdateCustomerMemberFeatureFlagsUseCase`
- [ ] `CustomerMembersModule.providers` inclui `UpdateCustomerMemberFeatureFlagsUseCase`
- [ ] Test unitário em `src/presentation/__tests__/customer-members.controller.spec.ts` atualizado:
  - 200 com flags válidas
  - 400 com body inválido (flags vazio, enable não-booleano)
  - 404 quando membro não encontrado
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add PATCH customer member feature-flags endpoint`

---

### T10: Endpoint PATCH MJV feature-flags + módulo [P]

**What**: Adicionar `PATCH customers/:customerId/mjv-members/:mjvUserId/feature-flags` no `MjvAssignmentsController` e registrar use case no módulo
**Where**:
  - `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts` (modificar)
  - `apps/api-app/src/presentation/admin/mjv-assignments/dto/update-feature-flags.dto.ts` (novo — cópia do schema do T9)
  - `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.module.ts` (modificar)
**Depends on**: T8
**Reuses**: Padrão do `MjvAssignmentsController` existente; mesmo schema Zod do T9 (recriar localmente)
**Requirement**: FF-03

**Done when**:
- [ ] Controller tem `@Patch('customers/:customerId/mjv-members/:mjvUserId/feature-flags')` com `@HttpCode(200)`
- [ ] Valida body com schema Zod local; lança `ValidationError` se inválido
- [ ] Delega a `UpdateMjvMemberFeatureFlagsUseCase` com `{ customerId, mjvUserId, flags }`
- [ ] `MjvAssignmentsModule.providers` inclui `UpdateMjvMemberFeatureFlagsUseCase`
- [ ] Test unitário em `src/presentation/__tests__/mjv-assignments.controller.spec.ts` atualizado:
  - 200 com flags válidas
  - 400 com body inválido
  - 404 quando assignment não encontrado
- [ ] `cd apps/api-app && pnpm test:vitest` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test:vitest`)

**Commit**: `feat(api-app): add PATCH mjv member feature-flags endpoint`

---

### T11: Integration tests para os novos endpoints

**What**: Adicionar testes de integração HTTP para os dois novos endpoints PATCH de feature-flags
**Where**: `apps/api-app/test/integration/admin/feature-flags.spec.ts` (novo)
**Depends on**: T9, T10 (ambos os módulos precisam estar registrados e compiláveis)
**Reuses**: `test/integration/helpers/app-factory.ts` + padrão do suite `admin` existente
**Requirement**: FF-01, FF-03

**Done when**:
- [ ] Suite cobre `PATCH /admin/customers/:customerId/members/:memberId/feature-flags`:
  - 200 salva flags e retorna props com featureFlags atualizados
  - 400 com body inválido
  - 404 com memberId inexistente no customerId
- [ ] Suite cobre `PATCH /admin/customers/:customerId/mjv-members/:mjvUserId/feature-flags`:
  - 200 salva flags no assignment
  - 404 com assignment inexistente
- [ ] GET de membros retorna `featureFlags` no payload após PATCH (FF-05, FF-06 verificados via round-trip)
- [ ] `cd apps/api-app && pnpm test:integration` passa (singleFork — NÃO paralelo)

**Tests**: integration (Vitest)
**Gate**: full (`cd apps/api-app && pnpm test:integration`)

**Commit**: `test(api-app): integration tests for feature-flags endpoints`

---

### T12: Tipos FeatureFlag e Member atualizados (frontend)

**What**: Adicionar interface `FeatureFlag` em `tenants/types.ts` e campo `feature_flags` em `Member`
**Where**:
  - `apps/web/src/features/tenants/types.ts` (modificar — adicionar `FeatureFlag`)
  - `apps/web/src/features/settings/types.ts` (modificar — adicionar `feature_flags` ao `Member`)
**Depends on**: None (independente do backend durante desenvolvimento)
**Reuses**: Formato `{ name: string; enable: boolean }` definido na spec
**Requirement**: FF-07, FF-08

**Done when**:
- [ ] `export interface FeatureFlag { name: string; enable: boolean }` adicionado e exportado em `tenants/types.ts`
- [ ] `feature_flags?: FeatureFlag[] | null` adicionado ao `Member` em `settings/types.ts`
- [ ] `pnpm typecheck` no web passa sem novos erros

**Tests**: none (tipo simples)
**Gate**: quick (`cd apps/web && pnpm typecheck`)

**Commit**: `feat(web): add FeatureFlag type and feature_flags field to Member`

---

### T13: Atualizar useCustomerMembers hook [P]

**What**: Adicionar `featureFlags` ao DTO e mapper, e novo método `updateFeatureFlags(memberId, flags)`
**Where**: `apps/web/src/features/tenants/hooks/use-customer-members.ts` (modificar)
**Depends on**: T12
**Reuses**: Padrão `disable` / `enable` existentes no mesmo hook (apiFetch + invalidate)
**Requirement**: FF-07, FF-09

**Done when**:
- [ ] `CustomerMemberDto` tem `featureFlags: FeatureFlag[] | null`
- [ ] `customerMemberDtoToMember` mapeia `feature_flags: dto.featureFlags ?? null`
- [ ] `updateFeatureFlags(memberId: string, flags: FeatureFlag[]): Promise<void>` implementado:
  - Chama `PATCH ${MEMBERS_PATH(customerId)}/${memberId}/feature-flags` com `{ flags }`
  - Chama `invalidate()` em sucesso
  - `toast.error` em falha
- [ ] `updateFeatureFlags` retornado pelo hook
- [ ] Test de hook em `src/features/tenants/hooks/use-customer-members.test.ts` atualizado:
  - `updateFeatureFlags` chama endpoint correto
  - Chama `invalidate` após sucesso
- [ ] `cd apps/web && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/web && pnpm test`)

**Commit**: `feat(web): add updateFeatureFlags to useCustomerMembers hook`

---

### T14: Atualizar useMjvAssignments hook [P]

**What**: Adicionar `featureFlags` ao DTO e mapper, importar `useAuth`, e novo método `updateFeatureFlags(mjvUserId, flags)`
**Where**: `apps/web/src/features/tenants/hooks/use-mjv-assignments.ts` (modificar)
**Depends on**: T12
**Reuses**: Padrão `useCustomerMembers.updateFeatureFlags` (T13) como referência; `apiFetch` + `useAuth`
**Requirement**: FF-08, FF-09

**Done when**:
- [ ] `MjvAssignmentDto` tem `featureFlags: FeatureFlag[] | null`
- [ ] `assignmentDtoToMember` mapeia `feature_flags: dto.featureFlags ?? null`
- [ ] Hook importa `useAuth` para obter `accessToken`
- [ ] `updateFeatureFlags(mjvUserId: string, flags: FeatureFlag[]): Promise<void>` implementado:
  - Chama `PATCH ${MJV_MEMBERS_PATH(customerId)}/${mjvUserId}/feature-flags` com `{ flags }`
  - `toast.error` em falha
- [ ] `updateFeatureFlags` retornado pelo hook (além de `loadData`)
- [ ] Test em `src/features/tenants/hooks/use-mjv-assignments.test.ts` criado/atualizado:
  - `updateFeatureFlags` chama endpoint correto
- [ ] `cd apps/web && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/web && pnpm test`)

**Commit**: `feat(web): add updateFeatureFlags to useMjvAssignments hook`

---

### T15: Refatorar FeatureToggleMatrix [P]

**What**: Remover estado mock, aceitar `featureFlags` prop + `onFeatureFlagChange` callback, implementar otimismo com rollback
**Where**: `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx` (modificar)
**Depends on**: T12
**Reuses**: Lógica `isToolEnabledGlobally` existente; padrão otimista de outros componentes
**Requirement**: FF-07, FF-08, FF-09, FF-10

**Done when**:
- [ ] Import de `MOCK_FEATURE_REVOKES` e `FeatureRevoke` removidos
- [ ] `useState<FeatureRevoke[]>(MOCK_FEATURE_REVOKES)` removido
- [ ] Novas props: `featureFlags?: FeatureFlag[] | null` e `onFeatureFlagChange?: (key: FeatureKey, enabled: boolean) => Promise<void>`
- [ ] Estado local `const [localFlags, setLocalFlags] = useState<Record<FeatureKey, boolean>>()` inicializado de `featureFlags` prop (derivado no render ou via `useMemo`)
- [ ] `isEnabled(key)`: retorna `localFlags[key] ?? true` (default permissivo quando null)
- [ ] `toggle(key)`: (1) aplica localmente via `setLocalFlags`, (2) chama `onFeatureFlagChange(key, newValue)`, (3) reverte + `toast.error` se Promise rejeitar
- [ ] Lógica `disabled = !globallyOn || viewerContext === 'mjv'` atualizada para `disabled = !globallyOn` (MJV agora é interativo)
- [ ] Test de componente em `src/features/settings/components/member-accordion/FeatureToggleMatrix.test.tsx` criado/atualizado:
  - Renderiza flags como ON/OFF baseado em `featureFlags` prop
  - Chama `onFeatureFlagChange` com key + valor corretos ao clicar
  - Toggle fica disabled quando `toolsEnabled[toolKey] === false`
- [ ] `cd apps/web && pnpm test` passa

**Tests**: unit (Vitest jsdom)
**Gate**: quick (`cd apps/web && pnpm test`)

**Commit**: `feat(web): refactor FeatureToggleMatrix to use real API instead of mock`

---

### T16: Adicionar prop onFeatureFlagChange ao MembersList

**What**: Adicionar prop `onFeatureFlagChange` ao `MembersList` e repassá-la ao `FeatureToggleMatrix` junto com `featureFlags={m.feature_flags}`
**Where**: `apps/web/src/features/settings/components/MembersList.tsx` (modificar)
**Depends on**: T15 (FeatureToggleMatrix aceita as novas props)
**Reuses**: Padrão de props já existentes como `onChangeRole`, `onDeactivate`
**Requirement**: FF-07, FF-08

**Done when**:
- [ ] Nova prop: `onFeatureFlagChange?: (memberId: string, key: FeatureKey, enabled: boolean) => Promise<void>`
- [ ] `FeatureToggleMatrix` recebe `featureFlags={m.feature_flags}` e `onFeatureFlagChange={(k, v) => onFeatureFlagChange?.(m.id, k, v)}`
- [ ] TypeScript compila sem erros
- [ ] `pnpm typecheck` no web passa

**Tests**: none (prop wiring — sem lógica complexa; TypeScript garante a interface)
**Gate**: quick (`cd apps/web && pnpm typecheck`)

**Commit**: `feat(web): wire onFeatureFlagChange and featureFlags through MembersList`

---

### T17: Conectar updateFeatureFlags em ClienteMembersDrillIn [P]

**What**: Destruturar `updateFeatureFlags` de `useCustomerMembers` e passar como `onFeatureFlagChange` ao `MembersList`
**Where**: `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx` (modificar)
**Depends on**: T13 (hook tem updateFeatureFlags), T16 (MembersList aceita a prop)
**Reuses**: Padrão de passagem de `updateRole`, `disable`, `enable` já existente no componente
**Requirement**: FF-07

**Done when**:
- [ ] `updateFeatureFlags` destruturado de `useCustomerMembers`
- [ ] `onFeatureFlagChange={(memberId, key, enabled) => updateFeatureFlags(memberId, [{ name: key === 'generate_personas' ? 'Personas' : 'Pesquisa Quali', enable: enabled }])}` passado ao `MembersList`

  > **Nota de implementação**: o mapeamento de `FeatureKey` → `name` string (`'generate_personas'` → `'Personas'`, `'run_quali'` → `'Pesquisa Quali'`) deve usar uma constante ou mapa para evitar magic strings. Definir em `FeatureToggleMatrix.tsx` ou `tenants/types.ts`.

- [ ] TypeScript compila sem erros
- [ ] `pnpm typecheck` passa

**Tests**: none (prop wiring)
**Gate**: quick (`cd apps/web && pnpm typecheck`)

**Commit**: `feat(web): connect updateFeatureFlags in ClienteMembersDrillIn`

---

### T18: Conectar updateFeatureFlags em MjvTeamSection (OperationsPanel) [P]

**What**: Expandir `MjvTeamSection` para obter `updateFeatureFlags` do `useMjvAssignments` e passá-lo ao `MembersList`
**Where**: `apps/web/src/features/tenants/components/OperationsPanel.tsx` (modificar — função `MjvTeamSection`)
**Depends on**: T14 (hook tem updateFeatureFlags), T16 (MembersList aceita a prop)
**Reuses**: `useMjvAssignments` já chamado em `MjvTeamSection`
**Requirement**: FF-08

**Done when**:
- [ ] `updateFeatureFlags` desestruturado de `useMjvAssignments(tenantId, refreshKey)`
- [ ] `onFeatureFlagChange` passado ao `MembersList` com mapeamento `FeatureKey → name string` (reusar a mesma constante de T17)
- [ ] TypeScript compila sem erros
- [ ] `pnpm typecheck` passa

**Tests**: none (prop wiring)
**Gate**: quick (`cd apps/web && pnpm typecheck`)

**Commit**: `feat(web): connect updateFeatureFlags in MjvTeamSection`

---

## Requirement Traceability

| Requirement ID | Tasks | Status |
|----------------|-------|--------|
| FF-01 (PATCH customer member flags) | T1, T3, T5, T7, T9, T11 | Pending |
| FF-02 (migration users) | T2 | Pending |
| FF-03 (PATCH MJV flags) | T1, T4, T6, T8, T10, T11 | Pending |
| FF-04 (migration assignments) | T2 | Pending |
| FF-05 (GET members retorna featureFlags) | T3, T5 (via toProps) | Pending |
| FF-06 (GET mjv-members retorna featureFlags) | T4, T6 (via toProps) | Pending |
| FF-07 (Frontend customer) | T12, T13, T15, T16, T17 | Pending |
| FF-08 (Frontend MJV) | T12, T14, T15, T16, T18 | Pending |
| FF-09 (Otimismo UI + rollback) | T13, T14, T15 | Pending |
| FF-10 (Disable quando global OFF) | T15 | Pending |

**Coverage:** 10 requirements, 18 tasks, todos mapeados ✅

---

## Task Granularity Check

| Task | Escopo | Status |
|------|--------|--------|
| T1: FeatureFlag shared type | 1 arquivo novo | ✅ Granular |
| T2: Prisma schema + migration | 2 arquivos coesos (schema + DDL gerado) | ✅ Granular |
| T3: CustomerMember entity | 1 entity + 1 test | ✅ Granular |
| T4: MjvAssignment entity + repo interface | 2 arquivos domínio coesos | ✅ Granular |
| T5: PrismaCustomerMemberRepository | 1 arquivo + 1 test | ✅ Granular |
| T6: PrismaMjvAssignmentRepository | 1 arquivo + 1 test | ✅ Granular |
| T7: UpdateCustomerMemberFeatureFlagsUseCase | 1 use case + 1 test | ✅ Granular |
| T8: UpdateMjvMemberFeatureFlagsUseCase | 1 use case + 1 test | ✅ Granular |
| T9: Customer endpoint + DTO + módulo | 1 endpoint + wiring coeso | ✅ Granular |
| T10: MJV endpoint + módulo | 1 endpoint + wiring coeso | ✅ Granular |
| T11: Integration tests | 1 test suite | ✅ Granular |
| T12: FeatureFlag type + Member type | 2 type files pequenos | ✅ Granular |
| T13: useCustomerMembers update | 1 hook + 1 test | ✅ Granular |
| T14: useMjvAssignments update | 1 hook + 1 test | ✅ Granular |
| T15: FeatureToggleMatrix refactor | 1 componente + 1 test | ✅ Granular |
| T16: MembersList prop wiring | 1 componente | ✅ Granular |
| T17: ClienteMembersDrillIn wiring | 1 componente | ✅ Granular |
| T18: MjvTeamSection wiring | 1 função interna | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagrama Mostra | Status |
|------|-------------------|-----------------|--------|
| T1 | None | Fase 1 raiz | ✅ Match |
| T2 | None | Fase 1 raiz | ✅ Match |
| T3 | T1 | T1→T3 | ✅ Match |
| T4 | T1 | T1→T4 | ✅ Match |
| T5 | T2, T3 | T2+T3→T5 | ✅ Match |
| T6 | T2, T4 | T2+T4→T6 | ✅ Match |
| T7 | T3, T5 | T3+T5→T7 | ✅ Match |
| T8 | T4, T6 | T4+T6→T8 | ✅ Match |
| T9 | T7 | T7→T9 | ✅ Match |
| T10 | T8 | T8→T10 | ✅ Match |
| T11 | T9, T10 | T9+T10→T11 | ✅ Match |
| T12 | None | Fase 7 raiz | ✅ Match |
| T13 | T12 | T12→T13 | ✅ Match |
| T14 | T12 | T12→T14 | ✅ Match |
| T15 | T12 | T12→T15 | ✅ Match |
| T16 | T15 | T15→T16 | ✅ Match |
| T17 | T13, T16 | T13+T16→T17 | ✅ Match |
| T18 | T14, T16 | T14+T16→T18 | ✅ Match |

Nenhuma inconsistência. ✅

---

## Test Co-location Validation

| Task | Camada Criada/Modificada | Matrix Exige | Task Diz | Status |
|------|--------------------------|--------------|----------|--------|
| T1 | — tipo puro | none | none | ✅ OK |
| T2 | DDL / schema | none | none | ✅ OK |
| T3 | api-app domain | unit (Vitest) | unit | ✅ OK |
| T4 | api-app domain | unit (Vitest) | unit | ✅ OK |
| T5 | api-app infrastructure | unit (Vitest) | unit | ✅ OK |
| T6 | api-app infrastructure | unit (Vitest) | unit | ✅ OK |
| T7 | api-app application | unit (Vitest) | unit | ✅ OK |
| T8 | api-app application | unit (Vitest) | unit | ✅ OK |
| T9 | api-app presentation | unit (Vitest) | unit | ✅ OK |
| T10 | api-app presentation | unit (Vitest) | unit | ✅ OK |
| T11 | api-app integration | integration (Vitest, NOT parallel) | integration | ✅ OK |
| T12 | — tipo puro | none | none | ✅ OK |
| T13 | web hooks | unit (Vitest) | unit | ✅ OK |
| T14 | web hooks | unit (Vitest) | unit | ✅ OK |
| T15 | web components | unit (Vitest jsdom) | unit | ✅ OK |
| T16 | web components | unit (Vitest jsdom) | none (prop wiring) | ✅ OK — sem lógica, TypeScript basta |
| T17 | web components | unit (Vitest jsdom) | none (prop wiring) | ✅ OK — sem lógica |
| T18 | web components | unit (Vitest jsdom) | none (prop wiring) | ✅ OK — sem lógica |

Nenhuma violação. ✅

**Nota sobre T11:** Integration tests são `singleFork: true` (NÃO parallel-safe). T11 não tem `[P]` e deve executar após T9 e T10 completamente. ✅

---

# Incremento 2 — Cascata da flag global do tenant (Tasks)

**Refere-se a**: spec.md → "Incremento 2 — Cascata da flag global do tenant"
**Status**: Aguardando aprovação

## Execution Plan (Incremento 2)

### Fase A — Fundação backend [Paralelo]

```
TC1 (schema + migration tenants.tools_enabled) [P] ──┐
TC2 (domain: setFeatureFlag + updateTools)     [P] ──┴──→ Fase B
```

### Fase B — Persistência + Use Case [Sequencial]

```
TC1 + TC2 complete → TC3 (Prisma customer repo: tools_enabled) ──┐
                     TC4 (UpdateTenantToolsUseCase + cascata)   ──┴──→ Fase C
```

### Fase C — Endpoint [após TC4]

```
TC4 complete → TC5 (PATCH /admin/customers/:id/tools + DTO + módulo)
```

### Fase D — Frontend [após TC5]

```
TC5 complete → TC6 (TenantsProvider roteia tools_enabled p/ endpoint) → TC7 (refresh listas)
```

### Fase E — Verificação

```
TC5 + TC7 complete → TC8 (integration test cascata)
```

---

## Task Breakdown (Incremento 2)

### TC1: Schema + migration `tenants.tools_enabled` [P]

**What**: Adicionar `toolsEnabled Json? @map("tools_enabled")` ao model `Tenant` e gerar migration
**Where**:
  - `apps/api-app/prisma/schema.prisma` (modificar model `Tenant`)
  - `apps/api-app/prisma/migrations/<timestamp>_add_tenant_tools_enabled/migration.sql` (novo)
**Depends on**: None
**Reuses**: Padrão `address Json? @map("address")` já no model `Tenant`; formato de migration de `20260608000000_add_feature_flags`
**Requirement**: FF-11

**Done when**:
- [ ] `toolsEnabled Json? @map("tools_enabled")` adicionado ao model `Tenant`
- [ ] Migration SQL: `ALTER TABLE "tenants" ADD COLUMN "tools_enabled" JSONB;`
- [ ] `prisma generate` executa sem erros
- [ ] Migration aplicada no banco local via `prisma migrate deploy`

**Tests**: none (DDL)
**Gate**: quick (`cd apps/api-app && pnpm prisma generate`)
**Commit**: `feat(db): add tools_enabled JSONB column to tenants`

---

### TC2: Domain — `updateTools` + `setFeatureFlag` [P]

**What**: Adicionar `toolsEnabled` ao `CustomerAccount` (props/getter/`updateTools`) e método `setFeatureFlag(name, enable)` (upsert de uma feature preservando as demais) em `CustomerMember` e `MjvAssignment`
**Where**:
  - `apps/api-app/src/domain/shared/tenant-tools.types.ts` (novo — tipo `TenantToolsEnabled`)
  - `apps/api-app/src/domain/customer/customer-account.entity.ts` (modificar)
  - `apps/api-app/src/domain/customer-member/customer-member.entity.ts` (modificar)
  - `apps/api-app/src/domain/mjv-assignment/mjv-assignment.entity.ts` (modificar)
  - specs co-localizados das 3 entities (modificar/criar)
**Depends on**: None (paralelo a TC1)
**Reuses**: `updateFeatureFlags` existente como referência; tipo `FeatureFlag` de `domain/shared/feature-flag.types`
**Requirement**: FF-12

**Done when**:
- [ ] `TenantToolsEnabled { personas_sinteticas: boolean; pesquisa_quali: boolean; aira_insights: boolean; radar_trends: boolean }` exportado
- [ ] `CustomerAccountProps.toolsEnabled?: TenantToolsEnabled | null`; getter; `updateTools(tools: TenantToolsEnabled): void` (seta + `updatedAt`); `toProps()` inclui o campo
- [ ] `CustomerMember.setFeatureFlag(name: string, enable: boolean): void` — upsert da entrada `name` no array, preservando as demais; cria array a partir de `null` com só a entrada alterada; atualiza `updatedAt`
- [ ] `MjvAssignment.setFeatureFlag(name: string, enable: boolean): void` — idem (sem `updatedAt`, que a entity não tem)
- [ ] Tests unitários cobrindo: `updateTools` persiste; `setFeatureFlag` faz upsert preservando outras flags; `setFeatureFlag` a partir de `null` cria só a entrada alterada
- [ ] `cd apps/api-app && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test`)
**Commit**: `feat(domain): add updateTools to CustomerAccount and setFeatureFlag to member entities`

---

### TC3: Prisma customer repo — ler/persistir `tools_enabled`

**What**: Mapear `toolsEnabled` em `findAll`, `findById` e `save` do `PrismaCustomerRepository`
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-customer.repository.ts` (modificar)
**Depends on**: TC1, TC2
**Reuses**: Padrão de cast `as TenantToolsEnabled | null` (igual ao `featureFlags`); mapeamento `address` existente
**Requirement**: FF-11

**Done when**:
- [ ] `findById` e `findAll`: incluem `toolsEnabled: (r.toolsEnabled as TenantToolsEnabled | null) ?? null` na reconstitution
- [ ] `save`: inclui `toolsEnabled: p.toolsEnabled` no upsert (create + update)
- [ ] Test unitário cobrindo round-trip de `toolsEnabled`
- [ ] `cd apps/api-app && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test`)
**Commit**: `feat(infra): map tools_enabled in PrismaCustomerRepository`

---

### TC4: `UpdateTenantToolsUseCase` com cascata diff-based

**What**: Use case que persiste `tools_enabled` no tenant e cascateia o estado das tools revogáveis (apenas as que mudaram) para os `feature_flags` de todos os customer members e mjv assignments do tenant
**Where**:
  - `apps/api-app/src/application/customer/update-tenant-tools.usecase.ts` (novo)
  - `apps/api-app/src/application/customer/index.ts` (export, se existir; senão registrar direto no módulo)
  - spec co-localizado (novo)
**Depends on**: TC2, TC3
**Reuses**: `UpdateCustomerUseCase` (estrutura + auditoria); `CustomerMemberRepository.findAllByTenant`; `MjvAssignmentRepository.findAllByCustomer`; `MjvAssignment.reconstitute` para materializar entities a partir de `MjvAssignmentWithMember`
**Requirement**: FF-13

**Done when**:
- [ ] Input: `{ customerId: string; toolsEnabled: TenantToolsEnabled; actorName?; actorRole? }`
- [ ] Carrega customer; `CustomerNotFoundError` se null; captura `prev = customer.toProps().toolsEnabled`
- [ ] `customer.updateTools(input.toolsEnabled)` + `customerRepo.save(customer)`
- [ ] Constante `TOOL_TO_FEATURE = { personas_sinteticas: 'Personas', pesquisa_quali: 'Pesquisa Quali' }` (apenas revogáveis)
- [ ] Diff: para cada tool revogável cujo valor mudou (`prev?.[tool] !== next[tool]`, tratando `prev` null como tudo `true`), cascateia
- [ ] Cascata customer members: `findAllByTenant(customerId)` → para cada, `member.setFeatureFlag(featureName, next[tool])` → `save(member)`
- [ ] Cascata mjv assignments: `findAllByCustomer(customerId)` → reconstitui entity → `setFeatureFlag(featureName, next[tool])` → `save(assignment)`
- [ ] Se nenhum tool revogável mudou, NÃO cascateia (só persiste tools_enabled)
- [ ] Retorna `customer.toProps()`
- [ ] Tests unitários (in-memory repos) cobrindo:
  - desligar Personas seta `enable:false` em members + assignments
  - religar Personas seta `enable:true`
  - alterar Personas NÃO mexe em Pesquisa Quali (diff-based, preserva opt-out manual)
  - `null` inicial tratado como tudo habilitado
- [ ] `cd apps/api-app && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test`)
**Commit**: `feat(app): add UpdateTenantToolsUseCase with diff-based cascade to user feature flags`

> **Nota — atomicidade**: a cascata faz saves sequenciais (sem transação cross-aggregate, alinhado ao padrão atual dos repos). Last-write-wins já é o modelo de concorrência aceito (spec, Edge Cases). Atomicidade transacional fica como melhoria futura caso necessário.

---

### TC5: Endpoint `PATCH /admin/customers/:id/tools` + DTO + módulo

**What**: Adicionar handler no `CustomersController`, DTO Zod e registrar `UpdateTenantToolsUseCase` no módulo
**Where**:
  - `apps/api-app/src/presentation/admin/customers/customers.controller.ts` (modificar)
  - `apps/api-app/src/presentation/admin/customers/dto/update-tenant-tools.dto.ts` (novo)
  - `apps/api-app/src/presentation/admin/customers/customers.module.ts` (modificar)
  - spec do controller (modificar)
**Depends on**: TC4
**Reuses**: Padrão `PATCH /admin/customers/:id` (update) existente; validação Zod via `ValidationError`
**Requirement**: FF-14

**Done when**:
- [ ] `UpdateTenantToolsSchema` (Zod): `{ toolsEnabled: z.object({ personas_sinteticas: z.boolean(), pesquisa_quali: z.boolean(), aira_insights: z.boolean(), radar_trends: z.boolean() }) }`
- [ ] `@Patch(':id/tools')` com `@HttpCode(200)`; valida body; delega a `UpdateTenantToolsUseCase`; injeta `actorName`/`actorRole` do `req.user` como no update existente
- [ ] `CustomersModule.providers` inclui `UpdateTenantToolsUseCase`
- [ ] Test de controller: 200 com payload válido; 400 com body inválido
- [ ] `cd apps/api-app && pnpm test` passa

**Tests**: unit (Vitest)
**Gate**: quick (`cd apps/api-app && pnpm test`)
**Commit**: `feat(http): add PATCH /admin/customers/:id/tools endpoint`

---

### TC6: Frontend — `TenantsProvider` roteia `tools_enabled` para o endpoint

**What**: No `update()` do `TenantsProvider`, quando o patch contém `tools_enabled`, chamar `PATCH /app/admin/customers/:id/tools` (persistir de verdade), mantendo a atualização otimista do estado local
**Where**: `src/providers/TenantsProvider.tsx` (modificar)
**Depends on**: TC5
**Reuses**: Padrão `apiFetch` + branch de persistência já existente para outros campos; `disable` endpoint como modelo de chamada dedicada
**Requirement**: FF-15

**Done when**:
- [ ] Quando `patch.tools_enabled` presente, dispara `apiFetch('/app/admin/customers/${id}/tools', { method: 'PATCH', body: { toolsEnabled: patch.tools_enabled }, token })`
- [ ] Estado local continua atualizado otimisticamente; em erro, reverte e exibe toast
- [ ] `cd apps/web && pnpm typecheck` passa

**Tests**: none (wiring; coberto pelo round-trip manual + integração TC8)
**Gate**: quick (`cd apps/web && pnpm typecheck`)
**Commit**: `feat(web): persist tools_enabled via PATCH /customers/:id/tools`

---

### TC7: Frontend — refresh das listas de membros após cascata

**What**: Após sucesso do update de `tools_enabled`, sinalizar refetch das listas de membros (customer + MJV) para refletir os `feature_flags` cascateados sem reload
**Where**:
  - `apps/web/src/features/settings/components/TenantDrillInContent.tsx` e/ou `ClienteMembersDrillIn.tsx` / `OperationsPanel.tsx` (modificar — propagar uma `refreshKey`/`version`)
**Depends on**: TC6
**Reuses**: Mecanismo `version`/`mjvRefreshKey` já existente em `useCustomerMembers`/`useMjvAssignments`
**Requirement**: FF-16

**Done when**:
- [ ] Mudança bem-sucedida de `tools_enabled` incrementa a `refreshKey` propagada às listas de membros (cliente e MJV)
- [ ] `useCustomerMembers` re-busca (via `invalidate`/`version`) e `useMjvAssignments` re-busca (via `refreshKey`)
- [ ] Override visual de tool OFF continua imediato (não depende do refetch)
- [ ] `cd apps/web && pnpm typecheck` passa

**Tests**: none (wiring)
**Gate**: quick (`cd apps/web && pnpm typecheck`)
**Commit**: `feat(web): refresh member lists after tenant tools cascade`

> **Nota**: investigar primeiro se o caminho de dados mais limpo é elevar a `refreshKey` em `TenantDrillInContent` (pai comum do `TenantToolsPanel` e das listas). O sub-agente deve ler a árvore de componentes antes de decidir o ponto de fiação.

---

### TC8: Integration test da cascata

**What**: Teste de integração ponta-a-ponta do endpoint de tools com verificação de cascata no banco
**Where**: `apps/api-app/test/integration/admin/tenant-tools-cascade.spec.ts` (novo)
**Depends on**: TC5 (e idealmente TC7 para o caminho frontend, mas o teste é backend)
**Reuses**: Padrão de `test/integration/admin/feature-flags.spec.ts`
**Requirement**: FF-13, FF-14

**Done when**:
- [ ] Cria tenant + customer member + mjv assignment via Prisma
- [ ] `PATCH /admin/customers/:id/tools` com `personas_sinteticas: false` → 200
- [ ] Verifica no banco que `users.feature_flags` e `mjv_customer_assignments.feature_flags` têm `{name:'Personas', enable:false}`
- [ ] `PATCH` religando `personas_sinteticas: true` → flags voltam a `enable:true`
- [ ] Alterar só `pesquisa_quali` NÃO altera a entrada de Personas
- [ ] Suite não introduz regressão nas demais

**Tests**: integration (Vitest)
**Gate**: full (`cd apps/api-app && pnpm test:integration` — quando o ambiente de DB de teste estiver disponível)
**Commit**: `test(integration): tenant tools cascade to user feature flags`

---

## Requirement Traceability (Incremento 2)

| Requirement ID | Tasks | Status |
|----------------|-------|--------|
| FF-11 (schema tools_enabled) | TC1, TC3 | Pending |
| FF-12 (domain updateTools + setFeatureFlag) | TC2 | Pending |
| FF-13 (use case cascata diff-based) | TC4, TC8 | Pending |
| FF-14 (endpoint PATCH tools) | TC5, TC8 | Pending |
| FF-15 (frontend roteia tools_enabled) | TC6 | Pending |
| FF-16 (frontend refresh listas) | TC7 | Pending |

**Coverage:** 6 requirements, 8 tasks, todos mapeados ✅
