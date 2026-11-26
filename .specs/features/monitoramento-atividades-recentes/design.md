# Endpoint paginado de Atividades recentes — Design

**Spec**: `.specs/features/monitoramento-atividades-recentes/spec.md`
**Status**: Approved

---

## Architecture Overview

Endpoint novo no `api-app` seguindo a arquitetura em camadas já consolidada (presentation → application → domain ← infrastructure). O dado de auditoria **ainda não existe no Prisma**, então a fonte é uma **implementação mock isolada atrás de uma porta (interface + token DI)** — exatamente o padrão `CUSTOMER_ACCOUNT_REPOSITORY` já usado no projeto. Quando o model Prisma existir, basta criar `PrismaAuditEventRepository` e trocar o `useClass` no módulo; nem controller, nem use case, nem contrato mudam.

A paginação (10/página) é feita **em memória** pela implementação mock (`slice`), mas a assinatura da porta (`findPaginated({ page, pageSize })`) já devolve `{ items, total }` — a mesma forma que uma query Prisma com `skip`/`take` + `count` produziria, sem refator futuro.

```mermaid
graph TD
    FE["Frontend tab=usage<br/>AuditFeed / FullListDrawer<br/>(P2: useGlobalAuditEvents → fetch)"]
    GW["api-gateway<br/>(valida JWT, injeta x-app-roles)"]
    C["AuditEventsController<br/>GET /admin/audit-events<br/>@UseGuards(RolesGuard) @Roles('mjv-admin')"]
    Q["ListAuditEventsQuerySchema (Zod)<br/>page/pageSize + defaults + bounds"]
    UC["ListAuditEventsUseCase<br/>execute({page,pageSize})"]
    PORT["AUDIT_EVENT_REPOSITORY (porta)<br/>findPaginated → {items,total}"]
    MOCK["MockAuditEventRepository<br/>// @mock — array em memória + slice"]
    PRISMA["(futuro) PrismaAuditEventRepository<br/>skip/take + count"]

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
| `RolesGuard` + `@Roles(...)` | `src/common/guards/roles.guard.ts` | `@UseGuards(RolesGuard)` na classe + `@Roles('mjv-admin')` no handler (403 automático) |
| Padrão de porta + token DI | `src/domain/customer/customer-account.repository.ts` (`CUSTOMER_ACCOUNT_REPOSITORY`) | Replicar para `AUDIT_EVENT_REPOSITORY` (`Symbol`/string token + `@Inject`) |
| Use case `@Injectable` com `execute()` | `src/application/customer/list-customers.usecase.ts` | Mesmo formato: injeta a porta, chama, mapeia para DTO |
| DTO Zod + `safeParse` → `ValidationError` | `src/presentation/admin/customers/dto/*.dto.ts` + controller | Validar `req.query` com Zod; em falha, `throw new ValidationError(...)` |
| `@Query()` em controller | `src/presentation/email-templates/email-templates.controller.ts` | Ler query params (alternativa: `@Req() req` + `req.query`) |
| `DomainExceptionFilter` (`@Catch(DomainError)`) | `src/presentation/filters/domain-exception.filter.ts` | Já global — mapeia `ValidationError` → HTTP 422 `VALIDATION_ERROR` sem código novo |
| Módulo de feature | `src/presentation/admin/customers/customers.module.ts` | Espelhar: `controllers` + `providers` (controller, use case, binding da porta→mock) |
| Test de autorização (guard isolado) | `src/presentation/admin/plans/__tests__/plans.controller.spec.ts` | Reaproveitar o helper `ctx(roles, handler)` para testar `mjv-admin` ✓ / outras ✗ |

### Integration Points

| Sistema | Método de integração |
|---|---|
| `app.module.ts` | Adicionar `AuditEventsModule` ao array `imports` |
| Frontend (`apps/web`) — P2 | `useGlobalAuditEvents` passa a buscar `GET /admin/audit-events`; o tipo `GlobalAuditEvent` (front) já é o contrato espelhado pela resposta |
| Prisma (futuro) | Implementar `PrismaAuditEventRepository` e trocar o `useClass` no módulo — contrato inalterado |

**Nota:** sem `.specs/codebase/CONCERNS.md` no projeto; nenhuma área frágil sinalizada para esta superfície.

---

## Components

### AuditEvent (tipo de domínio)
- **Purpose**: Representa um evento de auditoria global, espelhando o `GlobalAuditEvent` consumido pelo frontend.
- **Location**: `src/domain/audit-event/audit-event.ts`
- **Interfaces**:
  - `type AuditAction = 'tenant_created' | 'tenant_suspended' | 'tenant_reactivated' | 'plan_changed' | 'impersonate_enter' | 'impersonate_exit' | 'quota_changed' | 'login_failed'`
  - `interface AuditEvent { id; actor; action: AuditAction; tenantId?; tenantName?; metadata?; createdAt }`
- **Dependencies**: nenhuma.
- **Reuses**: shape de `apps/web/src/mocks/global-audit-mock-data.ts` (paridade de campos; backend em camelCase, ver Tech Decisions).

### AuditEventRepository (porta) + token
- **Purpose**: Contrato de leitura paginada, agnóstico de fonte (mock hoje, Prisma amanhã).
- **Location**: `src/domain/audit-event/audit-event.repository.ts`
- **Interfaces**:
  - `findPaginated(params: { page: number; pageSize: number }): Promise<{ items: AuditEvent[]; total: number }>`
  - `export const AUDIT_EVENT_REPOSITORY = Symbol('AUDIT_EVENT_REPOSITORY')`
- **Dependencies**: `AuditEvent`.
- **Reuses**: padrão de `CUSTOMER_ACCOUNT_REPOSITORY`.

### MockAuditEventRepository (implementação)
- **Purpose**: Serve os eventos mockados em memória e pagina via `slice`. Único ponto a remover quando vier o Prisma.
- **Location**: `src/infrastructure/persistence/audit-event/mock-audit-event.repository.ts`
- **Interfaces**: implementa `AuditEventRepository`. Array `MOCK_AUDIT_EVENTS` (porte dos 15 itens de `MOCK_GLOBAL_AUDIT`), ordenado por `createdAt` desc; `findPaginated` calcula `total = arr.length` e `items = arr.slice((page-1)*pageSize, page*pageSize)`.
- **Dependencies**: `AuditEvent`.
- **Reuses**: dados de `MOCK_GLOBAL_AUDIT`. Marcado `// @mock — substituir por PrismaAuditEventRepository quando o model existir`.

### ListAuditEventsUseCase
- **Purpose**: Orquestra a busca paginada e monta o resultado com metadados.
- **Location**: `src/application/audit-event/list-audit-events.usecase.ts`
- **Interfaces**:
  - `execute(params: { page: number; pageSize: number }): Promise<PaginatedResult<AuditEvent>>` onde `PaginatedResult<T> = { items: T[]; page; pageSize; total; totalPages }` e `totalPages = Math.ceil(total / pageSize)`.
- **Dependencies**: `@Inject(AUDIT_EVENT_REPOSITORY)`.
- **Reuses**: formato de `ListCustomersUseCase`.

### AuditEventsController
- **Purpose**: Expõe `GET /admin/audit-events`, valida query e delega ao use case.
- **Location**: `src/presentation/admin/audit-events/audit-events.controller.ts`
- **Interfaces**:
  - `@Get() @Roles('mjv-admin') @HttpCode(200) list(@Query() query)` → valida com `ListAuditEventsQuerySchema.safeParse`; em falha `throw new ValidationError(...)`; chama `useCase.execute(parsed.data)`.
- **Dependencies**: `ListAuditEventsUseCase`, `RolesGuard`, `ListAuditEventsQuerySchema`, `ValidationError`.
- **Reuses**: estrutura de `CustomersController`.

### ListAuditEventsQuerySchema (DTO)
- **Purpose**: Validar/normalizar `page` e `pageSize` da query string.
- **Location**: `src/presentation/admin/audit-events/dto/list-audit-events.query.dto.ts`
- **Interfaces**:
  ```ts
  export const ListAuditEventsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
  });
  ```
- **Reuses**: padrão Zod dos DTOs de `customers`. `z.coerce` porque query string chega como `string`.

### AuditEventsModule
- **Purpose**: Wiring da feature.
- **Location**: `src/presentation/admin/audit-events/audit-events.module.ts`
- **Interfaces**: `controllers: [AuditEventsController]`, `providers: [ListAuditEventsUseCase, { provide: AUDIT_EVENT_REPOSITORY, useClass: MockAuditEventRepository }]`. **Sem** `PersistenceModule` (não há Prisma aqui).
- **Integração**: importado em `app.module.ts`.

---

## Data Models

### AuditEvent (domínio / resposta)

```typescript
type AuditAction =
  | 'tenant_created' | 'tenant_suspended' | 'tenant_reactivated'
  | 'plan_changed' | 'impersonate_enter' | 'impersonate_exit'
  | 'quota_changed' | 'login_failed';

interface AuditEvent {
  id: string;
  actor: string;
  action: AuditAction;
  tenantId?: string;
  tenantName?: string;
  metadata?: Record<string, unknown>;
  createdAt: string; // ISO 8601
}
```

### Resposta do endpoint (`PaginatedResult<AuditEvent>`)

```jsonc
{
  "items": [
    { "id": "gau-1", "actor": "Bruno Lima", "action": "impersonate_enter",
      "tenantId": "tenant-itau", "tenantName": "Itaú", "createdAt": "2026-04-29T12:30:00.000Z" }
  ],
  "page": 1,
  "pageSize": 10,
  "total": 15,
  "totalPages": 2
}
```

**Relationships**: `tenantId` referencia (logicamente) o `Tenant`, mas sem FK enquanto for mock.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto p/ usuário |
|---|---|---|
| `page`/`pageSize` inválidos (≤0, não numérico) | Zod `safeParse` falha → `throw new ValidationError(msg)` → `DomainExceptionFilter` | HTTP 422 `{ code: 'VALIDATION_ERROR', message }` |
| `pageSize` > 100 | Zod `.max(100)` rejeita | HTTP 422 `VALIDATION_ERROR` |
| `page`/`pageSize` ausentes | Zod `.default(1)`/`.default(10)` | 200 com defaults |
| `page` além do total (ex.: 99) | `slice` retorna `[]`; metadados calculados normalmente | 200 com `items: []` |
| Lista vazia (mock vazio / tabela futura vazia) | `total: 0`, `totalPages: 0`, `items: []` | 200 |
| Sem role `mjv-admin` | `RolesGuard` lança `ForbiddenException` | HTTP 403 |

---

## Tech Decisions (apenas as não-óbvias)

| Decisão | Escolha | Racional |
|---|---|---|
| Isolamento do mock | Porta `AUDIT_EVENT_REPOSITORY` + `MockAuditEventRepository` | Espelha o padrão de repositório do projeto; troca por Prisma sem tocar controller/use case (MAR-05) |
| Paginação | Em memória (`slice`) na impl. mock, contrato `{items,total}` | Contrato idêntico ao `skip/take + count` do Prisma → zero refator na migração |
| Validação de query | Zod `z.coerce.number()` + defaults + `.max(100)` | Query string é `string`; coerção evita parse manual; teto previne payload gigante (edge case da spec) |
| Casing dos campos | `camelCase` no backend (`tenantId`, `createdAt`) | Convenção TS/Nest do projeto. **Atenção (P2):** o front usa `snake_case` (`tenant_id`, `created_at`) — o hook fará o mapeamento na borda (ver nota P2 abaixo) |
| Sem `PersistenceModule` no módulo | Provider mock direto no `AuditEventsModule` | Não há Prisma envolvido; mantém o módulo autocontido |
| Label de `action` | Mantido no frontend (`actionLabel`) | Backend devolve enum cru; UI já tem o mapeamento PT-BR |

### Nota P2 — integração frontend (fora do núcleo backend)
`useGlobalAuditEvents` (`apps/web/src/features/admin/hooks/use-uso-global.ts`) troca `MOCK_GLOBAL_AUDIT` por um fetch ao endpoint. Como o backend responde `camelCase` e o front consome `GlobalAuditEvent` em `snake_case`, o hook mapeia na borda (`tenantId→tenant_id`, `createdAt→created_at`) — mesmo padrão de `customerDtoToTenant` (D-ADM-03). A paginação 10/página alimenta o `FullListDrawer`. Decidir no Execute se a UI ganha "carregar mais" ou mantém a primeira página (preview) + drawer paginado.

---

## Implementation Order (preview — Tasks pode ser pulado, escopo Medium)

1. Domínio: `audit-event.ts` (tipo) + `audit-event.repository.ts` (porta + token)
2. Infra: `mock-audit-event.repository.ts` (porte dos 15 itens, ordenado desc, `findPaginated`)
3. Application: `list-audit-events.usecase.ts` (+ tipo `PaginatedResult`)
4. Presentation: `dto/list-audit-events.query.dto.ts` + `audit-events.controller.ts` + `audit-events.module.ts`
5. Wiring: registrar `AuditEventsModule` em `app.module.ts`
6. Testes: unit do use case (paginação/bounds/vazio) + autorização do controller (helper `ctx`)
7. (P2) Frontend: `useGlobalAuditEvents` → fetch + mapeamento de casing

> São ~6 passos backend de baixa interdependência (sequência linear). Abaixo do gatilho de "criar tasks.md formal". Execute pode listar inline e implementar.
