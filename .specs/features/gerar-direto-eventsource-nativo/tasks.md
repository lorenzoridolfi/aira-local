# Tasks — gerar-direto via EventSource nativo

Ordem pensada para manter a árvore compilando a cada passo. `[P]` = paralelizável.

**Status:** T0–T7 ✅ feitos e verificados (tsc + vitest front verdes; 140 pytest unit verdes,
6 novos). T8 (UAT com backend+Redis+LLM) pendente — fazer com o usuário.

## T0 — Reverter abordagem fetch-event-source
- **What:** desfazer as mudanças não-commitadas da tentativa anterior.
- **Where:** `apps/web/src/features/synthetic-users/services/personas-sse.ts`,
  `apps/web/src/features/review/ReviewAttributesView.tsx`; `pnpm remove @microsoft/fetch-event-source`.
- **Done when:** `git diff` desses arquivos limpo (voltam ao commit f45c4a5c); dep fora do
  `package.json`/lock.
- **Gate:** `tsc --noEmit` verde (volta ao estado com o `for await` + guarda `recebeuConcluido`).

## T1 — Serviço GerarDiretoStreamService (backend)
- **What:** emitir(ticket+stash) e validar_e_carregar(ticket→user_id,payload).
- **Where:** novo `application/gerar_direto_stream_service.py`. Reusa `TicketInvalido`.
- **Reuses:** padrão JWT de `grupos_stream_service.py`; redis async client.
- **Done when:** métodos implementados; `json` (de/para) e chaves
  `gerar_direto_payload:{jti}` + `sse_ticket_used:{jti}`.
- **Tests:** unit (T5).

## T2 — DI factory  [depende T1]
- **What:** `get_gerar_direto_stream_service()` em `dependencies.py`.
- **Where:** `dependencies.py` (espelha `get_grupos_stream_service`).
- **Done when:** fábrica retorna serviço com secret/ttl das settings SSE.

## T3 — Rota POST ticket (guarded)  [depende T1,T2]
- **What:** `POST /personas/gerar-direto/ticket`.
- **Where:** `routes/personas.py` (bloco de rotas nomeadas, antes da curinga).
- **Done when:** recebe `GeradorPayload`, chama `svc.emitir(user_id, payload.model_dump())`,
  retorna `{ticket, expires_in}`.

## T4 — Rota GET stream (unguarded) + mount  [depende T1,T2]
- **What:** `GET /personas/gerar-direto/stream?ticket=…` → valida, carrega, streama.
- **Where:** novo `routes/personas_gerar_stream.py`; `main.py` inclui ANTES de `personas.router`.
- **Done when:** valida ticket (401 no handler), roda `gerar_direto_sse` com o payload,
  devolve `sse_response(..., heartbeat=…)`.

## T5 — Testes unitários do serviço  [P, depende T1]
- **What:** emitir→ticket+stash; validar_e_carregar happy path; uso único (2ª vez→TicketInvalido);
  payload ausente→TicketInvalido; RedisError→fail-open.
- **Where:** `tests/unit/test_gerar_direto_stream.py` (padrão de `test_grupos_stream.py`, fakes de redis).
- **Gate:** `.venv/bin/python -m pytest tests/unit -q` verde.

## T6 — Front: serviço ticket + EventSource  [depende T0]
- **What:** `fetchGerarDiretoTicket` + `gerarDiretoEventSource` (nativo) em `personas-sse.ts`.
- **Done when:** promise resolve com `GerarDiretoOutcome`; fecha ES no terminal; onerror→interrompido;
  abort→cancelado.

## T7 — Front: ReviewAttributesView usa os dois passos  [depende T6]
- **What:** POST ticket → `new EventSource` → switch por outcome.
- **Gate:** `tsc --noEmit` + `vitest run ReviewAttributesView.test.tsx` verdes.

## T8 — Verificação integrada / UAT
- **What:** rodar app; confirmar Network Type=`eventsource`; geração completa navega;
  drop no meio → interrompido sem navegar; 2º GET com mesmo ticket → 401.
- **Note:** exige backend + Redis + auth + LLM; combinar com o usuário.

## Dependências
```
T0 ─► T6 ─► T7 ─► T8
T1 ─► T2 ─► T3 ─► T8
      └───► T4 ─► T8
T1 ─► T5
```
