# Contexto — Decisões de gray areas

**Feature:** auth-roles-keycloak-fixes
**Origem:** code-review (high-effort) da feature `auth-roles-keycloak-nativas` — 10 findings + cleanups.
**Data da discussão:** 2026-06-01

Fatos verificados no codebase (fundam as decisões):
- Tokens do browser são emitidos pelo **api-auth** via client **`aira-auth`** (`keycloak-auth.client.ts`: grants `password`/`authorization_code`/`refresh` todos com `client_id=KEYCLOAK_CLIENT_ID`=`aira-auth`) → `azp=aira-auth`.
- O frontend (`apps/web/src/providers/AuthProvider.tsx:140`) já lê **`realm_access.roles`**.
- `ensureUserRole` já atribui **realm roles** (mantidas na feature anterior) + agora client roles do `nest-app`.
- A feature anterior lê **`resource_access.nest-app.roles`** e valida `azp/aud === nest-app` — claims que **não existem** nesses tokens (o único `oidc-audience-mapper` do realm está no próprio client `nest-app`).
- `.env.example` já tem `KEYCLOAK_PUBLIC_URL` (linha 59); api-auth já tem `KEYCLOAK_PUBLIC_URL` (optional) no schema. **Gateway e api-app não consomem** issuer público — usam `KEYCLOAK_BASE_URL`/`KEYCLOAK_URL` internos.

---

## C-FIX-01 — Realm/issuer alvo: **MJV-Aira-dev** (Keycloak real)
**Decisão (usuário):** A validação passa a mirar o realm **`MJV-Aira-dev`** do Keycloak MJV (`key-cloak-dev.mjvmobile.com.br`), **não** o realm local `aira` do `realm-aira.json`. Os serviços devem ser configuráveis (realm, issuer público, client) para apontar para lá.
**Implicação:** `KEYCLOAK_REALM`, issuer e client ids passam a refletir o ambiente MJV. O `realm-aira.json` local continua existindo só para dev offline; não é a fonte de verdade de produção.
**Restrição de honestidade (Knowledge Chain):** **Não tenho acesso** ao realm `MJV-Aira-dev` (VPN-only [[external_keycloak]] / [[project_git_workflow]]). Portanto **não assumo** o shape exato do token de lá (se as roles vêm em `realm_access` ou `resource_access.nest-app`, nem qual é o `azp`). Isso vira **requisito de verificação com token real** (KCF-09) antes de fechar a feature.

## C-FIX-02 — Fonte de roles robusta às duas formas nativas (união)
**Decisão:** Em vez de ler só `resource_access.<client>.roles`, a extração lê a **união das roles nativas**: `realm_access.roles` **∪** `resource_access[KEYCLOAK_CLIENT_ID].roles`. Match `@Roles` continua em modo OR contra essa união.
**Motivo:** Resiliente ao que o `MJV-Aira-dev` de fato emite (realm roles e/ou client roles) sem fabricar suposição; casa com os tokens atuais (que têm `realm_access.roles`), **resolvendo o finding #6** (tokens válidos pré-deploy continuam autorizando, sem 403 em massa). Continua sendo "roles nativas" (não o atributo custom `app_role`), preservando o objetivo de segurança original.
**Nota:** os nomes de role são específicos (`mjv-admin` etc.), então unir as duas fontes não super-concede.

## C-FIX-03 — Binding de client por allowlist de `azp`/`aud` (configurável)
**Decisão:** Trocar o check rígido `azp===nest-app` por uma **allowlist configurável de clients aceitos** (`azp ∈ allowlist` OU `aud ∩ allowlist ≠ ∅`). Default cobre os clients reais que emitem tokens de usuário (ex.: `aira-auth`, e `nest-app` quando aplicável no MJV).
**Motivo:** Tokens legítimos têm `azp=aira-auth`; o check atual os rejeitaria (401). A allowlist mantém o endurecimento (rejeita tokens de clients desconhecidos) sem quebrar os emissores reais. Valor final confirmado por KCF-09.

## C-FIX-04 — Issuer público explícito no gateway e api-app
**Decisão:** Gateway e api-app passam a validar `iss` (e buscar JWKS) a partir de um **issuer público configurável** (`KEYCLOAK_PUBLIC_URL`/realm), não do hostname interno. Em prod, issuer = `{KEYCLOAK_PUBLIC_URL}/realms/{realm}` apontando para `MJV-Aira-dev`.
**Motivo:** finding #3 — `iss` do token é o host público; validar contra o interno rejeita tudo.

## C-FIX-05 — Provisionamento de role no login é **não-fatal**
**Decisão (usuário):** Se a atribuição de role no Keycloak falhar durante `ensureUserRole` (ex.: SA sem `manage-clients`, client inexistente), **logar e continuar** o login. A role nativa pode já existir / ser provisionada fora de banda.
**Motivo:** finding #5 — um hiccup no Keycloak Admin não deve derrubar todos os logins.

## C-FIX-06 — Guard de autenticação em nível de base/módulo + fechar email-templates
**Decisão (usuário):** Adotar um guard de auth menos frágil (base/global com opt-out explícito `@Public`) eliminando o opt-in por-controller, e **proteger** os controllers admin de email (`admin/email-scenarios`, `admin/email-messages`).
**Motivo:** finding #7 — hoje cada novo controller admin nasce desprotegido; o de email já está aberto.

## C-FIX-07 — `nest-app` no realm dev: secret via env + sem over-provisioning
**Decisão:** Documentar `KEYCLOAK_NEST_APP_CLIENT_SECRET` no `.env.example` (sem default inseguro embutido) e remover do client `nest-app` dev o que não é necessário a um resource-server/audience (`serviceAccountsEnabled`/`directAccessGrantsEnabled`), salvo se comprovadamente usado.
**Motivo:** finding #8.
