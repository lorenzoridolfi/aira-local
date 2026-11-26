# Spec — Auditoria Internos: filtro mjv-* + paginação + infinite scroll

**Escopo:** Grande · **Status:** concluído · **Data:** 2026-06-06

## Problema

O endpoint `GET /admin/internals/audit-events` retorna os 10 eventos mais recentes de forma
fixa (sem paginação) e não armazena a role do ator, impossibilitando filtrar eventos por
`mjv-*`. A seção Auditoria na tela Internos não tem scroll infinito — a lista fica limitada
ao tamanho hardcoded.

## Decisões de usuário

- **D1 — Filtro mjv-***: adicionar campo `actorRole` à tabela `InternalAudit` (migration
  Prisma). O repositório filtra `WHERE actorRole LIKE 'mjv-%'`. Todos os usecases que gravam
  auditoria recebem e salvam a role do ator (extraída de `req.user.roles` nos controllers).
- **D2 — Paginação**: 10 eventos por página (page/limit via query params no endpoint).
- **D3 — Navegação entre páginas**: infinite scroll vertical (carrega mais ao atingir o
  final da lista, igual ao drawer de Atividades recentes).

## Pré-condições

- `internos-auditoria-entity-repo` concluído: `InternalAudit` existe no Prisma com
  `save()` e `findPaginated()`.
- `GatewayContextGuard` popula `req.user.roles: string[]` (de `x-app-roles`).
- O pattern `actorName` já existe nos inputs dos usecases de auditoria; vamos adicionar
  `actorRole` ao lado.

## Requisitos

| ID | Requisito |
|----|-----------|
| IAP-01 | Campo `actorRole String` adicionado ao model Prisma `InternalAudit`; migration criada |
| IAP-02 | Entidade `InternalAudit` e `InternalAuditProps` incluem `actorRole: string` |
| IAP-03 | `PrismaInternalAuditRepository.findPaginated()` filtra `WHERE actorRole LIKE 'mjv-%'` |
| IAP-04 | Todos os usecases que criam `InternalAudit` aceitam `actorRole?: string` (fallback `'mjv-admin'`) |
| IAP-05 | Controllers que chamam esses usecases extraem `actorRole` de `req.user.roles` (primeiro item `mjv-*`) |
| IAP-06 | `InternalsController.auditEvents()` aceita query params `page` e `limit` (Zod, mesmo padrão de `ListAuditEventsSchema`) |
| IAP-07 | `GetInternalAuditUseCase` repassa `page`/`limit` para `findPaginated()` e retorna `{ items, total, page, limit }` |
| IAP-08 | Frontend: `useInternalAuditPaginated(open, pageSize)` — hook paginado análogo a `useGlobalAuditEventsPaginated` |
| IAP-09 | Frontend: `AuditSectionInternal` usa infinite scroll (IntersectionObserver ao fim da lista dispara `loadMore`) |
| IAP-10 | Interface `InternalAuditEvent` (resposta da API) inclui `actorRole: string` e o use case mapeia o campo |
| IAP-11 | Interface `AuditEvent` (UI, `tenant-detail-mock-data.ts`) inclui `actorRole?: string` |
| IAP-12 | `AuditSectionInternal` exibe `actorRole` no subtitle de cada item (`actor · role · detail`) |

## Fora de escopo

| Feature | Motivo |
|---------|--------|
| Filtro por severity / actor no endpoint | Pós MVP |
| Migration `--create-only` | Usar `prisma migrate dev` com nome descritivo |
| Retroativamente preencher `actorRole` em eventos existentes | Default SQL `'mjv-admin'` basta |

## Acceptance criteria

1. WHEN `GET /admin/internals/audit-events?page=1&limit=10` THEN sistema SHALL retornar
   `{ items, total, page, limit }` com apenas eventos de atores `mjv-*`.
2. WHEN `actorRole` não for passado pelo usecase THEN sistema SHALL usar fallback `'mjv-admin'`.
3. WHEN usuário rola até o fim da lista de auditoria THEN sistema SHALL carregar a próxima
   página automaticamente (sem botão, sem scroll horizontal).
4. WHEN não houver mais eventos THEN sistema SHALL ocultar o indicador de carregamento.
5. WHEN o accordion Auditoria for aberto THEN sistema SHALL buscar a página 1 do zero.

## Requirement Traceability

| ID | Área | Status |
|----|------|--------|
| IAP-01 | Backend — Prisma | Verified |
| IAP-02 | Backend — Domain | Verified |
| IAP-03 | Backend — Repository | Verified |
| IAP-04 | Backend — Use Cases | Verified |
| IAP-05 | Backend — Controllers | Verified |
| IAP-06 | Backend — Controller endpoint | Verified |
| IAP-07 | Backend — Use Case retorno | Verified |
| IAP-08 | Frontend — Hook | Verified |
| IAP-09 | Frontend — Componente | Verified |
| IAP-10 | Backend — Response interface | Verified (bug fix pós-impl.) |
| IAP-11 | Frontend — AuditEvent UI type | Verified (bug fix pós-impl.) |
| IAP-12 | Frontend — Display actorRole | Verified (bug fix pós-impl.) |

## Bug fixes pós-implementação (2026-06-06)

**Fix 1 — `actorRole` ausente na resposta do endpoint**
- `InternalAuditEvent` (interface de resposta em `domain/internal-audit/internal-audit.ts`) não tinha `actorRole`.
- `GetInternalAuditUseCase` não mapeava `e.actorRole` no objeto de saída.
- Corrigido: campo adicionado à interface + mapeamento no use case (IAP-10).

**Fix 2 — `actorRole` não exibida no item da lista**
- `AuditEvent` (tipo UI em `tenant-detail-mock-data.ts`) não tinha `actorRole?`.
- `InternalAuditEventApi` no hook não declarava `actorRole?`.
- `mapInternalAuditEvent` não incluía o campo no retorno.
- Corrigido: campo adicionado nos três lugares + exibição no subtitle do `ItemRow` (IAP-11, IAP-12).

## Gate

`pnpm -F api-app test` (internals 6/6 ✓, customer+mjv 38/38 ✓) · `pnpm -F web typecheck` ✓
