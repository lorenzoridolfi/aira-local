# api-ai-squad-v4 — stream e cancel da sessão em `/squad/v1/session/{id}/*`

Escopo: **Large** (SSE com tradução de eventos, ticket de uso único em Redis, gateway).
Continua `api-ai-squad-v4-session-run` (SRUN, `POST /squad/v1/session`).

## Contexto

O legado (`apps/api-ai-squad/src/v2/routes/sessions.py`) serve, além da criação:

| Legado | O que faz |
|---|---|
| `POST /squad/v2/sessions/{id}/cancel` | marca o cancelamento; 404 fora do tenant; 409 se não `running`; 200 `{session_id, status:"cancelling"}` |
| `POST /squad/v2/sessions/{id}/stream/ticket` | JWT; 404 fora do tenant; 200 `{ticket, expires_in}` (uso único, Redis) |
| `GET /squad/v2/sessions/{id}/stream?ticket=` | sem JWT (o `EventSource` não manda header; o gateway isenta o path); ticket inválido → 401; SSE com `plan`, `progress`, `phase`, `ended` (+ `gate`, `token`), catch-up para quem chega no meio, encerra no `ended` |

Frames que o front lê (`squad-engine.ts`):

```
plan     {session_id, total, phases: [{phase_id, name, index, status: pending|running|done}]}
progress {phase_id, name, index, total, status: running|done}
phase    {phase_id, name, primitive, text, contributors: []}
ended    {status: done|error|interrupted, readout?, readout_format?, error?}
```

## Decisões (usuário, 09/10/2026)

- **D-1 Uma `phase` por PASSO do workflow.** `phase_id` = chave do passo; o card sai quando o run
  deixa o passo (ou conclui), com o texto das tarefas `SUCCEEDED` do passo em ordem de `sequence`
  (cabeçalho `### <participante>` por tarefa) e `contributors` = participantes, na ordem. Plano e
  barra casam 1:1 com os cards.
- **D-2 `ended` no formato artefatos.** `done` → `readout` = as fases em ordem em markdown
  (`## <nome>\n\n<texto>`), `readout_format: "artefatos"`; `error` → `error` = mensagem do run;
  `interrupted` → só o status. Sem `data`/`degraded` (o v4 não gera entregável).
- **D-3 Backend + gateway.** O gateway isenta `/squad/v1/session/{id}/stream` de JWT (sem isso
  o `EventSource` leva 401). O front não muda nesta feature.
- **D-4 Caminhos** sob `/squad/v1/session/{id}` (`/cancel`, `/stream/ticket`, `/stream`), fora
  do OpenAPI, como o resto do compat.

## Requisitos

| ID | Requisito |
|---|---|
| SSC-01 | `POST …/{id}/cancel` (`runs:write`) cancela pelo `CancelRun` do v4 → 200 `{session_id, status:"cancelling"}` |
| SSC-02 | Cancel: run de outro tenant, inexistente ou id malformado → 404; run terminal → 409 |
| SSC-03 | `POST …/{id}/stream/ticket` (`runs:read`) → 200 `{ticket, expires_in}`; 404 fora do tenant/inexistente; Redis fora → 503 |
| SSC-04 | O ticket é de uso único, expira em `expires_in` (60 s), vale só para o run e o tenant em que foi emitido |
| SSC-05 | `GET …/{id}/stream?ticket=` sem ticket, inválido, expirado, reusado ou de outro run → 401, antes de abrir o stream |
| SSC-06 | O stream emite `plan` (sempre primeiro), depois `progress`/`phase` conforme o run anda, e `ended` quando o run é terminal — e fecha |
| SSC-07 | Quem chega no meio (ou depois do fim) recebe o mesmo estado: `plan` com o status atual de cada passo, as `phase` já fechadas, o `progress` do passo corrente e, se terminal, o `ended` |
| SSC-08 | `phase` nunca sai duas vezes; passo sem tarefa concluída sai com `text` vazio e `contributors` `[]` |
| SSC-09 | Nada de provider, modelo, tokens, custo, tenant ou input bruto nos frames |
| SSC-10 | O stream acorda pelos eventos do run no Redis; sem eles (degradado) segue por polling do banco |
| SSC-11 | Gateway: `/squad/v1/session/{id}/stream` público (ticket); `/stream/ticket` e `/cancel` seguem com JWT |

## Design

**Snapshot e diff, não tradução de evento.** O estado de cada frame é derivado do BANCO (run,
passos, artefatos e o workflow da versão executada) a cada despertar; os eventos do Redis são só o
despertador. Assim catch-up e ao vivo são o mesmo código (SSC-07), e nada se perde se um evento
não foi publicado (publisher degradado).

```
GET …/stream ─▶ redeem(ticket) ─401─▶
                 │ grant {run_id, tenant_id}
                 ▼
     loop: snapshot(run, steps, artifacts, workflow) ──▶ FrameTracker.frames() ──▶ SSE
            ▲                                                      │ ended → return
            └── events.read(block=5s) │ degradado: sleep(poll) ◀───┘
```

| Camada | Arquivo |
|---|---|
| Domínio | `orchestration/domain/session_stream.py` — `TaskOutput`, `SessionSnapshot`, `build_snapshot`, `render_markdown`, `FrameTracker` (plan/progress/phase/ended, sem repetir), `StreamGrant` |
| Porta outbound | `ports/outbound/stream_tickets.py` — `StreamTicketStore.issue(grant, ttl)` / `.redeem(ticket)`; `StreamTicketsUnavailableError` |
| Porta inbound | `ports/inbound/session_stream.py` — `IssueStreamTicket`, `SessionStream` (`redeem` + `frames`) |
| Casos de uso | `use_cases/session_stream.py` — `IssueStreamTicketUseCase`, `SessionStreamUseCase` |
| Redis | `infrastructure/cache/stream_tickets.py` — `RedisStreamTicketStore` (`SET EX`; resgate atômico por Lua GET+DEL), `DisabledStreamTicketStore`; `KeyBuilder.stream_ticket` |
| Router | `compat_session_run_router.py` — `/cancel`, `/stream/ticket`, `/stream` (`EventSourceResponse`) |
| Wiring | `bootstrap/container.py`, `OrchestrationApi` |
| Gateway | `apps/api-gateway/src/plugins/auth.helpers.ts` + teste |

## Tarefas

| T | O quê | Verificação |
|---|---|---|
| T1 | Domínio `session_stream.py` | unit `tests/unit/orchestration/domain/test_session_stream.py` |
| T2 | Portas + Redis/Disabled + fake de tickets | unit do fake; integration Redis do resgate único |
| T3 | Casos de uso | unit com fakes |
| T4 | Rotas + wiring | e2e `tests/e2e/test_session_stream_cancel.py` |
| T5 | Gateway | teste de `isPublicPath` |
| Gate | `make lint`, `make typecheck`, só os testes novos/alterados | |

## Fora do escopo

- `gate` (pedido humano — `WAITING_HUMAN`): o stream fica aberto com keep-alive; responder segue em
  `/api/v1/runs/{id}/human-requests`. `token`: sem produtor, como no legado.
- `rerun` (retomar) e o front.

## Rastreabilidade

| Requisito | Status |
|---|---|
| SSC-01..10 | ✅ unit `domain/test_session_stream.py` (8) + `use_cases/test_session_stream.py` (6); e2e `test_session_stream_cancel.py` (12, inclui o run completo com worker + LLM fake) |
| SSC-11 | ✅ `auth.helpers.spec.ts` (76) |
| Gate | ✅ `make lint`, `make typecheck` |

## Desvios registrados (SPEC_DEVIATION)

- **Run `QUEUED` já mostra o 1º passo `running`** (plan + progress), coerente com `legacy_status` (QUEUED → running).
- **Cancel aceita `WAITING_HUMAN`** (o `CancelRun` do v4 cancela qualquer não terminal); o legado dava 409 fora de `running`.
- **Passo em andamento quando o run falha/é cancelado não vira card**: só passos fechados saem, como as fases concluídas do legado.


> **Renomeado em 09/10/2026:** `/squad/v1/session/run…` → `/squad/v1/sessions…` → `/squad/v1/session…` (o `POST` cria na mesma coleção que o `GET /squad/v1/session` lista; ações sob `/sessions/{id}/…`). O caminho antigo responde 404.


## Adendo (09/10/2026) — detalhe da sessão, SSC-12

**Por quê.** O front já chamava criar/ticket/stream/cancel no v4, mas o canvas só abre o stream
DEPOIS de ler o detalhe em `GET /squad/sessions/{id}` (legado) — 404 no v4, então ticket e stream
nunca eram chamados (`CanvasView.tsx`, efeito [B]).

| ID | Requisito | Status |
|---|---|---|
| SSC-12 | `GET /squad/v1/session/{id}` (`runs:read`) → corpo `SquadSessionDetail` do legado (`session_id, squad, squad_slug, recipe:"", challenge, status, error, paused_gate:null, artifacts, readout, readout_format?, deliverable:null`), montado do MESMO snapshot do stream; 404 fora do tenant/id malformado; `GET …/session/triage` segue sendo a triagem | ✅ e2e (4) |
| SSC-13 | Front: `squadSessionPath` (detalhe do canvas e checagem de sessão viva do `createSquadSession`) → `/squad/v1/session/{id}` | ✅ |

Seguem no legado (404 com o v4): chat, approve, hitl, renomear, excluir, rerun, logs.
