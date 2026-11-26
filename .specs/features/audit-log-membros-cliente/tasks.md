# Audit Log Membros Cliente — Tasks

**Design**: `.specs/features/audit-log-membros-cliente/design.md`  
**Status**: Done

---

## Execution Plan

### Phase 1 — Foundation (Paralelo)

T1, T5 e T7 são independentes entre si. Rodam em paralelo.

```
T1[P] ─┐
T5[P] ──┼── (fase 2)
T7[P] ─┘
```

### Phase 2 — Core (Paralelo após Foundation)

T2 e T3 dependem de T1. T8 depende de T7. Todos paralelo-safe (unit).

```
T1 ──→ T2[P] ─┐
T1 ──→ T3[P] ─┤
T5 ─────────── ┤ (aguarda fase 3)
T7 ──→ T8[P] ─┘
```

### Phase 3 — Use Case (Sequencial)

T4 depende de T2 e T3 (interface implementada + mock disponível).

```
T2, T3 ──→ T4
```

### Phase 4 — Controller (Sequencial)

T6 depende de T4 (use case) e T5 (DTO). Integration test não é parallel-safe — fase sequencial.

```
T4, T5 ──→ T6
```

---

## Task Breakdown

---

### T1: Estender `InternalAuditRepository` com `findByActors` [P]

**What**: Adicionar método `findByActors(actors, page, limit)` à interface `InternalAuditRepository`  
**Where**: `apps/api-app/src/domain/internal-audit/internal-audit.repository.ts`  
**Depends on**: None  
**Reuses**: `PaginatedInternalAudit` já exportado no mesmo arquivo  
**Requirement**: ALMC-03 (base para T2/T3)

**Done when**:

- [ ] Assinatura `findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit>` adicionada à interface `InternalAuditRepository`
- [ ] TypeScript compila sem erros: `cd apps/api-app && pnpm typecheck`

**Tests**: none (interface pura, sem comportamento)  
**Gate**: build — `cd apps/api-app && pnpm typecheck`

**Commit**: `feat(api-app): adiciona findByActors à InternalAuditRepository`

---

### T2: Implementar `findByActors` no `PrismaInternalAuditRepository` [P]

**What**: Implementar query Prisma que filtra `InternalAudit` por lista de nomes de atores  
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts`  
**Depends on**: T1  
**Reuses**: Padrão `[findMany + count]` de `findPaginated`; `toProps()` privado existente  
**Requirement**: ALMC-08

**Done when**:

- [ ] Implementa `findByActors` com `where: { actor: { in: actors }, actorRole: { startsWith: 'mjv-' } }`, `orderBy: { createdAt: 'desc' }`, `skip/take` paginado
- [ ] Quando `actors` é lista vazia, retorna `{ items: [], total: 0, page, limit }`
- [ ] Unit test em `src/infrastructure/__tests__/prisma-internal-audit.findByActors.spec.ts` com Prisma mockado via `vi.fn()`
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest` (contagem ≥ anterior + 1 novo spec)

**Tests**: unit  
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): implementa InternalAuditRepository.findByActors no Prisma`

---

### T3: Implementar `findByActors` no `MockInternalAuditRepository` [P]

**What**: Implementar `findByActors` em memória no repositório mock (usado em e2e/integration)  
**Where**: `apps/api-app/src/infrastructure/persistence/internal-audit/mock-internal-audit.repository.ts`  
**Depends on**: T1  
**Reuses**: `this.store` e padrão `.filter()` + `.slice()` de `findPaginated`  
**Requirement**: ALMC-08 (mock)

**Done when**:

- [ ] Implementa `findByActors` com `this.store.filter(e => actors.includes(e.actor))`, ordenado por `createdAt desc`, paginado
- [ ] Quando `actors` é lista vazia, retorna `{ items: [], total: 0, page, limit }`
- [ ] `MockInternalAuditRepository` satisfaz a interface `InternalAuditRepository` sem erros de compilação
- [ ] Gate passa: `cd apps/api-app && pnpm typecheck`

**Tests**: none (mock sem lógica de negócio — comportamento validado nos e2e de T6)  
**Gate**: build — `cd apps/api-app && pnpm typecheck`

**Commit**: `feat(api-app): implementa findByActors no MockInternalAuditRepository`

---

### T4: Criar `GetCustomerAuditUseCase`

**What**: Use case que busca assignments do cliente e retorna InternalAudit filtrado por atores  
**Where**: `apps/api-app/src/application/customer/get-customer-audit.usecase.ts` *(novo)*  
**Depends on**: T2, T3  
**Reuses**: Padrão de `GetInternalAuditUseCase` (injeção + mapeamento para `InternalAuditEvent[]`)  
**Requirement**: ALMC-07, ALMC-09

**Done when**:

- [ ] Injeta `MJV_ASSIGNMENT_REPOSITORY` e `INTERNAL_AUDIT_REPOSITORY` via `@Inject`
- [ ] Executa: `findAllByCustomer(customerId)` → extrai `actorNames` → chama `findByActors(actorNames, page, limit)`
- [ ] Quando `actorNames` está vazio, retorna `{ items: [], total: 0, page, limit }` sem chamar `findByActors`
- [ ] Retorna `GetCustomerAuditOutput` com `items: InternalAuditEvent[]` (mesmo shape de `GetInternalAuditUseCase`)
- [ ] Unit test em `src/application/__tests__/get-customer-audit.spec.ts` com stubs in-memory para ambos os repos:
  - Cenário: cliente com 2 MJV members → retorna eventos filtrados pelos nomes
  - Cenário: cliente sem MJV members → retorna lista vazia
  - Cenário: paginação (page 2) → skip correto
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest` (contagem ≥ anterior + 3 novos testes)

**Tests**: unit  
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): cria GetCustomerAuditUseCase`

---

### T5: Criar DTO `ListCustomerAuditSchema` [P]

**What**: Schema Zod para validar `page` e `limit` do endpoint de auditoria por cliente  
**Where**: `apps/api-app/src/presentation/admin/customers/dto/list-customer-audit.dto.ts` *(novo)*  
**Depends on**: None  
**Reuses**: Padrão idêntico ao `ListAuditEventsSchema` em `list-audit-events.dto.ts`  
**Requirement**: ALMC-01

**Done when**:

- [ ] `ListCustomerAuditSchema` exportado com campos `page` (coerce int, min 1, default 1) e `limit` (coerce int, min 1, max 100, default 10)
- [ ] Unit test em `src/presentation/__tests__/list-customer-audit.dto.spec.ts` cobrindo:
  - Valores default quando omitidos
  - Rejeita `limit > 100` com mensagem de erro
  - Rejeita `page < 1`
- [ ] Gate passa: `cd apps/api-app && pnpm test:vitest` (contagem ≥ anterior + 3 novos testes)

**Tests**: unit  
**Gate**: quick — `cd apps/api-app && pnpm test:vitest`

**Commit**: `feat(api-app): cria DTO ListCustomerAuditSchema`

---

### T6: Adicionar handler ao `CustomersController` e registrar no `CustomersModule`

**What**: Endpoint `GET :customerId/audit-events` + injeção do use case no módulo + integration test  
**Where**:
- `apps/api-app/src/presentation/admin/customers/customers.controller.ts`
- `apps/api-app/src/presentation/admin/customers/customers.module.ts`  
**Depends on**: T4, T5  
**Reuses**: Padrão `@Get`, `@Param`, `@Roles`, `safeParse` de handlers existentes no mesmo controller  
**Requirement**: ALMC-01, ALMC-02, ALMC-06

**Done when**:

- [ ] Handler `@Get(':customerId/audit-events')` adicionado com `@Roles('mjv-admin', 'mjv-member')`
- [ ] Valida `query` com `ListCustomerAuditSchema.safeParse` — retorna 400 em falha
- [ ] Chama `GetCustomerAuditUseCase.execute({ customerId, page, limit })`
- [ ] `GetCustomerAuditUseCase` registrado em `providers` de `CustomersModule`
- [ ] Integration test em `test/integration/customers/customers-audit.spec.ts`:
  - `GET /app/admin/customers/:id/audit-events` retorna 200 com `{ items, total, page, limit }`
  - `GET /app/admin/customers/:id/audit-events?limit=200` retorna 400
  - `GET /app/admin/customers/:id/audit-events` sem token retorna 401
- [ ] Gate passa: `cd apps/api-app && pnpm test:integration` (contagem ≥ anterior + 3 novos testes)

**Tests**: integration  
**Gate**: full — `cd apps/api-app && pnpm test:integration`

**Commit**: `feat(api-app): endpoint GET customers/:id/audit-events`

---

### T7: Criar hook `useCustomerAuditEventsPaginated` [P]

**What**: Hook React paginado para buscar audit events de um cliente específico  
**Where**: `apps/web/src/features/admin/hooks/use-customer-audit.ts` *(novo)*  
**Depends on**: None (independente do backend — URL definida na spec)  
**Reuses**: Clone direto de `useInternalAuditPaginated` (mesmo padrão: `open`, `fetchPage`, `loadMore`, `reqIdRef`)  
**Requirement**: ALMC-04

**Done when**:

- [ ] `useCustomerAuditEventsPaginated(customerId: string, open: boolean, pageSize?: number)` exportado
- [ ] URL: `/app/admin/customers/${customerId}/audit-events?page=${page}&limit=${pageSize}`
- [ ] Retorna `{ items: AuditEvent[], total, loading, error, hasMore, loadMore }` (mesmo shape de `PaginatedInternalAudit`)
- [ ] Não dispara fetch quando `open = false` (lazy load)
- [ ] `reqIdRef` descarta respostas obsoletas ao reabrir
- [ ] Unit test em `src/features/admin/hooks/use-customer-audit.test.ts`:
  - Não chama `apiFetch` quando `open = false`
  - Chama `apiFetch` com URL correta quando `open` muda para `true`
  - `loadMore` incrementa página e acumula itens
- [ ] Gate passa: `cd apps/web && pnpm test` (contagem ≥ anterior + 3 novos testes)

**Tests**: unit  
**Gate**: quick — `cd apps/web && pnpm test`

**Commit**: `feat(web): cria useCustomerAuditEventsPaginated`

---

### T8: Atualizar `AuditSection` e `OperationsPanel` para usar dados reais

**What**: Substituir mock `MOCK_AUDIT_EVENTS` pela chamada real ao hook; adicionar IntersectionObserver para infinite scroll  
**Where**: `apps/web/src/features/tenants/components/OperationsPanel.tsx`  
**Depends on**: T7  
**Reuses**: `AuditSectionView` (sem mudança); padrão IntersectionObserver de `AuditSectionInternal`; `auditOpen` já calculado em `OperationsPanel`  
**Requirement**: ALMC-05, ALMC-06

**Done when**:

- [ ] `AuditSection` recebe props `{ tenantId: string; open: boolean }` (em vez de nenhum)
- [ ] Chama `useCustomerAuditEventsPaginated(tenantId, open)` internamente
- [ ] Sentinel `<div ref={sentinelRef}>` + `IntersectionObserver` implementado (mesmo padrão de `AuditSectionInternal`)
- [ ] `OperationsPanel` passa `tenantId={tenantId}` e `open={auditOpen}` para `AuditSection`
- [ ] Import de `MOCK_AUDIT_EVENTS` removido de `OperationsPanel.tsx` (se não usado por outro component)
- [ ] `AuditSectionInternal` (caminho `internalAudit={true}`) não é afetado — sem regressão
- [ ] Unit test em `src/features/tenants/components/OperationsPanel.test.tsx` (ou `.test.ts`):
  - Quando `tenantId` fornecido e accordion abre, mock do hook é chamado com o `tenantId` correto
  - Estado vazio ("Nenhum evento") exibido quando `items = []`
- [ ] Gate passa: `cd apps/web && pnpm test` (contagem ≥ anterior + 2 novos testes)

**Tests**: unit (jsdom)  
**Gate**: quick — `cd apps/web && pnpm test`

**Commit**: `feat(web): AuditSection do cliente usa dados reais via useCustomerAuditEventsPaginated`

---

## Parallel Execution Map

```
Phase 1 (Parallel):
  T1[P] ──→ fase 2
  T5[P] ──→ fase 4
  T7[P] ──→ fase 2

Phase 2 (Parallel — após T1 e T7):
  T1 ──→ T2[P] ──→ fase 3
  T1 ──→ T3[P] ──→ fase 3
  T7 ──→ T8[P] ──→ DONE (frontend completo)

Phase 3 (Sequential — após T2 e T3):
  T2, T3 ──→ T4

Phase 4 (Sequential — após T4 e T5):
  T4, T5 ──→ T6
```

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1: Estender interface | 1 interface, 1 método | ✅ Granular |
| T2: PrismaRepo.findByActors | 1 método + 1 test | ✅ Granular |
| T3: MockRepo.findByActors | 1 método | ✅ Granular |
| T4: GetCustomerAuditUseCase | 1 use case + 3 testes | ✅ Granular |
| T5: ListCustomerAuditSchema | 1 arquivo DTO + 3 testes | ✅ Granular |
| T6: Controller handler + Module | 1 handler + 1 module change + 3 testes | ✅ Coeso (controller não compila sem module) |
| T7: useCustomerAuditEventsPaginated | 1 hook + 3 testes | ✅ Granular |
| T8: AuditSection update | 1 component update + 2 testes | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagrama Mostra | Status |
|---|---|---|---|
| T1 | None | None | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T3 | T1 | T1 → T3 | ✅ |
| T4 | T2, T3 | T2, T3 → T4 | ✅ |
| T5 | None | None (vai para fase 4) | ✅ |
| T6 | T4, T5 | T4, T5 → T6 | ✅ |
| T7 | None | None | ✅ |
| T8 | T7 | T7 → T8 | ✅ |

Nenhuma divergência detectada. ✅

---

## Test Co-location Validation

| Task | Camada Criada/Modificada | Matriz Requer | Task Diz | Status |
|---|---|---|---|---|
| T1: interface | api-app domain | unit | none | ✅ (interface pura, sem comportamento testável) |
| T2: PrismaRepo | api-app infrastructure | unit | unit | ✅ |
| T3: MockRepo | api-app infrastructure | unit | none | ✅ (mock sem lógica — validado em T6 integration) |
| T4: UseCase | api-app application | unit | unit | ✅ |
| T5: DTO Zod | api-app presentation | unit | unit | ✅ |
| T6: Controller + Module | api-app presentation + integration | integration | integration | ✅ |
| T7: hook | web hooks/services | unit | unit | ✅ |
| T8: component | web components | unit (jsdom) | unit | ✅ |

Nenhuma violação detectada. ✅

---

## Requirement Traceability Update

| ID | Requisito | Task | Status |
|---|---|---|---|
| ALMC-01 | Endpoint `GET /customers/:id/audit-events` com role `mjv-admin` | T6 | Pending |
| ALMC-02 | Use case filtra `AuditEvent` por `tenantId = customerId` | T4, T6 | Pending |
| ALMC-03 | Repository `InternalAuditRepository.findByActors` | T1, T2 | Pending |
| ALMC-04 | Hook `useCustomerAuditEventsPaginated` | T7 | Pending |
| ALMC-05 | `AuditSection` usa hook real (substitui mock) | T8 | Pending |
| ALMC-06 | `OperationsPanel` repassa `tenantId` para `AuditSection` | T8 | Pending |
| ALMC-07 | Use case busca `MjvAssignment[]` por `customerId` | T4 | Pending |
| ALMC-08 | `InternalAuditRepository.findByActors` (Prisma + Mock) | T2, T3 | Pending |
| ALMC-09 | Use case retorna `InternalAuditEvent[]` ordenado | T4 | Pending |
| ALMC-10 | Deduplicação por `id` (N/A — fonte única) | — | N/A |

**Cobertura P1**: 9/9 mapeados ✅  
**ALMC-10**: Não se aplica (fonte única = InternalAudit; sem risco de duplicata).
