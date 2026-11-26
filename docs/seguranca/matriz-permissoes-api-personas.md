# Matriz de permissões — `api-personas-sinteticas-quali-legacy` (api-personas)

> Documento de trabalho para **definir as roles autorizadas por endpoint**.
> Preencha a coluna **`Roles autorizadas`** e devolva para aplicarmos as correções.

## Como preencher

- Roles válidas: `mjv-admin`, `mjv-member`, `customer-admin`, `customer-member`
- **`all`** = as 4 roles acima.
- **`público`** = sem token/role (ex.: health check).
- Múltiplas roles separadas por vírgula.

## Estado atual ⚠️

Esta API está em **estágio inicial (skeleton)**. Stack: **Python / FastAPI** (não é NestJS como o `api-app`).

- **Único endpoint real hoje: `GET /health`.**
- **Ainda NÃO há validação de roles.** O middleware `tenant_context.py` apenas:
  - exige a presença do header **`x-tenant-id`** (responde `401 MISSING_TENANT` se ausente);
  - lê `x-user-id` para o contexto da request;
  - **não lê nem valida `x-app-roles`** — nenhuma checagem de perfil é feita.
- Caminhos isentos do middleware: `/health`, `/docs`, `/openapi.json`, `/redoc`.

## Arquitetura de autenticação (alvo)

| Camada | Responsabilidade |
|---|---|
| **`api-gateway`** | Valida o **JWT** no Keycloak e propaga os claims via headers: `x-tenant-id`, `x-app-roles` (CSV das roles), `x-user-id`. |
| **`api-personas`** | Valida **apenas as roles** — deve ler o header **`x-app-roles`** e checar contra as roles exigidas pelo endpoint. |

> **Convenção do gateway** (`apps/api-gateway/src/plugins/auth.helpers.ts`): as roles vão no header **`x-app-roles`** como CSV (ex.: `mjv-admin,mjv-member`). É esse header que o `api-personas` deve consumir para autorização — espelhando o que o `AdminRoleGuard` faz no `api-app` com `req.user.roles`.

---

## Endpoints atuais

Arquivo: `app/main.py`

| # | Método | Path | Descrição | Proteção atual | Roles autorizadas |
|---|--------|------|-----------|----------------|-------------------|
| 1 | GET | `/health` | Health check do serviço | Isento do middleware (`público`) | |

---

## Endpoints planejados (a confirmar)

> A API ainda não expõe rotas de negócio (geração/consulta de personas sintéticas). Quando forem criadas, definir as roles aqui. Sugestões de placeholder para você confirmar/ajustar os paths e preencher as roles:

| # | Método | Path (sugerido) | Descrição (sugerida) | Roles autorizadas |
|---|--------|------------------|----------------------|-------------------|
| 2 | POST | `/personas` _(?)_ | Gera/cria persona sintética | |
| 3 | GET | `/personas` _(?)_ | Lista personas | |
| 4 | GET | `/personas/:id` _(?)_ | Obtém persona | |

> ⚠️ Esses paths são **chutes** — não existem no código. Me informe os endpoints reais que essa API terá (ou se ainda não estão definidos) que eu ajusto a tabela.

---

## Pontos de atenção (precisam de decisão)

1. **Validação de roles não implementada.** O middleware só checa `x-tenant-id`. Para aplicar a matriz, será preciso adicionar leitura e validação de **`x-app-roles`** (uma dependência/guard de roles por rota no FastAPI).

2. **Endpoints de negócio inexistentes.** Hoje só há `/health`. A matriz de fato só faz sentido quando os endpoints de personas existirem — me passe a lista deles (ou o backlog correspondente).

3. **`tenant_id` e `user_id`.** Já vêm do gateway via header e ficam em `request.state`. Ao implementar roles, usar `x-app-roles` da mesma origem (gateway), nunca confiar em header vindo direto do cliente.

---

**Total atual: 1 endpoint** (`/health`). Endpoints de negócio ainda não implementados.
