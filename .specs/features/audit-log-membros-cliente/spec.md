# Audit Log do Cliente — Filtrado por Membros Associados

> **Branch:** `feat/audit-log-membros-cliente` · **Data:** 2026-06-07  
> **Depende de:** `audit-log-clientes` (concluído), `internos-auditoria-entity-repo` (concluído)  
> **Follow-up de:** `audit-log-clientes` — item "Out of Scope": _"Auditoria por tenant no drill-in de cliente — `AuditSection` ainda usa mock; pendente endpoint tenant-scoped"_

---

## Problem Statement

A página de cliente (drill-in de cliente no painel admin MJV) exibe uma seção de **Auditoria** que atualmente usa dados mockados (`MOCK_AUDIT_EVENTS`). Não existe endpoint de backend que retorne eventos de auditoria escopados a um cliente específico.

O requisito é que essa lista carregue **apenas eventos relacionados aos usuários associados ao cliente**: membros do cliente (tabela `customer_members`) e usuários MJV atribuídos a ele (tabela `mjv_assignments`). Eventos de outros clientes não devem aparecer.

---

## Goals

- [ ] Endpoint `GET /app/admin/customers/:customerId/audit-events` retorna eventos de auditoria filtrados por membros do cliente
- [ ] Filtro inclui eventos onde `tenantId = customerId` (ações sobre o tenant)
- [ ] Filtro inclui eventos internos de atores MJV atribuídos ao cliente via `mjv_assignments`
- [ ] Frontend substitui mock por dados reais com paginação infinite scroll (padrão `AuditSectionInternal`)

---

## Out of Scope

| Feature | Motivo |
|---|---|
| Filtros por ação/severidade/ator na UI | Pós MVP |
| Exportar log como CSV | Pós MVP |
| Audit log para membros do cliente (ações dos próprios usuários do tenant) | `CustomerMember` não é actor em `AuditEvent` hoje; requer novo tipo de evento |
| Paginação com cursor | Page-based é suficiente para MVP |
| WebSocket / real-time updates | Pós MVP |

---

## Arquitetura da Solução

### Modelo de dados

O sistema possui dois tipos de log de auditoria com schemas distintos:

| Tabela | Entidade | Campos relevantes |
|---|---|---|
| `audit_events` | `AuditEvent` | `actor (name)`, `action (enum)`, `tenantId?`, `tenantName?` |
| `internal_audits` | `InternalAudit` | `actor (name)`, `actorRole`, `event (string)`, `severity`, `detail` |

A `AuditSection` na página de cliente já usa o formato de `InternalAudit` (com `severity`, `event`, `actor`, `detail`) — confirmado pelo mock `MOCK_AUDIT_EVENTS` em `tenant-detail-mock-data.ts`.

### Estratégia de filtragem

**P1 — AuditEvent por tenantId:**  
Eventos globais (`audit_events`) onde `tenantId = customerId`. Cobre ações sobre o tenant: `tenant_created`, `tenant_suspended`, `plan_changed`, `quota_changed`, etc.

**P2 — InternalAudit por MJV members atribuídos:**  
Eventos internos (`internal_audits`) onde o `actor` é um MJV member atribuído ao cliente. Para isso:
1. Buscar `MjvAssignment.mjvUserId[]` onde `customerId = customerId`
2. Buscar nome dos MJV members (`InternalMember.name`) pelos IDs obtidos
3. Filtrar `InternalAudit.actor IN [nomes]`

> **Decisão de design:** Filtragem por `actor` (nome) porque `InternalAudit` não tem campo de ID do ator. Se surgir colisão de nomes, adicionar `actorId` ao `InternalAudit` como melhoria futura.

### Novo endpoint

```
GET /app/admin/customers/:customerId/audit-events
Role: mjv-admin

Query params:
  page  (default 1, min 1)
  limit (default 10, max 100)

Response:
  {
    items: InternalAuditEvent[],  // mesmo shape de GET /admin/internals/audit-events
    total: number,
    page: number,
    limit: number
  }
```

O endpoint retorna a **união** de `AuditEvent` (tenantId-scoped, mapeados para InternalAudit shape) e `InternalAudit` (actor-scoped por mjv-assignments), ordenados por `timestamp DESC`.

### Frontend

Novo hook `useCustomerAuditEvents(customerId, open, pageSize?)` espelhando `useInternalAuditPaginated`.  
`OperationsPanel` passa `customerId` para `AuditSection` quando não é `internalAudit`, ativando a busca real.

---

## User Stories

### P1: Audit log do cliente carregado da API (AuditEvent por tenantId) ⭐ MVP

**User Story**: Como mjv-admin, quero ver o log de auditoria real do cliente ao abrir o drill-in, para acompanhar o que aconteceu naquele tenant sem precisar varrer o log global.

**Por que P1**: Entrega valor imediato com baixo risco — filtra a tabela `audit_events` pela coluna `tenantId` já existente.

**Acceptance Criteria**:

1. WHEN mjv-admin abre o drill-in de um cliente THEN a seção Auditoria SHALL buscar `GET /app/admin/customers/:customerId/audit-events`
2. WHEN a API responde THEN a seção SHALL exibir os eventos em lista paginada com infinite scroll (mesmo padrão de `AuditSectionInternal`)
3. WHEN não há eventos para o cliente THEN a seção SHALL exibir "Nenhum evento de auditoria registrado."
4. WHEN a API retorna erro THEN a seção SHALL exibir mensagem de erro sem travar a tela
5. WHEN o accordion de Auditoria está fechado THEN o hook SHALL NOT disparar fetch (lazy load — `open` controlado)
6. WHEN o usuário rola até o final da lista e `hasMore = true` THEN a seção SHALL carregar a próxima página automaticamente

**Independent Test**: Abrir drill-in de qualquer cliente no painel admin → seção Auditoria abre → exibe eventos reais (ou "Nenhum evento" se não houver) em vez de dados mockados.

---

### P2: Filtro inclui eventos de MJV members atribuídos ao cliente

**User Story**: Como mjv-admin, quero ver no log do cliente também os eventos gerados pelos membros MJV atribuídos àquele cliente, para ter visibilidade completa de quem interagiu com o cliente.

**Por que P2**: Requer join com `mjv_assignments` e `internal_audits`, adicionando complexidade sem bloquear o MVP.

**Acceptance Criteria**:

1. WHEN a API busca eventos para `customerId` THEN SHALL incluir `InternalAudit` cujo `actor` está na lista de nomes dos MJV members com `MjvAssignment.customerId = customerId`
2. WHEN um MJV member é desatribuído do cliente THEN seus eventos passados SHALL permanecer visíveis (auditoria é imutável)
3. WHEN nenhum MJV member está atribuído ao cliente THEN a filtragem SHALL retornar apenas eventos de `audit_events` (P1)

**Independent Test**: Atribuir um MJV member a um cliente, executar uma ação auditável como aquele member, abrir o drill-in do cliente → o evento do MJV member aparece no log.

---

## Edge Cases

- WHEN `customerId` não existe THEN endpoint SHALL retornar 404
- WHEN `mjv_assignments` não tem entries para o cliente THEN o filtro de InternalAudit SHALL ser omitido (retorna apenas AuditEvents por tenantId)
- WHEN a lista de eventos é vazia após filtragem THEN `total = 0` e `items = []`
- WHEN `limit > 100` THEN endpoint SHALL rejeitar com 400 (validação via Zod)
- WHEN o mesmo evento apareceria nos dois filtros (union) THEN SHALL ser deduplicado por `id`

---

## Requirement Traceability

| ID | Requisito | Story | Status |
|---|---|---|---|
| ALMC-01 | Endpoint `GET /customers/:id/audit-events` com role `mjv-admin` | P1 | Pending |
| ALMC-02 | Use case filtra `AuditEvent` por `tenantId = customerId` | P1 | Pending |
| ALMC-03 | Repository `AuditEventRepository.findByTenantId(customerId, page, limit)` | P1 | Pending |
| ALMC-04 | Hook `useCustomerAuditEvents(customerId, open)` com paginação | P1 | Pending |
| ALMC-05 | `AuditSection` em `OperationsPanel` usa hook real (substitui mock) | P1 | Pending |
| ALMC-06 | `OperationsPanel` recebe `customerId` e repassa para `AuditSection` | P1 | Pending |
| ALMC-07 | Use case busca `MjvAssignment[]` por `customerId` e obtém nomes dos atores | P2 | Pending |
| ALMC-08 | Repository `InternalAuditRepository.findByActors(names, page, limit)` | P2 | Pending |
| ALMC-09 | Use case faz union de `AuditEvent` + `InternalAudit`, ordena por `timestamp DESC` | P2 | Pending |
| ALMC-10 | Deduplicação por `id` no resultado da union | P2 | Pending |

**Cobertura:** 10 total, 0 mapeados a tasks, 10 pendentes

---

## Success Criteria

- [ ] Seção Auditoria na página de cliente carrega dados reais (sem mock) para qualquer cliente
- [ ] Eventos de outros clientes não aparecem no log de um cliente específico
- [ ] Infinite scroll funciona (carrega próximas páginas ao rolar)
- [ ] Estado vazio, loading e erro exibidos corretamente
- [ ] Sem regressão em `AuditSectionInternal` (tela Internos) e no feed global de Atividades Recentes
