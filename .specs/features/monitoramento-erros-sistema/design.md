# Endpoint paginado de Erros de sistema — Design

**Spec**: `.specs/features/monitoramento-erros-sistema/spec.md`
**Context**: `.specs/features/monitoramento-erros-sistema/context.md`
**Status**: Approved

---

## Architecture Overview

Endpoint novo no `api-app`, **clone estrutural** da feature irmã `audit-events` **já implementada** (mesmo screen `tab=usage`, outro feed). Segue a arquitetura em camadas (presentation → application → domain ← infrastructure). O dado de erro/job **não existe no Prisma** (não há model), então a fonte é uma **implementação mock isolada atrás de uma porta (interface + token DI)** — o padrão `AUDIT_EVENT_REPOSITORY` / `CUSTOMER_ACCOUNT_REPOSITORY` já usado no projeto. Quando o model Prisma existir, basta criar `PrismaSystemErrorRepository` e trocar o `useClass` no módulo; controller, use case e contrato não mudam.

A paginação (10/página) é feita **em memória** pela implementação mock (`slice`), mas a assinatura da porta (`findErrors({ page, limit })`) devolve `{ data, total }` — a mesma forma que uma query Prisma `skip`/`take` + `count` produziria, sem refator futuro. Envelope final `{ data, total, page, limit }` (idêntico ao audit-events shippado).

```mermaid
graph TD
    FE["Frontend tab=usage<br/>JobsFeed (preview 3) / FullListDrawer (lista)<br/>(P2: useFailingJobs → fetch)"]
    GW["api-gateway<br/>(valida JWT, injeta x-app-roles)"]
    C["SystemErrorsController<br/>GET /admin/system-errors<br/>@UseGuards(RolesGuard) @Roles('mjv-admin')"]
    Q["ListSystemErrorsSchema (Zod)<br/>page/limit + defaults + bounds"]
    UC["ListSystemErrorsUseCase<br/>execute({page,limit}) → {data,total,page,limit}"]
    PORT["SYSTEM_ERROR_REPOSITORY (porta)<br/>findErrors → {data,total}"]
    MOCK["MockSystemErrorRepository<br/>// @mock — array em memória + slice"]
    PRISMA["(futuro) PrismaSystemErrorRepository<br/>skip/take + count"]

    FE --> GW --> C
    C --> Q
    C --> UC
    UC --> PORT
    PORT -.useClass.-> MOCK
    PORT -.swap futuro.-> PRISMA
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|---|---|---|
| **Feature irmã shippada (template 1:1)** | `audit-events` (domain/application/infrastructure/presentation) | Clonar a estrutura trocando `AuditEvent`→`SystemError`, `audit-events`→`system-errors`, campos |
| `RolesGuard` + `@Roles(...)` | `src/common/guards/roles.guard.ts` | `@UseGuards(RolesGuard)` na classe + `@Roles('mjv-admin')` no handler (403 automático) |
| Porta + token DI | `src/domain/audit-event/audit-event.repository.ts` (`AUDIT_EVENT_REPOSITORY`, `PaginatedResult<T>`, `*Query`) | Replicar para `SYSTEM_ERROR_REPOSITORY` |
| Mock repo em memória + slice | `src/infrastructure/persistence/audit-event/mock-audit-event.repository.ts` | Espelhar: array `// @mock`, `sort(localeCompare desc)`, `findErrors` slice |
| Use case `@Injectable` com `execute()` | `src/application/audit-event/list-audit-events.usecase.ts` | Mesmo formato; retorna `{ data, total, page, limit }` |
| DTO Zod `page`/`limit` + `safeParse`→`ValidationError` | `src/presentation/admin/audit-events/dto/list-audit-events.dto.ts` + `audit-events.controller.ts` | Copiar o schema; idem controller |
| `DomainExceptionFilter` (`@Catch(DomainError)`) | `src/presentation/filters/domain-exception.filter.ts` | Já global — mapeia `ValidationError` → HTTP 422 `VALIDATION_ERROR` |
| Módulo de feature standalone (sem `PersistenceModule`) | `src/presentation/admin/audit-events/audit-events.module.ts` | Espelhar: `controllers` + `providers` (use case + binding porta→mock) |
| `app.module.ts` import | `src/app.module.ts` (onde `AuditEventsModule` está registrado) | Adicionar `SystemErrorsModule` ao mesmo array `imports` |
| Helper de teste de autorização | `__tests__` do controller de audit-events / `plans.controller.spec.ts` (`ctx(roles, handler)`) | Reaproveitar para `mjv-admin` ✓ / outras ✗ |
| Harness e2e (mocka jose/AWS-SDK) | `vitest.e2e.config.ts`, `test/e2e/` | Adicionar spec e2e da nova rota |

### Integration Points

| Sistema | Método de integração |
|---|---|
| `app.module.ts` | Adicionar `SystemErrorsModule` ao array `imports` |
| Frontend (`apps/web`) — P2 | `useFailingJobs` passa a buscar `GET /admin/system-errors`; o tipo `FailingJobGlobal` (front, snake_case) é o contrato espelhado, com mapeamento camelCase→snake_case na borda |
| Prisma (futuro) | Implementar `PrismaSystemErrorRepository` e trocar o `useClass` — contrato inalterado |

**Nota:** sem `.specs/codebase/CONCERNS.md`; nenhuma área frágil sinalizada para esta superfície.

---

## Components

### SystemError (tipo de domínio)
- **Purpose**: Representa um erro de sistema (job que falhou) exibido no feed da tela de monitoramento, espelhando o `FailingJobGlobal` do frontend.
- **Location**: `src/domain/system-error/system-error.ts`
- **Interfaces**:
  - `interface SystemError { id; tenantId; tenantName; jobType; errorMessage; failedAt }` (todos `string`; `failedAt` ISO 8601).
- **Dependencies**: nenhuma.
- **Reuses**: shape de `apps/web/src/mocks/dashboard-mock-data.ts:48-55` (`FailingJobGlobal`) — backend em **camelCase** (paridade com `AuditEvent`; mapeamento snake_case na borda do front, ver Tech Decisions).

### SystemErrorRepository (porta) + token
- **Purpose**: Contrato de leitura paginada, agnóstico de fonte (mock hoje, Prisma amanhã).
- **Location**: `src/domain/system-error/system-error.repository.ts`
- **Interfaces**:
  - `interface PaginatedResult<T> { data: T[]; total: number }`
  - `interface SystemErrorQuery { page: number; limit: number }`
  - `interface SystemErrorRepository { findErrors(query: SystemErrorQuery): Promise<PaginatedResult<SystemError>> }`
  - `export const SYSTEM_ERROR_REPOSITORY = Symbol('SystemErrorRepository')`
- **Reuses**: 1:1 com `audit-event.repository.ts`.

### MockSystemErrorRepository (implementação)
- **Purpose**: Serve os erros mockados em memória e pagina via `slice`. Único ponto a remover quando vier o Prisma.
- **Location**: `src/infrastructure/persistence/system-error/mock-system-error.repository.ts`
- **Interfaces**: implementa `SystemErrorRepository`. Array `MOCK_SYSTEM_ERRORS` (porte dos **14 itens** de `MOCK_FAILING_JOBS`, camelCase), ordenado por `failedAt` desc (`localeCompare`, ISO ordena lexicograficamente); `findErrors` calcula `total = arr.length` e `data = arr.slice((page-1)*limit, (page-1)*limit + limit)`.
- **Reuses**: dados de `MOCK_FAILING_JOBS`. Cabeçalho `// @mock — substituir por PrismaSystemErrorRepository quando o model de jobs/erros existir`.

### ListSystemErrorsUseCase
- **Purpose**: Orquestra a busca paginada e monta o envelope.
- **Location**: `src/application/system-error/list-system-errors.usecase.ts`
- **Interfaces**:
  - `ListSystemErrorsInput = SystemErrorQuery`
  - `interface ListSystemErrorsOutput { data: SystemError[]; total: number; page: number; limit: number }`
  - `execute(input): Promise<ListSystemErrorsOutput>` — `@Inject(SYSTEM_ERROR_REPOSITORY)`, chama `findErrors`, devolve `{ data, total, page: input.page, limit: input.limit }`.
- **Reuses**: 1:1 com `list-audit-events.usecase.ts`.

### SystemErrorsController
- **Purpose**: Expõe `GET /admin/system-errors`, valida query e delega ao use case.
- **Location**: `src/presentation/admin/system-errors/system-errors.controller.ts`
- **Interfaces**:
  - `@Controller('admin/system-errors') @UseGuards(RolesGuard)`
  - `@Get() @Roles('mjv-admin') @HttpCode(200) async list(@Query() query: Record<string,string>)` → `ListSystemErrorsSchema.safeParse(query)`; falha → `throw new ValidationError(...)`; sucesso → `useCase.execute(parsed.data)`.
- **Reuses**: 1:1 com `audit-events.controller.ts`.

### ListSystemErrorsSchema (DTO)
- **Purpose**: Validar/normalizar `page` e `limit` da query string.
- **Location**: `src/presentation/admin/system-errors/dto/list-system-errors.dto.ts`
- **Interfaces**:
  ```ts
  export const ListSystemErrorsSchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10), // default 10 (pedido: 10 em 10)
  });
  export type ListSystemErrorsDto = z.infer<typeof ListSystemErrorsSchema>;
  ```
- **Reuses**: cópia de `list-audit-events.dto.ts`.

### SystemErrorsModule
- **Purpose**: Wiring da feature.
- **Location**: `src/presentation/admin/system-errors/system-errors.module.ts`
- **Interfaces**: `controllers: [SystemErrorsController]`, `providers: [ListSystemErrorsUseCase, { provide: SYSTEM_ERROR_REPOSITORY, useClass: MockSystemErrorRepository }]`. **Sem** `PersistenceModule` (não há Prisma).
- **Integração**: importado em `app.module.ts` (mesmo array de `AuditEventsModule`).

---

## Data Models

### SystemError (domínio / resposta — camelCase)

```typescript
interface SystemError {
  id: string;
  tenantId: string;
  tenantName: string;
  jobType: string;
  errorMessage: string;
  failedAt: string; // ISO 8601
}
```

### Resposta do endpoint (envelope, 1:1 com audit-events)

```jsonc
{
  "data": [
    { "id": "export-personas-2347", "tenantId": "tenant-itau", "tenantName": "Itaú",
      "jobType": "Export", "errorMessage": "Timeout connecting to LLM provider after 30s",
      "failedAt": "2026-04-29T11:50:00.000Z" }
  ],
  "total": 14,
  "page": 1,
  "limit": 10
}
```

`totalPages` derivado no front (`Math.ceil(total/limit)`). `tenantId` referencia (logicamente) o `Tenant`, sem FK enquanto mock.

### Porte do mock (camelCase) — 14 itens

Map 1:1 de `MOCK_FAILING_JOBS` (`dashboard-mock-data.ts:129-144`): `tenant_id→tenantId`, `tenant_name→tenantName`, `job_type→jobType`, `error_message→errorMessage`, `failed_at→failedAt`.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto p/ usuário |
|---|---|---|
| `page`/`limit` inválidos (≤0, não numérico) | Zod `safeParse` falha → `throw new ValidationError(msg)` → `DomainExceptionFilter` | HTTP 422 `{ code: 'VALIDATION_ERROR', message }` |
| `limit` > 100 | Zod `.max(100)` rejeita | HTTP 422 `VALIDATION_ERROR` |
| `page`/`limit` ausentes | Zod `.default(1)`/`.default(10)` | 200 com defaults |
| `page` além do total (ex.: 99) | `slice` retorna `[]`; `total` calculado normalmente | 200 com `data: []` |
| Lista vazia (mock vazio / tabela futura vazia) | `total: 0`, `data: []` | 200 |
| Sem role `mjv-admin` | `RolesGuard` lança `ForbiddenException` | HTTP 403 |

---

## Tech Decisions (apenas as não-óbvias)

| Decisão | Escolha | Racional |
|---|---|---|
| Convenção de paginação | `page`/`limit` → `{ data, total, page, limit }` | **Espelha o código shippado do audit-events** (SPEC_DEVIATION dele), garantindo consistência real no mesmo screen. Ver context.md §1 |
| Isolamento do mock | Porta `SYSTEM_ERROR_REPOSITORY` + `MockSystemErrorRepository` | Padrão de repositório do projeto; troca por Prisma sem tocar controller/use case (MES-05/06) |
| Paginação | Em memória (`slice`) na impl. mock, contrato `{data,total}` | Idêntico ao `skip/take + count` do Prisma → zero refator na migração |
| Validação de query | Zod `z.coerce.number()` + defaults + `.max(100)` | Query string é `string`; coerção evita parse manual; teto previne payload gigante |
| Casing dos campos | `camelCase` no backend (`tenantId`, `failedAt`) | Convenção TS/Nest e paridade com `AuditEvent`. **Atenção (P2):** o front usa `snake_case` (`tenant_id`, `failed_at`) — o hook mapeia na borda |
| Sem `PersistenceModule` no módulo | Provider mock direto no `SystemErrorsModule` | Não há Prisma; módulo autocontido (igual `AuditEventsModule`) |
| Ordenação | `failedAt` desc via `localeCompare` (sem `Date`) | ISO 8601 ordena lexicograficamente = cronologicamente; determinístico |

### Nota P2 — integração frontend (fora do núcleo backend)
`useFailingJobs` (`apps/web/src/features/admin/hooks/use-dashboard.ts:55-61`) troca `MOCK_FAILING_JOBS` por um fetch ao endpoint. Como o backend responde `camelCase` e o front consome `FailingJobGlobal` em `snake_case`, o hook mapeia na borda (`tenantId→tenant_id`, `tenantName→tenant_name`, `jobType→job_type`, `errorMessage→error_message`, `failedAt→failed_at`) — mesmo padrão de `customerDtoToTenant` (D-ADM-03) e do P2 de audit-events. O `JobsFeed` usa `useFailingJobs(3)` (preview): manter o slice de 3 sobre a 1ª página (ou `page=1&limit=3`); o `FullListDrawer > JobsList` pagina 10/página. Decidir no Execute se o drawer ganha "carregar mais" ou navegação de página. Confirmar o gate do `apps/web` antes.

---

## Implementation Order (preview — ver tasks.md)

1. Domínio: `system-error.ts` (tipo) + `system-error.repository.ts` (porta + token)
2. Infra: `mock-system-error.repository.ts` (porte dos 14 itens, ordenado desc, `findErrors`)
3. Application: `list-system-errors.usecase.ts`
4. Presentation: `dto/list-system-errors.dto.ts` + `system-errors.controller.ts` + `system-errors.module.ts`
5. Wiring: registrar `SystemErrorsModule` em `app.module.ts`
6. Testes: unit (mock repo, use case, DTO, controller) + e2e (rota + 403)
7. (P2) Frontend: `useFailingJobs` → fetch + mapeamento de casing
