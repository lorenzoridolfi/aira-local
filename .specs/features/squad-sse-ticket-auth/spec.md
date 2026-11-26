# Spec — Auth do SSE do squad por ticket (espelhando personas)

## Problema

`GET http://localhost:3000/squad/sessions/{id}/stream` retorna **401**. O `EventSource`
nativo do browser é GET-only e **não envia `Authorization`**, então o Bearer não chega e o
gateway rejeita (o path não está na allowlist). O backend `stream_session` hoje não tem auth
própria — confia no gateway.

## Objetivo

Reproduzir o padrão de ticket que as personas já usam para SSE (`gerar-direto`/`grupos`):
ticket **JWT HS256** de curta duração + **Redis** para uso único. O front minta o ticket por
`POST` autenticado (Bearer via `apiFetch`) e abre o `EventSource` com `?ticket=`.

## Decisão do usuário

Espelhar personas: **JWT (PyJWT) + Redis (uso único)**, não a alternativa stateless HMAC.
Divergência técnica assumida: o stream do squad é uma rota **síncrona**, então o cliente Redis
do uso único será **síncrono** (`redis.Redis`), evitando o loop-binding do `db.db_call`. O
mecanismo (JWT HS256 + `set nx` de uso único, fail-open em RedisError) é idêntico ao das personas.

## Requisitos

- **R1** — Backend `api-ai-squad`: `POST /squad/sessions/{sid}/stream/ticket` (autenticado via
  gateway/JWT) emite `{ ticket, expires_in }`. Ticket = JWT HS256 com claims `{ sid, jti, iat, exp }`.
- **R2** — Backend: `GET /squad/sessions/{sid}/stream?ticket=` valida o ticket ANTES de abrir o
  stream (assinatura, exp, `sid` do claim == `sid` da rota, uso único via Redis `sse_ticket_used:{jti}`).
  Inválido/expirado/reutilizado → **401**. RedisError no uso único → **fail-open** (como personas).
- **R3** — Backend: deps `pyjwt` + `redis` no `requirements.txt` (instaladas no `.venv`); config
  `CREW_SSE_TICKET_SECRET`, `CREW_SSE_TICKET_TTL` (default 60), `REDIS_URL`/`CREW_REDIS_URL`
  (default `redis://localhost:6379`).
- **R4** — Gateway: `isPublicPath` isenta de JWT **apenas** `^/squad/sessions/[^/]+/stream$`
  (o `/stream/ticket` continua exigindo JWT, pois vai por `fetch`).
- **R5** — Front `squad-engine.ts`: `fetchStreamTicket(sid, token)` (apiFetch POST) +
  `streamSquadSession(sid, handlers, token)` que minta o ticket e abre o `EventSource` com
  `?ticket=` (retorno síncrono do handle preservado; ES aberto no `.then`, respeitando `close()`).
- **R6** — Front `CanvasView.tsx`: passar `accessToken` nas 2 chamadas de `streamSquadSession`.
- **R7** — Testes verdes (backend: mint + validação 401/200 com fake redis; gateway: allowlist do
  path exato) e `tsc` sem novos erros.

## Fora de escopo

- Reescrever o backend em async por causa disso (a rota do stream segue síncrona).
- Owner-scoping das sessões (o ticket só restaura a barreira de autenticação que o Bearer dava;
  não introduz autorização por dono, que não existe neste protótipo).

## Riscos / dependências de infra (flag)

- **Prod**: a task ECS do `api-ai-squad` passa a exigir `REDIS_URL` + rede até o ElastiCache +
  a chave no secret compartilhado. Sem isso o uso único cai no fail-open (stream ainda funciona,
  mas sem a garantia de uso único). `CREW_SSE_TICKET_SECRET` também precisa existir no secret.
- **Dev**: `api-ai-squad` em dev roda imagem antiga (ver memória) — a rota `/ticket` só existe
  após rebuild da branch. Local (host) usa o `redis` do docker-compose (`localhost:6379`).
