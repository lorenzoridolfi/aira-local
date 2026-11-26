# Tasks — Auth do SSE do squad por ticket

Ordem: backend → gateway → front. Commits atômicos. Gate por camada abaixo.

## T1 — Deps + config do ticket [R3]
- `apps/api-ai-squad/requirements.txt`: `pyjwt>=2.8`, `redis>=5.0`; instalar no `.venv`.
- `src/config.py`: constantes `SSE_TICKET_SECRET` (`CREW_SSE_TICKET_SECRET`),
  `SSE_TICKET_TTL` (`CREW_SSE_TICKET_TTL`, default 60), `REDIS_URL` (`REDIS_URL`/`CREW_REDIS_URL`,
  default `redis://localhost:6379`).
- **Done when**: `.venv/bin/python -c "import jwt, redis"` OK; constantes importáveis.

## T2 — Serviço de ticket (JWT + Redis single-use) [R1, R2]
- Novo `src/routes/stream_ticket.py` (ou `src/stream_ticket.py`):
  - `emitir(sid) -> {ticket, expires_in}` (JWT HS256, claims sid/jti/iat/exp) — puro, sem Redis.
  - `validar(ticket, sid)` **SÍNCRONO** com `redis.Redis`: decode → checa `sid` do claim ==
    `sid` da rota → uso único `set(sse_ticket_used:{jti}, nx, ex=ttl+5)`; RedisError → fail-open;
    inválido/reutilizado → levanta `TicketInvalido`.
  - Cliente redis singleton lazy (`redis.Redis.from_url(REDIS_URL)`), injetável p/ teste.
- **Done when**: unit test com fake redis: mint→validar OK; 2ª validação do mesmo jti falha;
  sid divergente falha; assinatura adulterada falha.

## T3 — Rotas mint + validação no stream [R1, R2]
- `src/routes/sessions.py`:
  - `POST /sessions/{sid}/stream/ticket`: 404 se sessão não existe; senão `emitir(sid)`.
  - `GET /sessions/{sid}/stream`: novo query `ticket: str = ""`; no topo (antes do
    `StreamingResponse`) `validar(ticket, sid)`; `TicketInvalido` → `HTTPException(401)`.
- **Done when**: TestClient — `/stream` sem ticket → 401; ticket válido → 200 text/event-stream;
  mint devolve `{ticket, expires_in}`.

## T4 — Gateway allowlist do path exato [R4]
- `apps/api-gateway/src/plugins/auth.helpers.ts` `isPublicPath`: casar
  `^/squad/sessions/[^/]+/stream$` (regex; NÃO casar `/stream/ticket`).
- Teste no arquivo de teste do auth.helpers: `/squad/sessions/abc/stream` público;
  `/squad/sessions/abc/stream/ticket` NÃO público.
- **Done when**: teste do gateway verde.

## T5 — Front: ticket + EventSource [R5]
- `apps/web/src/features/aira-squad/lib/squad-engine.ts`:
  - `fetchStreamTicket(sid, token)` → `apiFetch<{ticket, expires_in}>('/squad/sessions/{sid}/stream/ticket', {method:'POST', token})`.
  - `streamSquadSession(sessionId, handlers, token)`: minta o ticket; no `.then` abre
    `new EventSource('/squad/sessions/{sid}/stream?ticket=…')` e anexa os listeners; guardar
    `closed` p/ o `close()` chamado durante o mint; erro no mint → `handlers.onError`.
- **Done when**: `tsc` OK; assinatura aceita token; handle síncrono preservado.

## T6 — Front: threading do token nos call sites [R6]
- `CanvasView.tsx`: passar `accessToken` nas 2 chamadas `streamSquadSession(...)` (linhas ~473 e ~825).
- Deps dos hooks já contêm accessToken (T4 anterior); confirmar.

## T7 — Gate final [R7]
- Backend: `.venv/bin/python -m pytest tests/ -k "ticket or stream or routes"`.
- Front: `vitest run` dos testes de aira-squad tocados + `tsc -b`.
- Gateway: `pnpm test` do auth.helpers.

## T8 — STATE.md
- Fechar a pendência SSE de D-SQA-01; registrar D-SQA-02 (ticket) + as flags de infra (REDIS_URL/secret/prod).
