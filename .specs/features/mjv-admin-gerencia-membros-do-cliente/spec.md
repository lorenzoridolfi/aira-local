# mjv-admin gerencia membros do cliente — Specification

> Tamanho: **Medium** · Perfis: `mjv-admin` (age), `mjv-member` (fechado) · Depende de: `gerenciar-membros-cliente` (US-002), `settings-somente-mjv-admin`
> Decisões: ver `context.md` (D1–D4)

## Problem Statement

Em `/settings/tenant/:id` (ex.: Alelo, `46610659-a989-4794-a230-e04b9021cc26`) o mjv-admin **não consegue** alterar
role, desativar nem remover usuários, embora o menu (`variant="commercial"`) declare as três ações. Há dois defeitos:

| # | Camada | Defeito | Evidência |
|---|---|---|---|
| 1 | Web | A trava de "último admin ativo" desabilita as 3 ações no único customer-admin **para qualquer caller** — o Alelo tem um só (`teste@teste.com.br`), logo nada é acionável | `features/settings/lib/members.ts:12` (`isLastActiveAdmin`), `MembersList.tsx:615` |
| 1b | API | Remover recusa o último admin também para o mjv-admin (`409 LAST_ACTIVE_ADMIN`). Role já só trava para caller `customer-admin`; desativar não trava | `remove-customer-member.usecase.ts:25` × `update-customer-member-role.usecase.ts:31` |
| 2 | Web | A linha do consultor MJV alocado (vinda do `/overview`) mostra o menu, mas o `id` dela é o da **atribuição**: role/desativar/remover vão para `/members/:assignmentId` → `MEMBER_NOT_FOUND` | `customer-overview.ts:67` (`mjv_user_id`), `ClienteMembersDrillIn.tsx` |
| 3 | API | `mjv-member` alcança `PATCH .../role` e `DELETE .../members/:id` (piso `@Roles` da classe). `primaryAdminRole` devolve `''` para ele, então **nenhuma** checagem de `updateRole` roda — pode promover membro a `customer-admin` | `customer-members.controller.ts:46,128,143`, `claims.helpers.ts:10` |

## Goals

- [ ] mjv-admin altera role, desativa/reativa e remove qualquer **membro do cliente**, inclusive o único customer-admin ativo
- [ ] Ação sobre o último admin pede confirmação explícita avisando que o cliente fica sem admin ativo
- [ ] mjv-admin altera role, desativa/reativa e remove do cliente o **consultor MJV** alocado (D4)
- [ ] `mjv-member` não muta membro nem convite pela API (403)

## Out of Scope

| Item | Motivo |
|---|---|
| Customer-admin agir sobre o último admin | D1: a trava RN-OAM-007 continua para ele (front e back) |
| Desativar consultor só neste cliente | D4: a atribuição não tem status; exigiria migration |
| Seletor de role (hoje é toggle admin↔member) | Não pedido |
| Feature flags do consultor (matriz no accordion) | Já funciona pela rota MJV; não muda |

---

## Requisitos

| ID | Requisito |
|---|---|
| **MGM-01** | WHEN mjv-admin abre o menu de um customer-admin que é o único admin ativo THEN "Alterar role", "Desativar usuário" e "Remover" SHALL estar habilitados (sem o tooltip de bloqueio) |
| **MGM-02** | WHEN mjv-admin aciona "Alterar role" ou "Desativar usuário" no último admin ativo THEN sistema SHALL pedir confirmação ("O cliente ficará sem administrador ativo…") e só persistir ao confirmar |
| **MGM-03** | WHEN mjv-admin aciona "Remover" no último admin ativo THEN o diálogo de confirmação existente SHALL incluir o aviso de cliente sem admin |
| **MGM-04** | WHEN mjv-admin remove o último customer-admin ativo THEN API SHALL responder 204 (não `409 LAST_ACTIVE_ADMIN`) |
| **MGM-05** | WHEN o caller é `customer-admin` THEN as travas atuais (front: ações bloqueadas com tooltip; back: `409 LAST_ACTIVE_ADMIN` em role e remover) SHALL permanecer |
| **MGM-06** | WHEN a linha é de consultor MJV (`mjv_user_id`) e o caller NÃO é o mjv-admin do drill-in (`canManageMjvConsultants` ausente) THEN o menu "Mais ações" SHALL não ser renderizado |
| **MGM-07** | WHEN `mjv-member` chama qualquer mutação de membro ou convite em `/admin/customers/:id` — `PATCH …/members/:memberId/role`, `DELETE …/members/:memberId`, `POST …/members/invite`, `POST …/invitations/:id/resend`, `DELETE …/invitations/:id` — THEN API SHALL responder 403. Leitura (`GET` de membros e convites) e `PATCH …/feature-flags` seguem abertas a ele (`settings-somente-mjv-admin`) |
| **MGM-09** | WHEN mjv-admin abre o menu do consultor MJV THEN "Alterar role", "Desativar usuário"/"Reativar" e "Remover do cliente" SHALL estar habilitados, sem a trava de último admin |
| **MGM-10** | WHEN mjv-admin altera role ou desativa o consultor THEN sistema SHALL confirmar avisando que vale para todos os clientes, e persistir pelas rotas `/admin/members/internals/:mjvUserId/{role,disable,enable}` |
| **MGM-11** | WHEN mjv-admin aciona "Remover do cliente" THEN sistema SHALL confirmar e chamar `DELETE /admin/customers/:id/mjv-members/:mjvUserId` |
| **MGM-12** | WHEN `DELETE /admin/customers/:id/mjv-members/:mjvUserId` (só mjv-admin) THEN API SHALL apagar só aquela atribuição, auditar ("Remoção de cliente") e responder 204; sem atribuição → 404 `MJV_ASSIGNMENT_NOT_FOUND` |
| **MGM-08** | WHEN mjv-admin altera role / desativa / reativa / remove membro comum THEN o comportamento atual SHALL se manter (otimista, toast, revalida o overview) |

## Execução (tasks implícitas)

1. **API** — `RemoveCustomerMemberUseCase` recebe `callerRole`; pula a contagem quando `mjv-admin`. Controller passa `primaryAdminRole(...)`. Spec do usecase cobre os dois callers. (MGM-04, MGM-05)
2. **API** — `@Roles('mjv-admin', 'customer-admin')` nos handlers de role, remove, invite, resend e revoke + teste de guard para 403 do mjv-member. (MGM-07)
3. **Web** — `MembersActions.canOverrideLastAdmin` (true só em `commercial`); `MembersList` usa a flag para não bloquear e passar pela confirmação. Testes em `MembersList.acoes.test.tsx`. (MGM-01..03, 05)
4. **Web** — `canManageMjvConsultants` (só `commercial`); linha do consultor sem trava, com confirmação global; `ClienteMembersDrillIn` despacha por `mjv_user_id` para rotas internas / `removeFromCustomer`. (MGM-06, 09–11)
4b. **API** — `RemoveMjvMemberFromCustomerUseCase` + `deleteByUserAndCustomer` + `DELETE customers/:id/mjv-members/:mjvUserId`. (MGM-12)
5. **Gate** — `vitest` api-app (usecase + controller) e web (`MembersList*`, `members-permissions`); `tsc` dos dois; validação manual no Alelo como mjv-admin.

## Validação manual (Alelo)

- mjv-admin → `/settings/tenant/46610659-…` → `teste@teste.com.br`: as 3 ações habilitadas; cada uma pede confirmação; desativar → reativar volta ao estado original.
- Linha `eduardo.leichner` (consultor MJV): 3 ações; role/desativar avisam "todos os clientes"; "Remover do cliente" tira só do Alelo (re-alocar depois pela Equipe MJV).
- ⚠️ Remover `teste@teste` é soft delete irreversível pela UI — testar remoção em um membro criado para o teste.

## Status (01/10/2026)

| Req | Status | Prova |
|---|---|---|
| MGM-01..03, 05, 06, 08–11 | ✅ | `MembersList.acoes.test.tsx` — describe "mjv-admin no drill-in do cliente" + bloco "bloqueio do último admin ativo" intacto; `ClienteMembersDrillIn.test.tsx` — "ações sobre consultor MJV" |
| MGM-12 | ✅ | `remove-mjv-member-from-customer.usecase.spec.ts`, `mjv-assignments.controller.spec.ts`, `prisma-mjv-assignment.repository.spec.ts` |
| MGM-04, 05 | ✅ | `remove-customer-member.usecase.spec.ts` (caller mjv-admin × customer-admin) |
| MGM-07 | ✅ | `customer-members.controller.spec.ts` — "roles por handler" e "roles das rotas de convite" |
| Gate | ✅ | api-app `vitest run` 1952/1952, `tsc` build limpo, `tsc -p .` = 135 (igual à baseline de HEAD em worktree limpo); web settings+tenants+admin 897/897, `tsc` 0; suíte web completa: 5 falhas, todas em `aira-squad` (AgentsExplorer/ComposeView), fora desta feature |
| Validação manual no Alelo | ⏳ | extensão do Chrome desconectada na sessão — pendente com o usuário |
