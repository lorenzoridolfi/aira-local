# Tasks — Entidade e Repositório Prisma — Auditoria Interna

## Status Geral

| Task | Título | Status |
|------|--------|--------|
| T1 | Modelo Prisma InternalAudit | ✅ Done |
| T2 | Migration SQL | ✅ Done |
| T3 | Entidade de domínio InternalAudit | ✅ Done |
| T4 | Atualizar interface InternalAuditRepository | ✅ Done |
| T5 | PrismaInternalAuditRepository | ✅ Done |
| T6 | Registrar no PersistenceModule | ✅ Done |
| T7 | Atualizar InternalsModule (remover mock) | ✅ Done |
| T8 | Atualizar GetInternalAuditUseCase | ✅ Done |

---

## T1 — Modelo Prisma InternalAudit

**Reqs:** IAE-01  
**Depende de:** —  
**Arquivos:** `apps/api-app/prisma/schema.prisma`

**What:** Adicionar model `InternalAudit` ao final do schema com os campos mapeados do frontend.

```prisma
model InternalAudit {
  id        String   @id @default(uuid()) @db.Uuid
  event     String
  actor     String
  detail    String?
  severity  String
  timestamp DateTime
  createdAt DateTime @default(now()) @map("created_at")

  @@index([createdAt])
  @@map("internal_audits")
}
```

**Done when:** `pnpm prisma validate` passa sem erros.  
**Gate:** build

---

## T2 — Migration SQL

**Reqs:** IAE-02  
**Depende de:** T1  
**Arquivos:** `apps/api-app/prisma/migrations/YYYYMMDDHHMMSS_add_internal_audit/migration.sql`

**What:** Gerar a migration com `prisma migrate dev --create-only --name add_internal_audit`.

**Done when:** Arquivo SQL criado com `CREATE TABLE "internal_audits"` e índice em `created_at`.  
**Gate:** build

---

## T3 — Entidade de domínio InternalAudit

**Reqs:** IAE-03  
**Depende de:** T1  
**Arquivos:** `apps/api-app/src/domain/internal-audit/internal-audit.entity.ts`

**What:** Criar classe `InternalAudit` com:
- `InternalAuditProps` interface
- `static create(input)` → gera UUID + createdAt
- `static reconstitute(props)` → recria do DB
- Getters imutáveis para todos os campos
- `toProps(): InternalAuditProps`

Severidade: usar union type `'info' | 'warning' | 'critical'`.

**Done when:** TypeScript compila sem erros.  
**Gate:** build

---

## T4 — Atualizar interface InternalAuditRepository

**Reqs:** IAE-04  
**Depende de:** T3  
**Arquivos:** `apps/api-app/src/domain/internal-audit/internal-audit.repository.ts`

**What:** Substituir `findRecent(limit)` por dois métodos:
1. `save(event: InternalAudit): Promise<void>`
2. `findPaginated(page: number, limit: number): Promise<PaginatedInternalAudit>`

Definir interface `PaginatedInternalAudit { items: InternalAudit[]; total: number; page: number; limit: number; }` no mesmo arquivo.

**Done when:** Build compila. `MockInternalAuditRepository` e `GetInternalAuditUseCase` quebram (esperado — serão corrigidos em T5/T8).  
**Gate:** build (após fixes em T5..T8)

---

## T5 — PrismaInternalAuditRepository

**Reqs:** IAE-05  
**Depende de:** T1, T2, T3, T4  
**Arquivos:** `apps/api-app/src/infrastructure/persistence/prisma-internal-audit.repository.ts`

**What:** Criar repositório Prisma implementando `InternalAuditRepository`:
- `save()`: upsert no Prisma
- `findPaginated(page, limit)`: `findMany` com `skip/take`, `orderBy: { createdAt: 'desc' }`, + `count` paralelo
- Método privado `toProps()` para mapear row → `InternalAuditProps`

**Done when:** Build compila.  
**Gate:** build

---

## T6 — Registrar no PersistenceModule

**Reqs:** IAE-06  
**Depende de:** T5  
**Arquivos:** `apps/api-app/src/infrastructure/persistence/persistence.module.ts`

**What:** Adicionar provider e export para `INTERNAL_AUDIT_REPOSITORY` usando `PrismaInternalAuditRepository`.

**Done when:** Build compila.  
**Gate:** build

---

## T7 — Atualizar InternalsModule (remover mock)

**Reqs:** IAE-07  
**Depende de:** T6  
**Arquivos:** `apps/api-app/src/presentation/admin/internals/internals.module.ts`

**What:** Remover provider `MockInternalAuditRepository` e o import de `MockInternalAuditRepository`. O `INTERNAL_AUDIT_REPOSITORY` agora vem via `PersistenceModule` (já importado no módulo).

**Done when:** Build compila sem referência ao mock.  
**Gate:** build

---

## T8 — Atualizar GetInternalAuditUseCase

**Reqs:** IAE-08  
**Depende de:** T4, T7  
**Arquivos:** `apps/api-app/src/application/internal-audit/get-internal-audit.usecase.ts`

**What:** 
- Mudar `repo.findRecent(RECENT_EVENTS)` para `repo.findPaginated(1, RECENT_EVENTS)`
- Mapear `InternalAudit` entity para `InternalAuditEvent` (DTO) no output:
  ```ts
  timestamp: entity.timestamp.toISOString()
  ```
- Output mantém shape `{ items: InternalAuditEvent[] }` para compatibilidade com frontend

**Done when:** Build compila, `pnpm test` passa.  
**Gate:** build + unit tests
