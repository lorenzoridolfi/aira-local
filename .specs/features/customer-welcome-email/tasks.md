# Tasks — Customer Welcome Email

## Task 1 — Backend: MailerService no api-app ✓ Done
**What**: Criar serviço de envio de email via SES no api-app (seguir padrão do api-auth)
**Where**:
- NEW `apps/api-app/src/infrastructure/mailer/ses-mailer.service.ts`
- NEW `apps/api-app/src/infrastructure/mailer/mailer.module.ts`
- `apps/api-app/src/config/env.ts` — adicionar `SES_FROM_EMAIL`, `SES_SMTP_HOST`, `SES_SMTP_PORT`, `SES_SMTP_USER`, `SES_SMTP_PASS`
**Reqs**: CWE-04
**Done when**: MailerService exporta método `sendWelcomeEmail({ to, subject, bodyHtml })` que envia via nodemailer/SMTP

---

## Task 2 — Backend: Expandir DTO de criação ✓ Done
**What**: Adicionar `firstAdminName`, `firstAdminEmail`, `sendWelcomeEmail` ao CreateCustomerSchema com `superRefine` condicional
**Where**: `apps/api-app/src/presentation/admin/customers/dto/create-customer.dto.ts`
**Reqs**: CWE-02
**Done when**: Schema valida que quando `sendWelcomeEmail=true`, `firstAdminEmail` é email válido e `firstAdminName` não está vazio

---

## Task 3 — Backend: UseCase envia email ✓ Done
**What**: Atualizar CreateCustomerUseCase para chamar MailerService quando `sendWelcomeEmail=true`
**Where**: `apps/api-app/src/application/customer/create-customer.usecase.ts`
**Depends on**: Task 1, Task 2, Task 8, Task 9
**Reqs**: CWE-03
**Done when**: Email enviado após salvar customer; falha de email não propaga exceção

---

## Task 4 — Backend: Registrar MailerModule no CustomersModule ✓ Done
**What**: Importar MailerModule em CustomersModule; injetar MailerService e GetMessageUseCase no UseCase
**Where**: `apps/api-app/src/presentation/admin/customers/customers.module.ts`
**Depends on**: Task 1, Task 3
**Reqs**: CWE-04
**Done when**: Módulo compila sem erro

---

## Task 5 — Frontend: Corrigir POST no TenantsProvider ✓ Done
**What**: Incluir `first_admin_name`, `first_admin_email`, `send_welcome_email` no corpo do POST
**Where**: `apps/web/src/providers/TenantsProvider.tsx`
**Reqs**: CWE-01
**Done when**: Corpo do POST contém os três campos

---

## Task 6 — Frontend: Validação condicional no CreateTenantModal ✓ Done
**What**: Tornar adminName/adminEmail obrigatórios apenas quando `sendWelcome=true`; ajustar label com/sem `*`
**Where**: `apps/web/src/features/tenants/components/CreateTenantModal.tsx`
**Reqs**: CWE-05
**Done when**: Com toggle off, form submete sem admin; com toggle on, campos são exigidos

---

## Task 7 — Testes: Atualizar spec do CreateCustomerUseCase ✓ Done
**What**: Adicionar casos de teste para envio/omissão de email, falha de mailer, falha de GetMessageUseCase
**Where**: `apps/api-app/src/application/customer/__tests__/create-customer.usecase.spec.ts`
**Depends on**: Task 3
**Reqs**: CWE-06
**Done when**: 10 testes passando — criação, slug, duplicata, email válido/omitido, template, exceções

---

## Task 8 — Backend: Conteúdo do email via GetMessageUseCase ✓ Done
**What**: Substituir conteúdo hardcoded por template buscado de `email_messages` via `GetMessageUseCase` (scenario `onboarding.invite.customer_admin`, locale `pt-BR`); substituir `{{nome_cliente}}` pelo nome real do cliente
**Where**: `apps/api-app/src/application/customer/create-customer.usecase.ts`
**Reqs**: CWE-07
**Done when**: Subject e bodyHtml do email vêm do banco; fallback ao `SCENARIO_DEFAULTS` caso ausente

---

## Task 9 — Backend: Auditoria do resultado do envio ✓ Done
**What**: Salvar `InternalAudit` após tentativa de envio — sucesso (`severity: 'info'`) ou falha (`severity: 'error'`); detail inclui destinatário, nome do cliente e (em caso de erro) a mensagem de erro
**Where**: `apps/api-app/src/application/customer/create-customer.usecase.ts`
**Reqs**: CWE-08
**Done when**: Registro aparece em `internal_audits` após criação de cliente com toggle on

---

## Task 10 — Bug fix: persistência de firstAdminEmail/Name no repositório ✓ Done
**What**: Adicionar `firstAdminName` e `firstAdminEmail` ao bloco `create` do upsert (estavam só no `update`)
**Where**: `apps/api-app/src/infrastructure/persistence/prisma-customer.repository.ts`
**Reqs**: CWE-09
**Done when**: Campos aparecem no banco após `POST /admin/customers` (verificado via query direta)

---

## Ordem de execução

Tasks 1 e 2 podem ser feitas em paralelo.
Task 8 independente — pode ser paralela com 1 e 2.
Task 10 independente — bug fix isolado no repositório.
Task 3 depende de 1, 2 e 8.
Task 9 depende de 3.
Task 4 depende de 3.
Tasks 5, 6 são independentes do backend.
Task 7 depende de 3 e 9.
