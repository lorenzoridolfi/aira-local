# Fluxo de Autenticação — Aira Plataform

Documento conceitual que descreve em detalhe todos os caminhos de autenticação da plataforma: login por e-mail/senha, SSO Google via popup e restauração de sessão. Cobre cada camada do sistema, do browser ao provedor de identidade externo.

---

## Visão geral da arquitetura de autenticação

```
┌─────────────────────────────────────────────────────────────────────┐
│  Browser                                                            │
│  ┌──────────────┐   ┌────────────────────────────────────────────┐ │
│  │  Janela       │   │  Popup (Google SSO)                        │ │
│  │  principal    │   │  window.open('/auth/google')               │ │
│  │  (React SPA)  │◄──│  postMessage({ tokens }) → window.close() │ │
│  └──────┬───────┘   └────────────────────────────────────────────┘ │
└─────────┼───────────────────────────────────────────────────────────┘
          │ HTTP
          ▼
┌─────────────────────┐
│  api-gateway        │  Fastify — porta 3000
│  (BFF / borda)      │  • Valida JWT via JWKS do Keycloak
│                     │  • Proxy /auth/* → api-auth (sem JWT)
│                     │  • Proxy /api/app/* → api-app (com JWT)
└─────────┬───────────┘
          │ HTTP (interno Docker)
          ▼
┌─────────────────────┐
│  api-auth           │  NestJS — porta 3002
│  (autenticação)     │  • Emite e renova tokens
│                     │  • Orquestra o Authorization Code Flow
│                     │  • Provisiona papéis de usuário
└─────────┬───────────┘
          │ HTTP (interno Docker)
          ▼
┌─────────────────────┐
│  Keycloak           │  Quay.io Keycloak 25 — porta 8080
│  (Identity Provider)│  • Realm: aira
│                     │  • Clients: aira-auth, aira-gateway, aira-web, aira-admin-cli (Admin REST)
│                     │  • Identity Provider: google
└─────────┬───────────┘
          │ OAuth 2.0 / OIDC (internet)
          ▼
┌─────────────────────┐
│  Google OAuth 2.0   │  accounts.google.com
│                     │  • Autentica usuários MJV
└─────────────────────┘
```

---

## 1. Login por e-mail e senha

Utilizado por usuários do tipo **customer-admin** ou **customer-member** (clientes da plataforma). Emprega o grant **Resource Owner Password Credentials (ROPC)** do OAuth 2.0, onde o api-auth troca as credenciais diretamente por tokens sem redirecionar o browser.

### Diagrama de sequência

```mermaid
sequenceDiagram
    actor U as Usuário
    participant F as LoginForm<br/>(React)
    participant AP as AuthProvider<br/>(React Context)
    participant GW as api-gateway<br/>:3000
    participant AU as api-auth<br/>:3002
    participant KC as Keycloak<br/>:8080

    U->>F: Preenche e-mail + senha<br/>e clica "Entrar"
    F->>AP: login({ email, password })
    AP->>GW: POST /auth/login<br/>{ email, password }
    GW->>AU: POST /auth/login<br/>(proxy — sem validação JWT)
    AU->>KC: POST /realms/aira/protocol/openid-connect/token<br/>grant_type=password<br/>client_id=aira-auth<br/>client_secret=***<br/>username=email&password=senha
    KC-->>AU: 200 OK<br/>{ access_token, refresh_token, expires_in }
    AU-->>GW: 200 OK<br/>{ access_token, refresh_token, user }
    GW-->>AP: 200 OK<br/>{ access_token, refresh_token, user }
    AP->>AP: setAccessToken(access_token)<br/>setUser(parseJwt(access_token))
    AP->>AP: localStorage.setItem('aira_refresh_token',<br/>refresh_token)
    AP-->>F: user (objeto hidratado)
    F->>F: navigate('/')
```

### Conceitos-chave

| Conceito | Detalhe |
|----------|---------|
| **ROPC grant** | O frontend nunca vê as credenciais Keycloak — o api-auth faz a troca internamente |
| **Access token (JWT)** | Curta duração (~5 min). Mantido apenas em memória React (não persiste no localStorage para reduzir superfície de XSS) |
| **Refresh token** | Longa duração. Salvo no `localStorage` com chave `aira_refresh_token` para restaurar sessão |
| **Proxy sem JWT** | O gateway deixa `/auth/*` passar sem verificar JWT — o próprio api-auth é quem emite os tokens |

---

## 2. SSO Google via popup

Utilizado por colaboradores **mjv-admin** ou **mjv-member** que se autenticam com conta Google corporativa. Emprega o grant **Authorization Code Flow** do OAuth 2.0, orquestrado pelo Keycloak como intermediário (Identity Broker).

O fluxo acontece em uma **janela popup** para que a página principal nunca saia da tela de login — experiência semelhante a qualquer aplicação moderna que usa "Login com Google".

### Diagrama de sequência

```mermaid
sequenceDiagram
    actor U as Usuário
    participant F as LoginForm<br/>(React — janela principal)
    participant POP as Popup<br/>(nova janela)
    participant GW as api-gateway<br/>:3000
    participant AU as api-auth<br/>:3002
    participant KC as Keycloak<br/>:8080
    participant G as Google OAuth<br/>accounts.google.com

    U->>F: Clica "Continuar com Google"
    F->>F: Registra listener window.addEventListener('message')
    F->>POP: window.open('/auth/google', 'google-sso', ...)<br/>Popup centralizado 500×650px

    POP->>GW: GET /auth/google
    GW->>AU: GET /auth/google<br/>(proxy — sem validação JWT)
    AU->>AU: buildAuthorizationUrl()<br/>client_id=aira-auth<br/>redirect_uri=http://localhost:3000/auth/callback<br/>kc_idp_hint=google
    AU-->>POP: 302 Redirect → Keycloak auth URL

    POP->>KC: GET /realms/aira/protocol/openid-connect/auth<br/>?client_id=aira-auth&kc_idp_hint=google&...
    Note over KC: kc_idp_hint=google instrui<br/>o Keycloak a pular sua própria<br/>tela de login e ir direto ao Google
    KC-->>POP: 302 Redirect → Google OAuth

    POP->>G: GET accounts.google.com/o/oauth2/auth<br/>?client_id=GOOGLE_CLIENT_ID&...
    U->>POP: Seleciona conta Google<br/>e autoriza
    G-->>POP: 302 Redirect → Keycloak callback<br/>?code=google_auth_code

    POP->>KC: GET /realms/aira/broker/google/endpoint<br/>?code=google_auth_code
    KC->>G: POST /token (troca código por tokens Google)
    G-->>KC: { id_token, access_token }
    KC->>KC: Cria ou atualiza usuário no realm aira<br/>com dados do perfil Google
    KC-->>POP: 302 Redirect → redirect_uri<br/>http://localhost:3000/auth/callback?code=KC_AUTH_CODE

    POP->>GW: GET /auth/callback?code=KC_AUTH_CODE
    GW->>AU: GET /auth/callback?code=KC_AUTH_CODE<br/>(proxy)
    AU->>KC: POST /realms/aira/protocol/openid-connect/token<br/>grant_type=authorization_code<br/>code=KC_AUTH_CODE<br/>redirect_uri=http://localhost:3000/auth/callback
    KC-->>AU: { access_token, refresh_token }

    AU->>KC: GET /admin/realms/aira/users/{sub}<br/>Authorization: Bearer admin_token
    KC-->>AU: perfil do usuário
    AU->>KC: POST /admin/realms/aira/users/{sub}/role-mappings<br/>role: mjv-member (default seguro; mjv-admin é promoção explícita)
    KC-->>AU: 204 No Content

    AU-->>POP: 302 Redirect → http://localhost:5173/auth/callback<br/>#access_token=...&refresh_token=...&expires_in=...

    POP->>POP: SsoCallbackView monta<br/>Lê tokens do URL hash
    Note over POP: window.opener existe?<br/>→ sim (está num popup)
    POP->>F: window.opener.postMessage(<br/>{ type: 'google_sso_success',<br/>  accessToken, refreshToken },<br/>window.location.origin<br/>)
    POP->>POP: window.close()

    F->>F: onMessage(event)<br/>Valida event.origin === window.location.origin
    F->>F: setTokens(accessToken, refreshToken)<br/>navigate('/')
```

### Conceitos-chave

| Conceito | Detalhe |
|----------|---------|
| **Popup em vez de redirect** | A janela principal permanece em `/login`. O fluxo OAuth completo (5 redirects) acontece no popup, invisível ao usuário |
| **`kc_idp_hint=google`** | Parâmetro Keycloak que instrui o realm a pular a própria tela de login e ir diretamente ao IDP configurado (Google). O Keycloak fica transparente |
| **`KEYCLOAK_PUBLIC_URL`** | O api-auth usa `http://keycloak:8080` internamente (Docker) para chamadas API-to-API, mas precisa de `http://localhost:8080` para a URL de redirect que o **browser** vai abrir. São variáveis distintas |
| **Identity Broker** | O Keycloak atua como intermediário: autentica com o Google e emite seus próprios tokens Keycloak. O frontend nunca fala com o Google diretamente |
| **Provisionamento de papel** | Após o login Google, o api-auth garante via Admin API que o usuário tem o papel `mjv-member` no realm (default seguro — promoção a `mjv-admin` é explícita). Idempotente. |
| **`postMessage` com validação de origin** | O listener no pai rejeita qualquer mensagem cuja `event.origin` não seja a própria aplicação — impede que páginas externas injetem tokens falsos |
| **Fallback de popup bloqueado** | Se o browser bloquear o popup, o botão mostra um toast explicativo. O `SsoCallbackView` também mantém o fluxo de página inteira como fallback |

---

## 3. Restauração de sessão

Quando o usuário recarrega a página ou abre uma nova aba, o React state é perdido — mas o `refresh_token` persiste no `localStorage`. O `AuthProvider` tenta restaurar a sessão automaticamente no mount.

```mermaid
sequenceDiagram
    participant AP as AuthProvider<br/>useEffect([])
    participant LS as localStorage
    participant GW as api-gateway<br/>:3000
    participant AU as api-auth<br/>:3002
    participant KC as Keycloak<br/>:8080

    AP->>LS: getItem('aira_refresh_token')
    alt Token encontrado
        AP->>GW: POST /auth/refresh<br/>{ refresh_token }
        GW->>AU: POST /auth/refresh (proxy)
        AU->>KC: POST /token<br/>grant_type=refresh_token
        KC-->>AU: { access_token, refresh_token }
        AU-->>AP: { access_token, refresh_token }
        AP->>AP: setAccessToken()<br/>setUser(parseJwt())
        AP->>LS: setItem('aira_refresh_token', novo_refresh_token)
    else Token ausente ou expirado
        AP->>LS: removeItem('aira_refresh_token')
        AP->>AP: setIsLoading(false)<br/>→ AuthGuard redireciona para /login
    end
```

---

## 4. Validação de JWT nas requisições autenticadas

Toda requisição para `/api/app/*` ou `/api/personas/*` passa pelo gateway, que valida o JWT antes de fazer o proxy.

```mermaid
sequenceDiagram
    participant F as Frontend
    participant GW as api-gateway
    participant KC as Keycloak<br/>JWKS endpoint
    participant APP as api-app

    F->>GW: GET /api/app/workspaces<br/>Authorization: Bearer {access_token}
    GW->>GW: authPlugin.onRequest hook
    GW->>KC: Busca chave pública (JWKS)<br/>GET /realms/aira/protocol/openid-connect/certs<br/>(cacheado por 10 min)
    KC-->>GW: { keys: [...] }
    GW->>GW: Verifica assinatura RS256<br/>Verifica exp, iss, aud
    alt JWT válido
        GW->>APP: GET /workspaces (proxy)<br/>headers originais + correlation-id
        APP-->>GW: 200 OK { data }
        GW-->>F: 200 OK { data }
    else JWT inválido ou expirado
        GW-->>F: 401 Unauthorized
        F->>F: AuthProvider detecta 401<br/>→ tenta refresh → se falhar, logout
    end
```

---

## 5. Resumo dos grants OAuth utilizados

| Fluxo | Grant OAuth 2.0 | Quem usa |
|-------|----------------|---------|
| Login e-mail/senha | Resource Owner Password Credentials (ROPC) | api-auth → Keycloak |
| Google SSO | Authorization Code Flow | browser → Keycloak → Google |
| Renovação de token | Refresh Token | api-auth → Keycloak |
| Validação de JWT | Verificação JWKS (não é um grant) | api-gateway → Keycloak |

---

## 6. Segurança — decisões relevantes

| Decisão | Motivo |
|---------|--------|
| Access token apenas em memória React | Tokens em `localStorage` são vulneráveis a XSS. Memória não persiste entre abas, mas é mais segura |
| Refresh token no `localStorage` | Tradeoff consciente: permite restaurar sessão. Mitigado por `HttpOnly` ser impossível em SPA pura; rotação de refresh token no Keycloak limita o dano |
| `postMessage` valida `event.origin` | Impede que páginas de terceiros (phishing, iframes) enviem tokens falsos ao listener do pai |
| Proxy `/auth/*` sem JWT no gateway | Correto por design — o api-auth é quem **emite** os tokens, não pode exigi-los antes de existirem |
| `KEYCLOAK_BASE_URL` vs `KEYCLOAK_PUBLIC_URL` | URLs internas Docker nunca chegam ao browser; qualquer URL que o browser precise resolver usa o hostname público (`localhost`) |
