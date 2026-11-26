# Correções de Auth/Roles Keycloak (pós code-review) Specification

> **Origem:** code-review high-effort da feature `auth-roles-keycloak-nativas` (10 findings + cleanups).
> **Decisões de gray areas:** ver `context.md` (C-FIX-01 a C-FIX-07).
> **Predecessora:** `.specs/features/auth-roles-keycloak-nativas/` (spec/design/tasks).

## Problem Statement

A feature `auth-roles-keycloak-nativas` passou nos testes unit/e2e, mas o code-review revelou que **nenhum
teste exercitou um token real** — o `jose` foi totalmente mockado. Contra os tokens que o sistema de fato
emite, a feature **não funciona e introduz um bug de segurança**:

1. **Escalonamento de privilégio (regressão):** o gateway passou a deletar o header `x-app-role` (singular),
   mas o `customer-members.controller` ainda lê esse header para `callerRole` → `callerRole` vira `''` e a
   regra que impede um `customer-admin` de promover membros além de `mjv-member` **deixa de valer**.
2. **Auth quebrada ponta-a-ponta:** a autorização lê `resource_access.nest-app.roles` e valida `azp/aud===nest-app`,
   mas os tokens reais são emitidos pelo client **`aira-auth`** (`azp=aira-auth`) e carregam as roles em
   **`realm_access.roles`** — logo todo request autenticado tomaria **401** (gateway) / **403** (api-app).
3. **Issuer interno vs público:** `iss` é validado contra `KEYCLOAK_BASE_URL` interno; o token traz o issuer
   **público** (realm real `MJV-Aira-dev`) → rejeição de todos os tokens.

Além disso: o `JwtAuthGuard` do api-app não fixa o algoritmo (RS256), o provisionamento de roles pode
**derrubar o login**, tokens válidos pré-deploy tomam 403 em massa, há controllers admin **sem guard**, e o
client `nest-app` dev tem secret default inseguro.

## Goals

- [ ] Eliminar o escalonamento de privilégio: `callerRole` deriva do **token** (não do header deletado). *(KCF-01)*
- [ ] Autorização funciona contra os tokens reais: roles lidas da **união** `realm_access.roles` ∪
      `resource_access[client].roles`; binding de client por **allowlist** de `azp`/`aud`. *(KCF-02, KCF-03)*
- [ ] `iss`/JWKS validados contra o **issuer público** configurável (realm alvo `MJV-Aira-dev`). *(KCF-04)*
- [ ] `JwtAuthGuard` fixa `algorithms: ['RS256']` (paridade com o gateway). *(KCF-05)*
- [ ] Provisionamento de role no login é **não-fatal**. *(KCF-06)*
- [ ] Auth deixa de ser opt-in por-controller: guard base/global + controllers admin de email protegidos. *(KCF-07)*
- [ ] Client `nest-app` dev sem secret default inseguro / sem over-provisioning. *(KCF-08)*
- [ ] Default de role não depende de ordenação de array. *(KCF-10)*
- [ ] Sem round-trips Keycloak redundantes no login. *(KCF-11)*
- [ ] **Verificação com token real** do `MJV-Aira-dev` confirma azp/aud/claims antes de fechar. *(KCF-09)*

## Out of Scope

| Feature | Motivo |
| ------- | ------ |
| Pacote `@aira/auth` compartilhado (extração de roles + `requireRoles` reutilizável) | Continua fora de escopo (era out-of-scope na spec anterior); a duplicação gateway↔api-app é aceita por ora. |
| Hardening de rotas **não-admin** (`workspaces`, `uploads`) | Esta spec adota guard base + fecha os controllers **admin**; rotas de negócio não-admin seguem como estão (decisão de produto sobre intencionalidade). |
| Remover o atributo/mapper `app_role` do Keycloak | Aditivo apenas ([[feedback_keycloak_no_delete]]); paramos de ler, não removemos. |
| Provisionar roles/clients no `MJV-Aira-dev` | Operação no Keycloak compartilhado (VPN); a spec entrega o código + a verificação, não o provisionamento manual lá. |

---

## User Stories

### P1: Corrigir o escalonamento de privilégio (callerRole) ⭐ MVP

**User Story**: Como **api-app**, quero que `callerRole` venha das roles do **token validado** (não de um header
que o gateway deleta), para que a regra de privilégio do `customer-admin` volte a valer.

**Why P1**: Bug de **segurança** ativo (escalonamento) introduzido pela feature anterior.

**Acceptance Criteria**:
1. WHEN `invite()`/`updateMemberRole()` do `customer-members.controller` executam THEN `callerRole` SHALL derivar
   de `req.user.roles` (populado pelo `JwtAuthGuard`), não de `req.headers['x-app-role']`. *(KCF-01)*
2. WHEN um `customer-admin` tenta definir um papel ≠ `mjv-member` THEN o sistema SHALL bloquear
   (`MemberRoleForbiddenError`), como antes da regressão. *(KCF-01)*
3. WHEN um `mjv-admin` define qualquer papel válido THEN SHALL ser permitido. *(KCF-01)*

**Independent Test**: Token de `customer-admin` → `PATCH …/role {role:'customer-admin'}` → **403/Forbidden**;
token de `mjv-admin` → mesma chamada → permitido.

---

### P1: Autorização funciona contra os tokens reais (união de roles nativas) ⭐ MVP

**User Story**: Como **gateway** e **api-app**, quero extrair as roles da **união** `realm_access.roles` ∪
`resource_access[KEYCLOAK_CLIENT_ID].roles`, para que a autorização funcione independentemente de o realm
emitir as Aira-roles como realm roles ou client roles.

**Why P1**: Sem isto, todo request autenticado falha (roles vazias → 403) — a feature não funciona.

**Acceptance Criteria**:
1. WHEN o token contém `realm_access.roles` com uma role exigida THEN o api-app SHALL autorizar (OR). *(KCF-02)*
2. WHEN o token contém `resource_access[client].roles` com uma role exigida THEN o api-app SHALL autorizar (OR). *(KCF-02)*
3. WHEN o gateway propaga `x-app-roles` THEN SHALL usar a **mesma união** de fontes. *(KCF-02)*
4. WHEN o token não contém nenhuma das fontes THEN roles = `[]` → 403 em rota protegida. *(KCF-02)*

**Independent Test**: token com `realm_access.roles=['mjv-admin']` (sem `resource_access`) → rota `mjv-admin` → 200.

---

### P1: Binding de client por allowlist de azp/aud ⭐ MVP

**User Story**: Como **gateway** e **api-app**, quero aceitar o token quando seu `azp` (ou algum `aud`) está numa
**allowlist configurável** de clients, para não rejeitar os emissores reais (`aira-auth`) mantendo o endurecimento.

**Why P1**: O check rígido `azp===nest-app` rejeita (401) todo token legítimo (azp=aira-auth).

**Acceptance Criteria**:
1. WHEN `azp` do token ∈ allowlist OU `aud` intersecta a allowlist THEN o token SHALL ser aceito. *(KCF-03)*
2. WHEN `azp`/`aud` não batem com nenhum client da allowlist THEN SHALL rejeitar com **401**. *(KCF-03)*
3. WHEN a allowlist é configurada por env THEN SHALL aceitar múltiplos clients (CSV). *(KCF-03)*

**Independent Test**: token `azp=aira-auth` com allowlist `aira-auth,nest-app` → aceito; token `azp=outro` → 401.

---

### P1: Issuer/JWKS público explícito ⭐ MVP

**User Story**: Como **gateway** e **api-app**, quero validar `iss` e buscar JWKS a partir do **issuer público**
configurável, para aceitar tokens do realm real (`MJV-Aira-dev`) cujo `iss` é o host público.

**Why P1**: Sem isto, `iss` interno ≠ `iss` do token → 401 em tudo.

**Acceptance Criteria**:
1. WHEN o issuer público está configurado THEN gateway e api-app SHALL validar `iss` e buscar JWKS contra
   `{issuer_público}/realms/{realm}`. *(KCF-04)*
2. WHEN `KEYCLOAK_REALM`/issuer apontam para `MJV-Aira-dev` THEN um token desse realm SHALL passar a validação de `iss`. *(KCF-04)*
3. WHEN o issuer público não é informado THEN SHALL cair no base URL (compat dev). *(KCF-04)*

**Independent Test**: token com `iss=https://key-cloak-dev.mjvmobile.com.br/realms/MJV-Aira-dev` e config equivalente → `iss` válido.

---

### P1: api-app fixa o algoritmo RS256 ⭐ MVP

**User Story**: Como **api-app**, quero que o `JwtAuthGuard` valide com `algorithms: ['RS256']`, para ter a mesma
robustez do gateway no ponto de autorização autoritativo.

**Acceptance Criteria**:
1. WHEN um token chega com `alg` ≠ RS256 THEN o `JwtAuthGuard` SHALL rejeitar com **401**. *(KCF-05)*
2. WHEN o token é RS256 válido THEN SHALL prosseguir. *(KCF-05)*

**Independent Test**: token HS256 direto no api-app → 401.

---

### P1: Verificação com token real do MJV-Aira-dev ⭐ MVP (gating)

**User Story**: Como time, quero **introspeccionar um token real** do `MJV-Aira-dev` (via VPN/staging) e confirmar
`iss`, `azp`, `aud` e onde estão as roles, para fixar a allowlist/realm/source com base em fato, não suposição.

**Why P1**: Toda a correção de auth depende do shape real do token, que **não é acessível** deste ambiente. Sem
esta verificação a feature continua "verde mas não validada".

**Acceptance Criteria**:
1. WHEN um token real do `MJV-Aira-dev` é introspeccionado THEN o resultado SHALL ser registrado (claims `iss`,
   `azp`, `aud`, `realm_access.roles`, `resource_access`) em `context.md`/STATE. *(KCF-09)*
2. WHEN os claims reais divergem das defaults (allowlist/realm/source) THEN a config SHALL ser ajustada para refletir o real. *(KCF-09)*
3. WHEN a verificação confirma a config THEN o gate de "auth funciona com token real" SHALL ser marcado. *(KCF-09)*

**Independent Test**: log/registro do `jwt decode` de um access token real do realm alvo, com a config ajustada.

> **Bloqueio conhecido:** este ambiente não alcança `key-cloak-dev.mjvmobile.com.br` (VPN-only). Executar via
> `! <comando>` na sessão (VPN ativa) ou em staging.

---

### P2: Provisionamento de role no login é não-fatal

**User Story**: Como **api-auth**, quero que falhas ao atribuir role no Keycloak durante `ensureUserRole` sejam
**logadas sem abortar** o login.

**Acceptance Criteria**:
1. WHEN `getClientUuid`/`ensureClientRoleExists`/`assignClientRole` falham THEN `ensureUserRole` SHALL logar
   (warn) e **não** lançar — o login prossegue. *(KCF-06)*
2. WHEN a atribuição de **realm role** (núcleo) falha THEN o comportamento SHALL permanecer o atual (decidir por task: manter fatal só p/ a realm role, client role sempre não-fatal). *(KCF-06)*

**Independent Test**: simular 403 do Admin API na atribuição de client role → login retorna sucesso; warn logado.

---

### P2: Guard base + fechar controllers admin de email

**User Story**: Como **api-app**, quero um guard de autenticação em nível de base/módulo com opt-out explícito,
e os controllers `admin/email-scenarios` e `admin/email-messages` protegidos, para que rotas admin não nasçam abertas.

**Acceptance Criteria**:
1. WHEN um controller admin não declara guard THEN SHALL herdar o guard de auth base (não ficar aberto). *(KCF-07)*
2. WHEN uma rota precisa ser pública THEN SHALL marcar opt-out explícito (`@Public`). *(KCF-07)*
3. WHEN `admin/email-scenarios`/`admin/email-messages` recebem request sem token válido THEN SHALL responder **401**. *(KCF-07)*

**Independent Test**: `GET /admin/email-scenarios` sem token → 401 (hoje é 200).

---

### P2: Client `nest-app` dev sem secret default inseguro

**User Story**: Como time, quero `KEYCLOAK_NEST_APP_CLIENT_SECRET` documentado e o client `nest-app` dev sem
capacidades desnecessárias, para não importar um secret `change-me-in-dev` em ambientes não-dev.

**Acceptance Criteria**:
1. WHEN o realm dev é importado THEN o secret do `nest-app` SHALL vir de `KEYCLOAK_NEST_APP_CLIENT_SECRET` (documentado em `.env.example`). *(KCF-08)*
2. WHEN o client `nest-app` é só resource-server/audience THEN `serviceAccountsEnabled`/`directAccessGrantsEnabled` SHALL ser removidos salvo uso comprovado. *(KCF-08)*

**Independent Test**: `grep KEYCLOAK_NEST_APP_CLIENT_SECRET .env.example` → presente; client sem service account no JSON.

---

### P2: Default de role robusto (sem índice de array)

**User Story**: Como dev, quero o default de role protegida referenciado por **nome** (`'mjv-admin'`), não por
`APP_ROLES[0]`, para que reordenar o enum não mude silenciosamente a proteção.

**Acceptance Criteria**:
1. WHEN o `AdminRoleGuard` aplica o default THEN SHALL usar um nome explícito (`'mjv-admin'`/constante nomeada). *(KCF-10)*
2. WHEN `APP_ROLES` é reordenado THEN o default SHALL permanecer `mjv-admin` (teste cobre). *(KCF-10)*

**Independent Test**: teste que reordena/mocka `APP_ROLES` e verifica que o default segue `mjv-admin`.

---

### P2: Sem round-trips Keycloak redundantes no login

**User Story**: Como **api-auth**, quero memoizar o UUID do client e remover o GET de releitura desnecessário,
para não pagar round-trips extras a cada primeiro login.

**Acceptance Criteria**:
1. WHEN `getClientUuid` é chamado repetidamente THEN o UUID (estático) SHALL ser memoizado por instância. *(KCF-11)*
2. WHEN `ensureClientRoleExists` cria a role THEN SHALL evitar o 3º GET de releitura (usar `{name}`). *(KCF-11)*

**Independent Test**: teste com `fetch` mockado conta as chamadas — UUID resolvido 1×; sem GET de releitura pós-create.

---

### P3: Limpezas do code-review

**User Story**: Como time, quero remover as pontas soltas apontadas, para reduzir confusão e superfície de erro.

**Acceptance Criteria** *(KCF-12)*:
1. Remover o fallback morto `req.headers['Authorization']` (Node normaliza p/ minúsculas).
2. Remover `trim()/filter` defensivo sobre roles já validadas do token (ou justificar).
3. De-duplicar `global-setup`/`load-env`/app-factory do e2e vs `test/integration` (helper único / `dotenv`).
4. `@Roles(...)` e mocks de teste referenciam o enum `AppRole`/`KEYCLOAK_CLIENT_ID`, não literais.
5. Reavaliar a propagação de `x-app-roles` agora sem consumidor de authz (remover ou documentar).

**Independent Test**: `grep` confirma ausência dos antipadrões; suites seguem verdes.

---

## Edge Cases

- WHEN o token tem roles em **ambas** as fontes THEN a união SHALL deduplicar (sem dupla contagem). *(KCF-02)*
- WHEN `azp` ausente mas `aud` contém um client da allowlist THEN SHALL aceitar. *(KCF-03)*
- WHEN o issuer público termina com `/` THEN a montagem do issuer SHALL normalizar (sem `//realms`). *(KCF-04)*
- WHEN o Keycloak Admin retorna 401/403 na atribuição de client role THEN login NÃO falha (warn). *(KCF-06)*
- WHEN `MJV-Aira-dev` emite roles só em `realm_access` THEN tokens **já válidos** continuam autorizando (resolve #6). *(KCF-02)*
- WHEN o gateway recebe `x-app-role`/`x-app-roles` forjados THEN continuam sendo deletados (invariante KCR-03 preservada). *(KCF-01)*

---

## Requirement Traceability

| Requirement ID | Story | Finding | Phase | Status |
| -------------- | ----- | ------- | ----- | ------ |
| KCF-01 | P1: callerRole do token | #1 | T4 (04aaa3f), T9 (9c0a2e4) | Verified |
| KCF-02 | P1: união de roles nativas | #2/#6 | T3,T4,T6,T7 | Verified* |
| KCF-03 | P1: allowlist azp/aud | #2 | T1,T3,T4,T6,T7 | Verified* |
| KCF-04 | P1: issuer público | #3 | T1,T3,T4,T6,T7 | Verified* |
| KCF-05 | P1: RS256 no api-app | #4 | T7 (5732d58) | Verified |
| KCF-09 | P1: verificação token real | #2 | T11 | **Pending (manual/VPN)** ⚠️ |
| KCF-06 | P2: provisionamento não-fatal | #5 | T5 (9142b90) | Verified |
| KCF-07 | P2: guard base + email-templates | #7 | T7,T10 (4a2e553) | Verified |
| KCF-08 | P2: secret/over-provisioning nest-app | #8 | T1,T2 (a91d661) | Verified |
| KCF-10 | P2: default de role nomeado | #9 | T8 (b5b9bbe) | Verified |
| KCF-11 | P2: round-trips redundantes | #10 | T5 (9142b90) | Verified |
| KCF-12 | P3: limpezas | cleanups | T8,T12 (70d6c28) | Verified |

**ID format:** `KCF-[NUMBER]` (Keycloak Fixes)
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 11/12 implementados e verificados (gateway 53, api-app 365 unit + 8 e2e, api-auth 45 — todos verdes).
**`Verified*` (KCF-02/03/04):** lógica implementada e coberta por unit/e2e **com tokens mockados**; a correção ponta-a-ponta contra um token **real** do `MJV-Aira-dev` é o gate **KCF-09 (pendente, VPN)** — sem ele, os defaults de allowlist/realm/issuer permanecem provisórios.

---

## Success Criteria

- [ ] Um `customer-admin` **não** consegue promover membro além de `mjv-member` (escalonamento fechado).
- [ ] Um usuário real autenticado (token do `MJV-Aira-dev`) acessa as rotas admin conforme suas roles — **verificado com token real**, não mock.
- [ ] Tokens válidos emitidos antes do deploy continuam autorizando (sem 403 em massa).
- [ ] Tokens não-RS256, de issuer errado, ou de client fora da allowlist → 401, em gateway **e** api-app.
- [ ] Uma falha de provisionamento no Keycloak **não** derruba o login.
- [ ] Nenhum controller admin fica sem guard; novos controllers admin herdam proteção por default.
- [ ] Nenhum secret default inseguro no client `nest-app`; default de role independe de ordenação do enum.
