# Feature Flags por Usuário — Design

**Spec**: `.specs/features/feature-flags-por-usuario/spec.md`
**Status**: Draft

---

## Architecture Overview

A feature atravessa quatro camadas: banco → backend (DDD) → API → frontend (hook + componente). O dado nasce como campo `feature_flags JSONB` em duas tabelas (`users`, `mjv_customer_assignments`), sobe pela stack DDD (entity → use case → controller), e é consumido pelo `FeatureToggleMatrix` via hooks.

```mermaid
sequenceDiagram
    participant UI as FeatureToggleMatrix
    participant H as Hook (customer / mjv)
    participant C as Controller
    participant UC as UseCase
    participant R as Repository
    participant DB as PostgreSQL

    UI->>H: onFeatureFlagChange(key, enabled)
    H->>H: optimistic update local
    H->>C: PATCH .../feature-flags {flags}
    C->>UC: execute({customerId, memberId, flags})
    UC->>R: findById / findByUserAndCustomer
    R-->>UC: entity
    UC->>UC: entity.updateFeatureFlags(flags)
    UC->>R: save(entity)
    R->>DB: UPDATE users/mjv_customer_assignments
    C-->>H: 200 + updated props
    H-->>UI: estado confirmado
    Note over H,UI: em caso de erro: revert + toast
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|-----------|----------|------------|
| `CustomerMember` entity | `domain/customer-member/customer-member.entity.ts` | Adicionar `featureFlags` a `props` + método `updateFeatureFlags()` |
| `MjvAssignment` entity | `domain/mjv-assignment/mjv-assignment.entity.ts` | Idem — adicionar campo + método |
| `PrismaCustomerMemberRepository` | `infrastructure/persistence/prisma-customer-member.repository.ts` | Atualizar `findAllByTenant`, `findById`, `save` |
| `PrismaMjvAssignmentRepository` | `infrastructure/persistence/prisma-mjv-assignment.repository.ts` | Atualizar `findAllByCustomer`, `save`; novo `findByUserAndCustomer` |
| `DisableCustomerMemberUseCase` | `application/customer-member/` | Padrão a replicar para o novo `UpdateCustomerMemberFeatureFlagsUseCase` |
| `CustomerMembersController` | `presentation/admin/customer-members/` | Adicionar novo `@Patch` endpoint |
| `MjvAssignmentsController` | `presentation/admin/mjv-assignments/` | Idem |
| `useCustomerMembers` | `features/tenants/hooks/use-customer-members.ts` | Adicionar `updateFeatureFlags` seguindo padrão de `disable/enable` |
| `useMjvAssignments` | `features/tenants/hooks/use-mjv-assignments.ts` | Adicionar `updateFeatureFlags` + refatorar para expor função de mutação |
| `FeatureToggleMatrix` | `features/settings/components/member-accordion/` | Substituir estado mock por props + callback |

### Integration Points

| System | Integration Method |
|--------|--------------------|
| Prisma schema | Dois novos campos `feature_flags Json?` via migration |
| `MembersList` | Recebe novo prop `onFeatureFlagChange` e repassa ao `FeatureToggleMatrix` |
| `ClienteMembersDrillIn` | Propaga `updateFeatureFlags` do `useCustomerMembers` para `MembersList` |
| `MjvTeamSection` (OperationsPanel) | Propaga `updateFeatureFlags` do `useMjvAssignments` para `MembersList` |

---

## Data Models

### FeatureFlag (tipo compartilhado)

```typescript
// apps/web/src/features/tenants/types.ts  (já existe; adicionar aqui)
export interface FeatureFlag {
  name: string;   // 'Personas' | 'Pesquisa Quali'
  enable: boolean;
}
```

```typescript
// apps/api-app/src/domain/shared/feature-flag.types.ts  (novo)
export interface FeatureFlag {
  name: string;
  enable: boolean;
}
```

### CustomerMemberProps (atualizado)

```typescript
export interface CustomerMemberProps {
  // ... campos existentes sem alteração
  featureFlags: FeatureFlag[] | null;  // NOVO
}
```

### MjvAssignmentProps (atualizado)

```typescript
export interface MjvAssignmentProps {
  id: string;
  mjvUserId: string;
  customerId: string;
  assignedAt: Date;
  featureFlags: FeatureFlag[] | null;  // NOVO
}
```

### MjvAssignmentWithMember (atualizado)

```typescript
export interface MjvAssignmentWithMember extends MjvAssignmentProps {
  featureFlags: FeatureFlag[] | null;  // agora incluso via MjvAssignmentProps
  mjvUser: MjvMemberProps;
}
```

### Member (frontend — atualizado)

```typescript
// apps/web/src/features/settings/types.ts
export interface Member {
  // ... campos existentes
  feature_flags?: FeatureFlag[] | null;  // NOVO
}
```

### Prisma schema (diffs)

```prisma
model User {
  // ... campos existentes
  featureFlags Json? @map("feature_flags")  // NOVO
}

model MjvCustomerAssignment {
  // ... campos existentes
  featureFlags Json? @map("feature_flags")  // NOVO
}
```

---

## Components

### 1. Prisma Migration

- **Purpose**: Adicionar `feature_flags JSONB NULL DEFAULT NULL` em `users` e `mjv_customer_assignments`
- **Location**: `apps/api-app/prisma/migrations/<timestamp>_add_feature_flags_to_users_and_assignments/`
- **Interfaces**: n/a (DDL puro)
- **Dependencies**: Prisma CLI

### 2. `FeatureFlag` shared type (backend)

- **Purpose**: Tipo TypeScript canonico para o formato JSON das flags, reutilizado por entities, DTOs e repositories
- **Location**: `apps/api-app/src/domain/shared/feature-flag.types.ts` (novo arquivo)
- **Interfaces**:
  ```typescript
  export interface FeatureFlag { name: string; enable: boolean; }
  ```
- **Reuses**: nada (é base)

### 3. `CustomerMember` entity (atualizado)

- **Purpose**: Adicionar suporte a feature flags na entidade de domínio
- **Location**: `apps/api-app/src/domain/customer-member/customer-member.entity.ts`
- **Interfaces** (novas):
  - `updateFeatureFlags(flags: FeatureFlag[]): void` — substitui o array e atualiza `updatedAt`
- **Reuses**: padrão `disable()` / `enable()` existente

### 4. `MjvAssignment` entity (atualizado)

- **Purpose**: Adicionar `featureFlags` e método `updateFeatureFlags` ao assignment
- **Location**: `apps/api-app/src/domain/mjv-assignment/mjv-assignment.entity.ts`
- **Interfaces** (novas):
  - `updateFeatureFlags(flags: FeatureFlag[]): void`
- **Reuses**: mesma estrutura de props do `CustomerMember`

### 5. `PrismaCustomerMemberRepository` (atualizado)

- **Purpose**: Persistir e ler `featureFlags` nas queries existentes
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts`
- **Changes**:
  - `findAllByTenant`: incluir `featureFlags` na reconstitution
  - `findById`: idem
  - `save`: incluir `featureFlags` no `update` do upsert

### 6. `PrismaMjvAssignmentRepository` (atualizado)

- **Purpose**: Persistir e ler `featureFlags` no assignment
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-assignment.repository.ts`
- **Interfaces** (novas):
  - `findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null>`
- **Changes**:
  - `findAllByCustomer`: incluir `featureFlags` na resposta
  - `save`: incluir `featureFlags` no `update` do upsert

### 7. `MjvAssignmentRepository` interface (atualizado)

- **Location**: `apps/api-app/src/domain/mjv-assignment/mjv-assignment.repository.ts`
- **New method**:
  ```typescript
  findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null>;
  ```

### 8. `UpdateCustomerMemberFeatureFlagsUseCase` (novo)

- **Purpose**: Validar que o membro pertence ao tenant e salvar as flags
- **Location**: `apps/api-app/src/application/customer-member/update-customer-member-feature-flags.usecase.ts`
- **Interfaces**:
  ```typescript
  interface UpdateCustomerMemberFeatureFlagsInput {
    customerId: string;
    memberId: string;
    flags: FeatureFlag[];
  }
  // retorna: CustomerMemberProps
  ```
- **Reuses**: `DisableCustomerMemberUseCase` como modelo estrutural

### 9. `UpdateMjvMemberFeatureFlagsUseCase` (novo)

- **Purpose**: Localizar o assignment por mjvUserId + customerId e salvar as flags
- **Location**: `apps/api-app/src/application/mjv-assignment/update-mjv-member-feature-flags.usecase.ts`
- **Interfaces**:
  ```typescript
  interface UpdateMjvMemberFeatureFlagsInput {
    customerId: string;
    mjvUserId: string;
    flags: FeatureFlag[];
  }
  // retorna: MjvAssignmentProps
  ```
- **Reuses**: `AddMjvMemberToCustomerUseCase` como modelo estrutural

### 10. `UpdateFeatureFlagsSchema` DTO (novo, compartilhado)

- **Purpose**: Validação Zod do body `{ flags: [{ name, enable }] }`
- **Location**: `apps/api-app/src/presentation/admin/customer-members/dto/update-feature-flags.dto.ts`
- **Interfaces**:
  ```typescript
  const UpdateFeatureFlagsSchema = z.object({
    flags: z.array(z.object({
      name: z.string().min(1),
      enable: z.boolean(),
    })).min(1),
  });
  ```
- **Reuses**: padrão `UpdateMemberRoleSchema` existente

### 11. `CustomerMembersController` — novo endpoint (atualizado)

- **Location**: `apps/api-app/src/presentation/admin/customer-members/customer-members.controller.ts`
- **New route**:
  ```
  PATCH /admin/customers/:customerId/members/:memberId/feature-flags
  Body: { flags: FeatureFlag[] }
  Response: 200 CustomerMemberProps
  Auth: mjv-admin | mjv-member | customer-admin (já herdado do controller)
  ```

### 12. `MjvAssignmentsController` — novo endpoint (atualizado)

- **Location**: `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`
- **New route**:
  ```
  PATCH /admin/customers/:customerId/mjv-members/:mjvUserId/feature-flags
  Body: { flags: FeatureFlag[] }
  Response: 200 MjvAssignmentProps
  Auth: mjv-admin (já herdado do controller)
  ```

### 13. Módulos NestJS (atualizados)

- `CustomerMembersModule`: registrar `UpdateCustomerMemberFeatureFlagsUseCase` nos `providers`
- `MjvAssignmentsModule`: registrar `UpdateMjvMemberFeatureFlagsUseCase` nos `providers`
- Exportar os novos use cases nos respectivos `index.ts`

### 14. `FeatureFlag` type (frontend)

- **Location**: `apps/web/src/features/tenants/types.ts`
- **Change**: adicionar `FeatureFlag` interface e exportar

### 15. `Member` type (atualizado)

- **Location**: `apps/web/src/features/settings/types.ts`
- **Change**: adicionar `feature_flags?: FeatureFlag[] | null`

### 16. `useCustomerMembers` (atualizado)

- **Location**: `apps/web/src/features/tenants/hooks/use-customer-members.ts`
- **Changes**:
  - `CustomerMemberDto`: adicionar `featureFlags: FeatureFlag[] | null`
  - `customerMemberDtoToMember`: mapear `feature_flags: dto.featureFlags ?? null`
  - Nova função `updateFeatureFlags(memberId, flags)`: chama `PATCH .../members/:memberId/feature-flags`; otimismo UI via `setMembers` local antes de esperar resposta
- **Reuses**: padrão `disable` / `enable` existentes

### 17. `useMjvAssignments` (atualizado)

- **Location**: `apps/web/src/features/tenants/hooks/use-mjv-assignments.ts`
- **Changes**:
  - `MjvAssignmentDto`: adicionar `featureFlags: FeatureFlag[] | null`
  - `assignmentDtoToMember`: mapear `feature_flags: dto.featureFlags ?? null`
  - Nova função `updateFeatureFlags(mjvUserId, flags)`: chama `PATCH .../mjv-members/:mjvUserId/feature-flags`
  - O hook precisa do `accessToken` para mutações → importar `useAuth`

### 18. `FeatureToggleMatrix` (refatorado)

- **Location**: `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx`
- **Changes**:
  - Remover `import { MOCK_FEATURE_REVOKES }` e o `useState<FeatureRevoke[]>`
  - Adicionar prop `featureFlags?: FeatureFlag[] | null`
  - Adicionar prop `onFeatureFlagChange?: (key: FeatureKey, enabled: boolean) => Promise<void>`
  - Manter `useState<Record<FeatureKey, boolean>>` para otimismo local (inicializado de `featureFlags`)
  - `toggle`: aplica localmente, chama callback, reverte + toast em erro
  - Remover lógica `viewerContext === 'mjv'` do `disabled` (agora todos os toggles são interativos quando globalmente ON)

### 19. `MembersList` (atualizado)

- **Location**: `apps/web/src/features/settings/components/MembersList.tsx`
- **New prop**: `onFeatureFlagChange?: (memberId: string, key: FeatureKey, enabled: boolean) => Promise<void>`
- **Change**: passar `featureFlags={m.feature_flags}` e `onFeatureFlagChange={(k, v) => onFeatureFlagChange?.(m.id, k, v)}` ao `FeatureToggleMatrix`

### 20. `ClienteMembersDrillIn` (atualizado)

- **Location**: `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`
- **Change**: destruturar `updateFeatureFlags` de `useCustomerMembers` e passar como `onFeatureFlagChange` ao `MembersList`

### 21. `MjvTeamSection` / `OperationsPanel` (atualizado)

- **Location**: `apps/web/src/features/tenants/components/OperationsPanel.tsx`
- **Change**: `useMjvAssignments` já é chamado aqui; adicionar `updateFeatureFlags` à destruturação e passar via `MembersList`
- `MjvTeamSection` precisará receber `tenantId` para construir a URL do endpoint (já recebe)

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
|----------------|----------|-------------|
| PATCH retorna 404 (membro não existe no tenant) | Revert otimismo + `toast.error` | Toggle volta ao estado anterior |
| PATCH retorna 403 (sem permissão) | Revert otimismo + `toast.error` | Toggle volta ao estado anterior |
| PATCH retorna 500 | Revert otimismo + `toast.error` genérico | Toggle volta ao estado anterior |
| `featureFlags` null no GET | Frontend trata como "todos habilitados" (padrão permissivo) | Todos os toggles mostrados como ON |
| Dois toggles clicados rapidamente | Cada chamada é independente; último PUT vence | Sem inconsistência visível |

---

## Tech Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Full replace vs merge no PATCH | Full replace (envia array completo) | UI sempre conhece o estado completo dos 2 toggles; merge seria complexidade desnecessária |
| Otimismo no componente vs no hook | No hook (`setMembers` local no hook) | Mantém consistência com padrão existente (disable/enable já fazem `invalidate`); MAS para otimismo real sem reload, melhor no componente via estado local derivado de `featureFlags` prop |
| Tipo do JSON no Prisma | `Json?` (nullable) | `null` = nenhuma config = todos habilitados (default permissivo) |
| Rota do endpoint MJV | `PATCH .../mjv-members/:mjvUserId/feature-flags` | Usa `mjvUserId` (não `assignmentId`) porque frontend só conhece o ID do usuário MJV |
| Localização do `FeatureFlag` type (backend) | `domain/shared/feature-flag.types.ts` | Evita dependência circular entre domain entities; é um value object simples |

---

# Incremento 3 — Override individual independente da flag global

**Spec**: Incremento 3 (FF-17 a FF-20) — substitui FF-10.
**Status**: Draft

## Overview

Mudança **somente de frontend**, confinada a um único componente. Os Incrementos 1-2
estabeleceram a flag global do tenant como **teto** (componente #18 / FF-10): com a tool OFF, o
toggle individual ficava `disabled` + `checked:false`. O Incremento 3 reclassifica a flag global
como **bulk-apply** (a cascata do Incremento 2 permanece intacta) e libera o **override por
membro em qualquer direção**, independente do estado global.

Nenhuma camada de backend, banco, hook, DTO ou rota muda. A cascata
(`UpdateTenantToolsUseCase`) e os endpoints `PATCH .../feature-flags` continuam idênticos — o
backend já persiste override por membro sem checar `tools_enabled`.

## Decisão arquitetural

```
Antes (Inc. 1-2):  acesso exibido = tenant.tools_enabled[tool]  AND  member.flag
                   (global é teto → override individual bloqueado quando global OFF)

Depois (Inc. 3):   acesso exibido = member.flag
                   (global vira só atalho de bulk-apply via cascata; override individual livre)
```

> **Nota de runtime:** o gate real (`useCanUseFeature` em `AuthProvider.tsx:286-291`) é
> placeholder que sempre retorna `true`. Logo, tanto a regra antiga quanto a nova só afetam a
> **exibição na UI admin**, não o acesso efetivo do membro no app. A composição "global AND
> individual" para o gate de runtime, quando existir, é trabalho separado e fora deste escopo.

## Componente afetado

### 18b. `FeatureToggleMatrix` (ajuste do Incremento 3)

- **Location**: `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx`
- **Changes** (linhas ~110-112, dentro do `FEATURES.map`):

  ```typescript
  // ANTES (Inc. 1-2) — global como teto
  const individuallyOn = viewerContext === 'mjv' ? true : isEnabled(f.label);
  const checked = globallyOn && individuallyOn;
  const disabled = !globallyOn || viewerContext === 'mjv' || !onFeatureFlagChange;

  // DEPOIS (Inc. 3) — override individual livre
  const individuallyOn = viewerContext === 'mjv' ? true : isEnabled(f.label);
  const checked = individuallyOn;                                   // FF-18: reflete só o membro
  const disabled = viewerContext === 'mjv' || !onFeatureFlagChange; // FF-17: não depende do global
  ```

- **Cabeçalho/comentários** (FF-19): atualizar o bloco de comentário do topo do arquivo (linhas
  6-8) e o JSDoc da prop `toolsEnabled` (linhas 55-58), que hoje descrevem a regra de teto. A
  prop `toolsEnabled` deixa de influenciar `checked`/`disabled`; manter por backward-compat ou
  remover do uso interno (decisão na execução — ver Tech Decisions abaixo).
- **Reuses**: lógica `isEnabled()` / `toggle()` existente, sem alteração. `globallyOn` /
  `isToolEnabledGlobally` deixam de ser usados no cálculo dos toggles revogáveis.

### 22. `FeatureToggleMatrix.test.tsx` (novo — FF-20)

- **Location**: `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.test.tsx`
- **Purpose**: cobrir o comportamento de override que não existia teste dedicado (o
  `MembersList.test.tsx` mocka o componente inteiro).
- **Runner**: vitest + `@testing-library/react` (padrão do `MembersList.test.tsx`).
- **Casos**:
  1. `toolsEnabled.personas_sinteticas === false` + `onFeatureFlagChange` presente → toggle de
     Personas **não** está `disabled` (FF-17).
  2. Membro com `feature_flags: [{name:'Personas', enable:true}]` e tool global OFF → toggle
     aparece `checked` (FF-18).
  3. Clicar no toggle com global OFF → `onFeatureFlagChange` é chamado com o array completo
     (FF-17 cap. 2).
  4. `viewerContext === 'mjv'` → toggles `checked` + `disabled` (sem regressão — FF-04 do spec).
  5. `onFeatureFlagChange` ausente → toggles `disabled` (sem regressão).

## Components inalterados (confirmação explícita)

| Camada | Por quê não muda |
|--------|------------------|
| Prisma / migrations | Override já persistido em `feature_flags` |
| Use cases / controllers / DTOs | `PATCH .../feature-flags` não checa `tools_enabled` |
| `UpdateTenantToolsUseCase` (cascata) | Bulk-apply mantido (Inc. 2) |
| `useCustomerMembers` / `useMjvAssignments` | Callback de persistência inalterado |
| `MembersList` / `ClienteMembersDrillIn` | Fiação de `onFeatureFlagChange` já correta |

## Tech Decisions (Incremento 3)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| `checked` derivado de global+individual vs só individual | Só individual (`individuallyOn`) | Sem isso, habilitar um membro com global OFF mostraria o toggle ainda OFF (estado mentiroso) |
| Manter ou remover prop `toolsEnabled` do `FeatureToggleMatrix` | Manter a prop, parar de usá-la no cálculo | Remover a prop exigiria tocar `MembersList`/`ClienteMembersDrillIn`; manter minimiza o blast radius. Documentar como não-usada |
| Tocar backend? | Não | Backend já aceita override por membro independente do tenant; mudança é puramente de exibição |
| Escopo do gate de runtime | Fora | `useCanUseFeature` é placeholder pré-existente; não é o sintoma reportado |
