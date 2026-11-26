# Design — motor v2 com três endpoints versionados

Companheiro de [spec.md](spec.md), revisão 4. D1–D7 fixadas; aqui está *como* viram código.

---

## 1. Arquitetura resultante

```mermaid
flowchart TB
  subgraph proc["api-ai-squad — um processo, um FastAPI app"]
    M["src/main.py (+2 linhas)"]
    subgraph v1z["v1 — /squad/*  INTOCADA"]
      R1["routes/sessions.py<br/>GET · PATCH · DELETE · chat · approve<br/>+ ticket e stream da v1"]
      E1["engine/ (motor v1)"]
    end
    subgraph v2z["v2 — o motor portado"]
      R2["v2/routes/sessions.py<br/>POST /sessions<br/>POST /sessions/{id}/stream/ticket<br/>GET /sessions/{id}/stream"]
      E2["v2/engine/ · v2/llm/ (motor do demo)"]
    end
    SH["COMPARTILHADO, importado sem alterar:<br/>store.py · db.py · events.py (broker)<br/>session_live.py · stream_ticket.py<br/>routes.sessions._session_gate · crew_data/"]
    T[("schema crew<br/>sessions · artifacts · chat")]
  end
  M --> R1
  M --> R2
  R1 --> E1
  R2 --> E2
  R1 --> SH
  R2 --> SH
  SH --> T
```

A v2 não tem store, não tem broker, não tem tabela, não tem registro vivo e não tem teto
próprios: **usa os da v1**. O que ela tem de seu é o motor, a config e os três handlers.

---

## 2. Inventário do port

De `aira-demo-febraban/backend/` para `apps/api-ai-squad/src/v2/`:

| Origem | Destino | Linhas | Tratamento |
|---|---|---|---|
| `config.py` | `v2/config.py` | 468 | cópia + re-âncora de caminhos (§4) |
| `engine/*.py` (13 arquivos) | `v2/engine/` | 9.288 | cópia + reescrita de import |
| `routes/sessions.py` (o gerador SSE) | `v2/routes/sessions.py` | ~260 | **híbrido** (§5) |
| — | os 4 `__init__.py` | 4 | vazios |

**Não portados:**

| Arquivo do demo | Por quê |
|---|---|
| `store.py` (442) | RF-4: usa-se `src/store.py` |
| `llm/provider.py` (1.260) | **D8**: usa-se `src/llm/provider.py`, que virou superconjunto (§3.1) |
| `events.py` (38) | D6: usa-se o broker da v1 |
| `routes/squads.py`, `knowledge.py`, `health.py` | D5: seriam as rotas 4, 5 e 6 |
| `engine/cancel.py` | **vem**, inerte — ver §3 |
| `main.py`, `rebuild_deliverables.py`, `sync_crew_data.py`, `conftest.py`, `static/`, `crew.db` | ferramentas do lab |

`engine/audit.py` e `audit_render.py` vêm (o runner os chama direto) e ficam inertes:
`CREW_AUDIT_LOG` é `0` por default e não há rota `logs.md`.

---

## 3. Reescrita de imports (RN-2 da rev. 1, mantida)

Sete padrões, aplicados só em `src/v2/`:

| De | Para |
|---|---|
| `^import config$` | `from v2 import config` |
| `^from engine import` | `from v2.engine import` |
| `^from engine\.` | `from v2.engine.` |
| `^from llm\.provider import` | *(inalterado — D8: resolve no provider da v1)* |

**Gate:** `! grep -rnE '^(import (config|store)$|from (events|engine|llm|routes)\b)' src/v2/`

`from v2 import config` (e não `import v2.config as config`) porque o corpo usa `config.X` em
~200 pontos — assim nenhum call site muda.

**`cancel.py` vem inerte.** `engine/runner.py` faz
`from engine import audit, cancel, loader, structured, timing, toolbox`. Portar as 40 linhas do
`cancel.py` custa menos que editar o import do runner — mexer nele é começar a divergir do
original por economia. `is_requested` responde sempre `False` porque nada chama `request`
(a rota `/cancel` está fora de escopo).

### 3.1 Um provider só (D8)

O motor do demo trazia um `llm/provider.py` de 1.260 linhas. Dois providers lendo as MESMAS
envs `CREW_*` são duas construções de client, dois tratamentos de erro e dois lugares por
onde a credencial entra — e nada garante que sigam concordando.

O arquivo foi **eliminado** e o que ele tinha a mais entrou em `src/llm/provider.py` como
**superconjunto aditivo**:

| Entrou | Onde | Forma |
|---|---|---|
| `NO_DASH_RULE` | módulo | constante |
| `ProviderUnavailable`, `is_terminal_provider_error`, `raise_if_terminal` | módulo | classificação de falha que repetir não resolve |
| `medindo()` + `_acumular_usage` | módulo | contextmanager por thread; alimentado pelo `_emit_usage` que já existia |
| `sem_fallback`, `supports_tools()`, `supports_json_schema()`, `complete_tools()` | `LLMProvider` | base; `complete_tools` DEGRADA para `complete` em quem não suporta |
| laço de function calling, `tools`/`tool_choice`/`response_format` | `OpenAICompatProvider` | `_create_kwargs` ganhou 3 keyword-only |

**A regra que torna isso seguro:** todo parâmetro novo é keyword-only com default que
reproduz o corpo de requisição anterior, e só entra no JSON quando pedido. Um `"tools": None`
no corpo quebraria servidor compat local — a mesma armadilha do `max_completion_tokens` já
documentada no arquivo. `tests/v2/test_provider_superset.py` afirma exatamente isso: sem os
campos novos, `set(kwargs) == {"model", "messages", "temperature", "max_tokens"}`.

Ficou de fora, porque o motor da v2 não chama: cache de prompt, `service tier`,
`FallbackProvider` e `available_models`.

---

## 4. Re-âncora de caminhos

O demo ancora em `_script_dir` = pasta do `config.py`, que lá é a raiz do backend. Em
`src/v2/config.py` isso apontaria para `/app/src/v2/…`.

```python
# v2/config.py — a raiz do app é o avô da pasta do arquivo
_script_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
```

| Âncora | Se não corrigida | Depois |
|---|---|---|
| `load_dotenv` (`:13`) | `/app/src/v2/.env` | `/app/.env` (o mesmo da v1; `override=False`) |
| `CREW_SKILL_DIR` (`:271-276`) | `/app/src/v2/crew_data` | `/app/crew_data` |
| `CREW_SQUADS_DIR` (`:286`) | `/app/src/v2/crew_data/squads` | `/app/crew_data/squads` |
| `CREW_AUDIT_LOG_DIR` (`:464`) | `/app/src/v2/crew_data/logs` | `/app/crew_data/logs` |
| `engine/timing.py:41` | `/app/src/v2/data/timing.jsonl` | `/app/data/timing.jsonl` |

`DB_PATH` (`:468`) é **removido**: não há SQLite.

> Nenhuma delas estoura no boot — `loader` só levanta ao carregar um time e `timing.record` é
> fail-soft. Por isso T2 tem gate próprio (carregar um squad real do disco).

---

## 5. `src/v2/routes/sessions.py` — os três handlers

### 5.1 O que importa da v1 (tudo sem alterar)

```python
import db, session_live, store, stream_ticket
from events import broker                      # D6: canal compartilhado
from engine.models import PhaseArtifact        # o tipo que o store grava
from routes.sessions import _session_gate      # teto ÚNICO do processo
```

> `_session_gate` é nome privado. A alternativa — semáforo próprio — dobraria o teto do
> processo. Reusar acopla os dois módulos em troca de um teto que significa o que diz. É import
> de leitura; não altera nada.

### 5.2 Rota 1 — `POST /sessions`

```python
class CreateSessionV2(BaseModel):
    model_config = ConfigDict(extra="forbid")   # campo desconhecido → 422 (RN-8)
    challenge: str
    squad: str
    client_key: str | None = None
    # sem `models` (RN-8) e sem `hitl` (RN-4)

@router.post("/sessions")
async def create_session_v2(body: CreateSessionV2):
    # 1. challenge vazio                                  → 422
    # 2. v2.engine.loader.load_squad (arquivo, síncrono)   → 404
    # 3. await store.find_alive_by_client_key              → reused=true
    # 4. _session_gate.try_acquire()                       → 429
    # 5. await store.create_session(..., hitl=False, models_effective=_modelos_v2())
    # 6. session_live.start(sid, hitl=False)
    # 7. threading.Thread(target=_run_session_v2, daemon=True).start()
    return {"session_id": sid, "status": "running"}
```

`async def` com `await store.*` direto, como a da v1. **O loader do demo é síncrono e de
arquivo**, então chamá-lo daqui não passa por `db_call` e não há risco de deadlock — é o que
torna esta rota mais simples que a da v1, que precisa do `corpus_source.load_squad` assíncrono.

### 5.3 Rota 2 — `POST /sessions/{sid}/stream/ticket`

```python
@router.post("/sessions/{sid}/stream/ticket")
async def mint_stream_ticket_v2(sid: str):
    if await store.get_session(sid) is None:
        raise HTTPException(status_code=404, detail="sessão não encontrada")
    return stream_ticket.emitir(sid)
```

Sete linhas. O módulo é o da v1: mesmo segredo, mesmo TTL, mesmo uso único no Redis. Como o
claim carrega `sid` e não o prefixo, o ticket serve aos dois streams (RN-2) — coerente com D6.

### 5.4 Rota 3 — `GET /sessions/{sid}/stream`

Gerador **síncrono** (Starlette o itera numa thread do pool); leituras de store por `db_call`.

```python
@router.get("/sessions/{sid}/stream")
def stream_session_v2(sid: str, ticket: str = ""):
    try:
        stream_ticket.validar(ticket, sid)
    except stream_ticket.TicketInvalido:
        raise HTTPException(status_code=401, detail="ticket inválido ou expirado")

    def gen():
        q = broker.subscribe(sid)          # assina ANTES de ler o store
        sent: set[str] = set()
        try:
            s = db.db_call(store.get_session(sid))
            if s is None:
                yield _sse("ended", {"status": "error", "error": SESSAO_NAO_ENCONTRADA}); return
            # catch-up na ORDEM da v1: plan → progress → fases
            vivo = session_live.snapshot(sid) or {}
            if vivo.get("plan"):     yield _sse("plan", vivo["plan"])
            if vivo.get("progress"): yield _sse("progress", vivo["progress"])
            for a in s.artifacts:
                sent.add(a.phase_id); yield _sse("phase", a.model_dump())
            if s.status in ("done", "error"):
                yield _sse("ended", _ended_payload(s)); return
            yield from _ao_vivo(q, sid, sent)   # fila, keepalive 1 s, watchdog
        finally:
            broker.unsubscribe(sid, q)
    return StreamingResponse(gen(), media_type="text/event-stream")
```

Tipos repassados ao vivo: `plan`, `progress`, `phase`, `gate`, `ended` — e `token`, cujo branch
fica no gerador **sem produtor** (D7). Desconhecido é ignorado, nunca repassado às cegas.

> **Tensão de projeto, declarada.** Com o mesmo broker e o mesmo protocolo, este gerador fica
> ~90% equivalente ao da v1. O que a versão compra é **independência para divergir** — ligar o
> `token`, relaiar `gate` de verdade quando houver um `approve` da v2, mudar o catch-up — sem
> tocar num gerador que hoje serve produção. O que ela custa é **deriva silenciosa**: dois
> geradores que deveriam concordar e ninguém percebe quando param de concordar. CA-5 fixa o
> texto dos frames dos dois lados, e o da v1 já tem `tests/test_stream_protocolo.py`.

### 5.5 O worker

```python
def _run_session_v2(sid: str, squad_slug: str, challenge: str) -> None:
    runner = CrewRunner()                       # motor do DEMO
    plano = _montar_plano(sid, squad_slug)      # RN-6
    session_live.set_plan(sid, plano)
    broker.publish(sid, {"type": "plan", "data": plano})

    def on_phase(a):                            # a = PhaseArtifact do DEMO
        v1a = _para_v1(a)
        db.db_call(store.add_artifact(sid, v1a))
        broker.publish(sid, {"type": "phase", "data": v1a.model_dump()})
        _avancar_progresso(sid, plano, a.phase_id)      # RN-6

    try:
        result = runner.run(
            squad_slug=squad_slug, challenge=challenge, session_id=sid,
            on_phase=on_phase,
            on_token=None,        # D7: branch existe, produtor desligado
            gate_pause=None,      # RN-4: modo autônomo
            interactive=False,
        )
        db.db_call(store.set_readout(sid, result.readout))
        if result.deliverable is not None:
            d = result.deliverable
            db.db_call(store.set_deliverable(
                sid, result.readout_format, d.degraded, d.panel_ok, d.panel_total, d.data,
            ))                    # degraded_reason e missing_slots ficam de fora (RN-5)
        db.db_call(store.set_status(sid, "done"))
        broker.publish(sid, {"type": "ended", "data": ended})
    except ProviderUnavailable as exc:
        ...                       # motivo legível, como no demo (:173)
    except Exception as exc:
        db.db_call(store.set_status(sid, "error", str(exc)))
        broker.publish(sid, {"type": "ended", "data": {"status": "error", "error": str(exc)}})
    finally:
        _session_gate.release()   # a vaga é recurso do produto: vem primeiro
        session_live.end(sid)
```

Estrutura idêntica ao `_run_session` da v1 (`src/routes/sessions.py:108`), inclusive a ordem do
`finally`. O que muda é o motor chamado e a conversão de tipo.

### 5.6 Conversão de tipo

O motor do demo produz `v2.engine.models.PhaseArtifact`; o store grava
`engine.models.PhaseArtifact`. Os 8 campos que a v1 guarda existem nos dois, com o mesmo nome e
o mesmo tipo (conferido campo a campo):

```python
def _para_v1(a) -> PhaseArtifact:
    return PhaseArtifact(
        phase_id=a.phase_id, name=a.name, primitive=a.primitive, text=a.text,
        contributors=a.contributors, contributors_ok=a.contributors_ok,
        contributors_total=a.contributors_total, phase_ok=a.phase_ok,
    )
    # a.contributions e a.artifact NÃO têm destino — RN-5
```

### 5.7 `plan` e `progress` derivados (RN-6)

```python
def _montar_plano(sid, squad_slug) -> dict:
    squad = loader.load_squad(squad_slug)            # loader do DEMO
    recipe = loader.load_recipe(squad.recipe)
    fases = [{"phase_id": f.id, "name": f.name or f.primitive,
              "index": i, "status": "pending"} for i, f in enumerate(recipe.phases, 1)]
    if recipe.readout_template:
        fases.append({"phase_id": "__deliverable__", "name": "Entregável",
                      "index": len(fases) + 1, "status": "pending"})
    return {"session_id": sid, "total": len(fases), "phases": fases}
```

Espelha `runner._montar_plano` da v1 (`src/engine/runner.py:150`), com **uma diferença a
confirmar em T4**: na v1 a cauda tem duas entradas (verificação + entregável) porque o
quality-gate é fase própria; no demo o gate é chamado de dentro do `build_deliverable`
(`demo/engine/runner.py:1084`), o que sugere uma entrada só.

`_avancar_progresso` marca `done` na fase que chegou, `running` na seguinte, publica `progress`
e guarda em `session_live`.

⚠ O plano carrega **só nome, ordem e estado** — nada de provider, modelo ou token. É o mesmo
cuidado do `runner.py:157` da v1: este payload vai para um SSE que o ALB publica.

### 5.8 Fluxo completo

```mermaid
sequenceDiagram
  participant W as apps/web
  participant C as POST /squad/v2/sessions
  participant K as POST /squad/v2/.../stream/ticket
  participant V as GET /squad/v2/.../stream
  participant T as thread do worker
  participant S as store.py (v1)
  participant B as broker (v1)

  W->>C: challenge, squad, client_key
  C->>S: create_session (tabela `sessions`)
  C->>T: Thread(_run_session_v2)
  C-->>W: {session_id, status: running}
  W->>K: Bearer
  K-->>W: {ticket, expires_in}
  W->>V: EventSource ?ticket=
  V->>B: subscribe
  T->>B: plan (derivado)
  T->>S: add_artifact (tabela `artifacts`)
  T->>B: phase + progress
  B-->>V: fila
  V-->>W: frames SSE
  T->>S: set_deliverable + set_status(done)
  T->>B: ended
```

---

## 6. Montagem (D1 / RN-1)

```python
# src/main.py — as 2 linhas, no fim do bloco de include_router
from v2.routes import sessions as v2_sessions
app.include_router(v2_sessions.router, prefix="/squad/v2")
```

`/squad/v2` cai dentro do proxy `/squad` do gateway e da regra `/squad/*` do ALB — nenhuma
mudança de roteamento de infra.

---

## 7. Gateway (RN-3)

```ts
// apps/api-gateway/src/plugins/auth.helpers.ts — ao lado da regra da v1
  if (/^\/squad\/sessions\/[^/]+\/stream$/.test(path)) return true;
+ // idem para a v2: mesmo mecanismo de ticket, prefixo diferente. Continua NÃO
+ // casando `/stream/ticket`, que é JWT normal via fetch.
+ if (/^\/squad\/v2\/sessions\/[^/]+\/stream$/.test(path)) return true;
```

`TIMEOUTS.SQUAD_STREAM = 0` já vale: é a config do proxy `/squad` inteiro, e `/squad/v2` está
dentro dele.

---

## 8. Front (D4 / RF-8)

Sem variável de ambiente: a versão do motor é **constante de código**.

### `apps/web/src/lib/env.ts`

```ts
+ /** Base RELATIVA das TRÊS rotas versionadas: criar, mintar o ticket e abrir o stream.
+     ⚠ CONSTANTE, não env. Um build fala com UMA versão, e trocar de versão é um commit
+     revisável — em vez de uma variável que diverge entre ambientes sem rastro no diff e
+     que, faltando num deploy, volta em silêncio para a v1. */
+ export const SQUAD_RUN_BASE = '/squad/v2';

- export const CREW_ENGINE_URL: string = `${API_BASE}/squad`;
+ /** URL absoluta do EventSource (não passa pelo apiFetch) — segue a mesma base. */
+ export const CREW_ENGINE_URL: string = `${API_BASE}${SQUAD_RUN_BASE}`;
```

### `apps/web/src/features/aira-squad/lib/squad-engine.ts`

Três call sites, e o corpo do POST:

| Função | Antes | Depois |
|---|---|---|
| `createSquadSession` | `` `/squad/sessions` `` | `` `${SQUAD_RUN_BASE}/sessions` `` |
| `fetchStreamTicket` | `` `/squad/sessions/${id}/stream/ticket` `` | `` `${SQUAD_RUN_BASE}/sessions/${id}/stream/ticket` `` |
| `streamSquadSession` | `` `${CREW_ENGINE_URL}/sessions/${id}/stream` `` | inalterado — a constante já mudou |
| corpo do POST | `...(opts?.hitl ? { hitl: true } : {})` | **removido** |

`hitl` não é mais enviado em caso nenhum. O parâmetro `opts.hitl` continua na assinatura
porque o `CanvasView` o passa a partir de `HITL_ENABLED`, mas não tem efeito: a v2 não pausa
em gate (RN-4) e o contrato de lá é `extra="forbid"` — enviar o campo daria **422**, não um
descarte silencioso.

**Intocados:** `sessionAlive`, `getSquadSession`, `squadSessionPath`, `listSquadSessions`,
`renameSquadSession`, `deleteSquadSession`, `approveSquadGate`, `patchSquadMode`,
`askSquadSession` — todos seguem em `/squad/...`, e é isso que o teste afirma pela negativa.
`squad-catalog.ts` e a triagem, idem.

> `getSessionLog` usa `CREW_ENGINE_URL` e passa a apontar para `/squad/v2/.../logs.md`. A rota
> não existe em nenhuma das duas versões (está atrás de `VITE_AUDIT_EXPORT`, desligada
> exatamente por isso). Sem mudança de comportamento: 404 antes, 404 depois.

### `.env.example`

Nada a acrescentar — e é o ponto. A variável `VITE_SQUAD_API_VERSION` foi **removida**.

### O acoplamento que a virada cria

Sem flag não há como voltar para a v1 em runtime. Isso transforma uma condição que era
tolerável em **falha dura**: todo squad `live` do catálogo (que vem do BANCO) precisa ter
manifesto em `crew_data/squads/` (de onde o loader da v2 lê, por ARQUIVO). Ligação pelo
`engine_slug`, e nada no código a garantia — daí `tests/v2/test_cobertura_do_catalogo.py`
(CA-14). O sintoma que ele previne é 404 na criação, **depois** de o usuário escrever o
desafio e mandar executar.

## 9. `crew_data` (RF-7 / RN-7)

1. `grep -l '^model:' crew_data/library/agents/*.md` → guarda os 15 arquivos e o valor.
2. `rsync --delete` da pasta do demo por cima.
3. Reaplica `model:` nos 15, no mesmo ponto do frontmatter.
4. `diff -rq` contra o demo: só as 15 linhas divergem.
5. CA-10 roda como teste.

Traz `innovation-crew-v3`, 3 comitês de crise, o squad de inteligência estratégica, a receita
`concept-ideation-sprint`, o agente de telecom, 2 dossiês e 1 template de readout.

> **Impacto na v1:** ela lê `crew_data` em `CREW_CORPUS_SOURCE=files` (dev) e em
> `scripts/ingest_crew_data.py`. Com `CREW_CORPUS_SOURCE=db` o runtime não muda.

---

## 10. Testes — `tests/v2/`

| Arquivo | Cobre |
|---|---|
| `test_boot.py` | CA-2 — os 3 paths e **nenhum outro** sob `/squad/v2`; importar `v2` não levanta |
| `test_contrato.py` | CA-7 — 422, 404, 429, `reused`, `models` → 422 |
| `test_persistencia.py` (`pg`) | CA-3 — a sessão da v2 é lida pelo store e listada pela v1 |
| `test_stream_protocolo.py` | CA-5 — texto dos frames, dedup de fase, keepalive, watchdog |
| `test_stream_ticket.py` | CA-6 — 401 sem ticket, 401 com ticket de outro `sid` |
| `test_broker_compartilhado.py` | CA-9 — o gerador da v1 também entrega o que a v2 publica |
| `test_sem_gate.py` | CA-8 — receita com `gate` roda até o fim |
| `test_sem_ddl.py` | CA-4 — a metadata não ganhou tabela |
| `test_teto_unico.py` | CA-13 — o semáforo é o mesmo objeto da v1 |
| `test_config_ancoras.py` | as 5 âncoras de §4 |
| `test_crew_data_model_preservado.py` | CA-10 |

`test_stream_protocolo.py` usa o mesmo método do teste da v1: fila dublê que levanta `Empty` na
hora (sem 1 s de relógio por teste) e asserção sobre o **texto** do frame.

---

## 11. Ordem de execução

```mermaid
flowchart LR
  T0[T0 baseline] --> T1[T1 port + imports]
  T1 --> T2[T2 âncoras]
  T2 --> T5[T5 create + worker]
  T4[T4 confirmar cauda] --> T5
  T5 --> T6[T6 ticket + stream]
  T6 --> T7[T7 montagem]
  T7 --> T9[T9 testes v2]
  T9 --> T11[T11 gate final]
  T3[T3 crew_data] --> T11
  T8[T8 gateway] --> T11
  T7 --> T10[T10 web] --> T11
```

T3 e T8 são independentes de tudo (`[P]`).
