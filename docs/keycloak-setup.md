# Keycloak — Setup e Troubleshooting local

## Por que o client `aira-auth` pode não existir

O Keycloak importa o `realm-aira.json` via `--import-realm` **somente na primeira vez** que
o container sobe com um banco vazio. Se o banco foi apagado, o container recriado ou o client
foi adicionado ao JSON após a configuração inicial, o `aira-auth` não existirá no realm.

O script `scripts/dev/configure-keycloak.mjs` resolve isso: ele cria o client via Admin API
se ainda não existir e atribui todas as roles necessárias ao service account.

---

## Setup completo (do zero)

### Pré-requisitos

- Docker rodando
- Node.js >= 18
- `pnpm` instalado

### 1. Suba a infra local

```bash
docker compose up -d
```

Aguarde o Keycloak ficar saudável (pode levar ~60 s). Verifique:

```bash
docker compose ps keycloak
# STATUS deve ser "healthy"
```

### 2. Execute o bootstrap

```bash
pnpm infra:bootstrap
```

Este comando:
- Cria o perfil `ministack` no AWS CLI local
- Provisiona recursos AWS locais (S3, SQS, DynamoDB)
- Cria o client `aira-auth` no realm `aira` se não existir
- Atribui as roles de realm-management ao service account do `aira-auth`:
  - `manage-users` — criar e editar usuários
  - `view-users` — listar atributos e role-mappings de usuários
  - `view-realm` — buscar roles do realm por nome (necessário para `ensureUserRole`)
  - `impersonation` — emitir tokens em nome de usuários (token exchange)
- Atribui `realm-admin` ao service account do `aira-admin-cli`

O script é **idempotente** — pode ser executado mais de uma vez sem efeito colateral.

> A role `impersonation` habilita o token exchange **apenas se** a *preview feature*
> `token-exchange` estiver ativa no servidor (`KC_FEATURES`). Em dev isso vem do
> `docker/keycloak/Dockerfile`; em EKS, de `infra/k8s/keycloak.yaml`. Sem a feature, o
> `POST /auth/google/verify` retorna **502** — ver troubleshooting abaixo.

### 3. Verifique no Keycloak Admin Console

Acesse `http://localhost:8080` com `admin / admin`.

Navegue até:
> **Realm: aira → Clients → aira-auth → Service Account Roles → Client Roles → realm-management**

Confirme que as seguintes roles estão atribuídas:

| Role | Finalidade |
|---|---|
| `manage-users` | Criar e editar usuários via Admin API |
| `view-users` | Listar role-mappings de usuários |
| `view-realm` | Buscar roles do realm por nome |
| `impersonation` | Token exchange (emitir JWT sem senha do usuário) |

---

## Troubleshooting

### `aira-auth` não encontrado mesmo após o bootstrap

O Keycloak pode ainda não estar saudável quando o script rodou. Tente:

```bash
docker compose ps keycloak   # confirme "healthy"
pnpm infra:bootstrap         # rode novamente (é idempotente)
```

### Erro 403 em `POST /auth/google/verify`

Mensagem: `permissão negada — verifique se o service account tem "view-realm"`

O service account do `aira-auth` não tem `view-realm`. Rode:

```bash
pnpm infra:bootstrap
```

Se preferir corrigir manualmente no Admin Console:
> **Clients → aira-auth → Service Account Roles → Client Roles → realm-management → atribua `view-realm`**

### Erro 502 `SSO_EXCHANGE_ERROR` em `POST /auth/google/verify`

O login com token Google **válido** retorna 502 (o `api-auth` lança `SsoExchangeError`,
mapeado para `httpStatus 502`). O último passo do fluxo — `exchangeTokenForUser` — faz
**token exchange** no Keycloak, e ele falha por uma de duas causas:

1. **Feature `token-exchange` não habilitada no servidor.** O token endpoint responde
   `400 {"error":"unsupported_grant_type"}`. A role `impersonation` no service account
   **não basta** — o *token exchange* é uma *preview feature* e precisa estar ativa no
   nível do servidor (`KC_FEATURES=token-exchange`).
   - **Local:** já vem do `docker/keycloak/Dockerfile` (estágio builder + `kc.sh build`).
   - **EKS/staging:** o container final roda `start-dev`, que refaz o *auto-build* e
     **descarta** o `KC_FEATURES` bakeado. Por isso ele é declarado também como env em
     `infra/k8s/keycloak.yaml`. Confirme no pod: `kubectl exec deploy/keycloak -- printenv
     KC_FEATURES` e nos logs `Preview features enabled: token-exchange:v1`.
2. **Service account sem `impersonation`.** O endpoint responde
   `403 {"error":"access_denied","error_description":"Client not allowed to exchange"}`.
   O exchange usa `requested_subject` (emite token *de outro usuário*), gated pela role
   `impersonation` do client `realm-management`. Ela está no `realm-aira.json` (import de
   realm novo) e é atribuída pelo `pnpm infra:bootstrap` em dev. Em um realm **já existente**
   (não re-importado), atribua manualmente via Admin Console ou Admin API.

### Realm `aira` não existe

O container subiu antes do banco estar pronto, ou o banco foi recriado sem recriar o container:

```bash
docker compose down keycloak
docker compose up -d keycloak
# aguarde healthy e rode:
pnpm infra:bootstrap
```

### Secrets dos clients retornam 401

Os secrets são definidos pelas variáveis de ambiente abaixo (com fallback `change-me-in-dev`
em dev). Verifique o `.env` e o `.env` de cada app:

| Variável | Client |
|---|---|
| `KEYCLOAK_CLIENT_SECRET` | `aira-auth` |
| `KEYCLOAK_GATEWAY_CLIENT_SECRET` | `aira-gateway` |
| `KEYCLOAK_ADMIN_CLIENT_SECRET` | `aira-admin-cli` |

---

## Clients configurados no realm `aira`

| Client | Tipo | Usado por |
|---|---|---|
| `aira-web` | public (PKCE) | SPA `apps/web` |
| `aira-gateway` | confidential | `apps/api-gateway` — valida JWT |
| `aira-admin-cli` | confidential (service account) | `apps/api-app` — gerencia usuários |
| `aira-auth` | confidential (service account) | `apps/api-auth` — login, SSO Google, provisionamento |

## Roles de realm configuradas

| Role | Grupo padrão | Atribuída por |
|---|---|---|
| `admin` | `aira-admins` | manual |
| `user` | `aira-users`, `aira-admins` | manual |
| `mjv-member` | `mjv-members` | Google SSO mapper (`google-hardcoded-role-mjv-member`) |
| `customer-member` | `aira-customers` | email/senha flow |
