# Keycloak AWS — Configuração

**Coletado em**: 2026-06-12T22:27:15.648Z
**URL**: `https://key-cloak-dev.mjvmobile.com.br`
**Realm**: `MJV-Aira-dev`
**Client principal**: `mjv-aira-plataform-dev`
**Versão KC**: `26.6.3`

---

## Realm Settings

| Campo | Valor |
|-------|-------|
| accessTokenLifespan | 300 s |
| ssoSessionIdleTimeout | 1800 s |
| ssoSessionMaxLifespan | 36000 s |
| registrationAllowed | false |
| loginWithEmailAllowed | true |
| duplicateEmailsAllowed | false |
| resetPasswordAllowed | false |
| verifyEmail | false |

## Server Features (ativas)

- `passkeys`
- `impersonation`
- `device-flow`
- `ciba`
- `authorization`
- `hostname-v2`
- `par`
- `persistent-user-sessions`
- `admin-api`
- `user-event-metrics`
- `web-authn`
- `step-up-authentication`
- `jwt-authorization-grant`
- `dpop`
- `admin-fine-grained-authz-v2`
- `admin-v2`
- `workflows`
- `kerberos`
- `login-v2`
- `rolling-updates-v2`
- `recovery-codes`
- `update-email`
- `identity-brokering-api-v1`
- `log-mdc`
- `kubernetes-service-accounts`
- `account-api`
- `organization`
- `client-auth-federated`
- `client-policies`
- `opentelemetry`
- `token-exchange-standard-v2`
- `account-v3`

---

## Client Principal: `mjv-aira-plataform-dev`

| Campo | Valor |
|-------|-------|
| publicClient | ❌ Não |
| bearerOnly | ❌ Não |
| standardFlowEnabled | ✅ Sim |
| directAccessGrantsEnabled | ✅ Sim |
| serviceAccountsEnabled | ✅ Sim |

### Redirect URIs

- `/*`

### Protocol Mappers

_nenhum_

### Service Account Roles

**realm-management**: impersonation, query-users, query-groups, manage-users, view-users

**realm roles**: default-roles-mjv-aira-dev

---

## Todos os Clients

| clientId | tipo | standardFlow | directAccess | serviceAccount |
|----------|------|-------------|--------------|----------------|
| `mjv-aira-plataform-dev` | confidential | ✅ Sim | ✅ Sim | ✅ Sim |
| `nest-app` | confidential | ✅ Sim | ✅ Sim | ✅ Sim |
| `react-app` | public | ✅ Sim | ✅ Sim | ❌ Não |

---

## Realm Roles

- `admin`
- `mjv-admin`
- `superuser`
- `customer-admin`
- `plans-mjv`
- `customer-member`
- `mjv-user`
- `offline_access`
- `user`
- `mjv-member`
- `uma_authorization`
- `locked`

---

## Identity Providers

### `GoogleAuth` (google)

- **Enabled**: true
- **Google Client ID**: `485694262172-jgr4547a4ivvkanqui94os717o5o6bum.apps.googleusercontent.com`
- **Default Scope**: `openid profile email`
- **Mappers**: MJV Role Mapper
