# gerar-direto-sse-robusto — Especificação

## Problem Statement

A rota `POST /personas/gerar-direto` (`routes/personas.py:211`) emite SSE via
`StreamingResponse(generate(), media_type="text/event-stream")` **sem headers de
streaming e com handler síncrono**. Isso a torna frágil comparada à rota de
referência `GET /grupos/stream` (`routes/personas_grupos_stream.py:31`): sem
`Cache-Control: no-cache` e `X-Accel-Buffering: no`, o SSE é bufferizado por
proxy (gateway/ALB/nginx) e os eventos de progresso chegam de uma vez só no
fim; sem heartbeat nem detecção de desconexão, a conexão pode ser derrubada por
idle-timeout e a geração continua rodando mesmo com o cliente desconectado.

## Goals

- [ ] `/gerar-direto` emite os mesmos headers SSE de `/grupos/stream`
      (`Cache-Control: no-cache`, `X-Accel-Buffering: no`) → eventos chegam
      incrementalmente através do proxy.
- [ ] Handler `async` com heartbeat periódico (`: ping\n\n`) e detecção de
      desconexão (`request.is_disconnected()`), espelhando a robustez de
      `stream_eventos`.
- [ ] Contrato de eventos preservado (`data: {tipo: progresso|concluido|erro}`),
      **sem tocar no frontend**.

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Converter para GET + auth por ticket + `EventSource` nativo | Front consome via `fetch`+POST+`Authorization` header (`personas-sse.ts`); paridade arquitetural total não foi pedida (opção "Headers + robustez"). |
| Aplicar o mesmo tratamento a `/confirmar-preview`, `/gerar`, `/gerar-atributos`, `/gerar-de-arquivo` | Escopo pedido é só `/gerar-direto`. O helper fica reutilizável para um follow-up. |
| Mudar o generator síncrono `gerar_direto_sse` (serviço) | A lógica de geração (ThreadPoolExecutor/queue) permanece intacta; só a camada de transporte SSE muda. |
| Cancelar/interromper a geração em andamento no backend ao desconectar | Threads de `ThreadPoolExecutor` não são canceláveis com segurança; desconexão apenas para de **enviar** e libera o response. Documentado como limitação. |

---

## Contexto técnico (código real)

- **Transporte**: ambas as rotas usam `StreamingResponse` **nativo do Starlette**
  (`starlette>=0.49.1,<0.50.0`), `media_type="text/event-stream"`, formatando
  eventos manualmente (`data: <json>\n\n`). **Não há `sse-starlette`.**
- **Referência** `stream_eventos` (`services/persona_grupos_stream.py:93`): loop
  `async` com `request.is_disconnected()`, heartbeat `: ping\n\n` a cada
  `config.SSE_HEARTBEAT_INTERVAL_SECONDS` (default 20s), headers de no-buffering.
- **Fonte** `gerar_direto_sse` (`services/persona.py:396`): generator **síncrono**
  e bloqueante (`time.sleep(1)`, `ThreadPoolExecutor`, `queue.Queue.get()`).
  → Não basta `async def`: precisa de ponte sync→async que **desacople** a
  produção (thread) do consumo (loop async), senão o heartbeat/disconnect nunca
  intercalam entre dois `yield` lentos do generator.
- **Frontend** `personas-sse.ts:74`: só processa linhas `startsWith('data:')` →
  heartbeat `: ping` (comentário SSE) é ignorado com segurança. **Compatível.**

---

## User Stories

### P1: Eventos de progresso chegam em tempo real através do proxy ⭐ MVP

**User Story**: Como usuário gerando personas, quero ver o progresso avançar em
tempo real, para saber que a geração está acontecendo e quanto falta.

**Why P1**: É o sintoma central — hoje, atrás do proxy, a barra "pula" para o
fim porque a resposta é bufferizada.

**Acceptance Criteria**:

1. WHEN a resposta de `/gerar-direto` é construída THEN o sistema SHALL incluir
   os headers `Cache-Control: no-cache` e `X-Accel-Buffering: no`.
2. WHEN o generator emite um evento `data:` THEN o sistema SHALL repassá-lo ao
   cliente imediatamente (sem agregar/bufferizar no servidor).
3. WHEN a geração conclui THEN o sistema SHALL emitir o evento terminal
   `concluido` com a lista de personas, idêntico ao contrato atual.

**Independent Test**: Requisitar a rota e verificar, na resposta, os headers e a
ordem/incrementalidade dos eventos (`progresso*` → `concluido`).

---

### P2: Conexão resiliente a idle-timeout e a cliente desconectado

**User Story**: Como operador, quero que a conexão SSE sobreviva a períodos sem
eventos e encerre limpo quando o cliente sai, para não derrubar gerações longas
nem manter streams órfãos enviando dados.

**Why P2**: Robustez equivalente a `/grupos/stream`; sem heartbeat, proxies com
idle-timeout curto cortam a conexão durante a etapa de perfis.

**Acceptance Criteria**:

1. WHEN passam `SSE_HEARTBEAT_INTERVAL_SECONDS` sem nenhum evento do generator
   THEN o sistema SHALL emitir um heartbeat `: ping\n\n`.
2. WHEN o cliente desconecta (`request.is_disconnected()`) THEN o sistema SHALL
   parar de enviar e encerrar o stream.
3. WHEN o heartbeat é emitido THEN o frontend SHALL ignorá-lo sem erro (linha
   não-`data:`), preservando o parsing atual.

**Independent Test**: Simular generator lento (sem eventos por > intervalo) e
verificar emissão de `: ping`; simular `is_disconnected()=True` e verificar que
o loop encerra.

---

### P1: Erros continuam virando evento SSE `erro`

**User Story**: Como usuário, quero que falhas na geração apareçam como um evento
de erro no stream, para o front mostrar mensagem em vez de travar.

**Why P1**: Regressão inaceitável — o tratamento atual (`HTTPException`/`Exception`
→ `data: {tipo: erro}`) deve ser preservado na nova ponte async.

**Acceptance Criteria**:

1. WHEN o generator lança `HTTPException` THEN o sistema SHALL emitir
   `data: {"tipo": "erro", "mensagem": <detail>}\n\n`.
2. WHEN o generator lança `Exception` genérica THEN o sistema SHALL logar o
   traceback e emitir `data: {"tipo": "erro", "mensagem": <str(e)>}\n\n`.

---

## Edge Cases

- WHEN `quantidade` fora de `[1, MAX_PERSONAS_POR_REQUISICAO]` THEN retorna 400
  **antes** de abrir o stream (comportamento atual, preservado).
- WHEN o cliente desconecta durante a etapa de perfis (bloqueante) THEN o
  encerramento pode levar até ~1 evento/heartbeat de latência (a thread de
  geração não é interrompível) — aceitável e documentado.
- WHEN o Redis/infra não é usado por esta rota THEN nada muda (ao contrário de
  `/grupos/stream`, `/gerar-direto` não depende de pub/sub).

---

## Design inline (Medium — sem design.md separado)

**Ponte sync→async (novo helper reutilizável)** — `services/sse_streaming.py`:

```
async def stream_sync_sse(sync_iter_factory, request, *, heartbeat=config.SSE_HEARTBEAT_INTERVAL_SECONDS):
    # produtor: itera o generator SÍNCRONO em threadpool (iterate_in_threadpool),
    #           empurra cada chunk numa asyncio.Queue; sentinela no fim.
    #           HTTPException/Exception → enfileira data:{tipo:erro} (mantém contrato).
    # consumidor (este generator): loop com asyncio.wait_for(queue.get(), timeout=heartbeat)
    #   - chunk        -> yield chunk
    #   - sentinela    -> break
    #   - TimeoutError -> if request.is_disconnected(): break; else yield ": ping\n\n"
    # finally: cancela a task produtora
```

**Rota** — `routes/personas.py` `/gerar-direto`:
- `async def gerar_direto(payload, request: Request, provider=..., user_id=...)`.
- Mantém validação 400 de `quantidade`.
- `return StreamingResponse(stream_sync_sse(lambda: persona_service.gerar_direto_sse(...), request),
   media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})`.
- O try/except de erro→SSE sai do handler e passa a viver dentro de `stream_sync_sse`.

Por que desacoplar produtor/consumidor (e não só `iterate_in_threadpool` direto):
com `iterate_in_threadpool` sozinho, o `await next()` fica preso enquanto o
generator bloqueia (ex.: `time.sleep(1)` / `q.get()` do LLM), impedindo heartbeat
e checagem de desconexão de intercalarem. A `asyncio.Queue` + `wait_for(timeout)`
garante o "acordar" periódico independente da lentidão do generator.

---

## Requirement Traceability

| ID       | Story                          | Fase    | Status   |
| -------- | ------------------------------ | ------- | -------- |
| GDSSE-01 | P1 headers no-buffering        | Execute | Verified |
| GDSSE-02 | P1 repasse incremental/terminal| Execute | Verified |
| GDSSE-03 | P2 heartbeat                   | Execute | Verified |
| GDSSE-04 | P2 detecção de desconexão      | Execute | Verified |
| GDSSE-05 | P1 erro→evento SSE preservado  | Execute | Verified |
| GDSSE-06 | P2 heartbeat ignorado pelo front (regressão) | Execute | Verified (confirmado por leitura de `personas-sse.ts:74` — front só lê linhas `data:`) |

**Status values:** Pending → Implementing → Verified

## Implementação (Execute)

- **Arquivos**: `services/sse_streaming.py` (novo helper `stream_sync_sse`),
  `routes/personas.py` (`/gerar-direto` → `async` + headers + helper),
  `tests/test_sse_streaming.py` (novo, 7 testes).
- **Desvio de design (menor)**: a ponte usa **thread daemon + `asyncio.Queue`**
  (`loop.call_soon_threadsafe`) em vez de `iterate_in_threadpool`+task cancelável
  — comportamento observável idêntico, sem o problema de cancelamento de worker
  de threadpool e mais determinístico para teste.
- **Verificação**: `pytest tests/test_sse_streaming.py` (7 ✓, inclui integração
  no stack FastAPI confirmando headers `Cache-Control`/`X-Accel-Buffering` e
  streaming) + `tests/test_gerar_direto_parallel.py` (5 ✓, generator inalterado).
  As 26 falhas de `test_db.py`/`test_isolation.py`/`test_entrevista_edicao.py`
  são **pré-existentes** (drift de schema: `column "grupo_id" ... does not exist`),
  sem relação com esta mudança.

---

## Success Criteria

- [ ] `curl -N` (ou teste) mostra headers `Cache-Control`/`X-Accel-Buffering` e
      eventos chegando incrementalmente, terminando em `concluido`.
- [ ] Teste unitário do helper cobre: repasse de chunk, heartbeat em idle,
      encerramento em `is_disconnected()`, erro→`data:{tipo:erro}`.
- [ ] `test_gerar_direto_parallel.py` (contrato do generator) segue verde —
      generator do serviço inalterado.
- [ ] Frontend não alterado; `: ping` ignorado sem erro.
