# Design — gerar-direto via EventSource nativo

## Fluxo

```
Front                                Backend
─────                                ───────
POST /personas/grupos  ───────────►  cria grupo → { id }          [INALTERADO]
POST /personas/gerar-direto/ticket ► valida Bearer → emite JWT(jti,sub)
  body: GeradorPayload(grupo_id,…)     + SET gerar_direto_payload:{jti}=json (TTL)
                        ◄───────────  { ticket, expires_in }
new EventSource(
  /personas/gerar-direto/stream
    ?ticket=…)          ───────────►  valida ticket (uso único via
                                        sse_ticket_used:{jti}) → carrega payload
                                        → gerar_direto_sse(**payload,user_id)
                        ◄───SSE────    data: {tipo:progresso|concluido|erro}
onmessage: progresso→barra
  concluido→es.close()+navega
  erro→es.close()+toast
onerror(sem terminal)→interrompido
```

## Componentes

### Backend

**1. `application/gerar_direto_stream_service.py` — `GerarDiretoStreamService`**
Reusa o padrão de `GruposStreamService` (JWT HS256, mesmo secret/TTL SSE), + stash Redis.
- `emitir(user_id, payload: dict) -> dict`:
  - jti = uuid4; claims {sub, jti, iat, exp=now+ttl}; `jwt.encode(HS256, secret)`.
  - `await r.set(f"gerar_direto_payload:{jti}", json.dumps(payload), ex=ttl)`.
  - retorna `{ticket, expires_in: ttl}`.
- `validar_e_carregar(ticket) -> tuple[str, dict]`:
  - decode+valida (PyJWTError→TicketInvalido); extrai jti, sub.
  - uso único: `set(f"sse_ticket_used:{jti}", "1", nx=True, ex=ttl+5)`; falso→TicketInvalido
    ("ticket ja utilizado"); RedisError→fail-open (consistente com grupos).
  - `raw = await r.get(f"gerar_direto_payload:{jti}")`; None→TicketInvalido; `json.loads`.
  - `await r.delete(f"gerar_direto_payload:{jti}")` (consome).
  - retorna (sub, payload).
- Reusa `TicketInvalido` de `grupos_stream_service` (ou do módulo comum onde já vive).

**2. DI — `dependencies.py::get_gerar_direto_stream_service()`**
Espelha `get_grupos_stream_service`: redis async client + settings SSE (secret, ttl).

**3. Rota ticket (guarded) — `routes/personas.py`**
```py
@router.post("/gerar-direto/ticket")
async def emitir_ticket_gerar_direto(
    payload: GeradorPayload,
    user_id: str = Depends(get_current_user_id),
    svc: GerarDiretoStreamService = Depends(get_gerar_direto_stream_service),
):
    return await svc.emitir(user_id, payload.model_dump())
```
Registrada ANTES da rota curinga `/{persona_id}` (já é o caso: métodos POST não colidem
com GET curinga; ainda assim fica no bloco de rotas nomeadas).

**4. Rota stream (unguarded) — novo `routes/personas_gerar_stream.py`**
```py
@router.get("/gerar-direto/stream")
async def stream_gerar_direto(
    ticket: str,
    request: Request,
    svc: GerarDiretoStreamService = Depends(get_gerar_direto_stream_service),
    gen: PersonaGenerationService = Depends(get_persona_generation_service),
    llm: LLMClient = Depends(get_llm),
):
    user_id, payload = await svc.validar_e_carregar(ticket)  # TicketInvalido→401
    agen = gen.gerar_direto_sse(
        payload["quantidade"], payload["instrucoes"], llm=llm,
        atributos=payload.get("atributos"), grupo=payload.get("grupo"),
        user_id=user_id, grupo_id=payload.get("grupo_id"),
        contexto_produto=payload.get("contexto_produto"),
    )
    return sse_response(agen, request, heartbeat=get_settings().sse_heartbeat_interval_seconds)
```
Montar em `main.py` ANTES de `personas.router` (junto do `personas_grupos_stream`).

### Frontend

**5. `services/personas-sse.ts`**
- Remove import e função `gerarDiretoStream` (fetch-event-source).
- `fetchGerarDiretoTicket(payload, token) -> { ticket, expires_in }` via `apiFetch` POST
  `/personas/gerar-direto/ticket`.
- `gerarDiretoEventSource(ticket, { onProgress, signal }) -> Promise<GerarDiretoOutcome>`:
  - `const es = new EventSource(`${API_BASE}/personas/gerar-direto/stream?ticket=${enc}`)`.
  - `settled` guard + `finish(outcome){ es.close(); resolve(outcome) }`.
  - `onmessage`: parse; erro→finish(erro,msg); concluido→finish(concluido);
    progresso→onProgress.
  - `onerror`: finish(interrompido) (nativo reconectaria; fechamos — ticket é uso único).
  - signal.abort→finish(cancelado).
- Mantém `GerarDiretoOutcome`/`GerarDiretoStatus`.

**6. `features/review/ReviewAttributesView.tsx`**
- Após criarGrupo: `const { ticket } = await fetchGerarDiretoTicket(payload, accessToken)`.
- `const outcome = await gerarDiretoEventSource(ticket, { onProgress, signal: controller.signal })`.
- switch por `outcome.status` (cancelado→return; erro→toast+attributes;
  interrompido→toast+attributes; concluido→success+flushSync+navigate). [igual à versão atual]

**7. Dependência** — `pnpm remove @microsoft/fetch-event-source`.

## Riscos / notas

- **EventSource nativo não envia Authorization** — auth só via ticket (opaco, uso único,
  TTL curto). Igual ao `/grupos/stream`.
- **Reconexão nativa** pós-close do servidor: mitigada por `es.close()` no terminal +
  ticket de uso único (segundo GET → 401, sem regenerar).
- **fail-open no uso único** (RedisError) herdado do padrão de grupos: aceitável.
- **CORS**: rota GET SSE cross-origin; assume paridade com `/grupos/stream`. Validar no UAT.
- **Gateway (achado no UAT):** o `isPublicPath` do api-gateway isenta de JWT por path EXATO.
  Foi preciso adicionar `/personas/gerar-direto/stream` ao allowlist (`auth.helpers.ts`),
  igual ao `/personas/grupos/stream` — senão o EventSource (sem header) cai em 500.
  Requer **restart do gateway**.
- **Bug no heartbeat SSE (achado no UAT, afeta TODO SSE):** `sse.py::_wrap` usava
  `asyncio.wait_for(it.__anext__(), timeout=heartbeat)`, que CANCELA o `__anext__` em
  andamento no timeout → CancelledError no gerador no meio da chamada LLM (>heartbeat) →
  stream fechava sem erro nem conclusão (~corte em ~heartbeat=20 s; a 1ª fase leva ~25 s).
  Fix: preservar a MESMA task entre heartbeats via `asyncio.wait({task}, timeout)` (não
  cancela o pending). Teste: `tests/unit/test_sse_wrap.py`. Requer **restart da API**.
