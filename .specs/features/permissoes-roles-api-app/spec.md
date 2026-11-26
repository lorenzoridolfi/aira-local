# Permissões por role no `api-app` (RBAC end-to-end) Specification

> **Origem:** matriz de permissões preenchida em `docs/seguranca/matriz-permissoes-api-app.md` (45 endpoints, 12 controllers).
> **Predecessora:** `.specs/features/auth-roles-keycloak-fixes/` — que deixou explicitamente **fora de escopo** o "hardening de rotas não-admin (`workspaces`, `uploads`)". Esta spec resolve exatamente esse débito.
> **Arquitetura alvo:** `api-gateway` valida o **JWT** (Keycloak); `api-app` valida **apenas roles** propagadas pelo gateway.

## Problem Statement

O `api-app` está com a autorização **inconsistente e divergente da arquitetura alvo**:

1. **Validação de JWT no lugar errado.** O `JwtAuthGuard` global (`app.module.ts:46`) **revalida a assinatura/issuer/allowlist** do token em cada request. No modelo alvo essa responsabilidade é exclusiva do `api-gateway`; o `api-app` deve **confiar no gateway** e checar somente roles (lidas do header propagado `x-app-roles`).
2. **15 endpoints de domínio abertos.** As seções 8–11 da matriz (`uploads`, `workspaces`, `workspaces/.../members`, `workspaces/.../documents`) estão `@Public()` — **sem nenhuma role** — com bypass temporário de dev (`DEFAULT_DEV_TENANT_ID`, comentários `TODO: TEMPORARY BYPASS`).
3. **`x-tenant-id` com fallback inseguro.** Os controllers de workspace resolvem o tenant por header com **fallback para um tenant de dev** quando ausente — qualquer request sem header opera sobre o tenant default.
4. **Roles dos endpoints admin desalinhadas da matriz.** Após o preenchimento, alguns endpoints mudam de role (ver "Divergências da proteção atual").
5. **`/internal/*` exposto.** Endpoints service-to-service (`/internal/users/provision`, `/internal/documents/upload`) são `@Public` e não têm bloqueio de exposição externa no gateway.

A matriz preenchida pelo time é a fonte de verdade desta spec (reproduzida em "Matriz autoritativa").

## Goals

- [ ] `api-app` deixa de revalidar o JWT: o guard global passa a **derivar roles de `x-app-roles`** (CSV propagado pelo gateway) e exige `x-tenant-id`, sem `jwtVerify`. *(ARP-01)*
- [ ] **Todo** request (exceto `@Public`) exige `x-tenant-id`; o fallback `DEFAULT_DEV_TENANT_ID` é **removido**. *(ARP-02)*
- [ ] Endpoints admin recebem as roles **exatas da matriz** (incl. as divergências do estado atual). *(ARP-03)*
- [ ] Os 15 endpoints de domínio (`uploads`, `workspaces`, `members`, `documents`) deixam de ser `@Public` e passam a exigir as roles da matriz. *(ARP-04)*
- [ ] `/internal/*` permanece sem role de usuário, mas o `api-gateway` **não expõe** `/internal/*` para fora. *(ARP-05)*
- [ ] `GET /health` permanece público. *(ARP-06)*
- [ ] Cobertura de testes (unit + e2e) refletindo a matriz: cada grupo de roles é exercitado (permitido x 403). *(ARP-07)*

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Validação de JWT / assinatura no `api-app` | Movida **para fora** por decisão (responsabilidade do gateway). Esta spec **remove** essa validação do api-app, não a aprimora. |
| Pacote `@aira/auth` compartilhado (guard/`requireRoles` reutilizável) | Continua fora de escopo (como na spec predecessora); a duplicação gateway↔api-app segue aceita. |
| Autorização **por tenant/ownership** (ex.: customer-admin só enxerga o próprio cliente) | Esta spec entrega **RBAC por role**; regras de escopo por tenant/recurso são feature à parte. A exceção já existente (`callerRole` em customer-members) é preservada, não ampliada. |
| `api-personas-sinteticas-quali` | Tem matriz própria (`docs/seguranca/matriz-permissoes-api-personas.md`); ainda é skeleton (só `/health`). Tratada em spec separada. |
| Provisionar/alterar roles no Keycloak | Aditivo apenas ([[feedback_keycloak_no_delete]]); as 4 roles já existem (`APP_ROLES`). |

---

## Matriz autoritativa (estado alvo)

> Roles: `mjv-admin` (MA), `mjv-member` (MM), `customer-admin` (CA), `customer-member` (CM). OR-match.

| # | Método | Path | Roles alvo |
|---|--------|------|------------|
| 1 | GET | `/health` | **público** |
| 2–5 | * | `/admin/email-scenarios` (list/create/update/delete) | MA |
| 6–8 | * | `/admin/email-messages` (get/upsert/reset) | MA |
| 9 | GET | `/admin/customers` | MA, MM |
| 10 | POST | `/admin/customers` | MA |
| 11 | POST | `/admin/customers/:id/plan` | MA |
| 12 | PATCH | `/admin/customers/:id` | MA |
| 13 | PATCH | `/admin/customers/:id/disable` | MA |
| 14 | GET | `/admin/plans` | MA |
| 15 | POST | `/admin/plans` | MA |
| 16 | PATCH | `/admin/plans/:id` | MA |
| 17 | GET | `/admin/customers/:customerId/members` | MA, MM, CA |
| 18 | POST | `/admin/customers/:customerId/members/invite` | MA, MM, CA |
| 19 | PATCH | `/admin/customers/:customerId/members/:memberId/role` | MA, MM, CA |
| 20 | DELETE | `/admin/customers/:customerId/members/:memberId` | MA, MM, CA |
| 21 | PATCH | `/admin/customers/:customerId/members/:memberId/disable` | MA, MM, CA |
| 22 | PATCH | `/admin/customers/:customerId/members/:memberId/enable` | MA, MM, CA |
| 23 | GET | `/admin/customers/:customerId/mjv-members` | MA |
| 24 | POST | `/admin/customers/:customerId/mjv-members` | MA |
| 25 | GET | `/admin/mjv-members` | MA |
| 26–30 | * | `/uploads/*` (initiate/part/complete/abort/status) | MA, MM, CA, CM |
| 31–35 | * | `/workspaces` + `/workspaces/:id` (CRUD) | MA, MM, CA, CM |
| 36–39 | * | `/workspaces/:workspaceId/members/*` | MA, MM |
| 40–43 | * | `/workspaces/:workspaceId/documents/*` | MA, MM, CA, CM |
| 44 | POST | `/internal/users/provision` | interno (sem role; gateway bloqueia externo) |
| 45 | POST | `/internal/documents/upload` | interno (sem role; gateway bloqueia externo) |

### Divergências da proteção atual ⚠️ (verificar impacto no frontend)

Estas linhas **mudam** o comportamento atual e podem afetar telas existentes — validar na execução:

| # | Endpoint | Atual | Alvo | Efeito |
|---|----------|-------|------|--------|
| 9 | GET `/admin/customers` | MA | **MA, MM** | amplia (mjv-member passa a listar clientes) |
| 14 | GET `/admin/plans` | MA, MM | **MA** | **restringe** — remove mjv-member (o código comenta que mjv-member usa a lista de planos na criação de tenant/telas de membro) |
| 17–20 | customer-members (list/invite/role/remove) | MA, CA | **MA, MM, CA** | amplia (mjv-member entra) |
| 21–22 | customer-members disable/enable | MA | **MA, MM, CA** | amplia (mjv-member + customer-admin passam a desativar/reativar membros) |
| 25 | GET `/admin/mjv-members` | MA, MM | **MA** | **restringe** — remove mjv-member (há a feature `visualizacoes-membro-mjv`) |

---

## User Stories

### P1: api-app confia no gateway e valida só roles ⭐ MVP

**User Story**: Como **api-app**, quero que o guard global **não revalide o JWT**, e sim derive `req.user.roles` do header **`x-app-roles`** (CSV propagado pelo gateway) e exija `x-tenant-id`, para alinhar à arquitetura (gateway = autenticação, app = autorização por role).

**Why P1**: É a fundação — sem o contexto de roles vindo do header, nenhum `@Roles` funciona após remover o `jwtVerify`.

**Acceptance Criteria**:
1. WHEN um request não-`@Public` chega sem `x-tenant-id` THEN o api-app SHALL responder **401/400** (sem fallback de tenant). *(ARP-01, ARP-02)*
2. WHEN o gateway propaga `x-app-roles` THEN o guard SHALL popular `req.user.roles` com o CSV (split/trim/dedupe). *(ARP-01)*
3. WHEN não há `x-app-roles` THEN `req.user.roles = []` → rota protegida responde **403**. *(ARP-01)*
4. WHEN o request é não-`@Public` THEN o api-app **NÃO** SHALL executar `jwtVerify`/JWKS (a validação de assinatura sai do api-app). *(ARP-01)*
5. WHEN headers `x-app-roles`/`x-tenant-id` chegam ao gateway vindos do cliente THEN seguem sendo deletados/redefinidos pelo gateway (invariante preservada — `tenant-context.ts`). *(ARP-01)*

**Independent Test**: request com `x-app-roles: mjv-admin` + `x-tenant-id: t1` → rota MA = 200; sem `x-tenant-id` → 401; sem `x-app-roles` → 403.

---

### P1: Fechar os 15 endpoints de domínio (@Public → roles) ⭐ MVP

**User Story**: Como **api-app**, quero remover `@Public()` de `uploads`, `workspaces`, `workspace-members` e `workspace-documents` e aplicar as roles da matriz, para que rotas de negócio não fiquem abertas.

**Why P1**: Hoje são 15 rotas **sem autenticação nenhuma** — superfície de risco direta.

**Acceptance Criteria**:
1. WHEN qualquer rota de `uploads`/`workspaces`/`documents` recebe request sem role compatível THEN SHALL responder **403**. *(ARP-04)*
2. WHEN o request tem uma das roles da matriz para aquela rota THEN SHALL prosseguir. *(ARP-04)*
3. WHEN `/workspaces/:workspaceId/members/*` é chamado THEN SHALL aceitar **somente** `mjv-admin`/`mjv-member`. *(ARP-04)*
4. WHEN `uploads`/`workspaces`/`documents` são chamados THEN SHALL aceitar as **4 roles**. *(ARP-04)*
5. WHEN o `@Public()` é removido THEN o `DEFAULT_DEV_TENANT_ID`/`resolveTenantId` (bypass) SHALL ser removido e o `tenantId` vem do `x-tenant-id` exigido. *(ARP-02, ARP-04)*

**Independent Test**: `GET /workspaces` sem header → 401 (hoje 200); com `x-app-roles: customer-member` + tenant → 200; `POST /workspaces/:id/members` com `customer-member` → 403.

---

### P1: Alinhar roles dos endpoints admin à matriz ⭐ MVP

**User Story**: Como **api-app**, quero ajustar os `@Roles(...)` dos controllers admin para refletir exatamente a matriz, incluindo as divergências, para que a autorização case com a decisão de produto.

**Acceptance Criteria**:
1. WHEN `GET /admin/customers` é chamado por `mjv-member` THEN SHALL **permitir** (antes: 403). *(ARP-03)*
2. WHEN `GET /admin/plans` é chamado por `mjv-member` THEN SHALL **bloquear** (antes: permitia). *(ARP-03)*
3. WHEN `GET /admin/mjv-members` é chamado por `mjv-member` THEN SHALL **bloquear** (antes: permitia). *(ARP-03)*
4. WHEN `disable`/`enable`/`invite`/`role`/`remove`/`list` de customer-members são chamados por `mjv-member` ou `customer-admin` THEN SHALL permitir conforme matriz (linhas 17–22). *(ARP-03)*
5. WHEN as mutações de `/admin/customers` (criar/plano/atualizar/disable) são chamadas por não-`mjv-admin` THEN SHALL bloquear. *(ARP-03)*
6. WHEN a regra de `callerRole` (customer-admin não promove além de mjv-member) já existe THEN SHALL ser **preservada** (não ampliar). *(ARP-03)*

**Independent Test**: matriz percorrida em e2e — cada linha admin testada com role permitida (200/2xx) e role negada (403).

---

### P2: `/internal/*` sem role e não exposto externamente

**User Story**: Como time, quero que `/internal/users/provision` e `/internal/documents/upload` continuem acessíveis service-to-service (sem role de usuário), mas o `api-gateway` **não roteie** `/internal/*` vindo de fora.

**Acceptance Criteria**:
1. WHEN `/internal/*` é chamado **através do gateway** (origem externa) THEN o gateway SHALL **rejeitar** (404/403). *(ARP-05)*
2. WHEN `/internal/*` é chamado service-to-service (rede interna, sem passar pelo gateway) THEN SHALL funcionar sem exigir `x-app-roles`/`x-tenant-id`. *(ARP-05)*
3. WHEN o api-app recebe `/internal/*` THEN a rota SHALL permanecer `@Public` (isenta do guard de roles e da exigência de tenant). *(ARP-05)*

**Independent Test**: chamada a `/internal/users/provision` pela rota pública do gateway → bloqueada; chamada direta ao serviço → 200.

---

### P2: Cobertura de testes da matriz

**User Story**: Como time, quero testes unit/e2e que exercitem cada grupo de roles, para travar a matriz contra regressões.

**Acceptance Criteria**:
1. WHEN a suite roda THEN cada grupo de roles (MA / MA,MM / MA,MM,CA / 4-roles / público) SHALL ter ao menos 1 teste de **permitido** e 1 de **negado (403)**. *(ARP-07)*
2. WHEN a exigência de `x-tenant-id` é violada THEN há teste cobrindo o **401/400**. *(ARP-02, ARP-07)*
3. WHEN o guard popula roles do header THEN há teste unit do parse de `x-app-roles` (CSV, vazio, espaços, duplicadas). *(ARP-01, ARP-07)*

**Independent Test**: `pnpm --filter api-app test` e e2e verdes, com casos por grupo de roles.

---

## Edge Cases

- WHEN `x-app-roles` vem vazio ou só com vírgulas/espaços THEN roles = `[]` → 403 em rota protegida. *(ARP-01)*
- WHEN `x-app-roles` traz role desconhecida (fora de `APP_ROLES`) THEN é ignorada (não casa com `@Roles`). *(ARP-01)*
- WHEN `/health` é chamado THEN nunca exige tenant/role (público). *(ARP-06)*
- WHEN um endpoint da matriz cobre as 4 roles mas o token só tem `customer-member` THEN permite (OR-match). *(ARP-04)*
- WHEN o frontend de telas que dependiam de `mjv-member` em `GET /admin/plans` ou `GET /admin/mjv-members` chamar pós-deploy THEN tomará **403** — risco de regressão a validar antes do merge (ver Divergências). *(ARP-03)*
- WHEN `customer-admin` tenta promover membro além de `mjv-member` via `PATCH .../role` THEN segue **bloqueado** pela regra de `callerRole` (não ampliar). *(ARP-03)*

---

## Requirement Traceability

| Requirement ID | Story | Fonte (matriz) | Status |
| -------------- | ----- | -------------- | ------ |
| ARP-01 | P1: confiar no gateway / roles via header | Q1 = Sim | Verified |
| ARP-02 | P1: exigir x-tenant-id (sem fallback) | Q3 | Verified |
| ARP-03 | P1: alinhar admin à matriz | Seções 2–7 | Verified |
| ARP-04 | P1: fechar 15 rotas de domínio | Seções 8–11 | Verified |
| ARP-05 | P2: internos sem role + bloqueio no gateway | Q4 = Bloquear externamente | Verified |
| ARP-06 | (transversal) health público | Seção 1 | Verified |
| ARP-07 | P2: cobertura de testes da matriz | — | Verified |

**ID format:** `ARP-[NUMBER]` (Api-app Roles & Permissions)
**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Success Criteria

- [ ] Nenhuma rota do `api-app` fica `@Public` exceto `/health` e `/internal/*`.
- [ ] `api-app` não executa `jwtVerify` em nenhuma rota — roles vêm de `x-app-roles`.
- [ ] Todo request protegido sem `x-tenant-id` → 401/400; sem role compatível → 403.
- [ ] Cada um dos 45 endpoints responde conforme a "Matriz autoritativa".
- [ ] As 5 divergências da proteção atual foram conscientemente validadas contra o uso real do frontend antes do merge.
- [ ] `/internal/*` não é alcançável pela superfície externa do gateway.
- [ ] Suites unit + e2e do `api-app` verdes, cobrindo cada grupo de roles (permitido x 403).
