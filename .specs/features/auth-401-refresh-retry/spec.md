# Retry Automático Após Refresh em 401 Specification

## Problem Statement

Quando o app fica muito tempo parado (idle), o access token em memória expira, mas o front não percebe: `AuthProvider` só chama `/auth/refresh` no boot da aplicação e na troca de tenant, nunca em reação a uma requisição de negócio. A primeira requisição feita após o idle recebe 401 do backend e o `apiFetch` (`apps/web/src/lib/api.ts`) apenas propaga esse erro como `ApiError(401, ...)` — cada tela trata isso como "erro genérico", sem nunca tentar renovar a sessão. O usuário, que continua efetivamente logado (o `aira_rt` HttpOnly ainda é válido), vê a tela quebrar e precisa recarregar a página ou relogar manualmente.

## Goals

- [ ] Qualquer requisição de negócio que receba 401 dispara automaticamente **uma única** tentativa de refresh do access token, sem intervenção do usuário
- [ ] Se o refresh tiver sucesso, a requisição original que tomou 401 é refeita automaticamente com o novo token, de forma transparente para quem chamou
- [ ] Se houver N requisições simultâneas retornando 401 (cenário comum ao voltar de idle: várias chamadas disparam juntas), apenas 1 chamada de refresh é feita — as demais aguardam o mesmo resultado
- [ ] Se o refresh falhar (refresh token expirado/inválido), a sessão é encerrada e o usuário é redirecionado para o login, sem retry adicional

## Out of Scope

| Feature                                                                 | Reason                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Renovação proativa de token antes de expirar (timer baseado em `exp`)   | O pedido é reativo (agir sobre o 401 já ocorrido), não preventivo. Fica como possível melhoria futura em `STATE.md`.                                                                          |
| Client de workspaces/chat (`apps/web/src/features/workspaces/services/api-client.ts`) | Fala com backend FastAPI separado (porta 5802) e hoje não envia `Authorization` — não participa do fluxo de auth JWT. Fora de escopo até esse client passar a autenticar do mesmo jeito. |
| Conexões SSE (`EventSource`, ex.: `personas/grupos/stream`)             | Usam ticket JWT de curta duração via querystring, não o access token via header; `EventSource` nativo não permite reenviar headers/retry como um `fetch`. Mecanismo de renovação é diferente e deve ser tratado à parte se necessário. |
| Múltiplas tentativas de refresh (backoff, retry do próprio refresh)      | Requisito explícito do usuário é **uma única** tentativa. Falha do refresh = logout, não retry.                                                                                              |
| Renovação de token para chamadas de login/logout/refresh em si          | Essas chamadas não devem entrar em loop de refresh-on-401 (o próprio `/auth/refresh` pode retornar 401 em caso de falha — isso é o sinal de "sessão morta", não um novo 401 a ser tratado). |

---

## User Stories

### P1: Retry transparente após refresh bem-sucedido ⭐ MVP

**User Story**: Como usuário logado que deixou o app parado por um tempo, quero que minha próxima ação simplesmente funcione, sem ver erro nem precisar relogar, para que o idle não interrompa meu trabalho.

**Why P1**: É o comportamento central pedido — sem ele o bug persiste.

**Acceptance Criteria**:

1. WHEN uma requisição feita via `apiFetch` retorna 401 THEN o sistema SHALL disparar uma tentativa de refresh (`POST /auth/refresh`) antes de propagar o erro ao chamador
2. WHEN o refresh retorna sucesso (200, novo `access_token`) THEN o sistema SHALL reexecutar automaticamente a requisição original com o novo token e devolver o resultado dessa segunda tentativa ao chamador original — como se o 401 nunca tivesse acontecido
3. WHEN o refresh tem sucesso THEN o novo `access_token` SHALL ficar disponível para as próximas requisições da sessão (estado do `AuthProvider` atualizado), não apenas para o retry pontual
4. WHEN a requisição original é um `POST`/`PUT`/`PATCH`/`DELETE` THEN o sistema SHALL reexecutá-la da mesma forma que um `GET` — o 401 ocorre antes de qualquer processamento no backend (rejeição no guard de auth), então repetir a chamada é seguro
5. WHEN a reexecução (retry) da requisição original também retorna 401 THEN o sistema SHALL propagar esse segundo 401 normalmente, SEM tentar um novo refresh (evita loop infinito)

**Independent Test**: Simular expiração do access token (ex.: token manipulado/expirado em teste), disparar uma chamada via `apiFetch`, e verificar que o resultado final é o dado esperado (não um erro 401), com apenas uma chamada a `/auth/refresh` e uma repetição da chamada original nos logs/mocks de rede.

---

### P1: Refresh único para requisições concorrentes ⭐ MVP

**User Story**: Como usuário cujo app dispara várias chamadas em paralelo ao voltar de idle (ex.: várias seções da tela recarregando dados ao mesmo tempo), quero que apenas uma tentativa de refresh aconteça, para não sobrecarregar o backend nem correr risco de invalidar cookies por rotação concorrente do refresh token.

**Why P1**: Sem isso, N requisições 401 simultâneas disparam N chamadas de refresh, o que colide com a rotação do `aira_rt` (`RefreshTokenUseCase`) e pode causar falhas de reuso/CSRF, além de esbarrar no rate limit (`ThrottlerGuard`) do endpoint.

**Acceptance Criteria**:

1. WHEN múltiplas requisições em andamento retornam 401 dentro da mesma janela (antes de qualquer refresh anterior terminar) THEN o sistema SHALL disparar apenas UMA chamada a `POST /auth/refresh`, compartilhada entre todas
2. WHEN o refresh compartilhado conclui com sucesso THEN todas as requisições que aguardavam SHALL ser reexecutadas com o novo token
3. WHEN o refresh compartilhado falha THEN todas as requisições que aguardavam SHALL propagar 401 (ou o erro correspondente) sem tentativas adicionais individuais

**Independent Test**: Disparar 3+ chamadas `apiFetch` "ao mesmo tempo" (sem aguardar sequencialmente) contra um token expirado, mockando o endpoint de refresh, e verificar que o mock de `/auth/refresh` foi chamado exatamente 1 vez.

---

### P1: Logout ao falhar o refresh ⭐ MVP

**User Story**: Como usuário cuja sessão realmente expirou (refresh token também inválido/expirado), quero ser levado para a tela de login de forma clara, em vez de ver erros soltos pela aplicação.

**Why P1**: Completa o ciclo — sem isso, uma falha real de sessão deixa a UI em estado inconsistente (token zerado mas usuário "preso" na tela quebrada).

**Acceptance Criteria**:

1. WHEN a única tentativa de refresh retorna erro (401, rede, ou qualquer falha) THEN o sistema SHALL limpar o estado de sessão local (equivalente ao `logout()` hoje disparado manualmente em `UserMenu.tsx`)
2. WHEN a sessão local é limpa por falha de refresh THEN o sistema SHALL redirecionar o usuário para a tela de login
3. WHEN a falha de refresh acontece THEN o sistema SHALL propagar o 401 original ao(s) chamador(es) que originaram o fluxo (para telas que tratam erro localmente antes do redirect efetivar)

**Independent Test**: Mockar `/auth/refresh` retornando 401, disparar uma chamada `apiFetch` com token expirado, e verificar que o usuário é redirecionado para `/login` (ou rota equivalente) e que `accessToken`/`user` do `AuthProvider` ficam nulos.

---

## Edge Cases

- WHEN o próprio endpoint `/auth/refresh` retorna 401 (chamado diretamente, não via retry de outra requisição) THEN o sistema SHALL tratar como falha de refresh (logout), NÃO entrar em novo ciclo de refresh-on-401
- WHEN uma requisição de negócio recebe 401 mas o usuário NÃO está autenticado no front (`accessToken` já nulo, ex.: chamada feita por engano após logout) THEN o sistema SHALL propagar o 401 diretamente, sem tentar refresh (não há sessão para renovar)
- WHEN o refresh tem sucesso mas o cookie `aira_csrf` mudou (rotação) THEN o retry de requisições que dependem de CSRF (rotas `/auth/*`) SHALL usar o novo valor do cookie, não um valor em cache da tentativa anterior
- WHEN duas abas/instâncias do app estão abertas e uma força refresh enquanto a outra também detecta 401 THEN cada aba SHALL coalescer seus próprios 401 concorrentes independentemente (não há requisito de coordenação cross-tab nesta spec — cada aba tem seu próprio estado de `AuthProvider` em memória)
- WHEN a requisição original falha por outro motivo que não seja 401 (403, 500, rede) THEN o sistema SHALL propagar o erro normalmente, sem acionar refresh

---

## Requirement Traceability

| Requirement ID | Story                                   | Phase  | Status  |
| -------------- | ---------------------------------------- | ------ | ------- |
| REFRESH-01     | P1: Retry transparente                   | T3, T4 | Verified |
| REFRESH-02     | P1: Retry transparente                   | T2, T3, T4 | Verified |
| REFRESH-03     | P1: Retry transparente                   | T2     | Verified |
| REFRESH-04     | P1: Retry transparente                   | T3     | Verified |
| REFRESH-05     | P1: Retry transparente (anti-loop)       | T3, T4 | Verified |
| REFRESH-06     | P1: Refresh único concorrente            | T1, T4 | Verified |
| REFRESH-07     | P1: Refresh único concorrente            | T1, T4 | Verified |
| REFRESH-08     | P1: Refresh único concorrente            | T1, T4 | Verified |
| REFRESH-09     | P1: Logout ao falhar refresh             | T2, T4 | Verified |
| REFRESH-10     | P1: Logout ao falhar refresh             | T2, T4 | Verified |
| REFRESH-11     | P1: Logout ao falhar refresh             | T3     | Verified |

**ID format:** `REFRESH-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 11 total, 11 mapped to tasks, 0 unmapped ✅ — implementação completa em `0f252a1f`..`d36c4642` (branch `develop`)

---

## Success Criteria

- [ ] Após idle prolongado, a primeira ação do usuário completa com sucesso sem erro visível, mesmo com o access token expirado
- [ ] Nenhuma tela precisa de tratamento próprio de 401 — o comportamento é centralizado no client HTTP
- [ ] `POST /auth/refresh` é chamado no máximo 1 vez por rajada de 401s concorrentes
- [ ] Sessão realmente expirada (refresh token inválido) sempre resulta em redirect limpo para login, sem estados inconsistentes de UI
