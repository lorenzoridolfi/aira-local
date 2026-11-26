# Customer Welcome Email — Especificação

## Problem Statement

Ao criar um cliente com o toggle de email de boas-vindas habilitado, o email não é enviado ao admin informado no formulário. O backend ignora os campos `first_admin_name`, `first_admin_email` e `send_welcome_email` enviados pelo frontend. Além disso, quando o toggle está desabilitado, o formulário ainda exige nome e email do admin (validação incondicional).

## Goals

- [x] Enviar email de boas-vindas ao admin do cliente quando `sendWelcome = true` na criação
- [x] Validar nome e email do admin **apenas quando** o toggle de email estiver habilitado
- [x] Persistir `firstAdminName` e `firstAdminEmail` no banco (já existe no schema Prisma)
- [x] Conteúdo do email buscado da tabela `email_messages` via `GetMessageUseCase` (scenario `onboarding.invite.customer_admin`, locale `pt-BR`)
- [x] Resultado do envio registrado em `internal_audits` (sucesso = `info`, falha = `error`)

## Out of Scope

| Feature | Reason |
|---|---|
| Reenvio de convite após criação | Fluxo separado (bulk invite) |
| Email em idiomas diferentes de pt-BR | Fora do MVP |
| Link de aceite no email (onboarding completo) | Sem URL de aceite definida ainda |

---

## User Stories

### P1: Envio de email ao criar cliente ⭐ MVP

**User Story**: Como MJV admin, quero que ao criar um cliente com o toggle habilitado, o admin informado receba o email de boas-vindas automaticamente.

**Acceptance Criteria**:

1. WHEN `POST /admin/customers` receber `sendWelcomeEmail: true` + `firstAdminEmail` válido THEN sistema SHALL enviar email de boas-vindas ao endereço informado
2. WHEN `POST /admin/customers` receber `sendWelcomeEmail: false` THEN sistema SHALL NÃO enviar email
3. WHEN envio de email falhar THEN sistema SHALL logar o erro mas NÃO bloquear a criação do cliente
4. WHEN frontend submeter o formulário THEN TenantsProvider SHALL incluir `first_admin_name`, `first_admin_email` e `send_welcome_email` no corpo do POST

**Independent Test**: Criar cliente com toggle on → verificar que o email é enviado ao endereço informado.

---

### P1: Validação condicional dos campos de admin ⭐ MVP

**User Story**: Como MJV admin, quero que nome e email do admin sejam obrigatórios somente quando o toggle de email estiver habilitado.

**Acceptance Criteria**:

1. WHEN `sendWelcome = true` THEN campos "Nome do admin" e "Email do admin" SHALL ser obrigatórios (botão Adicionar desabilitado se vazios)
2. WHEN `sendWelcome = false` THEN campos "Nome do admin" e "Email do admin" SHALL ser opcionais (cliente pode ser criado sem eles)
3. WHEN `sendWelcome` muda de `true` para `false` THEN sistema SHALL remover o indicador visual de obrigatoriedade (*) dos campos

**Independent Test**: Desabilitar toggle → tentar submeter sem admin email → deve criar com sucesso.

---

## Edge Cases

- WHEN `firstAdminEmail` é inválido com toggle on THEN backend SHALL retornar 400 (validação Zod)
- WHEN `firstAdminEmail` está presente mas toggle off THEN backend SHALL persistir os campos mas NÃO enviar email
- WHEN SES não está configurado (dev local) THEN sistema SHALL logar o erro silenciosamente

---

## Requirement Traceability

| Requirement ID | Story | Status |
|---|---|---|
| CWE-01 | P1: Frontend envia campos admin no POST | Verified |
| CWE-02 | P1: Backend DTO aceita e valida campos admin (Zod superRefine condicional) | Verified |
| CWE-03 | P1: UseCase envia email quando sendWelcomeEmail=true | Verified |
| CWE-04 | P1: MailerService criado no api-app (nodemailer/SMTP, padrão api-auth) | Verified |
| CWE-05 | P1: Validação condicional no frontend | Verified |
| CWE-06 | P1: Testes unitários — 10 cenários cobrindo envio, omissão e falha | Verified |
| CWE-07 | P1: Conteúdo do email buscado de `email_messages` via `GetMessageUseCase` | Verified |
| CWE-08 | P1: Auditoria em `internal_audits` — sucesso (`info`) e falha (`error`) | Verified |
| CWE-09 | Bug fix: `firstAdminName`/`firstAdminEmail` persistidos no bloco `create` do upsert | Verified |

## Success Criteria

- [x] Criar cliente com toggle on → admin recebe email de boas-vindas
- [x] Criar cliente com toggle off → nenhum email enviado
- [x] Criar cliente com toggle off e campos admin vazios → criação bem-sucedida
- [x] Testes unitários passando (10/10)
- [x] Falha no envio não bloqueia a criação do cliente
- [x] Resultado do envio visível em `internal_audits`
