# Internos: Ativar / Desativar Usuário — Especificação

## Problem Statement

Na página `/settings/internals`, o botão "Desativar usuário" / "Reativar usuário" existe na UI e
dispara callbacks corretos no `MembersList`, mas o `InternalMembersDrillIn` não passa os callbacks
`onDeactivate` / `onReactivate`. Além disso, não existem endpoints de backend, use cases nem métodos
de repositório para a ação. O resultado é que a ação silencia — nenhuma chamada de rede ocorre.

## Goals

- [ ] `PATCH /admin/members/internals/:id/disable` e `.../enable` persistem o status do usuário no DB
- [ ] Frontend chama os endpoints ao clicar em Desativar / Reativar
- [ ] Status do usuário é refletido corretamente na lista (botão alterna entre Desativar / Reativar)
- [ ] Ação é registrada no audit log interno (padrão do UpdateMjvMemberRoleUseCase)

## Out of Scope

| Feature | Reason |
|---|---|
| Migração de schema | `User.status` e `User.disabledAt` já existem no Prisma |
| Bloqueio do login Keycloak | Fora do escopo — apenas marca `status='disabled'` no DB |
| Confirmação modal antes de desativar | UI já tem o fluxo; callbacks ausentes eram o único gap |

---

## User Stories

### P1: Desativar membro interno ⭐ MVP

**User Story**: Como mjv-admin, quero desativar um membro interno para que ele apareça como
inativo na lista e a ação fique registrada no audit.

**Acceptance Criteria**:

1. WHEN mjv-admin clica em "Desativar usuário" THEN sistema SHALL chamar `PATCH /app/admin/members/internals/:id/disable`
2. WHEN a chamada retorna 200 THEN o membro SHALL exibir status `inactive` na lista (botão muda para "Reativar usuário")
3. WHEN o membro já está desativado e `disable` é chamado THEN sistema SHALL retornar 200 (idempotente, sem erro)
4. WHEN `disable` é executado THEN sistema SHALL gravar evento `Desativação de usuário` no audit log interno

5. WHEN a chamada retorna 200 THEN frontend SHALL incrementar `auditRefreshKey` → seção Auditoria recarrega

**Independent Test**: Clicar "Desativar" na UI → rede mostra PATCH → botão muda para "Reativar" → seção Auditoria exibe spinner e recarrega

---

### P1: Reativar membro interno ⭐ MVP

**User Story**: Como mjv-admin, quero reativar um membro previamente desativado.

**Acceptance Criteria**:

1. WHEN mjv-admin clica em "Reativar usuário" THEN sistema SHALL chamar `PATCH /app/admin/members/internals/:id/enable`
2. WHEN a chamada retorna 200 THEN o membro SHALL exibir status `active` na lista (botão muda para "Desativar usuário")
3. WHEN `enable` é chamado em membro já ativo THEN sistema SHALL retornar 200 (idempotente)
4. WHEN `enable` é executado THEN sistema SHALL gravar evento `Reativação de usuário` no audit log interno
5. WHEN a chamada retorna 200 THEN frontend SHALL incrementar `auditRefreshKey` → seção Auditoria recarrega

**Independent Test**: Clicar "Reativar" na UI → rede mostra PATCH → botão muda para "Desativar" → seção Auditoria exibe spinner e recarrega

---

### P1: Status real carregado na listagem ⭐ MVP

**User Story**: Como mjv-admin, quero que a lista de internos reflita o status real do banco
(hoje o mapper hardcoda `status: 'active'`).

**Acceptance Criteria**:

1. WHEN `GET /admin/members/internals` retorna um membro com `status: 'disabled'` THEN frontend SHALL exibir status `inactive`
2. WHEN `GET /admin/members/internals` retorna um membro com `status: 'active'` THEN frontend SHALL exibir status `active`

**Independent Test**: Usuário com `status='disabled'` no DB aparece com botão "Reativar" na lista

---

## Edge Cases

- WHEN membro não encontrado no `disable`/`enable` THEN sistema SHALL retornar 404 (`MjvMemberNotFoundError`)
- WHEN chamada de rede falha no frontend THEN sistema SHALL exibir `toast.error` e NÃO alterar estado local
- WHEN usuário é o último `mjv-admin` THEN `disable` pode prosseguir (não é `LastMjvAdminError` — diferente de role)

---

## Implementation Plan (inline — sem tasks.md)

### Backend (7 arquivos)

**T1 — `mjv-member.types.ts`**
Adicionar `status: string` ao `MjvMemberProps`.

**T2 — `mjv-member.repository.ts`**
Adicionar `disable(id: string): Promise<MjvMemberProps>` e `enable(id: string): Promise<MjvMemberProps>`.

**T3 — `prisma-mjv-member.repository.ts`**
Implementar `disable` (UPDATE status='disabled', disabledAt=now) e `enable` (UPDATE status='active', disabledAt=null).
Incluir `status` no select de todos os métodos que retornam `MjvMemberProps`.

**T4 — `disable-internal-member.usecase.ts` (novo)**
findById → 404 se não encontrado → repo.disable → audit log → return props.
Clonar estrutura de `update-mjv-member-role.usecase.ts`.

**T5 — `enable-internal-member.usecase.ts` (novo)**
Mesmo padrão de T4 com `repo.enable`.

**T6 — `application/mjv-assignment/index.ts`**
Exportar `DisableInternalMemberUseCase` e `EnableInternalMemberUseCase`.

**T7 — `mjv-assignments.controller.ts` + `mjv-assignments.module.ts`**
Adicionar `@Patch('members/internals/:memberId/disable')` e `.../enable`.
Registrar os 2 use cases como providers no module.

### Frontend (3 arquivos)

**T8 — `use-internal-members.ts`**
`InternalMemberDto`: adicionar `status: string`.
`internalMemberDtoToMember`: mapear `dto.status === 'active' ? 'active' : 'inactive'`.

**T9 — `use-disable-internal-member.ts` (novo)**
Hook com `disable(memberId)` → `PATCH /app/admin/members/internals/:id/disable`
e `enable(memberId)` → `PATCH .../enable`. Padrão de `use-update-internal-member-role.ts`.

**T10 — `InternalMembersDrillIn.tsx`**
Instanciar `useDisableInternalMember()`.
Implementar `handleDeactivate` e `handleReactivate`.
Passar `onDeactivate={handleDeactivate}` e `onReactivate={handleReactivate}` ao `<MembersList>`.
Após sucesso em cada handler, chamar `setAuditRefreshKey((k) => k + 1)` — reutiliza o
mecanismo já existente do QT-001 (audit refresh on role change).

---

## Requirement Traceability

| ID | Story | Status |
|---|---|---|
| IAD-01 | Desativar — chamada de endpoint | Verified |
| IAD-02 | Desativar — status refletido na UI | Verified |
| IAD-03 | Desativar — idempotente | Verified |
| IAD-04 | Desativar — audit log | Verified |
| IAD-05 | Reativar — chamada de endpoint | Verified |
| IAD-06 | Reativar — status refletido na UI | Verified |
| IAD-07 | Reativar — idempotente | Verified |
| IAD-08 | Reativar — audit log | Verified |
| IAD-09 | Status real carregado na listagem | Verified |
| IAD-10 | 404 para membro inexistente | Verified |
| IAD-11 | Toast de erro em falha de rede | Verified |
| IAD-12 | Desativar — auditoria recarrega no frontend após sucesso | Verified |
| IAD-13 | Reativar — auditoria recarrega no frontend após sucesso | Verified |

---

## Success Criteria

- [ ] Clicar "Desativar" → PATCH chamado → botão muda para "Reativar"
- [ ] Clicar "Reativar" → PATCH chamado → botão muda para "Desativar"
- [ ] Usuário com `status='disabled'` no DB aparece com botão "Reativar" ao carregar a página
- [ ] Evento gravado no audit log após cada ação (backend)
- [ ] Seção Auditoria recarrega na UI após Desativar / Reativar (reutiliza auditRefreshKey do QT-001)
- [ ] `pnpm --filter api-app test` verde (unit + e2e dos novos endpoints)
- [ ] `pnpm --filter web typecheck` limpo
