# Keycloak Gap Analysis — Local vs AWS

**Gerado em**: 2026-06-12T22:27:15.650Z
**Local**: `aira` em `http://localhost:8080`
**AWS**: `MJV-Aira-dev` em `https://key-cloak-dev.mjvmobile.com.br`

## Resumo

| ✅ OK | ⚠️ Divergente | ❌ Ausente | Total |
|------|--------------|-----------|-------|
| 15 | 2 | 2 | 19 |

---

## Tabela Comparativa

| Dimensão | Local | AWS | Status | Impacto | Remediação |
|----------|-------|-----|--------|---------|------------|
| Server feature: token-exchange | token-exchange (v1) | token-exchange-standard-v2 (v2) | ⚠️ DIVERGENT | AWS usa Standard Token Exchange V2 (KC 26+) — mecanismo diferente do v1. Verificar compatibilidade com o fluxo do api-auth (impersonation-based exchange pode se comportar diferente) | — |
| Client mjv-aira-plataform-dev existe e está enabled | sim | sim | ✅ OK | Sem o client configurado nenhum flow de autenticação funciona | ➕ Aditivo |
| Client mjv-aira-plataform-dev: serviceAccountsEnabled | true | true | ✅ OK | Sem service account não é possível fazer client_credentials nem token exchange | ➕ Aditivo |
| Client mjv-aira-plataform-dev: directAccessGrantsEnabled (ROPC) | true | true | ✅ OK | Sem ROPC o flow email/senha não funciona | ➕ Aditivo |
| Client mjv-aira-plataform-dev: standardFlowEnabled (OAuth code) | true | true | ✅ OK | Standard flow (authorization code) necessário para SSO Google callback | ➕ Aditivo |
| Service account role: manage-users | atribuída | atribuída | ✅ OK | Sem esta role api-auth não consegue criar ou editar usuários no KC | ➕ Aditivo |
| Service account role: view-users | atribuída | atribuída | ✅ OK | Sem esta role api-auth não consegue listar role-mappings de usuários | ➕ Aditivo |
| Service account role: view-realm | atribuída | ausente | ❌ MISSING | Sem esta role api-auth não consegue buscar roles do realm por nome | ➕ Aditivo |
| Service account role: impersonation | atribuída | atribuída | ✅ OK | Sem impersonation o token exchange falha — SSO Google retorna 502 | ➕ Aditivo |
| Protocol mapper: app_role | presente | ausente | ❌ MISSING | Claim app_role ausente no JWT — partes do frontend e RolesGuard podem falhar | ➕ Aditivo |
| Protocol mapper: tenant_id | ausente | ausente | ✅ OK | Claim tenant_id ausente — isolamento multi-tenant quebrado | ➕ Aditivo |
| Realm role: admin | presente | presente | ✅ OK | Role admin ausente — atribuição de permissões para este tipo de usuário falha | ➕ Aditivo |
| Realm role: mjv-member | presente | presente | ✅ OK | Role mjv-member ausente — atribuição de permissões para este tipo de usuário falha | ➕ Aditivo |
| Realm role: mjv-admin | presente | presente | ✅ OK | Role mjv-admin ausente — atribuição de permissões para este tipo de usuário falha | ➕ Aditivo |
| Realm role: customer-member | presente | presente | ✅ OK | Role customer-member ausente — atribuição de permissões para este tipo de usuário falha | ➕ Aditivo |
| Realm role: customer-admin | presente | presente | ✅ OK | Role customer-admin ausente — atribuição de permissões para este tipo de usuário falha | ➕ Aditivo |
| Identity Provider Google no AWS | não configurado (esperado em dev) | ✅ GoogleAuth configurado (alias: GoogleAuth) | ✅ OK | IdP Google configurado — Google Client ID: 485694262172-jgr4547a4ivvkanqui94os717o5o6bum.apps.googleusercontent.com | — |
| Realm: accessTokenLifespan (segundos) | 604800 | 300 | ⚠️ DIVERGENT | Diferença causa sessões mais curtas ou mais longas em produção | ➕ Aditivo |
| Versão Keycloak | 25.0.6 | 26.6.3 | ✅ OK | Versões diferentes podem ter comportamentos distintos (informacional) | — |

---

## Plano de Remediação

### ➕ Ações Aditivas (podem ser aplicadas sem restrição)

1. **Service account role: view-realm**
   - Atual no AWS: ausente
   - Esperado: atribuída
   - Impacto: Sem esta role api-auth não consegue buscar roles do realm por nome

2. **Protocol mapper: app_role**
   - Atual no AWS: ausente
   - Esperado: presente
   - Impacto: Claim app_role ausente no JWT — partes do frontend e RolesGuard podem falhar

3. **Realm: accessTokenLifespan (segundos)**
   - Atual no AWS: 300
   - Esperado: 604800
   - Impacto: Diferença causa sessões mais curtas ou mais longas em produção

### 🔧 Ações que Requerem MJV (configuração no servidor)

_Nenhuma ação que requer MJV_

---

## Flows Testados

| Flow | Status | Observações |
|------|--------|-------------|
| `client_credentials` (SA token para admin ops) | ✅ 200 OK | `POST /realms/MJV-Aira-dev/token` com `grant_type=client_credentials` + client_id + client_secret |
| Busca de role por nome (simula `ensureUserRole`) | ❌ 403 FORBIDDEN | `GET /admin/realms/MJV-Aira-dev/roles/mjv-member` com SA token → confirma que `view-realm` ausente quebra o api-auth |
| Listar usuários (view-users) | ✅ 200 OK | `GET /admin/realms/MJV-Aira-dev/users` com SA token |
| Email/senha ROPC (usuários reais) | ⚠️ Requer usuário com senha | Usuários do realm são Google SSO — não têm senha configurada; não testável sem criar usuário de teste |
| SSO Google (auth code redirect) | ⚠️ Requer browser | `GET /realms/MJV-Aira-dev/protocol/openid-connect/auth?client_id=mjv-aira-plataform-dev&...`; IdP `GoogleAuth` está configurado |
| Refresh token | ⚠️ Requer user token | `client_credentials` não retorna `refresh_token`; necessário login real de usuário para testar |

## JWT Inspecionado (KC AWS — service account token)

> Token obtido via `client_credentials` do client `mjv-aira-plataform-dev`. Claims de usuário real (ROPC/SSO) podem diferir.

| Claim | Presente | Valor / Observação |
|-------|----------|--------------------|
| `iss` | ✅ | `https://key-cloak-dev.mjvmobile.com.br/realms/MJV-Aira-dev` |
| `azp` | ✅ | `mjv-aira-plataform-dev` |
| `realm_access.roles` | ✅ | `["default-roles-mjv-aira-dev", "offline_access", "uma_authorization"]` — apenas defaults, sem roles de negócio no SA token |
| `resource_access` | ✅ | Presente: `realm-management`, `mjv-aira-plataform-dev`, `account` |
| `app_role` | ❌ **AUSENTE** | Protocol mapper `app_role` não configurado no client → RolesGuard pode falhar em endpoints que leem este claim |
| `tenant_id` | ❌ Ausente | Também ausente no local (ambos sem o mapper) — não é gap relativo mas é gap funcional |
