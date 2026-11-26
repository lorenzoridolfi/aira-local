# Retry Automático Após Refresh em 401 Design

**Spec**: `.specs/features/auth-401-refresh-retry/spec.md`
**Status**: Draft

---

## Architecture Overview

O ponto de entrada de todo bug é `apiFetch` (`apps/web/src/lib/api.ts`) — uma função de módulo, não um hook, chamada por 20+ services/hooks fora de componentes React. `AuthProvider.tsx` já sabe fazer refresh (`refreshForTenant`) e já guarda o access token em estado React, mas `apiFetch` não tem como chamar hooks nem ler Context diretamente.

A solução introduz um módulo-ponte **fora do React** (`auth-session.ts`) que:
1. `AuthProvider` registra sua função de refresh nele, uma vez, via `useEffect`.
2. `apiFetch` chama esse módulo quando recebe 401 — o módulo garante single-flight (uma única chamada de rede mesmo com N chamadores concorrentes) e devolve o novo token (ou `null` em falha) para quem pediu.
3. Em sucesso, o próprio `refreshAccessToken` do `AuthProvider` já atualiza o estado React (`accessToken`/`user`) como efeito colateral — nenhuma sincronização extra é necessária.
4. Em falha, `AuthProvider` zera `user`/`accessToken`; o `AuthGuard` existente já redireciona para `/login` reativamente (`isAuthenticated = user !== null`) — não é necessário nenhum redirect explícito novo.

```mermaid
sequenceDiagram
    participant Hook as useFetch / serviço (N chamadas)
    participant apiFetch as apiFetch (api.ts)
    participant Bridge as auth-session.ts
    participant Auth as AuthProvider.refreshAccessToken
    participant API as POST /auth/refresh

    Hook->>apiFetch: apiFetch(path, {token})
    apiFetch->>apiFetch: fetch(path) → 401
    apiFetch->>Bridge: requestSingleFlightRefresh()
    Note over Bridge: 1ª chamada cria a Promise;<br/>chamadas concorrentes reusam a mesma
    Bridge->>Auth: refreshAccessToken()
    Auth->>API: POST /auth/refresh (cookie aira_rt + X-CSRF-Token)
    alt sucesso
        API-->>Auth: 200 {access_token, user}
        Auth->>Auth: setTokensInternal() (estado React atualizado)
        Auth-->>Bridge: novo access_token
        Bridge-->>apiFetch: novo access_token
        apiFetch->>apiFetch: refaz fetch(path) com novo token (attempt=1)
        apiFetch-->>Hook: resultado da 2ª tentativa
    else falha
        API-->>Auth: 401 / erro de rede
        Auth->>Auth: setAccessToken(null); setUser(null)
        Auth-->>Bridge: null
        Bridge-->>apiFetch: null
        apiFetch-->>Hook: propaga ApiError(401) original
        Note over Auth: AuthGuard detecta isAuthenticated=false<br/>e redireciona para /login
    end
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component                                    | Location                                          | How to Use                                                                                     |
| ---------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `csrfHeader()` / `customerIdHeader()` / `storedSelectedCustomer()` | `apps/web/src/providers/AuthProvider.tsx` (já existentes) | Reusados sem alteração dentro do novo `refreshAccessToken` — mesmo padrão de `refreshForTenant` |
| `setTokensInternal`                            | `apps/web/src/providers/AuthProvider.tsx:199`      | Reusado para aplicar o novo token/usuário após refresh reativo — fonte única de verdade do estado |
| `refreshSeq` (ref latest-wins)                 | `apps/web/src/providers/AuthProvider.tsx:226`      | Reusado (não duplicado) pelo novo `refreshAccessToken`, para coordenar com `refreshForTenant` e evitar rotação concorrente do `aira_rt` |
| `AuthGuard`                                    | `apps/web/src/providers/AuthGuard.tsx`             | Nenhuma mudança — já redireciona para `/login` quando `isAuthenticated` vira `false`            |
| `getCookie`                                    | `apps/web/src/lib/api.ts:18`                        | Reusado indiretamente via `csrfHeader()`                                                        |
| `ApiError`                                     | `apps/web/src/lib/api.ts:7`                         | Mantido — continua sendo o erro propagado quando o refresh falha ou o retry também dá 401       |

### Integration Points

| System                          | Integration Method                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `POST /auth/refresh` (api-auth, via api-gateway) | Já existente e inalterado — `refreshAccessToken` chama exatamente o mesmo endpoint que `refreshForTenant`, com cookie `aira_rt` (HttpOnly) + `X-CSRF-Token` (double-submit) |
| 20+ callers de `apiFetch`        | Nenhuma mudança de assinatura pública — o retry é transparente dentro de `apiFetch`                    |

---

## Components

### `auth-session.ts` (novo)

- **Purpose**: Ponte fora do React entre `apiFetch` (função pura) e `AuthProvider` (estado React); implementa o lock single-flight do refresh reativo.
- **Location**: `apps/web/src/lib/auth-session.ts`
- **Interfaces**:
  - `setAuthRefreshHandler(fn: (() => Promise<string | null>) | null): void` — chamado pelo `AuthProvider` para registrar/desregistrar a função de refresh viva
  - `requestSingleFlightRefresh(): Promise<string | null>` — chamado por `apiFetch` em um 401; devolve o novo access token em sucesso, `null` em falha ou se nenhum handler estiver registrado. Concorrência: 1ª chamada cria a promise compartilhada; chamadas subsequentes enquanto ela está pendente reusam a mesma promise (sem nova chamada de rede)
- **Dependencies**: nenhuma (módulo puro, sem import de React nem de `api.ts`/`AuthProvider.tsx` — evita ciclo de import)
- **Reuses**: n/a (módulo novo, mínimo)

### `apiFetch` (modificado)

- **Purpose**: Client HTTP central; agora também intercepta 401 e tenta reautenticar antes de propagar o erro.
- **Location**: `apps/web/src/lib/api.ts`
- **Interfaces**:
  - `apiFetch<T>(path: string, init?: RequestInit & { token?: string | null; csrf?: boolean }): Promise<T>` — assinatura pública inalterada
  - (interno) `doFetch<T>(path, init, attempt: number): Promise<T>` — implementação real; `apiFetch` chama `doFetch(path, init, 0)`
- **Dependencies**: `requestSingleFlightRefresh` de `auth-session.ts`
- **Reuses**: toda a lógica existente de headers/CSRF/mocks; só adiciona o branch de 401 dentro do bloco `if (!res.ok)`

**Regra do retry** (dentro de `doFetch`, quando `!res.ok`):
- Só tenta refresh quando: `res.status === 401 && token` (havia um token de sessão, ou seja, era uma chamada autenticada) `&& attempt === 0` (nunca no retry) `&& !isAuthPath` (não reage a 401 de chamadas de `/auth/*`, que não passam por `apiFetch` hoje mas fica documentado como guarda futura)
- Em sucesso do refresh: `return doFetch<T>(path, { ...init, token: newToken, csrf }, attempt + 1)` — o `csrf` é relido do cookie (`getCookie('aira_csrf')`) dentro da nova chamada, então já pega o valor rotacionado pelo refresh
- Em falha do refresh (`null`) ou em 401 no `attempt === 1`: cai no comportamento atual — `throw new ApiError(res.status, ...)`

### `AuthProvider.tsx` (modificado)

- **Purpose**: Adiciona a função de refresh reativo usada pelo 401-handler, e a registra na ponte.
- **Location**: `apps/web/src/providers/AuthProvider.tsx`
- **Interfaces**:
  - `refreshAccessToken(): Promise<string | null>` — nova função interna (não exposta no `AuthContextType`; só usada via `setAuthRefreshHandler`). Mesma implementação de rede que `refreshForTenant`, mas: (a) sempre usa o tenant persistido atual (`storedSelectedCustomer()`), (b) devolve o novo token ou `null` em vez de engolir o resultado, (c) participa do mesmo `refreshSeq` latest-wins
- **Dependencies**: `setTokensInternal`, `refreshSeq`, `csrfHeader`, `customerIdHeader`, `storedSelectedCustomer` (todos já existentes no arquivo)
- **Reuses**: quase 100% do corpo de `refreshForTenant` — extrai o miolo comum (chamada + parse + `setTokensInternal`) para não duplicar, mantendo `refreshForTenant` como está (ela ignora o retorno; `refreshAccessToken` o usa)

Registro (novo `useEffect`, próximo ao efeito de boot existente):
```ts
useEffect(() => {
  setAuthRefreshHandler(refreshAccessToken);
  return () => setAuthRefreshHandler(null);
}, [refreshAccessToken]);
```

---

## Data Models

Nenhum modelo novo — a feature é puramente de orquestração de chamadas já existentes (`RefreshApiResult`, `ApiError` permanecem como estão).

---

## Error Handling Strategy

| Error Scenario                                         | Handling                                                                                   | User Impact                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 401 numa chamada autenticada, refresh reativo tem sucesso | `apiFetch` refaz a chamada original 1x com o novo token; `AuthProvider` já atualizou o estado | Nenhum — a tela nem percebe que houve um 401                  |
| 401 numa chamada autenticada, refresh reativo falha       | `apiFetch` propaga o `ApiError(401)` original; `AuthProvider` zera `user`/`accessToken`      | `AuthGuard` redireciona para `/login` no próximo render        |
| 401 na chamada retried (attempt=1)                        | `apiFetch` propaga `ApiError(401)` direto, sem novo refresh                                  | Tela trata como erro (comportamento atual), sem loop            |
| N chamadas 401 concorrentes                               | `requestSingleFlightRefresh()` compartilha 1 única promise/chamada de rede                    | Nenhum — mesmo resultado do caso de sucesso/falha únicos, sem duplicar `POST /auth/refresh` |
| 401 numa chamada sem `token` (não autenticada)             | Não entra no branch de refresh (`token` falsy)                                                | Comportamento atual inalterado                                  |
| Erro não-401 (403, 500, rede)                              | Não entra no branch de refresh                                                                | Comportamento atual inalterado                                  |

---

## Tech Decisions (only non-obvious ones)

| Decision                                                    | Choice                                                                                   | Rationale                                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Como `apiFetch` (função pura) alcança o estado do `AuthProvider` (Context React) | Módulo-ponte `auth-session.ts` fora do React, com `setAuthRefreshHandler`/`requestSingleFlightRefresh` | `apiFetch` é chamado em 20+ services/hooks fora do ciclo de render; Context só é legível via hook dentro de componentes       |
| Onde vive o lock de refresh único                              | Dentro de `auth-session.ts` (promise module-level), não em `AuthProvider`                   | Precisa ser acessível/compartilhado por chamadores concorrentes de `apiFetch`, que não têm hook — um `useRef` em `AuthProvider` não resolveria isso |
| Reusar `refreshSeq` existente em vez de um lock novo dentro do `AuthProvider` | `refreshAccessToken` participa do mesmo contador latest-wins de `refreshForTenant`         | Evita que um refresh reativo (401) e um refresh de troca de tenant rotacionem `aira_rt` em paralelo (risco de detecção de reuse no backend) |
| Retry limitado a exatamente 1 tentativa                        | Parâmetro interno `attempt` em `doFetch`, não exposto na assinatura pública de `apiFetch`   | Requisito explícito da spec (REFRESH-05); evita loop infinito se o backend persistir em 401                                  |
| Sem redirect explícito para `/login` no código novo             | Reaproveita `AuthGuard` (`isAuthenticated = user !== null`)                                 | É o único mecanismo de redirect de sessão que o app já tem; duplicar criaria duas fontes de verdade                          |

---

## Known Environment Caveat

`.specs/codebase` (memória do projeto) já registra que `pnpm test` em `apps/web` está quebrado hoje por incompatibilidade de lockfile (`jsdom`→`undici@8.5.0`), fora do escopo desta feature. Os testes desta feature (`api.ts`, `AuthProvider.refresh.test.tsx`) devem ser escritos normalmente, mas a fase de Execute deve reportar explicitamente se o gate de teste não pôde rodar por essa causa pré-existente, sem tentar corrigi-la.
