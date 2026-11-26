# Convidar Membro do Cliente — Specification

> **CMC** · Épico: Administração de Membros do Cliente · Perfis: `mjv-admin`, `customer-admin`
> Depende de: `gerenciar-membros-cliente` (US-002)

## Problem Statement

A funcionalidade de convite de usuários na página de cliente (drill-in do tenant) já tem UI e endpoint
básicos implementados, mas o processo está incompleto: não cria conta no Keycloak, não envia e-mail de
convite real, não valida o cap de assentos do plano e não registra auditoria. O resultado é que membros
convidados ficam no banco sem acesso real à plataforma.

## Goals

- [ ] Convite bloqueado quando o total de membros ativos atingiu o limite de assentos do plano
- [ ] Conta criada no Keycloak e registro `users` criado via api-auth durante o convite
- [ ] E-mail de convite enviado com template buscado do banco de dados
- [ ] Erro claro quando o e-mail convidado já está entre os membros do cliente
- [ ] Auditoria registrada: criação de usuário e envio de e-mail
- [ ] Lista de membros recarregada automaticamente após o convite concluir

## Out of Scope

| Feature | Motivo |
|---|---|
| Criação de novo cenário de e-mail via UI | Gestão de templates é feature separada (email-template-management) |
| Convite em lote com rollback total se um falha | Comportamento parcial (por item) está alinhado ao padrão atual da use case |
| Fluxo de aceitação do convite (link de aceite) | Fora do escopo — o usuário já recebe senha temporária e link de redefinição |
| Reenvio de convite | Não solicitado nesta entrega |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-CMC-001 | O botão "Convidar" é desabilitado quando `memberCount >= seatsLimit` do plano. |
| RN-CMC-002 | O backend rejeita o convite se `activeMembers + batch.length > seatsLimit`. |
| RN-CMC-003 | O e-mail convidado não pode estar em membros ativos/pending do cliente — retorna erro `MEMBER_EMAIL_DUPLICATE` (409). |
| RN-CMC-004 | O processo de convite cria a conta Keycloak via api-auth antes de salvar o membro no banco. |
| RN-CMC-005 | O `keycloakId` retornado pelo api-auth é salvo no registro `users` (campo `keycloak_id`). |
| RN-CMC-006 | O template de e-mail é buscado do banco via `GetMessageUseCase` com cenário `onboarding.invite.customer_member` e locale `pt-BR`. |
| RN-CMC-007 | Se o cenário `onboarding.invite.customer_member` não existir no banco, usa o conteúdo padrão (`SCENARIO_DEFAULTS`). |
| RN-CMC-008 | Após criação do usuário, é registrado um evento `InternalAudit` com `event: 'Membro convidado'`. |
| RN-CMC-009 | Após envio do e-mail, é registrado um evento `InternalAudit` com `event: 'E-mail de convite enviado'`. |
| RN-CMC-010 | Falha no envio de e-mail não deve reverter a criação do membro — auditoria registra `severity: 'error'`. |
| RN-CMC-011 | Após o convite, o frontend recarrega a lista de membros do cliente. |

---

## User Stories

### CMC-US-01 — Controle de cap de assentos no convite ⭐ MVP

**User Story:** Como administrador (MJV ou cliente), quero que o sistema impeça convites quando o limite
de assentos do plano já foi atingido, para que o cliente não ultrapasse sua cota contratada.

**Acceptance Criteria:**

1. WHEN `memberCount >= seatsLimit` THEN o botão "Convidar" na UI SHALL ficar desabilitado com tooltip explicativo.
2. WHEN a requisição POST de convite é processada e `activeMembers + batchSize > seatsLimit` THEN o backend SHALL retornar 422 com código `SEATS_LIMIT_EXCEEDED`.
3. WHEN `seatsLimit` é `null` (sem plano) THEN o cap não é aplicado (sem limite).

**Independent Test:** Tenant com 10 membros e `seats_limit=10`; botão Convidar fica cinza com tooltip.

---

### CMC-US-02 — Criação de conta Keycloak durante o convite ⭐ MVP

**User Story:** Como administrador, quero que o sistema crie automaticamente a conta do usuário convidado
no Keycloak, para que ele possa fazer login imediatamente ao receber o e-mail.

**Acceptance Criteria:**

1. WHEN um convite é processado com e-mail válido e não-duplicado THEN o sistema SHALL chamar `POST /internal/roles/users/provision-admin` no api-auth com `{ email, name, role: 'customer-member' }`.
2. THEN o `keycloakId` retornado SHALL ser salvo no campo `keycloak_id` do registro `users`.
3. WHEN o e-mail já existe no Keycloak (`createOrFindUser` retorna o id existente) THEN o sistema SHALL continuar normalmente (idempotente).
4. WHEN o api-auth retorna erro THEN o membro SHALL ser revertido (não salvo) e o item SHALL retornar `{ status: 'error', error: '...' }`.

**Independent Test:** Verificar no banco que `keycloak_id` foi preenchido após o convite.

---

### CMC-US-03 — Erro em e-mail duplicado ⭐ MVP

**User Story:** Como administrador, quero receber uma mensagem de erro clara quando tento convidar um
e-mail que já está entre os membros do cliente.

**Acceptance Criteria:**

1. WHEN o e-mail convidado já existe em membros `active` ou `pending` do cliente THEN o item SHALL retornar `{ email, status: 'duplicate', error: 'E-mail já cadastrado nesta conta' }`.
2. WHEN todos os itens do batch são duplicados THEN o endpoint SHALL retornar HTTP 409.
3. WHEN apenas alguns itens são duplicados THEN o endpoint SHALL retornar 201 com resultados mistos.

**Independent Test:** Convidar e-mail já cadastrado; resposta contém `status: 'duplicate'`.

---

### CMC-US-04 — Envio de e-mail de convite com template do banco ⭐ MVP

**User Story:** Como administrador, quero que o sistema envie um e-mail de convite personalizado para
o usuário convidado, com senha temporária e link de acesso.

**Acceptance Criteria:**

1. WHEN um membro é criado com sucesso THEN o sistema SHALL buscar o template com `scenarioId: 'onboarding.invite.customer_member'` e `locale: 'pt-BR'`.
2. THEN o sistema SHALL substituir as variáveis `{{nome_convidado}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}` no `bodyHtml`.
3. THEN o sistema SHALL enviar o e-mail via `SesMailerService`.
4. WHEN o envio falha THEN o membro permanece criado e auditoria registra `severity: 'error'`.

**Independent Test:** Verificar em logs que o e-mail foi enviado (ou mock do mailer retorna sucesso).

---

### CMC-US-05 — Registro de auditoria do convite ⭐ MVP

**User Story:** Como administrador MJV, quero que cada convite seja rastreado na auditoria, para fins
de conformidade e diagnóstico.

**Acceptance Criteria:**

1. WHEN um membro é criado com sucesso THEN sistema SHALL salvar `InternalAudit` com `event: 'Membro convidado'`, `severity: 'info'`, `actor: actorName`, `detail: email`.
2. WHEN o e-mail é enviado com sucesso THEN sistema SHALL salvar `InternalAudit` com `event: 'E-mail de convite enviado'`, `severity: 'info'`, `detail: email`.
3. WHEN o e-mail falha THEN sistema SHALL salvar `InternalAudit` com `event: 'Falha no envio de convite'`, `severity: 'error'`, `detail: errorMessage`.

**Independent Test:** Após convite bem-sucedido, tabela `internal_audits` tem 2 entradas para o e-mail.

---

### CMC-US-06 — Reload da lista após convite ⭐ MVP

**User Story:** Como administrador, após enviar o convite quero ver imediatamente o novo membro na lista
sem precisar recarregar a página.

**Acceptance Criteria:**

1. WHEN o convite é concluído (sucesso ou parcial) THEN o frontend SHALL recarregar a lista de membros via `invalidate()`.

**Independent Test:** Modal fecha; novo membro aparece na lista com badge "convite pendente".

---

## Edge Cases

- WHEN `seatsLimit` é `null` (tenant sem plano) THEN sistema SHALL permitir convite sem restrição de assentos.
- WHEN `name` não é informado no invite THEN sistema SHALL usar `email.split('@')[0]` como fallback.
- WHEN o template `onboarding.invite.customer_member` não existe no banco THEN `GetMessageUseCase` retorna o default de `SCENARIO_DEFAULTS`.
- WHEN cliente não existe (`customerId` inválido) THEN sistema SHALL retornar 404 (já implementado).
- WHEN batch é vazio THEN sistema SHALL retornar 422.

---

## Requirement Traceability

| ID | Requisito | Story | Status |
|---|---|---|---|
| CMC-01 | UI bloqueia convite quando `memberCount >= seatsLimit` | CMC-US-01 | Pending |
| CMC-02 | Backend valida cap de assentos antes de processar o batch | CMC-US-01 | Pending |
| CMC-03 | Provisionar conta Keycloak via api-auth durante o convite | CMC-US-02 | Pending |
| CMC-04 | Salvar `keycloakId` no banco após provisionamento | CMC-US-02 | Pending |
| CMC-05 | Retornar erro claro para e-mail duplicado | CMC-US-03 | Pending |
| CMC-06 | Buscar template `onboarding.invite.customer_member` do banco | CMC-US-04 | Pending |
| CMC-07 | Adicionar scenario default `onboarding.invite.customer_member` | CMC-US-04 | Pending |
| CMC-08 | Enviar e-mail via `SesMailerService` com variáveis substituídas | CMC-US-04 | Pending |
| CMC-09 | Auditoria: criação do membro | CMC-US-05 | Pending |
| CMC-10 | Auditoria: envio (ou falha) do e-mail | CMC-US-05 | Pending |
| CMC-11 | Wiring: injetar dependências no `CustomerMembersModule` | CMC-US-02,04,05 | Pending |
| CMC-12 | Frontend reload via `invalidate()` após convite | CMC-US-06 | Pending |

---

## Interfaces Técnicas Relevantes

### Fluxo de convite (por item)
```
Frontend → POST /app/admin/customers/:id/members/invite
  → InviteCustomerMembersUseCase
    1. Busca customer + seatsLimit (findById com plan include)
    2. Conta membros ativos (countActiveByTenant)
    3. Valida cap: se (active + batch.length) > seatsLimit → 422
    4. Para cada item:
       a. existsByEmail → se duplicado: { status: 'duplicate' }
       b. provisionAdminUser(email, name, 'customer-member') → { keycloakId, tempPassword, resetLink }
       c. CustomerMember.create({ ..., keycloakId }) → save
       d. InternalAudit 'Membro convidado'
       e. GetMessageUseCase('onboarding.invite.customer_member', 'pt-BR')
       f. Substituir variáveis → SesMailerService.sendWelcomeEmail
       g. InternalAudit 'E-mail de convite enviado' (ou erro)
  → return InviteResult[]
```

### Novos métodos necessários
- `CustomerMemberRepository.countActiveByTenant(tenantId): Promise<number>`
- `CustomerAccountRepository.findByIdWithPlan(id): Promise<CustomerAccount | null>` — inclui `seatsLimit`
- `CustomerMember.create()` — aceitar `keycloakId?: string` opcional (já tem o campo)
- `CustomerMember.assignKeycloakId(keycloakId: string)` — setter para post-provisioning

### Novo cenário de e-mail
```
scenarioId: 'onboarding.invite.customer_member'
locale: 'pt-BR'
variáveis: {{nome_convidado}}, {{nome_cliente}}, {{senha_temporaria}}, {{link_redefinir_senha}}
```

---

## Success Criteria

- [ ] Convite com e-mail válido: membro aparece na lista com badge "convite pendente"
- [ ] Convite com e-mail duplicado: modal exibe erro sem fechar
- [ ] Tenant com assentos esgotados: botão "Convidar" desabilitado com tooltip
- [ ] Dois eventos `InternalAudit` salvos por convite bem-sucedido
- [ ] Testes unitários cobrem: sucesso, duplicado, cap excedido, falha de provisionamento, falha de e-mail
