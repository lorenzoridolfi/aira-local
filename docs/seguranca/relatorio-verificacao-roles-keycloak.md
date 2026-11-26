# Relatório Técnico — Verificação de Roles do Keycloak

**Escopo:** `api-gateway` (Fastify) · `api-auth` (NestJS) · `api-app` (NestJS)
**Data:** 2026-05-31
**Branch analisada:** `feat/admin`
**Autor:** análise de segurança de APIs (autenticação/autorização Keycloak OIDC/OAuth2)

> **Nota de método:** os arquivos centrais de auth foram verificados diretamente
> (`api-gateway/src/plugins/auth.ts`, `tenant-context.ts`,
> `api-app/.../admin-role.guard.ts`, `api-auth/.../utils/jwt.ts`, call-sites de
> `decodeJwtPayload`, controllers e `app.module.ts` do `api-auth`). Mapeamentos de
> controllers do `api-app` e dos clients Keycloak vêm de exploração assistida e estão
> sinalizados com *(via exploração)* quando não reconfirmados linha-a-linha.

---

## Achado central

A **única** validação criptográfica de JWT acontece no **api-gateway**. Os dois serviços
NestJS **não validam token algum**: autorizam lendo o header de texto puro **`x-app-role`**.
Como o gateway **não higieniza** esse header na entrada, existe um **caminho concreto de
escalonamento de privilégio**.

---

## 1. Mapeamento por API

### 1.1 `api-gateway` (Fastify) — único ponto que valida JWT

- **Onde:** `apps/api-gateway/src/plugins/auth.ts` (plugin `authPlugin`, registrado em `app.ts:58`).
- **Obtenção do token:** header `Authorization: Bearer` (via `request.jwtVerify()` do `@fastify/jwt`).
- **Validação:** `@fastify/jwt@^9` + `get-jwks@^9`. JWKS buscado em
  `…/realms/{realm}/protocol/openid-connect/certs`, **com cache** (`max: 100`, `ttl: 10min`)
  e rotação por `kid`:

  ```ts
  // auth.ts:38-54
  const getJwks = buildGetJwks({ jwksPath: 'protocol/openid-connect/certs', max: 100, ttl: 10*60*1000 });
  await app.register(jwt, {
    decode: { complete: true },
    secret: async (_request, token) => {
      const decoded = token as { header: { kid: string; alg: string } };
      return getJwks.getPublicKey({ kid: decoded.header.kid, alg: decoded.header.alg,
        domain: `${env.KEYCLOAK_BASE_URL}/realms/${env.KEYCLOAK_REALM}` });
    },
  });
  ```

- **Claims validadas:** `exp` (padrão do `@fastify/jwt`). **`iss` NÃO** validado. **`aud` NÃO**
  validado. `azp` não. Algoritmo: o `alg` é lido do **header do próprio token**
  (`decoded.header.alg`) e repassado ao `get-jwks` — não há allowlist explícita de RS256.
- **Origem das roles:** **não lê `realm_access` nem `resource_access`.** Usa uma claim
  **customizada `app_role`** (string única). Interface em `auth.ts:12-19`.
- **Aplicação às rotas:** hook **global** `onRequest` (`auth.ts:60-66`) — exige token em tudo,
  com opt-out: `{ config: { public: true } }`, `/health` e `url.startsWith('/auth')`.
- **Autorização (roles):** **não existe no gateway.** Ele apenas **propaga** a claim como header
  (`tenant-context.ts:18-21`):

  ```ts
  request.headers['x-tenant-id'] = claims?.tenant_id ?? DEFAULT_DEV_TENANT_ID; // sempre sobrescreve
  if (claims?.app_role) { request.headers['x-app-role'] = claims.app_role; }   // só sobrescreve se existir
  ```

- **Status HTTP:** token ausente/inválido → **401** (`jwtVerify`). Sem permissão → **N/A**
  (gateway não decide roles). Upstream fora → **502**.

### 1.2 `api-auth` (NestJS) — emissor de tokens, sem guards

- **Onde:** `apps/api-auth/src/presentation/auth/auth.controller.ts` e `health.controller.ts`.
- **Proteção:** **nenhuma.** Sem `@UseGuards`, `AuthGuard`, `@Roles`, strategy passport ou
  `jwtVerify`. `app.module.ts` só registra `CorrelationIdMiddleware` e um
  `DomainExceptionFilter` global. **Todas as 8 rotas de `/auth/*` são abertas** — correto para
  um serviço que **emite** tokens (login, refresh, callback Google, forgot/reset password).
- **Validação de JWT:** **não verifica assinatura.** Usa `decodeJwtPayload` (base64url puro):

  ```ts
  // application/utils/jwt.ts
  export function decodeJwtPayload<T>(token: string): T {
    const [, payload] = token.split('.');
    if (!payload) throw new Error('Token JWT inválido: payload ausente');
    return JSON.parse(Buffer.from(payload, 'base64url').toString()) as T;
  }
  ```

  Usado em 2 lugares, **sobre o `access_token` recém-recebido do próprio Keycloak**
  (canal confiável):
  - `email-password-login.use-case.ts:46` → lê `claims.sub` para `ensureUserRole(sub, ROLES.CUSTOMER_USER)` e monta a resposta.
  - `google-sso-callback.use-case.ts:34` → lê `claims.sub` para `ensureUserRole(sub, ROLES.MJV_USER)`.
- **Atribuição de roles:** atribui **realm roles** + grava atributo `app_role` no usuário Keycloak
  via Admin API (`keycloak-admin.client.ts:147-207`, *via exploração*) — é o atributo que depois
  vira a claim `app_role` no token via protocol mapper.
- **Constantes de role** (`config/constants.ts`, *via exploração*): `MJV_USER='mjv-member'`,
  `CUSTOMER_USER='customer-member'`, `ADMIN='admin'`.
- **Status HTTP:** erros via `DomainExceptionFilter`. Sem fluxo de 401/403 por roles.

### 1.3 `api-app` (NestJS) — autoriza por header, não por JWT

- **Onde:** `apps/api-app/src/presentation/admin/guards/admin-role.guard.ts`.
- **Validação de JWT:** **inexistente.** Sem `@nestjs/jwt`, sem passport, sem JWKS.
  `KEYCLOAK_URL/REALM` no env mas **não usados** para validar token.
- **Como autoriza** (verificado):

  ```ts
  // admin-role.guard.ts
  export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
  canActivate(context) {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY,
      [context.getHandler(), context.getClass()]) ?? ['mjv-admin'];
    const appRole = req.headers['x-app-role'];                     // ← header de texto puro
    if (!requiredRoles.includes(appRole ?? '')) throw new ForbiddenException('Acesso negado: perfil insuficiente');
    return true;
  }
  ```

- **Aplicação às rotas** (*via exploração*): `@UseGuards(AdminRoleGuard)` em nível de classe nos
  controllers de `admin/*`; `@Roles(...)` por método. Ex.: `plans.controller.ts` → `GET` libera
  `('mjv-admin','mjv-member')`; `POST/PATCH` herdam default `['mjv-admin']`.
  `customer-members.controller.ts` mistura `mjv-admin`/`customer-admin` e revalida `callerRole`
  no use-case (`update-customer-member-role.usecase.ts:24`). **`workspaces.controller.ts` não tem
  guard** (só isolamento por `x-tenant-id`).
- **Endpoints internos:** `/internal/*` usam `InternalAuthMiddleware` comparando `x-internal-token`.
- **Suporte a múltiplas roles:** modo **OR** via `requiredRoles.includes(...)`.
- **Status HTTP:** sem permissão → **403** (`ForbiddenException`). Token inválido → **N/A**
  (não há validação de token; sem header válido cai em 403, nunca 401).

---

## 2. Tabela Comparativa

| Critério | api-gateway | api-auth | api-app | Referência |
|---|---|---|---|---|
| Lib de validação JWT | `@fastify/jwt` + `get-jwks` | nenhuma (`decode` base64) | **nenhuma** | jose/jwks |
| JWKS com cache | ✅ (`max:100`, `ttl:10min`) | ❌ | ❌ | ✅ |
| Validação `iss` | ❌ não encontrado | ❌ | ❌ | ✅ obrigatória |
| Validação `aud` | ❌ não encontrado | ❌ | ❌ | ✅ quando aplicável |
| Validação `exp` | ✅ (padrão `@fastify/jwt`) | ❌ | ❌ | ✅ |
| Algoritmo aceito | `alg` lido do header; sem allowlist | n/a | n/a | RS256 fixo |
| Origem das roles | claim custom **`app_role`** | atributo `app_role` (grava) | **header `x-app-role`** | `realm_access` + `resource_access` |
| Mecanismo de checagem | nenhum (só propaga) | nenhum | Guard (`AdminRoleGuard`) + `@Roles` | middleware/factory |
| Authn vs Authz separadas | só authn | n/a | só authz | ✅ separadas |
| Múltiplas roles (OR/AND) | n/a | n/a | **OR** (`includes`) | OR |
| Status token inválido | **401** | n/a | **403** (não 401) | 401 |
| Status falta de permissão | n/a | n/a | **403** | 403 |

---

## 3. Divergências em Relação à Referência

### api-gateway

- **[CRÍTICO] Não remove `x-app-role`/`x-tenant-id` de entrada** → `plugins/tenant-context.ts:19-21`
  + proxies em `app.ts:108-127` (nenhum strip de header). Quando o JWT **não tem** `app_role`,
  um `x-app-role` enviado pelo cliente **passa intacto** ao `api-app`, que confia nele →
  **escalonamento de privilégio**. **Recomendação:** no `onRequest`, **deletar
  incondicionalmente** `x-app-role`/`x-tenant-id`/`x-internal-token` da requisição **antes** de
  setá-los a partir das claims.
- **[ALTO] Sem validação de `iss`** → `auth.ts:46-54`. O `get-jwks` busca a chave do domínio
  configurado, mas o `payload.iss` não é comparado ao issuer esperado. **Recomendação:** verificar
  `iss` no `jwtVerify`.
- **[ALTO] Sem allowlist de algoritmo** → `auth.ts:45,47` usa `decoded.header.alg` vindo do token.
  **Recomendação:** fixar `verify: { algorithms: ['RS256'] }`.
- **[MÉDIO] Sem validação de `aud`/`azp`** → `auth.ts`. Tokens de outro client do mesmo realm
  seriam aceitos. **Recomendação:** validar `aud`/`azp` contra o client esperado.
- **[MÉDIO] `DEFAULT_DEV_TENANT_ID` hardcoded** → `tenant-context.ts:4,18`. Bypass multi-tenant
  marcado como TODO. **Recomendação:** falhar (400/403) quando faltar `tenant_id` fora de dev.

### api-auth

- **[MÉDIO] `decodeJwtPayload` sem verificar assinatura** → `utils/jwt.ts`, usado em
  `email-password-login.use-case.ts:46` e `google-sso-callback.use-case.ts:34`.
  **Atenuante real:** o token é o que o **próprio Keycloak acabou de devolver** no fluxo
  server-to-server, então não há entrada de atacante nesse ponto → na prática **MÉDIO**. Vira
  CRÍTICO se a função for reutilizada sobre tokens vindos do cliente. **Recomendação:** verificar
  via JWKS ou isolar/anotar a função para nunca ser usada em fluxo de autorização.
- **[BAIXO] Constante `ROLES.ADMIN='admin'`** (`config/constants.ts`) diverge do `'mjv-admin'`
  checado no `api-app`. Possível role morta/inconsistente.

### api-app

- **[CRÍTICO] Autorização baseada em header não assinado** → `admin-role.guard.ts:18`. Confia 100%
  em `x-app-role`. Se o `api-app` for alcançável **direto** (sem passar pelo gateway), qualquer um
  envia `x-app-role: mjv-admin` sem token. **Recomendação:** validar o JWT também no `api-app`
  (mesma JWKS) **ou** garantir, em rede + mTLS/segredo compartilhado, que só o gateway o alcance e
  que o gateway higienize headers.
- **[ALTO] Default de role permissivo no guard** → `admin-role.guard.ts:15`: ausência de `@Roles()`
  cai em `['mjv-admin']`. Um header forjado `mjv-admin` abre tudo. **Recomendação:** forçar
  `@Roles()` explícito.
- **[ALTO] Token inválido retorna 403, nunca 401** → não distingue "não autenticado" de "sem
  permissão". **Recomendação:** introduzir camada de autenticação que retorne 401.
- **[MÉDIO] Controllers sem guard** → `workspaces.controller.ts` (*via exploração*) sem
  `AdminRoleGuard`; só isolamento por tenant. Confirmar se é intencional.

---

## 4. Consistência Entre os 3 Serviços

- **Extração de roles divergente e fora da referência.** Nenhum serviço lê
  `realm_access`/`resource_access`. O modelo real: Keycloak achata a role num
  **atributo→claim `app_role`** (string única) → gateway copia para **header `x-app-role`** →
  `api-app` confia no header. A referência (combinar realm+client roles, validar no serviço)
  **não é seguida**.
- **Duplicação conceitual e ausência de pacote compartilhado.** `packages/` só tem
  `@aira/shared-types`, `@aira/tsconfig`, `@aira/eslint-config` — **sem pacote de auth**. Tipos de
  claims (`AuthenticatedClaims` no gateway vs `KeycloakClaims` no api-auth) e nomes de role
  (`constants.ts` no api-auth vs literais `'mjv-admin'` no api-app) estão
  **duplicados/inconsistentes**.
- **Gateway delega 100% a autorização; não há double-check — há risco de bypass.** O gateway só
  autentica (JWT) e propaga header; o `api-app` só autoriza (header). Como o `api-app` **não
  revalida o JWT** e o gateway **não limpa o header de entrada**, contornar o gateway (ou injetar
  header quando o token não tem `app_role`) **burla a autorização**. É **single point of failure
  encadeado**, não redundância.
- **CLIENT_ID:** a leitura por `resource_access.<client_id>` **não existe em nenhum serviço** —
  a pergunta "usam o mesmo client_id?" não se aplica ao código atual. O `api-auth` usa
  `KEYCLOAK_CLIENT_ID` para **emitir** tokens; gateway e api-app não amarram o token a um
  client. Isso reforça o achado de `aud`/`azp` ausentes.

---

## 5. Recomendações Priorizadas

1. **[CRÍTICO · baixo esforço] Higienizar headers de entrada no gateway.** Afeta gateway→api-app.
   Fecha o escalonamento via `x-app-role` forjado. Como:

   ```ts
   app.addHook('onRequest', async (req) => {
     delete req.headers['x-app-role'];
     delete req.headers['x-tenant-id'];
     delete req.headers['x-internal-token'];
   });
   // depois: setar a partir de claims verificadas
   ```

2. **[CRÍTICO · médio esforço] Validar o JWT também no `api-app`** (ou impor mTLS/segredo
   gateway→app). Remove a confiança cega no header; a role passa a ser derivada do token, não do
   header.
3. **[ALTO · baixo esforço] Endurecer o `jwtVerify` do gateway:** fixar `algorithms:['RS256']`,
   validar `iss` e `aud`/`azp`.
4. **[ALTO · médio esforço] Criar `@aira/auth` compartilhado.** Afeta os 3. Elimina duplicação de
   tipos de claims, nomes de role e lógica de extração; inclui `requireRoles(...)` reutilizável e
   enum único de roles.
5. **[ALTO · baixo esforço] Distinguir 401 vs 403 no `api-app`.** Sem credencial válida → 401;
   com credencial sem role → 403.
6. **[MÉDIO · baixo esforço] Migrar para `realm_access`/`resource_access`** em vez do atributo
   custom `app_role`, ou documentar formalmente o mapper como decisão arquitetural.
7. **[MÉDIO] Unificar nomes de role** (`'admin'` em `api-auth/constants.ts` vs `'mjv-admin'` usado
   no `api-app`). Remover a constante morta e centralizar no pacote compartilhado.
8. **[MÉDIO] Remover/segurar o `DEFAULT_DEV_TENANT_ID`** atrás de `NODE_ENV !== 'production'` com
   falha explícita em produção.
9. **[BAIXO] Revisar controllers sem guard** (`workspaces`) e tornar `@Roles()` obrigatório,
   removendo o default implícito `['mjv-admin']`.

---

## Perguntas Pendentes

1. **Topologia de rede:** `api-app`/`api-personas` são acessíveis **somente** via gateway
   (SG/namespace fechado), ou expõem porta alcançável? Define se o achado CRÍTICO do `api-app` é
   exploração remota direta ou só via header forjado.
2. **Protocol mapper `app_role`:** o token Keycloak realmente emite a claim `app_role` (e não
   `realm_access`)? Não há config Keycloak no repo para confirmar — só o lado que **grava** o
   atributo (`keycloak-admin.client.ts`).
3. **`mjv-admin`:** quem atribui essa role? O código de `api-auth` só atribui
   `mjv-member`/`customer-member`; `mjv-admin` parece definido manualmente no Keycloak.
4. **`KEYCLOAK_CLIENT_ID` / `aud`:** qual o `audience` esperado nos tokens, para configurar a
   validação de `aud` no gateway?
5. Confirmar `.env`/config de produção (não inspecionados) para `CORS_ORIGIN`,
   `INTERNAL_UPLOAD_TOKEN` e URLs reais do Keycloak.
