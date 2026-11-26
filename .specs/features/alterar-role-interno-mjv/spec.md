# Alterar Role de Membro MJV Interno (com Auditoria) — Specification

**Escopo:** Grande · **Status:** Implementado · **Data:** 2026-06-05

## Problem Statement

Na tela `/settings/internals`, a tabela de usuários MJV exibe uma coluna **Role** com um ícone
(Crown = admin, User = membro). Atualmente o variant `operational` tem `canChangeRole: false` —
nenhuma ação de role é exibida na UI — e não existe endpoint backend para alterar a role de um
membro MJV interno. Também não há registro de auditoria para essa operação sensível.

Precisamos implementar o fluxo completo:  
**ícone clicável → PATCH no backend → atualização no DB → evento de auditoria registrado**.

## Goals

- [ ] `PATCH /admin/members/internals/:memberId/role` aceita `mjv-admin | mjv-member` e persiste
- [ ] Ao alterar a role, registrar evento na tabela `InternalAudit` automaticamente
- [ ] Frontend: ícone de role vira botão de toggle (clicável) com loading + reversão otimista
- [ ] Apenas `mjv-admin` pode executar (RolesGuard existente protege)
- [ ] Regra do último admin: bloquear rebaixamento se for o único `mjv-admin` ativo

## Decisões de Contexto

| Tema | Decisão |
|------|---------|
| Identidade do actor | Frontend envia `actorName` no body (via `useAuth().user.name`); gateway não propaga nome. Fallback: `'mjv-admin'`. |
| Regra do último admin | Backend valida: se único `mjv-admin` ativo tenta trocar para `mjv-member` → 422. |
| Ponto de entrada na UI | Ícone Crown/User na coluna Role (clique direto = toggle). Dropdown "Alterar role" também habilita junto (`canChangeRole: true`). |
| Escopo da proteção | Regra de último admin só se aplica ao domínio MJV (não afeta customer-members). |

## Out of Scope

| Feature | Motivo |
|---------|--------|
| Paginação no endpoint de auditoria | Front usa shape fixo `{ items }` (escopo separado) |
| Alteração de role de customer-members | Endpoint próprio já existe |
| Propagação de `x-user-name` no gateway | Mudança de infra — escopo futuro |
| MemberAuditPanel individual por membro | Seção separada já planejada |

---

## User Stories

### P1: Endpoint de alteração de role ⭐ MVP

**User Story**: Como `mjv-admin`, quero chamar `PATCH /app/admin/members/internals/:memberId/role`
para alterar a role de um membro MJV interno entre `mjv-admin` e `mjv-member`.

**Why P1**: Fundação do fluxo — sem endpoint real nada funciona.

**Acceptance Criteria**:

1. WHEN o endpoint recebe `{ role: 'mjv-admin' | 'mjv-member', actorName?: string }` THEN sistema
   SHALL atualizar `appRole` no banco e retornar os dados atualizados do membro (`MjvMemberProps`).
2. WHEN `role` contém valor inválido (≠ `mjv-admin` | `mjv-member`) THEN sistema SHALL responder 422.
3. WHEN o `memberId` não existe ou não tem `appRole` começando com `mjv-` THEN sistema SHALL responder 404.
4. WHEN um não-`mjv-admin` chama o endpoint THEN sistema SHALL responder 403 (RolesGuard).
5. WHEN o único `mjv-admin` ativo tenta mudar para `mjv-member` THEN sistema SHALL responder 422
   com código `'LAST_MJV_ADMIN'`.

**Independent Test**: Chamar o endpoint com `{ role: 'mjv-admin' }` num `mjv-member` existente
retorna 200 com o membro atualizado; chamar com `memberId` inexistente retorna 404.

---

### P1: Registro de auditoria na alteração ⭐ MVP

**User Story**: Como auditora MJV, quero ver no accordion de Auditoria a mudança de role
registrada automaticamente, para ter rastreabilidade das operações sensíveis.

**Why P1**: A tabela de auditoria é o ponto central de segurança da plataforma.

**Acceptance Criteria**:

1. WHEN a role for alterada com sucesso THEN sistema SHALL salvar `InternalAudit.create()` com:
   - `event = 'Alteração de role'`
   - `severity = 'warning'`
   - `actor = actorName ?? 'mjv-admin'`
   - `detail = 'de <roleAnterior> para <roleNova> para [<nomeDoMembro>]'`
   - `timestamp = now`
2. WHEN o evento for salvo THEN SHALL aparecer em `GET /admin/internals/audit-events`
   (os 10 mais recentes, ordenados por `createdAt desc`).
3. WHEN a persistência da role falhar THEN o evento de auditoria NÃO SHALL ser salvo
   (audit só grava em caso de sucesso).

**Independent Test**: Após alterar role de um membro, chamar `GET /admin/internals/audit-events`
retorna item com `event='Alteração de role'` e `detail` contendo o nome do membro.

---

### P1: Ícone de role clicável na UI ⭐ MVP

**User Story**: Como `mjv-admin`, quero clicar no ícone Crown/User na coluna Role para fazer
toggle da role diretamente, sem abrir um modal ou menu.

**Why P1**: É o ponto de entrada descrito no pedido original.

**Acceptance Criteria**:

1. WHEN `canChangeRole: true` e membro está ativo THEN o ícone de role SHALL ser um `<button>`
   que ao ser clicado chama `handleToggleRole(member.id, member.role)`.
2. WHEN o botão for clicado THEN sistema SHALL aplicar atualização otimista imediata no estado
   local e desabilitar o botão durante o request.
3. WHEN o request for bem-sucedido THEN lista SHALL refletir a nova role (sem reload).
4. WHEN o request falhar THEN sistema SHALL reverter o estado local e exibir toast de erro.
5. WHEN `canChangeRole: false` THEN o ícone de role SHALL permanecer como `<span>` (só tooltip,
   sem cursor pointer) — sem regressão em outros contextos.

**Independent Test**: Com backend real, clicar no ícone de um `mjv-member` muda o ícone para
Crown e o tooltip para "admin MJV"; clicar novamente reverte.

---

### P2: Feedback de loading no ícone

**User Story**: Como `mjv-admin`, quero ver indicação visual enquanto a alteração está em
andamento, para saber que o sistema está processando.

**Why P2**: Melhora UX mas não bloqueia o P1 funcional.

**Acceptance Criteria**:

1. WHEN o request estiver pendente THEN o botão de role SHALL ficar `disabled` (não clicável).
2. WHEN o request concluir (sucesso ou erro) THEN o botão SHALL voltar ao estado normal.

---

## Edge Cases

- WHEN `actorName` é omitido no body THEN sistema SHALL usar `'mjv-admin'` como actor no audit.
- WHEN membro está inativo THEN botão de role SHALL estar desabilitado na UI (status guard existente).
- WHEN `role` enviada é igual à role atual THEN sistema SHALL aplicar a atualização normalmente
  (idempotência aceita — sem erro de "role já é essa").
- WHEN o endpoint de auditoria falha ao salvar THEN sistema SHALL **ainda** retornar 200 para a
  alteração de role (audit é fire-and-forget — não deve bloquear a operação principal).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| ROLMJV-01 | P1: Endpoint PATCH `/admin/members/internals/:id/role` | Implemented | Verified |
| ROLMJV-02 | P1: Validação 422 (role inválida) | Implemented | Verified |
| ROLMJV-03 | P1: Validação 404 (membro inexistente/não-MJV) | Implemented | Verified |
| ROLMJV-04 | P1: Validação 403 (non-mjv-admin) via RolesGuard | Implemented | Verified |
| ROLMJV-05 | P1: Validação 422 (último mjv-admin) | Implemented | Verified |
| ROLMJV-06 | P1: Persistência da nova role via `updateRole()` | Implemented | Verified |
| ROLMJV-07 | P1: Registro de InternalAudit na alteração | Implemented | Verified |
| ROLMJV-08 | P1: Audit só grava em caso de sucesso | Implemented | Verified |
| ROLMJV-09 | P1: canChangeRole: true para variant operational | Implemented | Verified |
| ROLMJV-10 | P1: Ícone de role vira button quando canChangeRole | Implemented | Verified |
| ROLMJV-11 | P1: Reversão otimista em erro + toast | Implemented | Verified |
| ROLMJV-12 | P2: Loading state (disabled) durante request | Implemented | Verified |

**ID format:** `ROLMJV-[NUMBER]`
**Status:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 12 total, 0 mapeados a tasks, 12 pendentes ⚠️

---

## Success Criteria

- [ ] `PATCH /app/admin/members/internals/:memberId/role` atualiza role e retorna membro
- [ ] Evento de auditoria aparece em `GET /admin/internals/audit-events` após a mudança
- [ ] Ícone de role na tabela é clicável (toggle) sem regressão em customer-members ou mjv-member viewer
- [ ] Regra do último admin bloqueia com 422
- [ ] `pnpm typecheck && pnpm test && pnpm lint` passam sem erros

---

## Notas Técnicas (para Design)

### Backend
- **Reuso**: `PrismaInternalAuditRepository.save()` já existe e está exportado no `PersistenceModule`.
  Basta injetar `INTERNAL_AUDIT_REPOSITORY` no `MjvAssignmentsModule`.
- **Repositório**: `MjvMemberRepository` precisa de `updateRole(id, role): Promise<MjvMemberProps>`.
  `PrismaMjvMemberRepository` implementa com `prisma.user.update({ where: { id }, data: { appRole: role } })`.
- **Use case**: `UpdateMjvMemberRoleUseCase` injeta `MJV_MEMBER_REPOSITORY` + `INTERNAL_AUDIT_REPOSITORY`.
  Fluxo: findById → validar MJV → contar admins (se rebaixando) → update → audit → return.
- **Contagem de admins**: usar `prisma.user.count({ where: { appRole: 'mjv-admin' } })` dentro do
  repositório ou diretamente no use case via `findAll`.
- **DTO**: `UpdateInternalMemberRoleSchema = z.object({ role: z.enum(['mjv-admin','mjv-member']), actorName: z.string().optional() })`.
- **Endpoint**: `PATCH admin/members/internals/:memberId/role` no `MjvAssignmentsController`.
- **Audit (fire-and-forget)**: `await this.auditRepo.save(event)` dentro de try/catch isolado —
  falha no audit não propaga erro para o caller.

### Frontend
- **Permissions**: `members-permissions.ts` → `operational.canChangeRole: true`.
- **Hook de mutação**: `use-update-internal-member-role.ts` — segue padrão fire-and-forget com
  `useFetch` ou `fetch` direto, retorna `{ mutate, loading }`.
- **MembersList**: `renderRoleBadge(role, status, onToggle?)` — quando `canChangeRole && onToggle`,
  renderiza `<Button>` ao invés de `<span>`; `data-no-row-toggle` para não expandir o accordion.
- **InternalMembersDrillIn**: passa `onChangeRole` chamando o hook de mutação com `actorName` do `useAuth()`.
