# Keycloak Role Sync — Internos Specification

## Problem Statement

Quando um mjv-admin altera a role de um membro interno na página `/settings/internals`, o sistema atualiza apenas o banco Prisma em `api-app`. O Keycloak (fonte de verdade de autenticação) permanece desatualizado: o usuário continua com a role antiga nos tokens JWT até que o refresh expire, causando inconsistência entre o que o sistema exibe e o que o token carrega.

## Goals

- [ ] Ao alterar role de membro interno, remover a role atual no Keycloak e adicionar a nova (atomic do ponto de vista do negócio)
- [ ] Falha na sincronização Keycloak deve ser rastreável (log de erro) mas não deve reverter a atualização no banco

## Out of Scope

| Feature | Reason |
|---------|--------|
| Invalidar tokens JWT emitidos ativos | Requer sessão de token blacklist; fora do MVP |
| Sincronizar roles de customer-members | Escopo diferente; não usa Keycloak realm roles |
| Frontend changes | UI já funciona corretamente; gap é só no backend |

---

## User Stories

### P1: Sincronizar role Keycloak ao alterar membro interno ⭐ MVP

**User Story**: Como mjv-admin, quero que ao alterar a role de um membro interno o Keycloak seja atualizado imediatamente, para que o membro receba as permissões corretas no próximo login ou refresh de token.

**Why P1**: Sem isso, o usuário com role `mjv-admin` no banco pode aparecer como `mjv-member` no JWT (ou vice-versa), causando 403 inesperado ou acesso indevido.

**Acceptance Criteria**:

1. WHEN `PATCH /admin/members/internals/:id/role` é chamado com `role: 'mjv-member'` THEN sistema SHALL remover `mjv-admin` do Keycloak E adicionar `mjv-member` para aquele userId
2. WHEN `PATCH /admin/members/internals/:id/role` é chamado com `role: 'mjv-admin'` THEN sistema SHALL remover `mjv-member` do Keycloak E adicionar `mjv-admin` para aquele userId
3. WHEN a sincronização Keycloak falha THEN sistema SHALL logar o erro (warn/error), NÃO reverter a atualização do banco, E retornar 200 (banco foi atualizado)
4. WHEN o usuário não tem keycloakId vinculado THEN sistema SHALL pular a sincronização Keycloak sem erro

**Independent Test**: Chamar o endpoint de update role, depois verificar no Keycloak Admin que o usuário tem a nova role e não tem a antiga.

---

## Edge Cases

- WHEN o usuário já tem a nova role no Keycloak THEN sistema SHALL ser idempotente (não falhar, apenas logar)
- WHEN o usuário não tem a role atual no Keycloak THEN sistema SHALL apenas adicionar a nova (não falhar no DELETE de role inexistente)
- WHEN `keycloakId` está null/undefined na tabela `User` THEN sistema SHALL pular sync sem lançar exceção
- WHEN chamada para api-auth falha com timeout/network error THEN sistema SHALL logar warn e continuar com resposta 200

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| KRS-01 | P1: remover role antiga do Keycloak | Implementing | Pending |
| KRS-02 | P1: adicionar role nova no Keycloak | Implementing | Pending |
| KRS-03 | P1: falha Keycloak não reverte banco | Implementing | Pending |
| KRS-04 | P1: skip se sem keycloakId | Implementing | Pending |

---

## Design Decisions

### Abordagem: api-auth expõe endpoint interno + api-app chama

**Contexto:** `api-app` não tem cliente Keycloak admin e não deve ter (separação de responsabilidades). `api-auth` já tem o `KeycloakAdminClient`. O padrão existente é `api-auth → api-app` via HTTP com `x-internal-token`.

**Decisão:** Criar comunicação reversa `api-app → api-auth` para operações de role management, seguindo o mesmo padrão de internal token.

**Componentes a criar/modificar:**

1. **`api-auth`** — Adicionar `removeUserRole(userId, roleName)` no `KeycloakAdminClient` + interface `IKeycloakAdminPort`
2. **`api-auth`** — Novo endpoint interno `POST /internal/roles/swap` que remove a role atual e adiciona a nova
3. **`api-auth`** — Novo controller `InternalRolesController` + use case `SwapUserRoleUseCase`
4. **`api-app`** — Novo client HTTP `AuthRolesClient` para chamar `/internal/roles/swap`
5. **`api-app`** — Injetar `AuthRolesClient` em `UpdateMjvMemberRoleUseCase` e chamar após `repo.updateRole()`
6. **`api-app`** — Buscar `keycloakId` (campo `id` do User que é o KC UUID) ao executar o use case

### Sobre "keycloakId" do usuário

O campo `id` na tabela `User` em Prisma é o UUID do Keycloak (provisioned via `POST /internal/users/provision` com `keycloakId`). Confirmar que é esse campo que deve ser usado.

---

## Success Criteria

- [ ] Após alterar role via API, o usuário tem exatamente uma role de realm no Keycloak (a nova)
- [ ] A operação é idempotente (chamar 2x com mesma role não gera erro)
- [ ] Falha no Keycloak logga erro mas retorna 200 para o cliente
