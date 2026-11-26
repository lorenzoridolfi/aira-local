# Matriz de permissões — `api-app` (app-api)

> Documento de trabalho para **definir as roles autorizadas por endpoint**.
> Preencha a coluna **`Roles autorizadas`** de cada tabela e devolva para aplicarmos as correções nos guards.

## Como preencher

- Roles válidas (de `@aira/shared-types` → `APP_ROLES`):
  `mjv-admin`, `mjv-member`, `customer-admin`, `customer-member`
- Use **`all`** para liberar para as 4 roles acima.
- Use **`público`** se o endpoint não deve exigir token/role (ex.: health check).
- Separe múltiplas roles por vírgula. Ex.: `mjv-admin, customer-admin`.
- O guard faz **OR-match**: basta o token ter **uma** das roles listadas.

## Arquitetura de autenticação (alvo)

| Camada | Responsabilidade |
|---|---|
| **`api-gateway`** | Valida o **JWT** contra o Keycloak (assinatura RS256, issuer, allowlist de client). |
| **`api-app`** e **`api-personas-sinteticas-quali-legacy`** | Validam **apenas as roles** presentes no token (sem revalidar a assinatura). |

> ⚠️ **Estado atual divergente:** hoje o `api-app` registra `JwtAuthGuard` como guard **global** (`APP_GUARD` em `app.module.ts:46`) e **revalida o JWT** (assinatura, issuer, allowlist) em cada request. No modelo alvo, essa validação deve ficar só no `api-gateway`; o `api-app` deve confiar no gateway e checar somente roles. Esse ponto precisa de decisão (ver seção "Pontos de atenção").

## Legenda das colunas

- **Proteção atual**: o que o código aplica hoje (`@Public`, guard + roles).
- **Roles autorizadas**: 👉 **campo a preencher por você**.

---

## 1. Health / Infra

Controller: `app.controller.ts` — base `/` — `@Public()`

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 1 | GET | `/health` | Health check do serviço | `@Public` | |

---

## 2. Admin — Cenários de e-mail

Controller: `email-templates.controller.ts` (`EmailScenariosController`) — base `/admin/email-scenarios` — `AdminRoleGuard` + `@Roles('mjv-admin')`

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 2 | GET | `/admin/email-scenarios` | Lista cenários de e-mail | `mjv-admin` | `mjv-admin` |
| 3 | POST | `/admin/email-scenarios` | Cria cenário | `mjv-admin` | `mjv-admin` |
| 4 | PATCH | `/admin/email-scenarios/:id` | Pausa/atualiza cenário | `mjv-admin` | `mjv-admin` |
| 5 | DELETE | `/admin/email-scenarios/:id` | Remove cenário | `mjv-admin` | `mjv-admin` |

---

## 3. Admin — Mensagens de e-mail

Controller: `email-templates.controller.ts` (`EmailMessagesController`) — base `/admin/email-messages` — `AdminRoleGuard` + `@Roles('mjv-admin')`

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 6 | GET | `/admin/email-messages` | Obtém mensagem (`?scenario&locale`) | `mjv-admin` | `mjv-admin` |
| 7 | PUT | `/admin/email-messages` | Cria/atualiza mensagem (`?scenario&locale`) | `mjv-admin` | `mjv-admin` |
| 8 | DELETE | `/admin/email-messages/:scenario/:locale` | Reseta mensagem ao default | `mjv-admin` | `mjv-admin` |

---

## 4. Admin — Clientes (Customers)

Controller: `customers.controller.ts` — base `/admin/customers` — `AdminRoleGuard` (default `mjv-admin`)

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 9 | GET | `/admin/customers` | Lista clientes | `mjv-admin` | `mjv-admin` |
| 10 | POST | `/admin/customers` | Cria cliente | `mjv-admin` | `mjv-admin` |
| 11 | POST | `/admin/customers/:id/plan` | Atribui plano ao cliente | `mjv-admin` | `mjv-admin` |
| 12 | PATCH | `/admin/customers/:id` | Atualiza cliente | `mjv-admin` | `mjv-admin` |
| 13 | PATCH | `/admin/customers/:id/disable` | Desativa cliente | `mjv-admin` | `mjv-admin` |

---

## 5. Admin — Planos (Plans)

Controller: `plans.controller.ts` — base `/admin/plans` — `AdminRoleGuard` (default `mjv-admin`)

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 14 | GET | `/admin/plans` | Lista planos | `mjv-admin, mjv-member` | `mjv-admin` |
| 15 | POST | `/admin/plans` | Cria plano | `mjv-admin` | `mjv-admin` |
| 16 | PATCH | `/admin/plans/:id` | Atualiza plano | `mjv-admin` | `mjv-admin` |

---

## 6. Admin — Membros do cliente (Customer Members)

Controller: `customer-members.controller.ts` — base `/admin/customers` — `AdminRoleGuard` + `@Roles('mjv-admin','customer-admin')`

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 17 | GET | `/admin/customers/:customerId/members` | Lista membros do cliente | `mjv-admin, customer-admin` | `mjv-admin, mjv-member, customer-admin` |
| 18 | POST | `/admin/customers/:customerId/members/invite` | Convida membros | `mjv-admin, customer-admin` | `mjv-admin, mjv-member, customer-admin` |
| 19 | PATCH | `/admin/customers/:customerId/members/:memberId/role` | Altera role do membro | `mjv-admin, customer-admin` | `mjv-admin, mjv-member, customer-admin` |
| 20 | DELETE | `/admin/customers/:customerId/members/:memberId` | Remove membro | `mjv-admin, customer-admin` | `mjv-admin, mjv-member, customer-admin` |
| 21 | PATCH | `/admin/customers/:customerId/members/:memberId/disable` | Desativa membro | `mjv-admin` | `mjv-admin, mjv-member, customer-admin` |
| 22 | PATCH | `/admin/customers/:customerId/members/:memberId/enable` | Reativa membro | `mjv-admin` | `mjv-admin, mjv-member, customer-admin` |

---

## 7. Admin — Atribuições MJV (MJV Assignments)

Controller: `mjv-assignments.controller.ts` — base `/admin` — `AdminRoleGuard` (default `mjv-admin`)

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 23 | GET | `/admin/customers/:customerId/mjv-members` | Lista membros MJV de um cliente | `mjv-admin` | `mjv-admin` |
| 24 | POST | `/admin/customers/:customerId/mjv-members` | Adiciona membro MJV ao cliente | `mjv-admin` | `mjv-admin` |
| 25 | GET | `/admin/mjv-members` | Lista todos os membros MJV | `mjv-admin, mjv-member` | `mjv-admin` |

---

## 8. Uploads (multipart)

Controller: `uploads.controller.ts` — base `/uploads` — **`@Public()`** ⚠️ (sem role; usa header `x-tenant-id`)

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 26 | POST | `/uploads` | Inicia upload multipart | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 27 | PUT | `/uploads/:uploadId/parts/:partNumber` | Envia parte do arquivo | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 28 | POST | `/uploads/:uploadId/complete` | Finaliza upload | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 29 | DELETE | `/uploads/:uploadId` | Aborta upload | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 30 | GET | `/uploads/:uploadId` | Status do upload | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |

---

## 9. Workspaces

Controller: `workspaces.controller.ts` — base `/workspaces` — **`@Public()`** ⚠️ (usa header `x-tenant-id`, com bypass dev)

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 31 | POST | `/workspaces` | Cria workspace | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 32 | GET | `/workspaces` | Lista workspaces (paginado) | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 33 | GET | `/workspaces/:id` | Obtém workspace | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 34 | PUT | `/workspaces/:id` | Atualiza workspace | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 35 | DELETE | `/workspaces/:id` | Remove workspace | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |

---

## 10. Workspaces — Membros

Controller: `workspace-members.controller.ts` — base `/workspaces/:workspaceId/members` — **`@Public()`** ⚠️

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 36 | POST | `/workspaces/:workspaceId/members` | Adiciona membro ao workspace | `@Public` ⚠️ | `mjv-admin, mjv-member` |
| 37 | GET | `/workspaces/:workspaceId/members` | Lista membros do workspace | `@Public` ⚠️ | `mjv-admin, mjv-member` |
| 38 | PATCH | `/workspaces/:workspaceId/members/:userId` | Altera role do membro | `@Public` ⚠️ | `mjv-admin, mjv-member` |
| 39 | DELETE | `/workspaces/:workspaceId/members/:userId` | Remove membro | `@Public` ⚠️ | `mjv-admin, mjv-member` |

---

## 11. Workspaces — Documentos

Controller: `workspace-documents.controller.ts` — base `/workspaces/:workspaceId/documents` — **`@Public()`** ⚠️

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 40 | GET | `/workspaces/:workspaceId/documents` | Lista documentos (paginado) | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 41 | GET | `/workspaces/:workspaceId/documents/:id` | Obtém documento | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 42 | PATCH | `/workspaces/:workspaceId/documents/:id` | Renomeia documento | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |
| 43 | DELETE | `/workspaces/:workspaceId/documents/:id` | Remove documento | `@Public` ⚠️ | `mjv-admin, mjv-member, customer-admin, customer-member` |

---

## 12. Internos (service-to-service)

> Endpoints chamados por **outros serviços**, não pelo usuário final. Hoje `@Public()`.
> Em vez de role de usuário, normalmente exigem autenticação **interna** (rede privada, mTLS, API key ou header de serviço). Indique como devem ser tratados.

Controllers: `users.controller.ts` (`/internal/users`) e `documents.controller.ts` (`/internal/documents`) — **`@Public()`**

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 44 | POST | `/internal/users/provision` | Provisiona usuário (sync Keycloak → DB) | `@Public` (interno) | |
| 45 | POST | `/internal/documents/upload` | Upload de documento via stream (S3) | `@Public` (interno) | |

---

## Pontos de atenção (precisam de decisão)

1. **Validação de JWT no `api-app`.** Hoje o `JwtAuthGuard` global revalida assinatura/issuer/allowlist. No modelo alvo, isso fica só no `api-gateway` e o `api-app` valida **apenas roles**. Confirmar: removemos a validação de assinatura do `api-app` e deixamos só o `AdminRoleGuard`? 
- Resposta: Sim.

2. **Endpoints `@Public` de domínio (Workspaces, Uploads, Documents).** As seções 8–11 (15 endpoints) estão **abertas sem nenhuma role**. Provavelmente é um bypass temporário de desenvolvimento (há `DEFAULT_DEV_TENANT_ID` e comentários `TODO: TEMPORARY BYPASS`). Defina as roles para cada um — ao preencher, removeremos o `@Public` e aplicaremos o guard de roles. 
- Resposta: Definido

3. **Multi-tenant via `x-tenant-id`.** Os controllers de workspace resolvem o tenant por header com fallback para tenant de dev. Ao aplicar roles reais, o `tenantId` deverá vir do token (claim), não de header arbitrário.
- Resposta: Todos os headers devem conter o x-tentant-id

4. **Endpoints internos (seção 12).** Não recebem token de usuário. Decidir o mecanismo (rede privada / API key / header de serviço) — não é role de usuário.
- Resposta: Não há necessidade

5. **Roles desativadas hoje.** Nenhum endpoint do `api-app` usa `customer-member` atualmente. Se alguma tela de usuário final (não-admin) deve acessar a API, isso ainda não existe e precisará de novos endpoints/guards.
- Resposta: Preenchido nas matrizes acima.

---

**Total: 45 endpoints** distribuídos em 12 controllers.
