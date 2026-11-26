# Keycloak Local — Configuração

**Coletado em**: 2026-06-12T22:27:13.142Z
**URL**: `http://localhost:8080`
**Realm**: `aira`
**Client principal**: `aira-auth`
**Versão KC**: `25.0.6`

---

## Realm Settings

| Campo | Valor |
|-------|-------|
| accessTokenLifespan | 604800 s |
| ssoSessionIdleTimeout | 2592000 s |
| ssoSessionMaxLifespan | 2592000 s |
| registrationAllowed | false |
| loginWithEmailAllowed | true |
| duplicateEmailsAllowed | false |
| resetPasswordAllowed | true |
| verifyEmail | false |

## Server Features (ativas)

- `impersonation`
- `device-flow`
- `kerberos`
- `ciba`
- `token-exchange`
- `authorization`
- `hostname-v2`
- `par`
- `js-adapter`
- `admin-api`
- `web-authn`
- `step-up-authentication`
- `account-api`
- `client-policies`
- `admin2`
- `account3`

---

## Client Principal: `aira-auth`

| Campo | Valor |
|-------|-------|
| publicClient | ❌ Não |
| bearerOnly | ❌ Não |
| standardFlowEnabled | ✅ Sim |
| directAccessGrantsEnabled | ✅ Sim |
| serviceAccountsEnabled | ✅ Sim |

### Redirect URIs

- `http://localhost:3000/auth/callback`
- `http://api-auth:3002/auth/callback`

### Protocol Mappers

- `app_role` (oidc-usermodel-attribute-mapper)
- `Client Host` (oidc-usersessionmodel-note-mapper)
- `Client ID` (oidc-usersessionmodel-note-mapper)
- `Client IP Address` (oidc-usersessionmodel-note-mapper)

### Service Account Roles

**realm-management**: view-realm, view-users, manage-users, impersonation

**realm roles**: default-roles-aira

---

## Todos os Clients

| clientId | tipo | standardFlow | directAccess | serviceAccount |
|----------|------|-------------|--------------|----------------|
| `aira-admin-cli` | confidential | ❌ Não | ❌ Não | ✅ Sim |
| `aira-auth` | confidential | ✅ Sim | ✅ Sim | ✅ Sim |
| `aira-gateway` | confidential | ❌ Não | ✅ Sim | ✅ Sim |
| `aira-web` | public | ✅ Sim | ❌ Não | ❌ Não |

---

## Realm Roles

- `customer-member`
- `offline_access`
- `mjv-admin`
- `uma_authorization`
- `customer-admin`
- `admin`
- `mjv-member`

---

## Identity Providers

_Nenhum Identity Provider configurado_
