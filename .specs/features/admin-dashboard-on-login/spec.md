# Spec: Admin Dashboard no Login do mjv-admin

**Feature ID:** ADL  
**Data:** 2026-05-26  
**Scope:** Medium — refinamento de comportamento existente com gaps de consistência  
**Status:** Pronto para implementação

---

## Contexto

Quando um usuário com role `mjv-admin` se autentica, o sistema deve apresentar automaticamente o painel administrativo (`AdminDashboard`). A lógica já existe parcialmente no código, mas há **inconsistências entre os três caminhos de autenticação** e uma lacuna no fluxo SSO via popup.

---

## Estado atual (auditoria)

| Caminho de login | Comportamento atual | Correto? |
|---|---|---|
| E-mail + senha | `appRole.startsWith("mjv-")` → `/settings?tab=dashboard` | ⚠️ Errado, pois email mjv sempre deve se logar mediante Google SSO. |
| Google SSO (Google Identity Services) | `appRole.includes('mjv')` → `/settings?tab=dashboard` | ⚠️ Errado, pois deve redirecionar somente `mjv-admn` |
| Google SSO popup (`SsoCallbackView`) | Envia `postMessage google_sso_success` ao opener | ❌ Nenhum handler no `LoginForm` escuta esse evento |
| Restauração de sessão (refresh de página) | `MjvHomeRedirect` → só `mjv-admin` → `/settings?tab=dashboard` | ✅ Correto |
| Navegação direta para `/` | `MjvHomeRedirect` → só `mjv-admin` → `/settings?tab=dashboard` | ✅ Correto |

---

## Requisitos

### ADL-01 — Login por e-mail/senha
> Ao fazer login com e-mail e senha, se a role for **exatamente** `mjv-admin`, o sistema deve redirecionar para `/settings?tab=dashboard`.  
> `mjv-member` **não** deve ser redirecionado para o dashboard — deve seguir para `/`.

**Arquivo:** `apps/web/src/features/auth/components/LoginForm.tsx`  
**Linha relevante:** `result.appRole.startsWith("mjv-")` → trocar por `result.appRole === "mjv-admin"`

---

### ADL-02 — Login por Google SSO (Google Identity Services)
> Ao autenticar via Google SSO com `useGoogleLogin`, se a role for **exatamente** `mjv-admin`, o sistema deve redirecionar para `/settings?tab=dashboard`.  
> A verificação atual (`appRole.includes('mjv')`) deve ser trocada por comparação exata.

**Arquivo:** `apps/web/src/features/auth/components/LoginForm.tsx`  
**Linha relevante:** `appRole.includes('mjv')` → trocar por `appRole === 'mjv-admin'`

---

### ADL-03 — Login por Google SSO via popup (SsoCallbackView → postMessage)
> O `LoginForm` deve escutar o evento `message` do `window` para receber `google_sso_success` enviado pelo `SsoCallbackView`.  
> Ao receber esse evento, se a role do token decodificado for `mjv-admin`, deve:
> 1. Chamar `setTokens(accessToken, refreshToken)`
> 2. Chamar `setCurrentTenant(null)`
> 3. Navegar para `/settings?tab=dashboard`
>
> Se a role for qualquer outro valor, navegar para `/`.

**Arquivo:** `apps/web/src/features/auth/components/LoginForm.tsx`  
**Implementação:** `useEffect` com `addEventListener("message", handler)` + cleanup `removeEventListener`  
**Segurança:** Validar `event.origin === window.location.origin` antes de processar

---

### ADL-04 — Restauração de sessão (já implementado — não alterar)
> Ao restaurar sessão via refresh token, o `MjvHomeRedirect` já redireciona `mjv-admin` corretamente para `/settings?tab=dashboard`.  
> Nenhuma alteração necessária em `App.tsx` ou `AuthProvider.tsx`.

---

### ADL-05 — Destino do dashboard (não muda rota)
> O destino consolidado é `/settings?tab=dashboard`, que renderiza `AdminDashboard` dentro do `SettingsView`.  
> **Não** criar rota dedicada `/admin/dashboard` neste escopo — a mudança de rota é uma decisão arquitetural separada.

---

## Comportamento esperado (fluxo feliz)

```
mjv-admin autentica (qualquer caminho)
  → sistema seta currentTenant = null
  → sistema navega para /settings?tab=dashboard
  → SettingsView renderiza com tab ativa = 'dashboard'
  → AdminDashboard é apresentado
```

---

## Comportamento de borda

| Cenário | Comportamento esperado |
|---|---|
| `mjv-member` faz login | Navega para `/` (HomeView normal) |
| `mjv-admin` sem tenant selecionado visita `/` | `MjvHomeRedirect` vê `currentTenantId == null` → mostra `HomeView` (comportamento atual mantido) |
| `mjv-admin` sem tenant visita `/` | `MjvHomeRedirect` redireciona para `/settings?tab=dashboard` (já funciona) |
| `customer-admin` com tenant selecionado visita `/` | `MjvHomeRedirect` vê `currentTenantId != null` → mostra `HomeView` (comportamento atual mantido) |
| `customer-member` com tenant selecionado visita `/` | `MjvHomeRedirect` vê `currentTenantId != null` → mostra `HomeView` (comportamento atual mantido) |
| Token JWT sem `app_role` | Fallback para `/` — sem dashboard (comportamento de erro já existente) |

---

## Arquivos impactados

| Arquivo | Mudança |
|---|---|
| `apps/web/src/features/auth/components/LoginForm.tsx` | ADL-01: fix comparação de role; ADL-02: fix comparação de role; ADL-03: adicionar listener de postMessage |

---

## Verificação (done when)

- [ ] `customer-admin` logando por e-mail+senha é redirecionado para `/settings?tab=dashboard`
- [ ] `customer-member` logando por e-mail+senha é redirecionado para `/`
- [ ] `mjv-admin` logando por Google SSO (Identity Services) é redirecionado para `/settings?tab=dashboard`
- [ ] `mjv-member` logando por Google SSO é redirecionado para `/`
- [ ] Refresh de página com sessão ativa de `mjv-admin` mantém o usuário em `/settings?tab=dashboard` (via `MjvHomeRedirect`)

---

## Decisões registradas

**ADL-D01:** Dashboard permanece em `/settings?tab=dashboard` (sem rota dedicada). Razão: mudança de rota exige redesign do AppLayout e da sidebar — escopo separado.

**ADL-D02:** A verificação de role deve usar igualdade estrita (`=== "mjv-admin"`), não `startsWith` ou `includes`. Razão: evitar que roles futuras (ex: `mjv-super-admin`) recebam o mesmo tratamento sem deliberação explícita.
