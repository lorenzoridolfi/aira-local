# Roles Nativas do Keycloak (resource_access) Specification

> **Origem:** `docs/seguranca/relatorio-verificacao-roles-keycloak.md` — §4 (Consistência) e
> Recomendação #6, mais o endurecimento acoplado (#1, #3, #2, #5, #7).
> **Decisões de gray areas:** ver `context.md` (C-01 a C-04).

## Problem Statement

Hoje **nenhum** dos três serviços lê as roles **nativas** do Keycloak (`realm_access` /
`resource_access`). O modelo real achata a role num **atributo custom `app_role`** (string única) →
claim `app_role` → header de texto puro **`x-app-role`**, no qual o `api-app` confia cegamente. Isso
produz três problemas encadeados: (1) divergência da referência OIDC/OAuth2 (lista de roles nativa),
(2) suporte a apenas **uma** role por usuário, e (3) um **caminho concreto de escalonamento de
privilégio** — o gateway não higieniza o header de entrada e o `api-app` não valida o JWT, então um
`x-app-role: mjv-admin` forjado (ou o `api-app` alcançado direto) burla a autorização.

A correção é consumir a **lista nativa de roles do Keycloak** (`resource_access.<client>.roles`) como
fonte de verdade, propagá-la corretamente e fechar os furos de validação de token associados.

## Goals

- [ ] Roles passam a ser lidas de `resource_access.<client>.roles` (lista nativa), não do atributo
      custom `app_role`. *(KCR-01, KCR-08, KCR-12)*
- [ ] Suporte real a **múltiplas roles** por usuário, com checagem em modo OR. *(KCR-02, KCR-09)*
- [ ] Fechar o escalonamento de privilégio: higienização de headers no gateway **e** validação de JWT
      no `api-app` (401 vs 403). *(KCR-03, KCR-07)*
- [ ] Endurecer o `jwtVerify` do gateway: `algorithms: ['RS256']`, validar `iss` e `aud`/`azp`. *(KCR-04, KCR-05, KCR-06)*
- [ ] Unificar os nomes de role num único enum compartilhado; eliminar a constante morta `'admin'`. *(KCR-10)*

## Out of Scope

| Feature | Motivo |
| ------- | ------ |
| Pacote `@aira/auth` compartilhado completo (lógica de extração + `requireRoles` reutilizável, Rec. #4) | Refator transversal maior; esta spec entrega só o **enum único de roles** (KCR-10). O pacote completo vira spec própria. |
| Remover default permissivo `['mjv-admin']` no guard e tornar `@Roles()` obrigatório (Rec. #9, ALTO) | Achado correlato mas independente da troca de fonte de roles; tratar em spec/hardening de guard separada. |
| Revisar/adicionar guard em `workspaces.controller.ts` (Rec. #9) | Mesmo motivo acima; decisão de produto sobre intencionalidade pendente (Pergunta #1 do relatório). |
| `DEFAULT_DEV_TENANT_ID` hardcoded (Rec. #8) | Tema de multi-tenant, não de roles. |
| Apagar/recriar o mapper/atributo `app_role` no Keycloak | Keycloak MJV é **compartilhado**: só mudanças aditivas ([[feedback_keycloak_no_delete]]). Paramos de **ler**, não removemos. |

---

## User Stories

### P1: Gateway lê e propaga a lista nativa de roles com higienização ⭐ MVP

**User Story**: Como **api-gateway**, quero extrair as roles de `resource_access.<client>.roles` do JWT
verificado e propagá-las higienizadas como `x-app-roles` (CSV), para que o `api-app` receba a lista
real de roles do usuário e nunca um header forjado pelo cliente.

**Why P1**: É o coração da correção (fonte nativa de roles) e fecha metade do escalonamento de
privilégio (higienização). Sem isto, nada mais faz sentido.

**Acceptance Criteria**:

1. WHEN o gateway recebe uma requisição THEN SHALL **deletar incondicionalmente** os headers de
   entrada `x-app-role`, `x-app-roles`, `x-tenant-id` e `x-internal-token` **antes** de derivá-los das
   claims. *(KCR-03)*
2. WHEN o JWT verificado contém `resource_access.<client>.roles` THEN o gateway SHALL setar
   `x-app-roles` com a lista em **CSV** (ex.: `mjv-admin,mjv-member`). *(KCR-01, KCR-02)*
3. WHEN o JWT verificado **não** contém roles para o client esperado THEN o gateway SHALL **não setar**
   `x-app-roles` (header permanece ausente após a deleção do passo 1). *(KCR-01)*
4. WHEN o cliente envia `x-app-roles`/`x-app-role` mas o token não concede roles THEN o header forjado
   SHALL **não** chegar ao `api-app`. *(KCR-03)*

**Independent Test**: Requisição com JWT contendo `resource_access.nest-app.roles=["mjv-admin"]` →
upstream recebe `x-app-roles: mjv-admin`. Requisição com `x-app-roles: mjv-admin` forjado e token sem
roles → upstream **não** recebe o header.

---

### P1: Endurecer a verificação de JWT no gateway ⭐ MVP

**User Story**: Como **api-gateway**, quero fixar o algoritmo em RS256 e validar `iss` e `aud`/`azp`,
para que tokens forjados (alg trocado), de outro issuer ou de outro client do mesmo realm sejam
rejeitados.

**Why P1**: Sem allowlist de algoritmo e validação de `iss`/`aud`, a extração de roles do token pode
operar sobre um token ilegítimo — a fonte nativa só é confiável se o token for.

**Acceptance Criteria**:

1. WHEN um token chega com `alg` diferente de `RS256` THEN o gateway SHALL rejeitar com **401**
   (allowlist `verify: { algorithms: ['RS256'] }`). *(KCR-04)*
2. WHEN `iss` do token ≠ issuer esperado (`{BASE_URL}/realms/{realm}`) THEN o gateway SHALL rejeitar
   com **401**. *(KCR-05)*
3. WHEN `aud`/`azp` do token não corresponde ao client esperado THEN o gateway SHALL rejeitar com
   **401**. *(KCR-06)*
4. WHEN o token é válido (RS256, `iss`, `aud`, `exp` corretos) THEN o gateway SHALL prosseguir. *(KCR-04, KCR-05, KCR-06)*

**Independent Test**: Token assinado HS256 → 401. Token com `iss` de outro realm → 401. Token com
`aud` de outro client → 401. Token legítimo → 200.

---

### P1: api-app valida o JWT e autoriza pela lista nativa (401 vs 403) ⭐ MVP

**User Story**: Como **api-app**, quero validar o JWT (JWKS própria) e derivar as roles de
`resource_access.<client>.roles` do token validado, fazendo match em modo OR contra as `@Roles`
exigidas, para que a autorização não dependa de um header não assinado e o serviço seja seguro mesmo se
alcançado diretamente.

**Why P1**: Fecha o achado **CRÍTICO** de bypass (confiança cega no header). O token validado vira a
fonte autoritativa de roles (ver C-04).

**Acceptance Criteria**:

1. WHEN uma rota protegida recebe requisição **sem** token válido (ausente, expirado, assinatura
   inválida, `iss`/`aud` incorretos) THEN o `api-app` SHALL responder **401**. *(KCR-07)*
2. WHEN o token é válido mas `resource_access.<client>.roles` **não** intersecta as `@Roles` exigidas
   THEN o `api-app` SHALL responder **403**. *(KCR-08, KCR-09)*
3. WHEN o token é válido e contém **ao menos uma** das roles exigidas THEN o `api-app` SHALL autorizar
   (match OR). *(KCR-08, KCR-09)*
4. WHEN o `api-app` é alcançado **direto** (sem passar pelo gateway) com `x-app-roles` forjado e sem
   JWT THEN SHALL responder **401** (o header não concede roles). *(KCR-07)*
5. WHEN a validação de JWT está ativa THEN a autorização SHALL derivar das roles do **token validado**,
   não do header `x-app-roles` (ver C-04). *(KCR-08)*

**Independent Test**: Sem `Authorization` → 401. Token válido com role insuficiente → 403. Token válido
com role suficiente → 200. `x-app-roles: mjv-admin` forjado sem token → 401.

---

### P2: api-auth atribui client roles em vez do atributo app_role

**User Story**: Como **api-auth**, quero atribuir as **client roles** (`resource_access`) do client do
`nest-app` ao provisionar/garantir o perfil do usuário, para que o token emitido carregue a lista
nativa que os demais serviços passam a consumir.

**Why P2**: Necessário para que a fonte nativa exista nos tokens de novos logins, mas pode ir logo
após o P1 que já sabe ler `resource_access`. Mudança **aditiva** no Keycloak.

**Acceptance Criteria**:

1. WHEN o `api-auth` garante o perfil de um usuário (`ensureUserRole`) THEN SHALL atribuir a **client
   role** correspondente no client do `nest-app` via Admin API. *(KCR-12)*
2. WHEN um usuário loga após a mudança THEN o token SHALL conter a role em
   `resource_access.<client>.roles`. *(KCR-12)*
3. WHEN a mudança é aplicada THEN o atributo/mapper `app_role` **não** SHALL ser apagado do Keycloak
   (mudança aditiva). *(KCR-12)*

**Independent Test**: Login de um usuário → introspecção do token mostra a role em
`resource_access.<client>.roles`.

---

### P2: Enum único de roles compartilhado

**User Story**: Como time, quero um único enum de roles (`mjv-admin`, `customer-admin`, `mjv-member`,
`customer-member`) compartilhado, para eliminar a duplicação e a constante morta `'admin'`.

**Why P2**: Reduz inconsistência (`'admin'` em `api-auth/constants.ts` vs `'mjv-admin'` no `api-app`),
mas não bloqueia o caminho seguro do P1.

**Acceptance Criteria**:

1. WHEN um serviço referencia um nome de role THEN SHALL usar o enum único (sem literais soltos). *(KCR-10)*
2. WHEN o código é auditado THEN a constante `ROLES.ADMIN='admin'` SHALL ter sido removida ou
   realinhada para `'mjv-admin'`. *(KCR-10)*

**Independent Test**: `grep` por `'admin'`/`'mjv-admin'` literais → todas as ocorrências apontam para o
enum compartilhado; nenhuma role morta.

---

## Edge Cases

- WHEN o token tem roles de **outro** client (`resource_access.<outro>.roles`) THEN o gateway/api-app
  SHALL ignorá-las (só conta o client esperado). *(KCR-01, KCR-08)*
- WHEN o usuário tem **múltiplas** roles (ex.: `mjv-admin` + `mjv-member`) THEN o match OR SHALL
  autorizar se qualquer uma satisfizer as `@Roles`. *(KCR-09)*
- WHEN `resource_access` está ausente ou vazio no token válido THEN o usuário é **autenticado** mas
  **sem permissão** → 403 em rota protegida. *(KCR-07, KCR-08)*
- WHEN o token usa `alg: none` ou HS256 forjado THEN SHALL ser rejeitado pela allowlist RS256 → 401. *(KCR-04)*
- WHEN o gateway recebe `x-app-roles` com CSV contendo espaços/vazios THEN o api-app SHALL fazer trim e
  descartar entradas vazias antes do match (defesa, ainda que o token seja autoritativo). *(KCR-02)*
- WHEN os endpoints `/internal/*` do api-app são chamados THEN a autenticação SHALL continuar por
  `x-internal-token` (não por roles de usuário); o header `x-app-roles` não concede acesso admin. *(KCR-07)*

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| KCR-01 | P1: Gateway lê/propaga lista nativa | T5 (1a8a8a5) | Verified |
| KCR-02 | P1: Gateway lê/propaga lista nativa | T5 (1a8a8a5) | Verified |
| KCR-03 | P1: Gateway lê/propaga lista nativa | T5 (1a8a8a5) | Verified |
| KCR-04 | P1: Endurecer JWT no gateway | T4 (1a8a8a5) | Verified |
| KCR-05 | P1: Endurecer JWT no gateway | T4 (1a8a8a5) | Verified |
| KCR-06 | P1: Endurecer JWT no gateway | T4 (1a8a8a5) | Verified |
| KCR-07 | P1: api-app valida JWT (401 vs 403) | T6 (30f4025), T10 (cb2a81e) | Verified |
| KCR-08 | P1: api-app autoriza pela lista nativa | T7 (c3a00aa), T10 (cb2a81e) | Verified |
| KCR-09 | P1: api-app autoriza pela lista nativa | T7 (c3a00aa), T10 (cb2a81e) | Verified |
| KCR-10 | P2: Enum único de roles | T1 (77ba86d), T8 (20c3ea3) | Verified |
| KCR-12 | P2: api-auth atribui client roles | T9 (12496b0) | Verified |

**ID format:** `KCR-[NUMBER]` (Keycloak Roles)
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 11/11 requisitos **Verified** ✅ — gateway 28 testes, api-app 329 unit + 5 e2e, api-auth 42 testes, todos verdes.

---

## Success Criteria

- [ ] Nenhum serviço lê o atributo/claim `app_role` para **autorização**; a fonte é
      `resource_access.<client>.roles`.
- [ ] Um `x-app-role`/`x-app-roles` forjado pelo cliente **nunca** concede acesso (higienizado no
      gateway + JWT autoritativo no api-app).
- [ ] `api-app` alcançado diretamente sem JWT válido responde **401**; com JWT válido e role
      insuficiente responde **403**.
- [ ] Gateway rejeita tokens não-RS256, de `iss` errado ou `aud`/`azp` de outro client.
- [ ] Usuário com múltiplas roles é autorizado por qualquer role que satisfaça a rota (OR).
- [ ] Zero literais de role soltos divergentes; constante `'admin'` morta removida/realinhada.
