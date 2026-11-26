# Gerenciar Membros do Cliente — Specification

> **US-002** · Épico: Administração de Membros do Cliente · Perfis: `mjv-admin`, `customer-admin` · Onda 2 · Depende de: US-001

## Problem Statement

Tanto o Admin MJV quanto o Admin Cliente precisam gerenciar quem acessa a conta do cliente: adicionar novos membros via convite, editar suas roles e remover membros que não devem mais ter acesso. Sem essa capacidade, a gestão de usuários dentro de cada conta de cliente é inviável.

## Goals

- [ ] Admin MJV consegue adicionar membros na conta do cliente
- [ ] Admin MJV consegue convidar um ou mais membros de um cliente
- [ ] Admin MJV consegue editar role de membros do cliente
- [ ] Admin MJV consegue remover membro de um cliente por soft delete
- [ ] Admin Cliente consegue convidar um ou mais membros da sua conta
- [ ] Admin Cliente consegue editar role de seus membros
- [ ] Admin Cliente consegue remover um membro por soft delete
- [ ] Admin MJV consegue desabilitar um membro do cliente
- [ ] Admin MJV consegue reabilitar (reativar) um membro desabilitado do cliente

## Out of Scope

| Feature | Motivo |
|---|---|
| Exclusão definitiva de membros | Anotação define remoção por soft delete |
| Redefinição de senha pelo admin | Não faz parte das anotações |
| Fluxo de autenticação do membro | Responsabilidade do api-auth |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-GMC-001 | O Admin MJV pode adicionar membros na conta do cliente. |
| RN-GMC-002 | O Admin MJV pode editar a role de membros do cliente. |
| RN-GMC-003 | O Admin MJV pode convidar um ou mais membros de um cliente. |
| RN-GMC-004 | O Admin MJV pode remover membro de um cliente utilizando soft delete. |
| RN-GMC-005 | O Admin Cliente pode editar a role de seus membros. |
| RN-GMC-006 | O Admin Cliente pode convidar um ou mais membros da sua conta. |
| RN-GMC-007 | O Admin Cliente pode remover um membro utilizando soft delete. |
| RN-GMC-008 | O Admin MJV pode desabilitar um membro do cliente. (Decisão 2026-05-29: desabilitar é exclusivo do Admin MJV — alterado de Admin Cliente.) |
| RN-GMC-009 | Convite requer no mínimo nome e e-mail do membro. |
| RN-GMC-010 | Admin Cliente pode atribuir somente a role `mjv-member`; Admin MJV pode atribuir todas as roles. |
| RN-GMC-011 | O Admin MJV pode reabilitar (reativar) um membro desabilitado do cliente. (Decisão 2026-05-29: reativação passa a fazer parte do escopo, exclusiva do Admin MJV.) |

---

## User Stories

### GMC-US-01 — Admin MJV adiciona membro no cliente

**História:** Como Admin MJV, quero adicionar um membro na conta do cliente para que o membro fique vinculado à conta.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN adiciono um membro na conta do cliente com nome e e-mail válidos THEN o membro deve ficar vinculado à conta do cliente.
2. WHEN e-mail do membro já existe na conta THEN sistema SHALL retornar erro de duplicidade.
3. WHEN conta do cliente não existe THEN sistema SHALL retornar 404.

---

### GMC-US-02 — Admin convida membros

**História:** Como usuário administrador autorizado, quero convidar um ou mais membros para que os convites sejam registrados para os membros informados.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV ou Admin Cliente WHEN convido um ou mais membros com nome e e-mail THEN os convites devem ser registrados para os membros informados.
2. WHEN o e-mail de um dos membros convidados é inválido THEN sistema SHALL retornar erro de validação para esse item.
3. WHEN convido múltiplos membros THEN todos os válidos devem ser registrados (operação parcial ou tudo-ou-nada a definir em refinamento).

---

### GMC-US-03 — Editar role de membro

**História:** Como usuário administrador autorizado, quero editar a role de um membro para que o membro passe a possuir a nova role definida.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN edito a role de um membro para qualquer role disponível THEN o membro deve passar a possuir a nova role.
2. GIVEN que sou Admin Cliente WHEN edito a role de um membro THEN apenas a role `mjv-member` pode ser atribuída.
3. WHEN o membro não pertence à conta do Admin Cliente THEN sistema SHALL retornar 403.
4. WHEN o membro não existe THEN sistema SHALL retornar 404.

---

### GMC-US-04 — Remover membro por soft delete

**História:** Como usuário administrador autorizado, quero remover um membro para que o membro seja removido por soft delete (sem exclusão definitiva).

**Acceptance Criteria:**

1. GIVEN que sou usuário autorizado para gerenciar o membro WHEN removo o membro THEN o membro deve ser removido por soft delete.
2. WHEN o membro não existe THEN sistema SHALL retornar 404.
3. WHEN o membro já está removido THEN operação deve ser idempotente.

---

### GMC-US-05 — Desabilitar e reabilitar membro pelo Admin MJV

**História:** Como Admin MJV, quero desabilitar e reabilitar um membro do cliente para bloquear/restaurar o acesso sem remover o membro.

> Decisão 2026-05-29: desabilitar/reabilitar são exclusivos do Admin MJV. O Admin Cliente não tem essa permissão.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN desabilito um membro do cliente THEN o membro deve ficar desabilitado (status `disabled`).
2. GIVEN que sou Admin MJV WHEN reabilito um membro desabilitado THEN o membro deve voltar a `active` (com `disabledAt` limpo).
3. WHEN o membro já está no estado-alvo THEN a operação deve ser idempotente.
4. WHEN o membro não pertence ao cliente THEN sistema SHALL retornar 403.
5. WHEN o caller não é `mjv-admin` THEN sistema SHALL retornar 403 (guard).

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode adicionar, convidar, editar role (todas), remover por soft delete, **desabilitar e reabilitar** membros de um cliente. |
| `customer-admin` | Pode editar role (`mjv-member` apenas), convidar e remover por soft delete seus membros. **Não** pode desabilitar/reabilitar (exclusivo do Admin MJV). |
| `mjv-member` | Sem permissão administrativa nesta história. |
| `customer-member` | Sem permissão administrativa nesta história. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| GMC-01 | Adição de membro requer nome e e-mail mínimos | GMC-US-01, GMC-US-02 |
| GMC-02 | Convite registra membros; duplicidade retorna erro | GMC-US-02 |
| GMC-03 | Admin Cliente só pode atribuir role `mjv-member` | GMC-US-03 |
| GMC-04 | Remoção é sempre soft delete (sem hard delete) | GMC-US-04 |
| GMC-05 | Desabilitação/reabilitação mantém o membro no sistema, só alterna o acesso (mjv-admin) | GMC-US-05 |
| GMC-06 | Admin Cliente só opera sobre membros da sua própria conta | GMC-US-03 |

---

## Pontos Pendentes de Refinamento

- Convite múltiplo: tudo-ou-nada ou parcial (membros válidos são registrados mesmo se outros falham)?
- Fluxo de aceitação do convite: o membro recebe e-mail? Quem gerencia o envio?
- Quais roles existem além de `mjv-member` que o Admin MJV pode atribuir?

### Resolvidos
- **Desabilitar × remover (soft delete):** desabilitar é reversível (reabilitar volta a `active`); remover é soft delete sem reabilitação. Ambos exclusivos do Admin MJV para desabilitar/reabilitar (Decisão 2026-05-29).
