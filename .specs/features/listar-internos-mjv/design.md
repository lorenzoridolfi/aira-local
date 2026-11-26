# Listar Usuários Internos MJV — Design

**Spec**: `.specs/features/listar-internos-mjv/spec.md`
**Status**: Draft

---

## Architecture Overview

Evolução de um endpoint já existente (`GET /admin/mjv-members` → **renomeado** para
`GET /admin/members/internals`) em todas as camadas do api-app (Clean Architecture), mais a
captura de `last_access_at` no fluxo de provisionamento de usuário (que roda a cada login),
mais a integração do frontend com o novo contrato paginado.

Dois fluxos independentes:

```mermaid
graph TD
    subgraph "Fluxo A — Listagem (leitura)"
      FE[web: useInternalMembers<br/>page/limit/search/role] -->|GET /app/admin/members/internals| GW[api-gateway proxy]
      GW -->|GET /admin/members/internals| CTL[MjvAssignmentsController<br/>+RolesGuard mjv-admin]
      CTL -->|Zod parse @Query| UC[ListMjvMembersUseCase<br/>monta envelope]
      UC --> REPO[PrismaMjvMemberRepository<br/>findAll where+skip/take+count]
      REPO --> DB[(Postgres users<br/>appRole in mjv-*)]
    end

    subgraph "Fluxo B — Registro de último acesso (escrita, a cada login)"
      AUTH[api-auth: GoogleVerifyUseCase] -->|POST /internal/users/provision| PUC[ProvisionUserUseCase]
      PUC --> UR[UserRepository.upsert<br/>grava last_access_at = now]
      UR --> DB
    end
```

> Diagrama inline (mermaid). A skill `mermaid-studio` não está instalada — se quiser renderizar
> para SVG/PNG e validar, vale instalá-la. (Aviso exibido uma única vez.)

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| Padrão de paginação (envelope `{data,total,page,limit}`) | `application/system-error/list-system-errors.usecase.ts` | Espelhar a forma de saída no `ListMjvMembersUseCase` |
| Schema Zod de paginação | `presentation/admin/system-errors/dto/list-system-errors.dto.ts` | Base do novo `ListInternalMembersSchema` (`page`/`limit` idênticos) |
| Query Prisma paginada (skip/take + count em paralelo) | `infrastructure/persistence/prisma-document.repository.ts:50–66` | Aplicar mesmo padrão no `PrismaMjvMemberRepository.findAll` |
| Controller que faz `@Query()` + Zod + `ValidationError` | `presentation/admin/system-errors/system-errors.controller.ts:14–22` | Mesmo padrão no `GET internal-members` |
| `RolesGuard` + `@Roles('mjv-admin')` | `common/guards/roles.guard` (já no controller) | Mantido sem alteração |
| `UserRepository.upsert` (hook de login) | `infrastructure/prisma/user.repository.ts:33–75` | Ponto único para gravar `last_access_at` |
| Hook do front `useMjvMembers` | `apps/web/src/features/admin/hooks/use-mjv-members.ts` | Evoluir para consumir envelope paginado + params |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| api-gateway | Proxy genérico `/app/* → api-app`; renomear a rota exige só trocar o path no front. **Verificar** que não há allowlist explícita citando `mjv-members`. |
| api-auth → api-app | api-auth NÃO acessa o DB; chama `POST /internal/users/provision` a cada login (Google SSO via `GoogleVerifyUseCase`). `last_access_at` é gravado no api-app, não no api-auth. |
| Postgres (Prisma) | Nova coluna `users.last_access_at` (nullable). Migração Prisma. |

---

## Components

### 1. Prisma `User` — coluna `last_access_at`

- **Purpose**: Persistir a data/hora do último login do usuário.
- **Location**: `apps/api-app/prisma/schema.prisma` (model `User`) + migração em `prisma/migrations/`.
- **Mudança**:
  ```prisma
  lastAccessAt DateTime? @map("last_access_at")
  ```
- **Dependencies**: `prisma migrate` / `prisma generate`.
- **Reuses**: convenção de nomes `@map(snake_case)` já usada no model.

### 2. `UserRepository.upsert` — gravação do último acesso

- **Purpose**: Setar `last_access_at = now()` em **todo** login.
- **Location**: `apps/api-app/src/infrastructure/prisma/user.repository.ts`
- **Mudança crítica**: hoje o branch `if (existing)` (linhas 47–55) **retorna sem atualizar nada**.
  Passar a executar um `tx.user.update({ where: { id: existing.id }, data: { lastAccessAt: new Date() } })`
  e incluir `lastAccessAt: new Date()` no `tx.user.create(...)` do branch de criação.
- **Dependencies**: roda dentro de `withTenant` (já é o caso) — escrita respeita RLS.
- **Reuses**: estrutura `withTenant` existente.

### 3. `MjvMemberProps` — incluir último acesso

- **Purpose**: Carregar `lastAccessAt` da camada de domínio até a resposta.
- **Location**: `apps/api-app/src/domain/mjv-assignment/mjv-member.types.ts`
- **Mudança**: `lastAccessAt: Date | null;` adicionado.

### 4. `MjvMemberRepository` (interface) — busca paginada + filtros

- **Purpose**: Contrato de listagem paginada com filtros.
- **Location**: `apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts`
- **Interfaces**:
  ```typescript
  export interface ListInternalMembersFilter {
    page: number;
    limit: number;
    search?: string;       // substring case-insensitive no name
    appRole?: string;      // 'mjv-admin' | 'mjv-member' (já mapeado pelo use case)
  }
  export interface PaginatedMjvMembers {
    data: MjvMemberProps[];
    total: number;
  }
  // findAll passa a receber filtro e retornar paginado
  findAll(filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers>;
  findById(id: string): Promise<MjvMemberProps | null>;  // inalterado
  ```
- **Dependencies**: nenhuma nova.
- **Reuses**: forma de `PaginatedResult<T>` do domínio system-error.
- **Nota**: o único chamador de `findAll()` é `ListMjvMembersUseCase` → mudança de assinatura é contida.

### 5. `PrismaMjvMemberRepository.findAll` — query paginada/filtrada

- **Purpose**: Executar where + skip/take + count.
- **Location**: `apps/api-app/src/infrastructure/persistence/prisma-mjv-member.repository.ts`
- **Where-clause**:
  ```typescript
  const where: Prisma.UserWhereInput = {
    appRole: filter.appRole ? filter.appRole : { in: MJV_ROLES },
    ...(filter.search
      ? { name: { contains: filter.search, mode: 'insensitive' } }
      : {}),
  };
  const [rows, total] = await Promise.all([
    this.prisma.user.findMany({
      where,
      orderBy: { name: 'asc' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    }),
    this.prisma.user.count({ where }),
  ]);
  ```
- **Mapeamento**: incluir `lastAccessAt: r.lastAccessAt ?? null` no map.
- **RLS**: mantém a consulta **sem `withTenant`** (igual ao findAll atual) — internos MJV cruzam tenants de propósito.

### 6. `ListMjvMembersUseCase` — mapear role + montar envelope

- **Purpose**: Traduzir filtro de role e devolver envelope.
- **Location**: `apps/api-app/src/application/mjv-assignment/list-mjv-members.usecase.ts`
- **Interface**:
  ```typescript
  interface ListInternalMembersInput { page: number; limit: number; search?: string; role?: 'admin' | 'member'; }
  interface ListInternalMembersOutput { data: MjvMemberProps[]; total: number; page: number; limit: number; }
  async execute(input: ListInternalMembersInput): Promise<ListInternalMembersOutput>
  ```
- **Lógica**: `appRole = input.role === 'admin' ? 'mjv-admin' : input.role === 'member' ? 'mjv-member' : undefined`; chama `repo.findAll({page,limit,search,appRole})`; retorna `{ ...result, page, limit }`.

### 7. DTO `ListInternalMembersSchema`

- **Purpose**: Validar query params.
- **Location**: `apps/api-app/src/presentation/admin/mjv-assignments/dto/list-internal-members.dto.ts`
- **Schema**:
  ```typescript
  export const ListInternalMembersSchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    search: z.string().trim().min(1).optional(),
    role: z.enum(['admin', 'member']).optional(),
  });
  ```
- **Nota**: `role` inválido → falha de parse → `422 ValidationError` (este codebase mapeia ValidationError→422; resolve AC INTMJV-05.4).

### 8. `MjvAssignmentsController` — rota renomeada + paginação

- **Purpose**: Expor `GET /admin/members/internals`.
- **Location**: `apps/api-app/src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`
- **Mudança**:
  ```typescript
  @Get('internal-members')      // era 'mjv-members'
  @HttpCode(200)
  async listInternalMembers(@Query() query: unknown) {
    const parsed = ListInternalMembersSchema.safeParse(query);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    return this.listAll.execute(parsed.data);
  }
  ```
- **Guard**: `RolesGuard` + `@Roles('mjv-admin')` no nível do controller — sem mudança.

### 9. Frontend — hook `useInternalMembers` (evolução de `useMjvMembers`)

- **Purpose**: Consumir o endpoint paginado e expor estado de página/total.
- **Location**: `apps/web/src/features/admin/hooks/use-mjv-members.ts` (renomear arquivo/hook p/ `use-internal-members.ts` / `useInternalMembers`).
- **Mudança**:
  - Path → `/app/admin/members/internals`.
  - Aceitar `{ page, limit, search, role }` e montar querystring.
  - Tipar resposta como `{ data: MjvMemberDto[]; total; page; limit }`; DTO ganha `lastAccessAt`.
  - Map → `last_access_at: dto.lastAccessAt ?? null`.
  - Expor `total`, `page`, `setPage`, `search`, `setSearch`, `role`, `setRole`, `loading`, `error`.
  - **Atualização (feature `padronizar-hooks-fetching`, D5):** esse estado passa a ser exposto via
    `loadData()` — o hook retorna `{ loadData() }` e o consumidor chama `useInternalMembers().loadData()`,
    alinhando-se à interface uniforme dos hooks admin. `error` + `toast.error` cobrem a falha (antes silenciosa).
- **Reuses**: `apiFetch`, `useAuth`, tipo `Member`.

### 10. Frontend — UI (paginação + busca/filtro server-side)

- **Purpose**: Trocar busca/filtro client-side por server-side e adicionar controles de página.
- **Location**: `apps/web/src/features/settings/components/MembersList.tsx` + `SettingsView.tsx`.
- **Mudança**: input de busca (com debounce) e seletor de role chamam o hook; controles "anterior/próxima" baseados em `total`/`limit`. Remover uso do mock de internos (`permissions-mock-data.ts`) nessa tela.

---

## Data Models

### User (delta)

```prisma
model User {
  // ...campos existentes...
  lastAccessAt DateTime? @map("last_access_at")
}
```

### Contrato de resposta (`GET /admin/members/internals`)

```typescript
interface InternalMemberItem {
  id: string;
  email: string;
  name: string;
  appRole: 'mjv-admin' | 'mjv-member';
  createdAt: string;          // ISO
  lastAccessAt: string | null; // ISO ou null
}
interface ListInternalMembersResponse {
  data: InternalMemberItem[];
  total: number;
  page: number;
  limit: number;
}
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| `role` inválido / `page`/`limit` fora do range | `ValidationError` no controller → **422** (exception filter mapeia ValidationError→422) | Erro de validação padronizado |
| Sem papel `mjv-admin` | `RolesGuard` → 403 | Acesso negado |
| Nenhum interno encontrado | `{ data: [], total: 0, page, limit }` | Lista vazia (não erro) |
| Falha ao gravar `last_access_at` | Não deve quebrar o login | A definir no execute: gravação tolerante a falha (login prossegue) |

---

## Tech Decisions (não óbvias)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Renomear vs criar rota nova | Renomear `mjv-members` → `internal-members` | Evita endpoints concorrentes; único consumidor é o hook do front |
| Escopo do rename | Só o **contrato público** (rota HTTP + path no front + DTO). Classes de domínio/use-case/repo seguem com nome "Mjv" | Modelam papéis `mjv-*` corretamente; renomear arquivos internos = risco sem ganho |
| Onde gravar `last_access_at` | `UserRepository.upsert` (api-app), não api-auth | api-auth não tem acesso ao DB; provision roda a cada login |
| `role` inválido | 422 (Zod enum via ValidationError) | Consistente com o padrão de validação dos outros endpoints admin |
| Busca/filtro | Server-side (substituindo o client-side atual) | Necessário com paginação real; `total` precisa refletir o filtro |
| RLS na listagem | Continuar sem `withTenant` | Internos cruzam tenants; comportamento atual já é esse |

---

## Requirement Traceability (delta desta fase)

| Requirement ID | Story / Goal | Component(s) | Status |
| -------------- | ------------ | ------------ | ------ |
| INTMJV-01..06 | Paginação/busca/filtro/guard | Comp. 4,5,6,7,8 | In Design |
| INTMJV-07/08 | Front consome envelope + remove mock | Comp. 9,10 | In Design |
| INTMJV-09 | `last_access_at` no contrato | Comp. 3,5 | In Design |
| INTMJV-10 (novo) | Renomear endpoint → `internal-members` | Comp. 8,9 + gateway | In Design |
| INTMJV-11 (novo) | Coluna `last_access_at` + migração | Comp. 1 | In Design |
| INTMJV-12 (novo) | Gravar `last_access_at` a cada login | Comp. 2 | In Design |

---

## Pontos a confirmar no Execute

1. `POST /internal/users/provision` é chamado em **todo** login (Google + qualquer outro fluxo), não só no primeiro. Se algum fluxo de login não passar por provision, o `last_access_at` não atualiza nele.
2. api-gateway não tem allowlist explícita citando `mjv-members` (proxy genérico assumido).
3. Nenhum outro consumidor (testes, outros hooks) referencia `/admin/mjv-members`.
