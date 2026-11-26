# Progresso por fase + prefetch único de banco — Design

**Spec:** [spec.md](./spec.md) · **Decisões:** [context.md](./context.md)
**Status:** Draft
**Data:** 2026-07-28

---

## Architecture Overview

Duas mudanças independentes que se cruzam num ponto só (`_run_session`):

1. **Contrato SSE**: o evento `token` (fragmento de texto) some; entram `plan` (roteiro da
   sessão, uma vez) e `progress` (transição de fase, N vezes). O texto continua saindo
   inteiro no `phase`, como hoje.
2. **Acesso a banco**: as 8–14 travessias `db_call` de leitura (medido nos seis times do
   catálogo; ver T16) viram **uma**, que devolve um
   `RunBundle` imutável; o `CrewRunner` passa a consumir o bundle em vez de chamar o
   loader. O modo HITL sai do banco e vai para um registro em memória por sessão.

```mermaid
graph TD
    POST["POST /sessions<br/>(async)"] -->|"cria + registra live(sid, hitl)"| TH["thread _run_session"]
    TH -->|"1× db_call"| BUNDLE["loader.load_run_bundle()<br/>1 sessão de banco"]
    BUNDLE --> RUNNER["CrewRunner.run(bundle=…)"]
    RUNNER -->|on_plan| BROKER
    RUNNER -->|on_progress| BROKER["events.broker"]
    RUNNER -->|on_phase| BROKER
    RUNNER -.->|on_token: só heartbeat| BROKER
    TH -->|"escritas (inalteradas)"| DB[("Postgres<br/>schema crew")]
    LIVE["session_live<br/>(memória, por sid)"] -->|hitl no gate| RUNNER
    RUNNER -->|último plan/progress| LIVE
    PATCH["PATCH /sessions/{id}/hitl"] --> LIVE
    PATCH --> DB
    BROKER --> SSE["GET /sessions/{id}/stream"]
    LIVE -->|catch-up| SSE
    SSE --> WEB["apps/web · ReasoningFeed"]
```

Sequência de uma run (o que o front vê):

```mermaid
sequenceDiagram
    participant W as thread _run_session
    participant B as broker
    participant F as front
    W->>W: db_call(load_run_bundle)  ← única leitura
    W->>B: plan {phases[9], total:9}
    F->>F: desenha 9 itens pendentes
    loop cada fase
        W->>B: progress {index:n, status:"running"}
        Note over W: LLM gera (on_delta só conta, não publica)
        W-->>B: progress {status:"running", activity:"generating"} (throttle)
        W->>B: phase {texto completo}
        W->>B: progress {index:n, status:"done"}
    end
    W->>B: ended {readout, data}
```

> `mermaid-studio` não está instalado neste ambiente — os diagramas ficam inline. Instalar
> a skill daria renderização em SVG/PNG e validação (aviso dado uma vez).

---

## Code Reuse Analysis

### Componentes existentes que a mudança aproveita

| Componente | Local | Como é usado |
| --- | --- | --- |
| `events.broker` | `src/events.py` | Publica `plan`/`progress` pelo mesmo caminho de `phase`/`gate`/`ended`. Zero mudança no broker. |
| `db.read` (shield + sessão) | `src/db.py:97` | O prefetch inteiro roda dentro de **um** `db.read`, herdando o `asyncio.shield` que evita vazar conexão asyncpg. |
| `db.db_call` + guarda de deadlock | `src/db.py:189` | Continua sendo a única ponte sync→async. O prefetch é 1 chamada dela. |
| Padrão `_op(s)` + `db.read(_op)` | todo o `store_corpus.py` | Cada `load_x` já isola a query num `_op(s)`; o refactor só **promove** esses `_op` a funções nomeadas que recebem a sessão. |
| `_cap_dossier` / `DOSSIER_*` | `src/engine/loader.py:37` | A política de corte do dossiê continua no motor; só muda quem a chama. |
| `run_trace.PHASE_DELIVERABLE` / `PHASE_QUALITY_GATE` | `src/run_trace.py` | Ids das fases sintéticas da cauda — reaproveitados como ids no `plan`, sem inventar nomenclatura nova. |
| `_sse(event, data)` | `src/routes/sessions.py:388` | Serializa os eventos novos sem nada novo. |
| `stripDocFence` / `cleanDash` | `apps/web/.../squad-engine.ts:34` | Inalterados: sanitizam o `phase`, que continua sendo a via do texto. |
| `PhaseCard` | `apps/web/.../ReasoningFeed.tsx:116` | Vira o item "concluído" do checklist; a expansão do markdown é a mesma. |

### Pontos de integração

| Sistema | Integração |
| --- | --- |
| SSE `/squad/sessions/{id}/stream` | Dois eventos novos; `token` removido. EventSource ignora evento sem listener → **não exige deploy sincronizado** dos dois lados. |
| `PATCH /sessions/{id}/hitl` | Passa a escrever também no registro em memória. Contrato HTTP inalterado. |
| Providers de LLM | Nenhuma mudança: `on_delta` continua sendo passado, então o caminho streaming de `llm/provider.py` segue ativo. |
| Banco | Nenhuma migration. Só muda o padrão de acesso. |

---

## Components

### 1. `store_corpus` — fetchers que recebem a sessão

- **Purpose**: expor cada leitura de corpus como função que opera numa sessão já aberta,
  para que várias caibam numa transação só.
- **Location**: `apps/api-ai-squad/src/store_corpus.py`
- **Interfaces** (novas, internas ao módulo mas importáveis pelo bundle):
  - `async fetch_recipe(s, slug) -> Recipe`
  - `async fetch_agent(s, slug) -> Agent`
  - `async fetch_squad(s, slug) -> Squad`
  - `async fetch_dossier_parts(s, slug) -> list[str]`
  - `async fetch_rubric(s, slug | None) -> str | None`
  - `async fetch_visual_bundle(s, path) -> VisualBundle | None`
- **Compatibilidade**: os públicos (`load_recipe`, `load_agent`, `load_squad`, …) passam a
  ser `return await db.read(lambda s: fetch_x(s, slug))` — mesma assinatura, mesmo
  comportamento, mesmos erros. `routes/squads.py`, `routes/triage.py` e
  `create_session` não mudam uma linha.
- **Fail-loud preservado**: as exceções `CorpusNotFound` continuam sendo levantadas dentro
  dos `fetch_*`; mover a query não pode virar `except` novo (PREF-06).
- **Reuses**: os `_op(s)` já existentes — o corpo de cada um vira o corpo do `fetch_*`.

### 2. `store` — fetchers de estado de sessão

- **Purpose**: mesma promoção, para o que a retomada precisa.
- **Location**: `apps/api-ai-squad/src/store.py`
- **Interfaces**: `async fetch_session(s, sid) -> SessionResult | None`,
  `async fetch_adjustments(s, sid) -> dict[str, str]`
- **Nota**: `get_hitl` **não** entra no bundle (ver componente 4).

### 3. `engine/loader` — o prefetch único

- **Purpose**: carregar, numa travessia e numa sessão de banco, tudo que a run consome.
- **Location**: `apps/api-ai-squad/src/engine/loader.py` (o módulo mantém seu papel de
  "fachada síncrona do corpus para o motor"; as funções por entidade saem).
- **Interfaces**:
  - `load_run_bundle(squad_slug: str, *, sid: str, resume: bool) -> RunBundle`
    — um `db.db_call(db.read(_op))`; dentro do `_op`, na ordem: squad → recipe → agentes
    (membros + `synthesizer`, deduplicados) → dossiês → rubrica → bundle visual → e, se
    `resume`, artefatos + ajustes.
  - `cap_dossier(parts: list[str]) -> str` — política de corte (`DOSSIER_FILE_MAX_CHARS`
    por parte, `DOSSIER_MAX_CHARS` no total), extraída do `load_dossier` atual.
- **Dependencies**: `db`, `store_corpus.fetch_*`, `store.fetch_*`, `config`.
- **Remoções**: `load_recipe`, `load_agent`, `load_squad`, `load_dossier`, `load_rubric`,
  `load_visual_bundle` e `list_squads` (esta última **já não tem chamador** — só é citada
  em docstrings de `src/corpus/*`).
- **⚠ Invariante**: continua proibido chamar daqui de rota `async` (deadlock) — a docstring
  do módulo já diz isso e continua válida.

### 4. `session_live` — registro em memória por sessão

- **Purpose**: guardar o que a thread precisa ler durante a run (modo HITL) e o que o SSE
  precisa para o catch-up (último `plan`/`progress`), sem tocar o banco.
- **Location**: `apps/api-ai-squad/src/session_live.py` (novo)
- **Interfaces**:
  - `start(sid: str, *, hitl: bool) -> None` — chamado pela **rota** antes de abrir a thread
  - `set_hitl(sid, value) -> None` / `get_hitl(sid, *, default: bool) -> bool`
  - `set_plan(sid, plan: dict)` / `set_progress(sid, progress: dict)`
  - `snapshot(sid) -> dict | None` — `{"plan": …, "progress": …}` para o catch-up
  - `end(sid) -> None` — chamado no `finally` do worker
- **Dependencies**: só `threading.Lock` + dict de módulo. Mesmo padrão do `events.broker`
  (in-process, por processo, coerente com o motor single-process de hoje).
- **Ciclo de vida / corrida**: quem **cria** a entrada é a rota (`create_session` conhece
  `body.hitl`; `approve_gate` relê com `await store.get_hitl(sid)` — contexto async, sem
  ponte). Assim não existe janela entre "worker leu o modo" e "PATCH chegou": a thread
  só **lê**. Se a entrada não existir (sessão já encerrada), `get_hitl` devolve o
  `default` recebido e o `PATCH` apenas grava no banco.
- **⚠ Multi-instância**: igual ao `broker` e ao `_ConcurrencyGate` de hoje — vale por
  processo. Não é regressão; é a mesma premissa já documentada em `routes/sessions.py:51`.

### 5. `engine/runner` — consome o bundle e emite progresso

- **Purpose**: rodar as fases sem tocar o banco e narrar o andamento.
- **Location**: `apps/api-ai-squad/src/engine/runner.py`
- **Interfaces** (mudanças em `CrewRunner.run`):
  - novo parâmetro **obrigatório** `bundle: RunBundle` (substitui as chamadas ao loader)
  - novos callbacks opcionais `on_plan: Callable[[dict], None]` e
    `on_progress: Callable[[dict], None]`
  - `done_artifacts` / `adjustments` saem da assinatura: vêm do bundle
  - `on_token` **permanece** e continua sendo repassado ao provider
- **Comportamento**:
  - monta o `plan` a partir de `bundle.recipe.phases` + cauda sintética
    (`__quality_gate__` só se `squad.quality_gate.enabled`; `__deliverable__` só se
    `recipe.readout_template`), marcando como `done` as fases já concluídas na retomada;
    emite `on_plan` **antes** da primeira fase (PROG-01)
  - emite `on_progress(status="running")` ao entrar em cada fase e `status="done"` ao sair
    — inclusive nas duas fases da cauda, que hoje são o trecho "mudo" mais longo da sessão
  - `_quality_verdict` usa `bundle.rubric`; `build_deliverable` recebe `bundle.visual`
  - `synthesizer` sob demanda: sai de `bundle.agents`, sem `try/except` de carga (o
    fail-soft de "agente ausente" vira ausência de chave, verificada no bundle)
- **Reuses**: o `with self._trace.phase(...)` já delimita exatamente onde os dois
  `progress` entram — sem varrer o laço atrás de pontos de emissão.

### 6. `routes/sessions._run_session` — orquestra

- **Purpose**: colar as peças; é onde a economia aparece.
- **Location**: `apps/api-ai-squad/src/routes/sessions.py:92`
- **Mudanças**:
  - `bundle = db.db_call(loader.load_run_bundle(squad_slug, sid=sid, resume=resume))`
    substitui os 3 `db_call` de retomada + o `db_call(get_hitl)`
  - `interactive = session_live.get_hitl(sid, default=False)`
  - `gate_pause = lambda phase: bool(phase.gate) and session_live.get_hitl(sid, default=False)`
  - `on_plan` / `on_progress` publicam no broker **e** gravam em `session_live`
  - `on_token` deixa de publicar: vira `_heartbeat(phase_id, kind, delta)`, que ignora o
    conteúdo e republica o `progress` corrente com `activity="generating"` no máximo a
    cada `PROGRESS_HEARTBEAT_S`
  - `finally`: `session_live.end(sid)` junto do `_session_gate.release()`
- **Inalterado**: todas as escritas (`add_artifact`, `set_status`, `set_readout`,
  `set_deliverable`, `set_gate`), o trace, o teto de concorrência e os 4 desfechos.

### 7. `routes/sessions.stream_session` — catch-up

- **Mudança**: antes de replicar os `phase` persistidos, emite o `plan` e o último
  `progress` de `session_live.snapshot(sid)` quando existirem (PROG-07). Sessão já
  terminada não tem snapshot: segue direto para o `ended`, como hoje.
- **Watchdog**: intacto.

### 8. `apps/web` — cliente e UI

- **`lib/squad-engine.ts`**: tipos `SquadPlan`/`SquadPlanPhase`/`SquadProgress`; handlers
  `onPlan`/`onProgress`; **remoção** de `SquadToken` e do listener `token`.
- **`CanvasView.tsx`**: estado `squadPlan`/`squadProgress` no lugar de `squadLive`; e os
  **dois** blocos de handlers duplicados (linhas ~528 e ~934, start e reidratação) passam a
  vir de uma fábrica única `buildSquadHandlers({...})`. Isto é requisito de corretude, não
  estética: hoje é fácil corrigir um e esquecer o outro.
- **`components/ReasoningFeed.tsx`**: `LivePhaseCard` sai; entra o checklist —
  para cada fase do `plan`: concluída (expande o texto via `PhaseCard`), em andamento
  (spinner + rótulo + tempo da fase) ou pendente (neutra). Cabeçalho vira
  `Fase 3 de 9 · Debate`. **Degradação**: sem `plan` (backend antigo), renderiza a lista de
  `steps` como hoje, sem texto ao vivo.

---

## Data Models

### `RunBundle` (Python — `src/engine/models.py`)

```python
class RunBundle(BaseModel):
    model_config = ConfigDict(frozen=True, arbitrary_types_allowed=True)

    squad: Squad
    recipe: Recipe
    agents: dict[str, Agent]          # slug → Agent (membros + synthesizer)
    dossiers: dict[str, str]          # agent_slug → texto já capado
    rubric: str | None                # quality-gate; None = dimensões canônicas
    visual: VisualBundle | None       # template do readout; None = fallback markdown
    done_artifacts: list[PhaseArtifact]   # [] quando não é retomada
    adjustments: dict[str, str]           # {} quando não é retomada
```

`frozen=True` é intencional: o bundle é lido por várias threads do `ThreadPoolExecutor` do
`_spawn`; imutável elimina a pergunta.

### Eventos SSE

```jsonc
// event: plan  — uma vez por run (e uma vez por retomada)
{
  "session_id": "ab12cd34",
  "total": 9,
  "phases": [
    { "phase_id": "p0", "name": "Enquadramento", "index": 1, "status": "done" },
    { "phase_id": "p1", "name": "Investigação paralela", "index": 2, "status": "pending" },
    { "phase_id": "__quality_gate__", "name": "Verificação independente", "index": 8, "status": "pending" },
    { "phase_id": "__deliverable__", "name": "Entregável", "index": 9, "status": "pending" }
  ]
}

// event: progress — a cada transição (e no heartbeat)
{
  "phase_id": "p3",
  "name": "Debate",
  "index": 4,
  "total": 9,
  "status": "running",          // "running" | "done"
  "activity": "generating",     // opcional; só no heartbeat
  "elapsed_s": 42               // tempo da FASE corrente (o total já é local no front)
}
```

**Proibido nestes payloads** (regra `feedback_nunca_expor_llm_ao_cliente`): `provider`,
`model`, `endpoint`, `deployment`, contagem de tokens ou qualquer campo derivado deles.
`name` vem de `recipe.phases[].name` (conteúdo de negócio, já exposto hoje no `phase`).

### Tipos do front (`squad-engine.ts`)

```typescript
export interface SquadPlanPhase {
  phase_id: string;
  name: string;
  index: number;
  status: "pending" | "running" | "done";
}
export interface SquadPlan {
  session_id: string;
  total: number;
  phases: SquadPlanPhase[];
}
export interface SquadProgress {
  phase_id: string;
  name: string;
  index: number;
  total: number;
  status: "running" | "done";
  activity?: "generating";
  elapsed_s?: number;
}
```

---

## Error Handling Strategy

| Cenário | Tratamento | O que o usuário vê |
| --- | --- | --- |
| Prefetch falha (banco fora, `CorpusNotFound`) | Exceção sobe no `try` do `_run_session`; `set_status(error)` + `ended` + release da vaga, como hoje | Mesma mensagem de erro de hoje, mais cedo (antes de qualquer chamada de LLM) |
| Template do readout ausente | `bundle.visual = None`; `build_deliverable` devolve `None` e cai no fallback markdown (degradação atual preservada) | Entregável em markdown, sem quebra |
| Dossiê/rubrica com slug morto | `CorpusNotFound` no prefetch (fail-loud atual, agora antecipado) | Sessão falha explicitamente, em vez de agente sem âncora |
| Fase falha fail-soft (lente indisponível) | `progress(status="done")` normal; a degradação continua no `phase`/`ended` | Checklist avança; o `degraded` aparece no entregável |
| `session_live` sem entrada (sessão encerrada / processo reiniciado) | `get_hitl` devolve o `default`; `snapshot` devolve `None` e o catch-up pula o `plan` | Reidratação cai no comportamento atual (lista de fases persistidas) |
| Front antigo × backend novo | `plan`/`progress` sem listener são descartados pelo EventSource | Progresso some, nada quebra |
| Front novo × backend antigo | Sem `plan`, o checklist degrada para a lista de `steps` | Sem barra de progresso, sem texto picado |
| `progress` de fase fora do `plan` | O front renderiza a fase mesmo assim e mantém o contador do `total` do evento | Contador coerente |

---

## Tech Decisions (só as não óbvias)

| Decisão | Escolha | Racional |
| --- | --- | --- |
| Onde fica o heartbeat | Constante de código `PROGRESS_HEARTBEAT_S` (não env) | O projeto é "nada default": toda env é `_required*` e vive no Secret Manager, com teste de paridade de provisionamento. Uma env nova custa secret + infra + paridade para um throttle de UI. Precedente de constante no mesmo repo: `db.CONNECT_TIMEOUT_S`, `db.BOOT_RETRY_ATTEMPTS`. |
| O que dispara o heartbeat | O próprio `on_delta` do provider | É evidência real de que o modelo está gerando **agora** — um timer só provaria que a thread está viva. Custa zero chamada extra e reaproveita o streaming que D2 preservou. |
| Quem cria a entrada no `session_live` | A rota, não o worker | Fecha a corrida "PATCH entre a leitura do modo e o registro". A thread vira leitora pura. |
| Cauda (`__quality_gate__`, `__deliverable__`) no `plan` | Entra | São ~6 chamadas de LLM fora da receita — hoje é o trecho em que a UI mais parece travada. Ids reaproveitados do `run_trace`. |
| Bundle numa transação (`db.read`) e não em N `db.read` | Uma só | PREF-01 pede "uma sessão de banco"; e o `asyncio.shield` do `db.read` passa a blindar o prefetch inteiro de uma vez. |
| Escritas continuam por `db_call` | Sim | São o resultado incremental (catch-up do SSE depende delas). Fora de escopo por decisão explícita na spec. |
| Fábrica única de handlers no `CanvasView` | Sim, no mesmo commit | Os dois blocos são cópias; corrigir um só produziria o clássico "verde numa amostra de 1". |
| `run(bundle=...)` obrigatório | Sim | Parâmetro opcional deixaria o caminho antigo (loader dentro do runner) vivo e não testado — exatamente o que a feature quer eliminar. |

---

## Verificação por requisito

| ID | Como se prova | Onde |
| --- | --- | --- |
| PROG-01/02 | Fake broker captura eventos de uma run com LLM stub: existe 1 `plan` com `total` correto e um par `running`/`done` por fase | `tests/test_run_session_progress.py` (novo) |
| PROG-03 | A captura da mesma run **não** contém nenhum evento `token`; nenhum payload contém o texto gerado | idem |
| PROG-04 | Provider espião afirma `on_delta is not None` em todas as chamadas | idem |
| PROG-05 | Heartbeat com `PROGRESS_HEARTBEAT_S` monkeypatchado para ~0 → deltas produzem `progress` com `activity` | idem |
| PROG-06 | Serialização dos eventos varrida por substring contra provider/modelo configurados (mesmo padrão de `tests/test_nao_vaza_llm.py`) | `tests/test_nao_vaza_llm.py` (estender) |
| PROG-07 | `TestClient` no `/stream` de uma sessão com snapshot em memória → `plan` + `progress` antes dos `phase` | `tests/test_stream_catchup_progress.py` (novo) |
| PREF-01/03 | Contador que envolve `db.db_call` durante uma run completa = **1**; espião em `db.read` = 1 | `tests/test_run_session_db_once.py` (novo) |
| PREF-02 | Run com `resume=True`: bundle traz artefatos + ajustes, e o `prior` reconstruído é idêntico ao de hoje | idem |
| PREF-04 | `build_deliverable` recebe `visual` e não importa `loader` | `tests/test_deliverable.py` (ajustar) |
| PREF-05/06 | `PATCH /hitl` durante a run muda o gate seguinte sem `db_call` na thread; slug morto levanta `CorpusNotFound` no prefetch | `tests/test_run_session_db_once.py` + `tests/test_pg_corpus_runtime.py` |
| UI-01/02/03 | RTL: `plan → progress → phase` renderiza total, fase corrente e texto ao expandir; nenhum arquivo referencia `SquadToken`/`onToken` (grep no teste) | `ReasoningFeed.test.tsx` (novo), `CanvasView.test.tsx` (ajustar) |

**Gate de suíte** (`.specs/codebase/TESTING.md`):
`cd apps/api-ai-squad && .venv/bin/pytest -q` → comparar **IDs** das falhas com as 22
ambientais conhecidas; `cd apps/web && pnpm vitest run src/features/aira-squad` → verde.

---

## Riscos residuais

1. **Ordem `plan` → `progress`**: o broker é FIFO por fila e o worker é single-thread nas
   emissões, então a ordem é garantida no caminho ao vivo. No catch-up ela é garantida
   pelo código do gerador. Não há terceiro caminho.
2. **`elapsed_s` no worker**: usa relógio monotônico local da run; não é persistido e não
   volta após reinício do processo — aceito (progresso é transitório por decisão).
3. **`RunBundle` em memória × sessões simultâneas**: bounded por
   `CREW_MAX_CONCURRENT_SESSIONS` e pelos caps de dossiê. Sem novo vetor.
4. **`apps/web` sem `strictNullChecks`**: a remoção do `SquadToken` precisa do grep de
   teste citado em UI-03 — o `tsc` não vai reclamar sozinho.
