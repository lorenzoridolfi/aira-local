# Audit Log — Criação e Atualização de Clientes

> **Branch:** `feat/audit-log-clientes` · **Data:** 2026-06-06 · Depende de: `internos-auditoria-entity-repo`

## Problem Statement

Quando o `mjv-admin` criava ou atualizava um cliente, nenhum evento era registrado na tabela `internal_audits`. Além disso, o campo `actor` dos eventos existentes (ex: alteração de role de interno) sempre registrava o fallback `'mjv-admin'` porque o gateway não propagava o nome do usuário autenticado para os serviços upstream.

## Goals

- [x] Evento `'Cliente criado'` registrado em `internal_audits` ao executar `POST /admin/customers`
- [x] Evento `'Cliente atualizado'` registrado em `internal_audits` ao executar `PATCH /admin/customers/:id`
- [x] Campo `actor` populado com o nome real do usuário autenticado (via JWT `name` claim)
- [x] Lista de auditoria recarregada automaticamente no frontend após criar ou atualizar cliente

## Out of Scope

| Feature | Motivo |
|---|---|
| Audit log para desabilitar cliente | Endpoint `PATCH /:id/disable` — pode ser adicionado na mesma feature depois |
| Audit log para associar plano | `POST /:id/plan` — escopo pós MVP |
| Filtros por ator/severidade na lista | Pós MVP |
| Auditoria por tenant no drill-in de cliente | `AuditSection` (sem `internalAudit`) ainda usa mock; pendente endpoint tenant-scoped |

---

## Arquitetura da Solução

### Propagação do nome do ator (gateway → api-app)

```
Keycloak JWT (claim: name)
  → api-gateway: deriveAuthHeaders() → x-user-name header
  → tenant-context.ts: sanitiza forjado + encaminha derivado
  → GatewayContextGuard (api-app): popula req.user.name
  → CustomersController: extrai actorName = req.user?.name
  → UseCase: actor = actorName ?? 'mjv-admin'
```

### Registro do evento

Os use cases `CreateCustomerUseCase` e `UpdateCustomerUseCase` injetam `INTERNAL_AUDIT_REPOSITORY` (já provisionado em `PersistenceModule`) e, após persistir o cliente, criam:

```typescript
InternalAudit.create({
  event: 'Cliente criado' | 'Cliente atualizado',
  severity: 'info',
  actor: input.actorName ?? 'mjv-admin',
  detail: customer.name,
  timestamp: new Date(),
})
```

Falhas na auditoria são capturadas em `try/catch` silencioso — não derrubam a operação principal.

### Reload no frontend

`TenantsProvider` expõe `customerMutationCount` (incrementado após chamadas à API em `create` e nos dois branches de `update` com persistência). `InternalMembersDrillIn` observa via `useEffect` e incrementa `auditRefreshKey`, forçando remount de `AuditSectionInternal` (via `key={auditRefreshKey}`).

---

## Requirement Traceability

| ID | Requisito | Status |
|----|-----------|--------|
| ALC-01 | Gateway extrai `name` do JWT e encaminha como `x-user-name` (sanitizado) | Done |
| ALC-02 | `GatewayContextGuard` popula `req.user.name` a partir de `x-user-name` | Done |
| ALC-03 | `CreateCustomerUseCase` persiste `InternalAudit` após criar cliente | Done |
| ALC-04 | `UpdateCustomerUseCase` persiste `InternalAudit` após atualizar cliente (branches com API call) | Done |
| ALC-05 | `actor` usa nome real do JWT; fallback `'mjv-admin'` apenas quando header ausente | Done |
| ALC-06 | Frontend refaz fetch da lista de auditoria após `create` ou `update` de cliente | Done |

## Arquivos Modificados

| Arquivo | Mudança |
|---------|---------|
| `apps/api-gateway/src/plugins/auth.helpers.ts` | `name` em `ClientClaims`; `x-user-name` em `deriveAuthHeaders` |
| `apps/api-gateway/src/plugins/tenant-context.ts` | Sanitiza `x-user-name` forjado; encaminha derivado |
| `apps/api-app/src/common/guards/gateway-context.guard.ts` | Lê `x-user-name`; popula `req.user.name` |
| `apps/api-app/src/application/customer/create-customer.usecase.ts` | Injeta `INTERNAL_AUDIT_REPOSITORY`; cria evento `'Cliente criado'` |
| `apps/api-app/src/application/customer/update-customer.usecase.ts` | Injeta `INTERNAL_AUDIT_REPOSITORY`; cria evento `'Cliente atualizado'` |
| `apps/api-app/src/presentation/admin/customers/customers.controller.ts` | Extrai `actorName`; passa para use cases |
| `apps/web/src/providers/TenantsProvider.tsx` | Expõe `customerMutationCount` |
| `apps/web/src/features/settings/components/InternalMembersDrillIn.tsx` | Observa `customerMutationCount`; incrementa `auditRefreshKey` |
