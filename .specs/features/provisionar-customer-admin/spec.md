# Spec: Provisionar customer-admin a partir de first_admin_email/first_admin_name

**ID:** PROV-CA  
**Status:** Ready  
**Escopo:** Large — 2 serviços (api-auth + api-app), schema migration, data migration, email

---

## Contexto

A tabela `tenants` possui dois campos legados — `first_admin_name` e `first_admin_email` — usados historicamente para registrar quem seria o admin inicial de cada cliente. Esses dados nunca geraram usuários reais no sistema. O objetivo desta feature é:

1. Transformar esses dados em usuários reais (Keycloak + tabela `users`)
2. Enviar email de boas-vindas com senha temporária e link de redefinição
3. Remover os campos legados da tabela e de toda a codebase

---

## Requisitos

| ID | Requisito |
|----|-----------|
| PROV-CA-R1 | Para cada tenant com `first_admin_email` preenchido, criar um usuário no Keycloak (sem SSO Google) |
| PROV-CA-R2 | Atribuir role `customer-admin` ao usuário criado no Keycloak (realm role + client role, via `ensureUserRole` existente) |
| PROV-CA-R3 | Criar registro `User` na tabela `users` com `keycloakId`, `tenantId`, `email`, `name`, `appRole = 'customer-admin'` |
| PROV-CA-R4 | O provisionamento deve ser idempotente: se o usuário já existir no Keycloak (por email), retorna o id existente; se já existir no banco (tenantId + email), retorna status 'existing' e pula o email |
| PROV-CA-R5 | Tenants sem `first_admin_email` são silenciosamente ignorados |
| PROV-CA-R6 | Um endpoint interno (`POST /internal/migrate/tenant-admins`) permite disparar o provisionamento em lote, protegido por `x-internal-token` |
| PROV-CA-R7 | O endpoint retorna um relatório por tenant: `{ provisioned, skipped, errors }` |
| PROV-CA-R8 | Após execução confirmada da migração, dropar `first_admin_name` e `first_admin_email` da tabela `tenants` e remover todas as referências no código |
| PROV-CA-R9 | A criação futura de clientes (`CreateCustomerUseCase`) NÃO deve mais aceitar `firstAdminName`/`firstAdminEmail` após a limpeza |
| PROV-CA-R10 | Gerar uma senha temporária segura (≥8 chars, ≥2 maiúsculas, ≥2 números, sem chars ambíguos) e defini-la no Keycloak via `setUserPassword` |
| PROV-CA-R11 | Gerar token de redefinição de senha (via infraestrutura existente do `ForgotPasswordUseCase`: `IPasswordResetTokenPort.save`) e construir o link `${FRONTEND_URL}/forgot-password?token=...` |
| PROV-CA-R12 | Buscar conteúdo do email no banco de dados via `GetMessageUseCase` com cenário `onboarding.invite.customer_admin` e locale `pt-BR` |
| PROV-CA-R13 | Renderizar o email com as substituições: `{{nome_admin}}`, `{{nome_cliente}}`, `{{senha_temporaria}}`, `{{link_redefinir_senha}}` |
| PROV-CA-R14 | Enviar email de boas-vindas via `IMailerService.sendWelcomeEmail` apenas quando status = 'created' (skip se 'existing') |
| PROV-CA-R15 | Atualizar o conteúdo padrão (`SCENARIO_DEFAULTS`) do cenário `onboarding.invite.customer_admin` com copy rica: saudação, nome da empresa, senha temporária em destaque, botão CTA linkando para redefinição de senha, aviso de expiração de token |

---

## Ordem de Execução (Crítica)

```
Phase A — Código (não quebra nada, colunas ainda existem)
  T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8

Phase B — Data Migration (executar manualmente após deploy de Phase A)
  Chamar: POST /internal/migrate/tenant-admins com x-internal-token
  Verificar: relatório com todos os tenants provisionados + emails enviados

Phase C — Limpeza de Schema (só após Phase B confirmada)
  T9 → T10
```

---

## Fora de Escopo

- Alterações no frontend (a tela `/forgot-password?token=...` já existe)
- Email de confirmação após redefinição de senha
- Internacionalização do email de boas-vindas (apenas pt-BR na primeira versão)
