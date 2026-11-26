# Sessão de trabalho por streaming (SSE) — documento técnico

**Escopo:** a execução ponta a ponta de uma *sessão de trabalho* do AI Squad, do `POST` que a
cria até o `ended` que a encerra, com foco no endpoint de stream.
**Fontes:** exclusivamente o código-fonte de `Plataform/apps/api-ai-squad`,
`Plataform/apps/api-gateway`, `Plataform/apps/web` (o cliente do stream) e
`aira-demo-febraban` (backend + frontend). Nenhuma informação veio de execução, log ou
ambiente — só de leitura de fonte.
**Data da leitura:** 2026-08-13 (branch `homolog` da Plataform; `000d53e` no demo).

---

## 1. As duas linhagens

Existem **duas implementações vivas** do mesmo motor, com o mesmo protocolo SSE na origem e
divergência acumulada:

| | `Plataform/apps/api-ai-squad` | `aira-demo-febraban/backend` |
|---|---|---|
| Papel | serviço de produto (ECS, atrás de gateway/ALB) | protótipo/lab auto-contido |
| Prefixo das rotas | `/squad` (`src/main.py:70`) | `/api` (`main.py:33`) |
| Persistência | Postgres via SQLAlchemy async + asyncpg (`src/db.py`) | SQLite, uma conexão por operação (`store.py:1`) |
| Corpus | tabelas `crew_*` ou arquivos, por env (`src/corpus_source.py`) | arquivos em `crew_data/` (`config.CREW_SKILL_DIR`) |
| Auth do stream | ticket JWT de uso único (`src/stream_ticket.py`) | nenhuma |
| Eventos SSE | `plan`, `progress`, `phase`, `gate`, `ended` | `phase`, `token`, `gate`, `ended` |
| Cancelamento | não existe | `POST /sessions/{id}/cancel` (`engine/cancel.py`) |
| Auditoria de prompt | proibida por design (`src/run_trace.py:18`) | opt-in em JSONL + `GET /logs.md` |
| Escolha de modelo pelo cliente | **removida** do contrato (`routes/sessions.py:83`) | permitida (`models` no corpo) |
| Tamanho do runner | 870 linhas | 2.699 linhas |

O resto deste documento descreve a linhagem da **Plataform** como caminho principal, e trata
o demo na seção 11 como variante, apontando cada divergência.

---

## 2. Topologia da requisição

```mermaid
flowchart LR
  B["Browser<br/>apps/web · CanvasView"]
  G["api-gateway<br/>Fastify + http-proxy"]
  S["api-ai-squad<br/>FastAPI + uvicorn"]
  DB[("Postgres<br/>schema crew")]
  R[("Redis<br/>uso único do ticket")]
  L["Provider LLM<br/>azure · groq · openai · anthropic · ollama"]

  B -- "POST /squad/sessions (Bearer)" --> G
  B -- "POST /squad/sessions/{id}/stream/ticket (Bearer)" --> G
  B -- "GET /squad/sessions/{id}/stream?ticket= (EventSource)" --> G
  G --> S
  S --> DB
  S --> R
  S --> L
```

Três fatos do gateway que governam o stream:

- **O prefixo é preservado.** `rewritePrefix: '/squad'` (`apps/api-gateway/src/app.ts:219`) —
  o serviço recebe `/squad/*` íntegro, por isso as rotas de negócio moram sob `/squad` e não
  sob `/api` (`api-ai-squad/src/main.py:66-70`).
- **Só o `/stream` puro é isento de JWT.** A regra casa exatamente
  `^\/squad\/sessions\/[^/]+\/stream$` (`src/plugins/auth.helpers.ts:137`); o
  `/stream/ticket` **não** casa e continua exigindo Bearer. Isso é o que torna o desenho de
  ticket necessário e suficiente.
- **O `bodyTimeout` do upstream do squad é `0`.** `TIMEOUTS.SQUAD_STREAM = 0`
  (`src/config/constants.ts`), enquanto o `headersTimeout` segue em 120 s. O comentário no
  próprio arquivo registra o motivo: o keepalive de 1 s do motor atravessa um `db_call` a
  cada volta, e uma pausa longa ali (pool saturado, failover do RDS) derrubaria a conexão no
  meio da sessão.

---

## 3. Ciclo de vida de uma sessão

```mermaid
sequenceDiagram
  participant U as CanvasView
  participant A as POST /squad/sessions
  participant W as Thread worker (_run_session)
  participant BR as broker (in-process)
  participant SSE as GET /stream
  participant DB as Postgres

  U->>A: challenge, squad, hitl, client_key
  A->>DB: create_session
  A->>A: session_live.start(sid, hitl)
  A-->>W: threading.Thread(daemon).start()
  A-->>U: {session_id, status: running}
  U->>SSE: POST .../stream/ticket → GET .../stream?ticket=
  SSE->>BR: subscribe(sid)
  SSE->>DB: get_session (catch-up)
  W->>BR: publish plan / progress / phase / gate / ended
  BR-->>SSE: fila (queue.Queue)
  SSE-->>U: frames SSE
  W->>DB: add_artifact / set_status / set_deliverable
```

### 3.1 Admissão (`POST /squad/sessions` — `routes/sessions.py:271`)

Ordem exata das guardas, e o que cada uma protege:

1. `challenge` vazio → **422**.
2. `corpus_source.load_squad(body.squad)` → **404** se o time não existe. É `await` direto no
   store porque a rota roda no event loop; usar `db_call` daqui seria deadlock permanente
   (`db.py:200-216`).
3. **Idempotência opcional** por `client_key`: se já existe sessão viva (`running`/`awaiting`)
   com a mesma chave, devolve a existente com `reused: true` — sem consumir vaga nova. Fecha
   o vazamento de sessões duplicadas quando a página recarrega com o `fetch` em voo.
4. **Teto de concorrência**: `_ConcurrencyGate` (`sessions.py:40`) é um
   `threading.BoundedSemaphore` não bloqueante; cheio → **429** com a mensagem citando
   `CREW_MAX_CONCURRENT_SESSIONS`.
5. `sid = uuid4().hex[:12]`, `store.create_session(...)`, `session_live.start(sid, hitl)` e só
   então a thread daemon.

Dois pontos de contrato que não são acidentais:

- `model_config = ConfigDict(extra="forbid")` (`sessions.py:76`): campo desconhecido é **422**,
  não ignorado. É o que faz um cliente que ainda mande `models` receber erro em vez de ter o
  override descartado em silêncio.
- O campo `models` foi **removido** do contrato (`sessions.py:83-87`). O comentário registra o
  raciocínio: ele não só revelava a configuração, dava controle — e era oráculo mesmo sem ler
  resposta, bastando comparar 200 × 422. Quem roda cada fase é decisão do operador, por env.
  O par efetivo é gravado no banco (`_effective_models`, `sessions.py:254`) e **excluído** da
  resposta do `GET` via `response_model_exclude={"models_effective"}`.

### 3.2 O registro vivo é criado pela **rota**, não pelo worker

`session_live.start()` acontece na rota (`sessions.py:312`), antes da thread. O motivo está
documentado em `session_live.py:12-16`: se quem registrasse fosse o worker, existiria uma
janela entre "o worker leu o modo do banco" e "o worker o registrou" em que um
`PATCH /hitl` seria aceito, gravado e depois sobrescrito pelo valor velho.

---

## 4. O worker: `_run_session` (`routes/sessions.py:108`)

Roda numa `threading.Thread(daemon=True)`, fora do event loop. Sequência:

1. `CrewRunner()` — sem override de sessão; provider e modelo vêm da config do operador.
2. `loader.load_run_bundle(squad_slug, sid, resume)` — **uma única travessia ao banco** para
   todo o corpus da run (manifesto, receita, agentes, dossiês, rubrica, template do readout,
   e na retomada os artefatos e ajustes). O docstring do módulo registra a medição que
   motivou o `RunBundle`: eram de 8 a 14 `db_call` por sessão, média 10,5, mais 2 na retomada
   (`engine/loader.py:19-29`).
3. `RunTrace(...)` — coletor do histórico de execução (seção 9).
4. Define os quatro callbacks que ligam o motor ao stream:

| Callback | O que faz | Onde |
|---|---|---|
| `on_phase` | `store.add_artifact` **e** `broker.publish` do `phase` | `sessions.py:157` |
| `on_plan` | `session_live.set_plan` **e** publica `plan` | `sessions.py:161` |
| `on_progress` | `session_live.set_progress` **e** publica `progress` | `sessions.py:173` |
| `on_token` | **não publica o delta**; só emite heartbeat | `sessions.py:178` |

O `on_token` é o ponto mais contraintuitivo do arquivo. O delta do LLM **não sai** do
processo: ele existe apenas para provar que o modelo está gerando *agora*. Quando passam mais
de `PROGRESS_HEARTBEAT_S = 10.0` segundos (`sessions.py:64`) sem nenhuma publicação de
progresso, o worker reemite o progresso corrente com `activity: "generating"` — sem conteúdo.
Uma transição de fase real também reinicia a janela (`ultimo_progresso`), para que o primeiro
delta após um `running` não publique um `generating` redundante.

`PROGRESS_HEARTBEAT_S` é constante de código e não env, deliberadamente: o serviço é
"nada default", toda env é obrigatória, vive no Secret Manager e tem teste de paridade de
provisionamento — uma env nova custaria secret + infra + paridade para um throttle de UI.

### 4.1 Os quatro desfechos

```mermaid
stateDiagram-v2
  [*] --> running: POST /sessions
  running --> awaiting: fase com gate + hitl
  awaiting --> running: POST /approve
  running --> done: cauda concluída
  running --> error: exceção no pipeline
  done --> [*]
  error --> [*]
```

- **`paused`** → `store.set_gate` + `set_status("awaiting")` + publica `gate`. O entregável
  **não** é construído; a vaga de concorrência é liberada no `finally` (uma sessão parada não
  segura slot enquanto o usuário decide).
- **`done`** → `set_readout`, `set_deliverable` (quando há), `set_status("done")`, publica
  `ended` com o payload completo.
- **`error`** → `set_status("error", str(exc))` + `ended` com `status: "error"`.
- Em **todos** eles o `finally` (`sessions.py:238`) faz, nesta ordem: `_session_gate.release()`
  (recurso do produto vem antes da medição), `session_live.end(sid)` e `trace.finish(...)`
  embrulhado em `try/except` — "histórico não pode ser a última coisa a quebrar".

### 4.2 Retomada de gate (`POST /sessions/{sid}/approve` — `sessions.py:326`)

Só vale com a sessão em `awaiting` (senão **409**). Reacquire a vaga (cheio → **429**, e o
estado segue `awaiting`), grava `winner`/`adjustment` como ajuste da fase pausada, limpa o
gate, volta para `running` e sobe uma **thread nova** com `resume=True`. O registro vivo é
recriado com o modo lido em contexto async.

Consequência de protocolo: **o stream não é reaberto**. O gerador SSE que estava aberto
continua na fila do broker e recebe as fases seguintes normalmente (`sessions.py:568-571` diz
isso explicitamente: emite o gate e *segue aberto*).

---

## 5. O endpoint de stream

### 5.1 Autenticação em dois passos

O `EventSource` nativo é GET-only e não envia `Authorization` — o Bearer não chegaria ao
gateway, que responderia 401. O desenho (espelhado do `api-personas`) é:

1. `POST /squad/sessions/{sid}/stream/ticket` com Bearer → `{ticket, expires_in}`
   (`sessions.py:440`, `stream_ticket.emitir:50`). O ticket é um JWT **HS256** com claims
   `sid`, `jti`, `iat`, `exp` (`CREW_SSE_TICKET_TTL`), assinado com `CREW_SSE_TICKET_SECRET`.
2. `GET /squad/sessions/{sid}/stream?ticket=…` → `stream_ticket.validar(ticket, sid)`
   **antes** de abrir o stream (`sessions.py:544`). Falha → **401**.

`validar` (`stream_ticket.py:64`) rejeita em quatro casos: assinatura inválida, expirado,
`sid` do claim divergente do `sid` da rota, e **reuso** — o uso único é um
`SET jti NX EX ttl+5` no Redis. O cliente Redis é **síncrono** de propósito, porque a rota do
stream é síncrona: assim a validação não precisa da ponte `db_call` nem casa com o loop do
asyncpg.

`RedisError` é **fail-open** (`stream_ticket.py:83`): Redis fora do ar não derruba o stream,
só relaxa a garantia de uso único.

> **Efeito colateral de projeto, visível no código:** o uso único neutraliza a reconexão
> automática do `EventSource` — a retentativa do browser reusa a mesma URL, o `jti` já foi
> queimado e o retorno é 401. O cliente trata isso no `es.onerror`, que fecha o handle e
> reporta "perdi a conexão" (`apps/web/.../squad-engine.ts`, bloco `es.onerror`). Não há
> reconexão automática: reatachar é ação do usuário (reabrir a sessão pelo histórico), e aí o
> ciclo recomeça com um ticket novo.

### 5.2 O gerador (`stream_session` — `sessions.py:539`)

A rota é `def`, **não** `async def`, deliberadamente: o gerador usa `queue.Queue.get`
bloqueante, e Starlette o itera numa thread do pool. Todo acesso ao banco de dentro dele passa
pela ponte `db.db_call`, que marshala a corrotina para o loop do app — a corrotina roda até o
fim, então um abort do cliente não a cancela no meio e não vaza conexão asyncpg
(`sessions.py:549-552`).

Ordem do gerador:

```
subscribe(sid)              ← ANTES de ler o store: não perde evento na janela
  ├─ get_session(sid)
  │    └─ None → ended{status:error, error:"sessão não encontrada"} e encerra
  ├─ _catchup(...)          ← plan, progress, depois as fases persistidas
  ├─ status done|error      → ended(_ended_payload) e encerra
  ├─ status awaiting        → gate (e SEGUE aberto)
  └─ _ao_vivo(q, ...)       ← laço até o ended
finally: unsubscribe(sid, q)
```

**O `subscribe` vem antes do `get_session`** e não é detalhe: é o que garante que nenhum
evento publicado entre a leitura do estado e a assinatura da fila se perca.

### 5.3 Catch-up (`_catchup` — `sessions.py:477`)

Para quem chega no meio (F5, deep-link, rotação de token). A **ordem importa**: `plan` antes de
`progress` antes das fases, porque o cliente precisa do roteiro para ter onde encaixar o texto
que vem a seguir. `plan` e `progress` saem do registro **em memória** — não são persistidos,
por decisão de produto —, logo uma sessão encerrada ou um processo reiniciado simplesmente não
os tem, e o catch-up degrada para "só as fases".

O `set` `sent` é populado aqui; é ele que impede a mesma fase de sair duas vezes quando ela
também chegar pela fila.

### 5.4 Laço ao vivo, keepalive e watchdog (`_ao_vivo` — `sessions.py:516`)

```python
while True:
    try:
        ev = q.get(timeout=1.0)
    except Empty:
        s2 = db.db_call(store.get_session(sid))
        if s2 is not None and s2.status in ("done", "error"):
            yield _sse("ended", _ended_payload(s2)); return
        yield ": keepalive\n\n"; continue
    frame = _frame_ao_vivo(ev, sent)
    ...
```

- **Keepalive** a cada 1 s de silêncio, como comentário SSE (`: keepalive`) — não é evento e o
  `EventSource` o ignora.
- **Watchdog**: o mesmo `Empty` releva o estado do banco. Se o worker terminou sem que o
  `ended` chegasse pela fila (morreu logo após persistir o status, por exemplo), o encerramento
  sai do store em vez de o cliente ficar em keepalive para sempre.
- `_ended_payload` (`sessions.py:455`) existe porque o encerramento acontece em **dois pontos**
  — sessão já terminada no catch-up e watchdog do laço — e os dois têm de dizer exatamente a
  mesma coisa. Os campos de degradação são o que impede a UI de tratar entregável parcial como
  pleno.
- **Nota:** o watchdog só reconhece `done`/`error`. Uma sessão que termine em `awaiting`
  mantém o stream aberto de propósito, aguardando o `approve`.

### 5.5 Despacho por tipo (`_frame_ao_vivo` — `sessions.py:502`)

```python
_TIPOS_AO_VIVO = ("phase", "plan", "progress", "gate", "ended")
```

Evento de tipo desconhecido é **ignorado em silêncio**, nunca repassado às cegas — o que sai
daqui é contrato com o `EventSource`. Fase já enviada (presente em `sent`) também não é
reemitida.

---

## 6. Contrato de eventos SSE

Formato do frame (`_sse`, `sessions.py:451`): `event: <tipo>\ndata: <json>\n\n`, com
`ensure_ascii=False`.

| Evento | Quando | Payload |
|---|---|---|
| `plan` | uma vez, antes da primeira fase (e de novo a cada retomada) | `{session_id, total, phases:[{phase_id, name, index, status}]}` |
| `progress` | transição de fase (`running` ao entrar, `done` ao sair) e heartbeat | `{phase_id, name, index, total, status, elapsed_s, activity?}` |
| `phase` | fase consolidada, com o texto **inteiro** | `PhaseArtifact`: `{phase_id, name, primitive, text, contributors, contributors_ok, contributors_total, phase_ok}` |
| `gate` | pausa HITL (ao vivo ou no catch-up de `awaiting`) | `{kind, phase_id}` |
| `ended` | término | `{status, readout, error, readout_format}` + quando há entregável: `{degraded, panel_ok, panel_total, data}` |
| *(comentário)* | 1 s de silêncio | `: keepalive` |

Sobre o **`plan`** (`runner._montar_plano`, `engine/runner.py:150`): ele inclui a *cauda
sintética* — `__quality_gate__` e `__deliverable__` — que **não** está na receita mas custa
~6 chamadas de LLM. Sem ela no roteiro, a barra da UI bateria 100% com a sessão ainda
trabalhando. Numa retomada, as fases já concluídas nascem com `status: "done"`, o que impede o
checklist de zerar a cada aprovação de gate.

O `plan` carrega **só nome, ordem e estado** — nada de provider, modelo ou contagem de token
(comentário explícito em `runner.py:157`: este payload vai para um SSE que o ALB publica sem
autenticação).

O evento **`token` não existe mais** nesta linhagem. O cabeçalho de
`apps/web/.../squad-engine.ts` registra o porquê: produzia texto picado na tela, fora de ordem
quando as lentes rodam em paralelo, sem markdown e sem dizer quanto falta.

---

## 7. O motor por trás do stream (`engine/runner.py`)

### 7.1 Laço de fases (`run` — `runner.py:265`)

```
para cada fase da receita:
  fase já em done_ids?  → trace.skipped_phase e segue (retomada)
  with _progresso(phase.id), trace.phase(...):
      artifact = _run_phase(...)
  result.artifacts.append(artifact)
  prior += bloco do artefato (+ ajuste do facilitador, se houver)
  on_phase(artifact)
  se phase.gate e gate_pause(phase): return status="paused"
_cauda(...)   ← quality-gate + entregável
```

O `prior` é o contexto acumulado: cada fase seguinte consome o **texto consolidado** das
anteriores, nunca a transcrição bruta. Quando há ajuste do facilitador, ele entra **depois** do
texto e diz explicitamente que o substitui — o modelo não teria outro jeito de saber qual dos
dois vale (`runner._bloco_do_prior:128`).

### 7.2 Primitivas

| Primitiva | Execução |
|---|---|
| `frame-challenge` | 1 chamada do orquestrador |
| `synthesis` | 1 chamada do orquestrador |
| `round-robin` | debate **sequencial** por rodadas nomeadas; ao final, o orquestrador consolida |
| com `participants` | `_spawn` (paralelo) de cada membro pela sua lente + consolidação do orquestrador |
| sem membro | orquestrador consolida (`_prompt_consolidacao`) |

`_spawn` (`runner.py:611`) roda num `ThreadPoolExecutor(max_workers=config.MAX_WORKERS)`. Cada
spawn recebe: persona do agente + contexto de domínio do time como *system*; e desafio +
dossiê próprio + `prior` capado + tarefa do papel como *user*. **Fail-soft**: uma lente que
falha vira `_(contribuição indisponível: …)_` com `ok=False` e a fase continua — a degradação
é contabilizada em `contributors_ok/contributors_total`.

### 7.3 O que alimenta `progress` (`_progresso` — `runner.py:422`)

Contextmanager que emite `running` ao entrar e `done` ao sair. É contextmanager justamente para
que o `done` saia também quando a fase levanta: uma fase que morre não pode deixar o checklist
girando para sempre. Fase fora do roteiro, ou sem `on_progress`, é no-op silencioso — é assim
que a rota de chat usa o mesmo runner.

### 7.4 A cauda: verificação + entregável (`_cauda` — `runner.py:373`)

1. **Quality-gate** (opt-in por manifesto, `squad.quality_gate.enabled`): `verify_deliverable`
   com contexto fresco, sobre o `prior` (as fases já consolidadas), com rubrica de domínio
   quando o manifesto a declara, senão as dimensões canônicas. Roda **antes** da renderização
   para que o veredito entre no contexto Jinja e no `data` da UI. Passo fail-soft.
2. **Entregável** (`engine/deliverable.py:577`): o provider de síntese lê só as fases validadas
   e emite JSON por **fragmento** (chaves de topo disjuntas), em
   `ThreadPoolExecutor(max_workers=min(4, len(fragments)))` (`deliverable.py:545`). Cada
   fragmento tem 1 retry. Falha isolada vira "não disponível" só naquela seção; o entregável
   só colapsa se **todas** falharem.
3. Merge com a meta → normalização anti-confabulação (`_MISSING = "não disponível"`) → render
   Jinja com `autoescape=True` (obrigatório: todo o contexto é texto não confiável, incluindo a
   pergunta do usuário e os campos vindos do LLM) → HTML.

`degraded = synth_failed or phase_failed or (panel_total > 0 and panel_ok < panel_total)`
(`deliverable.py:664`) — e é esse trio que viaja no `ended`.

Sem `readout_template` na receita, não há entregável: `readout` cai no markdown da última
síntese (`_readout_de_fallback`, `runner.py:139`) e `readout_format` continua `"markdown"`.

---

## 8. Estado por processo e a ponte sync→async

Três estruturas **em memória, por processo**, e o código diz em todas que a migração para
multi-instância é conjunta:

| Estrutura | Arquivo | Papel no stream |
|---|---|---|
| `broker` | `src/events.py` | `dict[sid → list[Queue]]` sob lock; `publish` copia a lista sob lock e faz `put` fora dele |
| `session_live` | `src/session_live.py` | modo HITL (lido a cada gate) + último `plan`/`progress` (catch-up) |
| `_ConcurrencyGate` | `routes/sessions.py:40` | teto de sessões simultâneas |

**Consequência direta:** um stream aberto só recebe eventos do **mesmo processo** que roda o
worker. `session_live.py:18-20` registra a premissa ("o motor roda single-process") e a
condição para mudá-la (estado externo, Redis, para os três juntos — "não antes, e não
sozinho").

A **ponte** `db.db_call` (`db.py:187`) é o único caminho de banco fora das rotas `async`.
asyncpg é *loop-bound*: o pool pertence ao loop que o criou. O loop do ASGI é capturado no
lifespan (`main.py:43`) e os contextos síncronos — worker e gerador SSE — marshalam suas
corrotinas de volta com `run_coroutine_threadsafe(...).result()`. Duas guardas explícitas:
chamar antes do `set_app_loop` levanta; chamar **de dentro** do loop levanta com a mensagem
"isso causaria deadlock" — e em ambos os casos a corrotina é fechada antes, para não gerar um
"coroutine was never awaited" que desviaria o diagnóstico.

Leituras e escritas passam por `db.read`/`db.write`, que embrulham a operação em
`asyncio.shield` (`db.py:95-112`): o cliente abortar o stream no meio de um `await store.*` não
pode deixar a conexão asyncpg fora do pool.

---

## 9. Observabilidade: `run_trace`

Uma execução de `_run_session` produz **um** registro, emitido como uma linha JSON no logger
`crew.trace` ao final. Não há tabela nem endpoint.

- Forma: `queue.Queue` + **uma thread consumidora por execução**. O caminho quente (N threads
  de spawn) só faz `put`.
- Métrica central: `parallel_ratio` = soma das durações das chamadas ÷ tempo de parede. ~1,0
  em fila; tende a N numa fase de N lentes com N workers. É por ela que se prova (ou refuta)
  que `CREW_MAX_WORKERS` paraleliza.
- Fases sintéticas `__deliverable__` e `__quality_gate__` aparecem como fase própria
  justamente para tornar visível o fan-out 4-wide dos fragmentos.
- **Nada de conteúdo entra**: nem prompt, nem resposta, nem desafio, nem persona, nem dossiê —
  só tamanhos (`prompt_chars`, `response_chars`) e contagens de token. Provider e modelo
  entram: é auditoria, e log é destino legítimo dela.
- Guarda de 200 KB por evento (limite do CloudWatch é 256 KB): estourou, descarta `calls` e
  marca `truncated: true` — perder o detalhe é melhor que perder o evento.
- Uma sessão com gate rende **2+ traces** (a retomada roda numa thread nova e produz o seu, com
  `resume: true`), correlacionáveis por `session_id`.

---

## 10. O cliente (`apps/web/src/features/aira-squad`)

### 10.1 `squad-engine.ts`

- `createSquadSession` — dedupe em **duas camadas**: `sessionStorage` local por
  `(squad, desafio)` com TTL de 10 min, e `client_key` no servidor (cobre o caso em que o
  reload cancela o `fetch` com o POST já em processamento).
- `fetchStreamTicket` → `POST /squad/sessions/{id}/stream/ticket` via `apiFetch` (Bearer).
- `streamSquadSession` devolve o handle **de imediato** (contrato síncrono preservado); o
  `EventSource` nasce quando o ticket resolve, e um `close()` durante o mint impede a abertura.
  Registra `phase`, `plan`, `progress`, `gate`, `ended`; no `ended` fecha o handle.
- `es.onerror` dispara **no máximo uma vez** e nunca depois do `ended` (o handle já está
  fechado). Sem isso, um stream que cai deixaria a UI presa num spinner.
- Sanitização de entrada: `stripDocFence` (desembrulha ```` ```markdown … ``` ```` que embrulha
  o documento inteiro) + `cleanDash`. Aplicada só ao markdown — o HTML já vem sanitizado do
  backend.

### 10.2 `CanvasView.tsx`

- **Definição única** dos handlers (`buildSquadHandlers`), parametrizada por `avisaNoChat`.
  O comentário registra o motivo: existiam duas cópias quase idênticas (início de sessão e
  reidratação), e "quase idênticas" é o problema — corrigir uma e esquecer a outra dá bug no
  caminho menos testado.
- `startKeyRef` guarda `(desafio, time)` para que o StrictMode (efeito 2×) não crie duas
  sessões por envio.
- Após o create, a sessão **ganha URL** (`navigate(..., {replace: true})`) e `selfCreatedId`
  desliga a reidratação para aquele id — senão haveria um GET a mais e um **segundo stream**
  sobre a mesma sessão.
- Reidratação (F5/deep-link/rotação de token): busca o detail; se `running` ou `awaiting`,
  fecha o handle anterior (`squadHandleRef.current?.close()`) e reatacha o SSE. O fechamento
  explícito existe porque a rotação de token re-busca e re-roda o efeito — sem ele, ficariam
  dois streams vivos sobre a mesma sessão.
- Mapeamento de eventos → UI: `plan` monta o checklist inteiro; `progress` move a barra;
  `phase` acrescenta o card na aba Arquivos; `gate` leva ao palco de validação; `ended` navega
  para o Entregável e adota o título curado do readout (renomeando a sessão no motor em
  fire-and-forget).

---

## 11. A variante `aira-demo-febraban`

Mesmo esqueleto (broker in-process, `queue.Queue`, catch-up, watchdog, keepalive de 1 s,
`_ConcurrencyGate`, gate HITL, `_sse` idêntico), com estas divergências **materiais**:

**No protocolo**

- **Sem ticket, sem auth.** `GET /api/sessions/{sid}/stream` abre direto
  (`backend/routes/sessions.py:373`). O front usa `new EventSource(...)` sem query nenhuma.
- **Evento `token`.** `on_token` publica `{phase_id, kind, delta}` por fragmento
  (`routes/sessions.py:117`), com `kind` separando `reasoning` (bloco `<think>`) de `content`.
  O front acumula os dois buffers e os exibe no `ReasoningFeed` (estilo DeepSeek); `onPhase`
  limpa o buffer quando a fase consolida.
- **Sem `plan` e sem `progress`.** Não há roteiro nem barra: o sinal de vida é o próprio
  fluxo de tokens.
- **Sem heartbeat de progresso** (ele não faria sentido sem `progress`).

**Na sessão**

- **Cancelamento cooperativo**: `POST /api/sessions/{sid}/cancel` marca o pedido
  (`engine/cancel.py`); o runner relê a marca a cada fase e antes de cada membro, levanta
  `SessionCancelled` e o worker persiste `status: "interrupted"` — tratado **antes** do
  `except` genérico, porque não é erro. A thread daemon nunca é morta de fora.
- **`ProviderUnavailable`** tem `except` próprio, que troca o erro cru do SDK ("429
  insufficient_quota") por um motivo legível — o comentário cita o cenário de feira, em que
  quem olha a tela não tem como traduzir o erro técnico.
- **`models` no corpo do POST** é aceito: `geral`, `synth` e overrides por fase. Spec inválido
  cai no default global com warning.
- **`degraded_reason` e `missing_slots`** viajam no `ended` e no `deliverable` — campos que a
  linhagem da Plataform não expõe.
- **Auditoria**: `CREW_AUDIT_LOG=1` grava JSONL com o prompt efetivo; `GET /logs.md` renderiza
  em markdown e o `DELETE` da sessão purga a captura junto. Na Plataform esse caminho **não
  existe** — `run_trace` proíbe conteúdo por design.

**Na infraestrutura**

- SQLite (`crew.db`) com lock de escrita em processo, contra Postgres/asyncpg.
- Corpus de arquivos em `crew_data/`, contra as tabelas `crew_*`.
- Sem gateway: o front chama o motor direto por `CREW_ENGINE_URL`, com o header
  `ngrok-skip-browser-warning` em toda chamada (o `EventSource` não passa por ele, mas seu
  `Accept: text/event-stream` já escapa do interstitial).
- Sem `lifespan`/ponte de loop: todas as rotas são síncronas e o store é síncrono.

---

## 12. Propriedades e limites que se leem no código

Nada aqui é hipótese sobre ambiente; são consequências diretas da fonte lida.

1. **Afinidade de processo.** Broker, registro vivo e teto de concorrência são de processo. Um
   stream servido por uma instância diferente da que roda o worker recebe apenas o catch-up e
   depois só keepalive, até o watchdog ver `done`/`error` no banco. Escalar horizontalmente
   exige externalizar as três estruturas juntas.
2. **Uma thread do pool por stream aberto.** O gerador é síncrono e bloqueante; Starlette o
   itera numa thread do pool. Streams simultâneos consomem threads do pool, não slots do loop.
3. **O keepalive atravessa o banco.** Cada volta de 1 s sem evento faz um
   `db_call(store.get_session(sid))`. É o custo de ter watchdog; é também o motivo pelo qual o
   gateway zera o `bodyTimeout` do upstream do squad (o comentário em `constants.ts` diz
   exatamente isso).
4. **A reconexão nativa do `EventSource` está desligada de fato** pelo ticket de uso único
   (seção 5.1). Recuperar um stream caído é fluxo de UI, não do transporte.
5. **`progress` e `plan` não são persistidos.** Um restart do processo perde a barra de
   progresso, nunca trabalho — as fases estão no banco. O catch-up degrada em silêncio para
   "só as fases", que é o comportamento anterior à feature.
6. **Fail-soft em cascata, com contabilidade.** Membro que cai → `contributors_ok <
   contributors_total`; orquestrador que cai → `phase_ok = false`; fragmento da síntese que
   não parseia → seção "não disponível"; render Jinja que falha → markdown. Todos os caminhos
   desembocam em `degraded` no `ended` — o `ended` nunca mente sobre plenitude.
7. **Nenhum identificador de LLM sai pela rota.** `models_effective` é persistido e excluído da
   resposta; `plan` e `progress` carregam só nome/ordem/estado; `run_trace` registra provider e
   modelo **só no log**. O contrato do POST rejeita campo extra (422) para que a via de
   escolha de modelo não volte por acidente.

---

## Anexo A — Mapa de arquivos lidos

**`Plataform/apps/api-ai-squad`**

| Arquivo | Papel no fluxo |
|---|---|
| `src/main.py` | app FastAPI, lifespan (captura do loop, reconciliação), prefixo `/squad` |
| `src/routes/sessions.py` | POST/GET/PATCH/DELETE de sessão, approve, ticket, **stream**, chat |
| `src/stream_ticket.py` | emissão e validação do ticket JWT + uso único no Redis |
| `src/events.py` | broker in-process (subscribe/publish/unsubscribe) |
| `src/session_live.py` | modo HITL + último `plan`/`progress` para o catch-up |
| `src/db.py` | engine async, `read`/`write` com shield, `db_call`, retry de boot |
| `src/store.py` | persistência de sessão, artefatos, gate, entregável, chat |
| `src/engine/loader.py` | `load_run_bundle` — a travessia única de corpus |
| `src/engine/models.py` | `RunBundle`, `PhaseArtifact`, `SessionResult`, `Deliverable`, `Verdict` |
| `src/engine/runner.py` | laço de fases, primitivas, spawn, gates, cauda, `_montar_plano` |
| `src/engine/deliverable.py` | estruturação por fragmentos + render Jinja |
| `src/engine/verification.py` | quality-gate (verificação independente) |
| `src/llm/provider.py` | `complete` com streaming, `_ThinkStream`, usage, sanitização |
| `src/run_trace.py` | histórico de execução (fila + thread + linha JSON) |
| `src/config.py` | envs obrigatórias (`CREW_*`), sem default |

**`Plataform/apps/api-gateway`** — `src/app.ts` (proxy `/squad`), `src/plugins/auth.helpers.ts`
(`isPublicPath`), `src/config/constants.ts` (`SQUAD`, `SQUAD_STREAM`).

**`Plataform/apps/web`** — `src/features/aira-squad/lib/squad-engine.ts`,
`src/features/aira-squad/CanvasView.tsx`.

**`aira-demo-febraban`** — `backend/main.py`, `backend/routes/sessions.py`, `backend/events.py`,
`backend/store.py`, `backend/engine/cancel.py`, `backend/engine/runner.py`, `backend/config.py`,
`frontend/src/features/aira-squad/lib/squad-engine.ts`,
`frontend/src/features/aira-squad/CanvasView.tsx`,
`frontend/src/features/aira-squad/components/ReasoningFeed.tsx`.

## Anexo B — Testes que fixam o protocolo

| Teste | O que fixa |
|---|---|
| `tests/test_stream_protocolo.py` | o **texto** dos frames (`event: …\ndata: …`), keepalive, watchdog, despacho por tipo |
| `tests/test_stream_ticket.py` | as quatro rejeições do ticket + fail-open do Redis |
| `tests/test_stream_catchup_progress.py` | ordem `plan` → `progress` → fases no catch-up |
| `tests/test_run_progress.py` | emissão de `running`/`done` por fase |
| `tests/test_session_live.py` | registro vivo (quem escreve é a rota) |
| `tests/test_run_session_db_once.py` | **uma** travessia `db_call` por run |
| `tests/test_trace_parallel_ratio.py` | o fan-out 4-wide dos fragmentos da síntese |
| `tests/test_nao_vaza_llm.py` / `test_trace_no_leak.py` | nenhum identificador de LLM na resposta / conteúdo no trace |
