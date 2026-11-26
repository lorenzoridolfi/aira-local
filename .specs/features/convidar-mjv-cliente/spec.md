# Convidar Usuário MJV para Cliente — Specification

> **IMC** · Épico: Administração de Membros · Perfis: `mjv-admin`, `customer-admin`
> Depende de: `convidar-membro-cliente` (D-CMC-01 ✅), `gerenciar-membros-cliente` (US-002 ✅)

## Problem Statement

Ao convidar um usuário com e-mail @mjv.com.br na página de cliente, o sistema aplica o mesmo fluxo de membros regulares: cria um `CustomerMember` e vincula o usuário ao tenant do cliente na tabela `users`. Isso é incorreto — usuários MJV não são membros do cliente, são consultores/internos atribuídos ao tenant via `mjv_customer_assignments`. O fluxo atual também falha com erro "Usuário já está cadastrado em outro cliente" quando o MJV já tem um `users` record vinculado ao tenant MJV.

## Goals

- [x] Convite de @mjv.com.br detectado e roteado para fluxo MJV (não cria `CustomerMember`)
- [x] Se o usuário MJV não existe no Keycloak, provisiona a conta KC
- [x] Se o usuário MJV existe na tabela `users`, cria vínculo em `mjv_customer_assignments` (idempotente)
- [x] Se o usuário MJV não existe em `users` ainda (nunca logou), retorna status `provisioned_pending`
- [x] E-mail de notificação enviado ao usuário MJV em qualquer cenário (vinculado ou conta criada)
- [x] UI exibe mensagem específica e diferenciada para status `provisioned_pending`
- [x] Fluxo de membros regulares (não-MJV) permanece inalterado

## Out of Scope

| Feature | Motivo |
|---|---|
| Criação automática do `users` record para MJV não logado | `users.tenantId` é obrigatório — requer tenant MJV, que varia por instalação; criação auto-complica o fluxo sem ganho imediato |
| Remoção de vínculo MJV via tela de cliente | Feature separada |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| IMC-RN-001 | E-mail com domínio `@mjv.com.br` é tratado como usuário MJV — fluxo diverge do convite regular. |
| IMC-RN-002 | O sistema verifica se o usuário MJV existe em `users` (pelo e-mail). |
| IMC-RN-003 | Se **não existe** em `users`: provisiona a conta no Keycloak (via api-auth), retorna `provisioned_pending`. O vínculo `mjv_customer_assignments` NÃO é criado agora. |
| IMC-RN-004 | Se **existe** em `users` com `appRole` MJV: verifica se já há vínculo em `mjv_customer_assignments`. Se não houver, cria o vínculo. Retorna `assigned`. |
| IMC-RN-005 | Se já existe vínculo em `mjv_customer_assignments`: retorna `already_assigned` (idempotente, sem erro). |
| IMC-RN-006 | Usuário MJV não deve ser criado como `CustomerMember` (sem registro em `customer_members`). |
| IMC-RN-007 | A verificação cross-tenant atual ("Usuário já está cadastrado em outro cliente") NÃO deve ser aplicada a e-mails @mjv.com.br. |
| IMC-RN-008 | O fluxo MJV não consome cap de assentos do plano (assentos são para membros regulares). |
| IMC-RN-009 | Após provisionar/vincular o usuário MJV, o sistema envia e-mail de notificação com cenário `onboarding.invite.mjv_member` (locale `pt-BR`). |
| IMC-RN-010 | O e-mail MJV não contém senha temporária — o acesso é via Google SSO. Variáveis: `{{nome_convidado}}`, `{{nome_cliente}}`, `{{link_plataforma}}`. |
| IMC-RN-011 | Falha no envio de e-mail MJV não reverte o provisionamento/vínculo — auditoria registra `severity: 'warning'`. |
| IMC-RN-012 | No frontend, o status `provisioned_pending` SHALL exibir um alerta/banner destacado diferente do toast de sucesso padrão, informando que o vínculo será concluído no primeiro login. |

---

## User Stories

### IMC-US-01 — Detectar e rotear convite de @mjv.com.br ⭐ MVP

**User Story:** Como administrador, ao convidar um e-mail @mjv.com.br na página do cliente, quero que o sistema aplique o fluxo correto de vinculação MJV, não o fluxo de membro regular.

**Acceptance Criteria:**

1. WHEN o e-mail convidado termina com `@mjv.com.br` THEN o sistema SHALL desviar do fluxo `CustomerMember` e entrar no fluxo MJV.
2. WHEN o e-mail é @mjv.com.br THEN o sistema SHALL ignorar a verificação cross-tenant ("já cadastrado em outro cliente").
3. WHEN o e-mail é @mjv.com.br THEN o sistema SHALL ignorar o cap de assentos do plano.
4. WHEN o e-mail não é @mjv.com.br THEN o fluxo atual SHALL permanecer inalterado.

**Independent Test:** Convidar um e-mail @mjv.com.br já cadastrado em outro tenant → não retorna erro cross-tenant.

---

### IMC-US-02 — Criar conta Keycloak para MJV inexistente ⭐ MVP

**User Story:** Como administrador, ao convidar um e-mail @mjv.com.br que ainda não tem conta, quero que o sistema crie a conta no Keycloak para que o usuário possa fazer login.

**Acceptance Criteria:**

1. WHEN e-mail @mjv.com.br não existe em `users` THEN o sistema SHALL chamar `provisionAdminUser(email, name, 'mjv-member')` no api-auth.
2. THEN o sistema SHALL retornar `{ email, status: 'provisioned_pending', warning: 'Conta criada no Keycloak. O vínculo será registrado no primeiro login do usuário.' }`.
3. WHEN a provisão Keycloak falha THEN o sistema SHALL retornar `{ email, status: 'error', error: '...' }`.
4. WHEN e-mail @mjv.com.br já existe em `users` THEN o sistema SHALL pular a etapa de provisionamento Keycloak.

**Independent Test:** Convidar @mjv.com.br não cadastrado → KC provisionado, status `provisioned_pending`.

---

### IMC-US-03 — Enviar e-mail de notificação ao usuário MJV ⭐ MVP

**User Story:** Como administrador, quero que o sistema notifique o usuário MJV por e-mail quando ele é adicionado a um cliente, informando o acesso pela plataforma via SSO (sem senha temporária).

**Acceptance Criteria:**

1. WHEN o fluxo MJV resulta em `provisioned_pending` ou `assigned` THEN o sistema SHALL enviar e-mail com cenário `onboarding.invite.mjv_member` e locale `pt-BR`.
2. THEN o template SHALL substituir `{{nome_convidado}}`, `{{nome_cliente}}` e `{{link_plataforma}}`.
3. WHEN o cenário não existe no banco THEN `GetMessageUseCase` SHALL usar o default de `SCENARIO_DEFAULTS`.
4. WHEN o envio falha THEN o fluxo SHALL continuar (inner try/catch) e a auditoria SHALL registrar `severity: 'warning'` com `event: 'Falha no envio de convite MJV'`.
5. WHEN o status é `already_assigned` THEN o sistema NÃO SHALL reenviar o e-mail (idempotente).

**Independent Test:** Verificar em logs/mock que e-mail foi enviado após convite MJV bem-sucedido, sem campo de senha no corpo.

---

### IMC-US-04 — Vincular MJV existente ao tenant via mjv_customer_assignments ⭐ MVP

**User Story:** Como administrador, ao convidar um usuário MJV que já logou na plataforma, quero que o sistema registre o vínculo com o cliente em `mjv_customer_assignments`.

**Acceptance Criteria:**

1. WHEN e-mail @mjv.com.br existe em `users` com `appRole` MJV THEN o sistema SHALL verificar se já há vínculo em `mjv_customer_assignments`.
2. WHEN NÃO há vínculo THEN o sistema SHALL criar o registro `MjvCustomerAssignment { mjvUserId, customerId }` e retornar `{ email, status: 'assigned' }`.
3. WHEN JÁ há vínculo THEN o sistema SHALL retornar `{ email, status: 'already_assigned' }` (sem erro, idempotente).
4. WHEN o usuário existe em `users` mas com `appRole` não-MJV (ex: `customer-member`) THEN o sistema SHALL retornar `{ email, status: 'error', error: 'E-mail não pertence a usuário interno MJV' }`.

**Independent Test:** Convidar MJV já logado → aparece na lista de membros MJV do cliente.

---

### IMC-US-05 — UI: mensagem específica para status `provisioned_pending` ⭐ MVP

**User Story:** Como administrador, ao convidar um @mjv.com.br que nunca logou, quero ver uma mensagem clara na tela informando que a conta foi criada mas o vínculo ficará pendente do primeiro login — e não simplesmente um toast genérico de sucesso.

**Acceptance Criteria:**

1. WHEN a resposta do backend contém algum item com `status: 'provisioned_pending'` THEN o frontend SHALL exibir um alerta informativo (ex: banner ou toast com ícone de aviso) com texto: *"Conta criada no Keycloak. [email] receberá um e-mail de acesso. O vínculo ao cliente será registrado no primeiro login."*
2. WHEN a resposta contém `status: 'assigned'` THEN o frontend SHALL exibir toast de sucesso: *"[email] vinculado ao cliente com sucesso."*
3. WHEN a resposta contém `status: 'already_assigned'` THEN o frontend SHALL exibir toast info: *"[email] já estava vinculado a este cliente."*
4. Os status existentes (`created`, `duplicate`, `error`) SHALL manter o comportamento atual.

**Independent Test:** Convidar MJV não cadastrado → aparece alerta/banner informativo com mensagem específica de pendência, não toast de sucesso.

---

## Edge Cases

- WHEN e-mail @mjv.com.br é convidado duas vezes para o mesmo cliente THEN sistema SHALL retornar `already_assigned` na segunda chamada (sem duplicar o registro) e NÃO reenviar e-mail.
- WHEN `name` não é informado no convite THEN sistema SHALL usar `email.split('@')[0]` como fallback no provisionamento KC e no template de e-mail.
- WHEN o cliente não existe THEN sistema SHALL retornar 404 (comportamento existente).
- WHEN o template `onboarding.invite.mjv_member` não existe no banco THEN `GetMessageUseCase` SHALL usar o default de `SCENARIO_DEFAULTS` (sem erro).
- WHEN o batch contém mix de e-mails MJV e não-MJV THEN cada item SHALL processar pelo fluxo correspondente ao seu domínio.

---

## Interfaces Técnicas

### Novo status de resultado do convite

```typescript
export type InviteResultStatus =
  | 'created'              // membro regular criado (fluxo existente)
  | 'duplicate'            // e-mail já é membro regular (fluxo existente)
  | 'error'                // erro genérico (fluxo existente)
  | 'assigned'             // MJV vinculado ao tenant (novo)
  | 'already_assigned'     // MJV já estava vinculado (novo)
  | 'provisioned_pending'; // MJV criado no KC, vínculo pendente do primeiro login (novo)

export interface InviteResult {
  email: string;
  status: InviteResultStatus;
  memberId?: string;    // para status 'created'
  warning?: string;     // para status 'provisioned_pending'
  error?: string;       // para status 'error'
}
```

### Novo método em MjvMemberRepository

```typescript
findByEmail(email: string): Promise<MjvMemberProps | null>;
// busca em users WHERE email = ? AND appRole IN ['mjv-admin', 'mjv-member']
```

### Novo cenário de e-mail MJV

```
scenarioId: 'onboarding.invite.mjv_member'
locale: 'pt-BR'
variáveis: {{nome_convidado}}, {{nome_cliente}}, {{link_plataforma}}
```

> Sem senha temporária — acesso exclusivo via Google SSO.

### Fluxo MJV (dentro de InviteCustomerMembersUseCase)

```
Para cada item com email @mjv.com.br:
  1. mjvUser = mjvMemberRepo.findByEmail(email)
  2. se mjvUser == null:
       provision = authProvision.provisionAdminUser(email, name, 'mjv-member')
       [envia e-mail onboarding.invite.mjv_member se provision ok — inner try/catch]
       retorna { status: 'provisioned_pending', warning: 'Conta criada no Keycloak. O vínculo será registrado no primeiro login.' }
  3. se mjvUser.appRole not in ['mjv-admin', 'mjv-member']:
       retorna { status: 'error', error: 'E-mail não pertence a usuário interno MJV' }
  4. already = assignmentRepo.existsAssignment(mjvUser.id, customerId)
  5. se already:
       retorna { status: 'already_assigned' }
  6. assignment = MjvAssignment.create({ mjvUserId: mjvUser.id, customerId })
     assignmentRepo.save(assignment)
     [envia e-mail onboarding.invite.mjv_member — inner try/catch]
     retorna { status: 'assigned' }
```

### Mensagens da UI por status (em `use-customer-members.ts`)

| Status | Tipo | Mensagem |
|---|---|---|
| `assigned` | toast success | "[email] vinculado ao cliente com sucesso." |
| `already_assigned` | toast info | "[email] já estava vinculado a este cliente." |
| `provisioned_pending` | toast warning + alerta destacado | "Conta criada no Keycloak. [email] receberá um e-mail de acesso. O vínculo ao cliente será registrado no primeiro login." |
| `created` | (comportamento existente) | — |
| `duplicate` | (comportamento existente) | — |
| `error` | (comportamento existente) | toast error |

### Arquivos impactados

| Arquivo | Mudança |
|---|---|
| `domain/mjv-assignment/mjv-member.repository.ts` | +`findByEmail(email): Promise<MjvMemberProps \| null>` |
| `infrastructure/persistence/prisma-mjv-member.repository.ts` | implementação de `findByEmail` |
| `application/email-template/scenario-defaults.ts` | +cenário `onboarding.invite.mjv_member` (pt-BR, en, es) |
| `application/customer-member/invite-customer-members.usecase.ts` | detectar @mjv.com.br, ramificar fluxo, enviar e-mail MJV; injetar `MJV_MEMBER_REPOSITORY` e `MJV_ASSIGNMENT_REPOSITORY` |
| `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` | novos casos: assigned, already_assigned, provisioned_pending, e-mail MJV, regressão fluxo regular |
| `presentation/admin/customer-members/customer-members.module.ts` | importar providers MJV (`MJV_MEMBER_REPOSITORY`, `MJV_ASSIGNMENT_REPOSITORY`) |
| `apps/web/src/features/tenants/hooks/use-customer-members.ts` | tratar novos statuses: `assigned`, `already_assigned`, `provisioned_pending` com toasts diferenciados |

---

## Requirement Traceability

| ID | Requisito | Story | Status |
|---|---|---|---|
| IMC-01 | Detectar domínio @mjv.com.br e bifurcar fluxo | IMC-US-01 | Verified |
| IMC-02 | Ignorar verificação cross-tenant para MJV | IMC-US-01 | Verified |
| IMC-03 | Ignorar cap de assentos para MJV | IMC-US-01 | Verified |
| IMC-04 | Provisionar KC para MJV não cadastrado em `users` | IMC-US-02 | Verified |
| IMC-05 | Retornar `provisioned_pending` quando MJV não está em `users` | IMC-US-02 | Verified |
| IMC-06 | Enviar e-mail `onboarding.invite.mjv_member` após provisão | IMC-US-03 | Verified |
| IMC-07 | Cenário default `onboarding.invite.mjv_member` em SCENARIO_DEFAULTS | IMC-US-03 | Verified |
| IMC-08 | Falha de e-mail MJV não reverte fluxo (inner try/catch + auditoria) | IMC-US-03 | Verified |
| IMC-09 | `MjvMemberRepository.findByEmail` | IMC-US-04 | Verified |
| IMC-10 | Verificar vínculo existente em `mjv_customer_assignments` | IMC-US-04 | Verified |
| IMC-11 | Criar `MjvCustomerAssignment` quando não há vínculo | IMC-US-04 | Verified |
| IMC-12 | Retornar `already_assigned` quando vínculo já existe | IMC-US-04 | Verified |
| IMC-13 | Injetar dependências MJV no módulo de convite | IMC-US-04 | Verified |
| IMC-14 | UI: toast success para `assigned` | IMC-US-05 | Verified |
| IMC-15 | UI: toast info para `already_assigned` | IMC-US-05 | Verified |
| IMC-16 | UI: alerta/banner destacado para `provisioned_pending` | IMC-US-05 | Verified |
| IMC-17 | Testes unitários: assigned, already_assigned, provisioned_pending, e-mail MJV, regressão regular | todos | Verified |

---

## Success Criteria

- [x] Convidar @mjv.com.br que já logou → status `assigned`, vínculo aparece na lista de membros MJV do cliente, e-mail enviado
- [x] Convidar @mjv.com.br já vinculado → status `already_assigned` (sem erro, sem duplicata, sem reenvio de e-mail)
- [x] Convidar @mjv.com.br nunca logado → status `provisioned_pending`, KC criado, e-mail enviado, UI exibe alerta/banner destacado
- [x] Convidar e-mail regular → fluxo existente inalterado (nenhuma regressão)
- [x] UI mostra toast diferenciado por status MJV (success / info / warning com alerta)
- [x] Testes unitários cobrem: `assigned`, `already_assigned`, `provisioned_pending`, envio de e-mail MJV, falha de e-mail, regressão do fluxo regular
