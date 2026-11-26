# Tasks — histórico detalhado de execução do `_run_session`

Gate default de toda task: `cd apps/api-ai-squad && .venv/bin/pytest` (sem `-m pg`; esta
feature não toca banco). Nenhuma task adiciona env — ver RT-7.

## Status — EXECUTADO (2026-07-25)

T1–T7 completas. Gate: **22 falhas, idênticas ao baseline** (`git stash` do diff comparou
os IDs, não só a contagem); **278 passando** (baseline 236, +42 testes novos).

As 22 falhas são **pré-existentes e ambientais**: `tests/test_{crisis,opportunity}_*` e
`test_concept_ideation_sprint` apontam `CREW_SKILL_DIR` para
`docs/_Testes_V1.7_Times_Agentes_Claude_Code/`, que não existe nesta máquina (o corpus do
skill é externo ao repo). Nada a ver com esta feature.

### Desvios da spec

- **`src/trace.py` → `src/run_trace.py`.** `trace` é módulo da **stdlib**; com `src/` na
  frente do `sys.path`, `import trace` de qualquer dependência pegaria o nosso.
- **`NullTrace` (não previsto).** Objeto nulo com a mesma superfície, para os call sites
  serem sempre `with trace.call(...)` sem `if trace is not None` em volta de cada chamada
  de LLM — e para o `CrewRunner` seguir usável fora de uma sessão (rota de chat).
- **`provider_name` nos providers (não previsto).** O objeto sabia o modelo mas não de
  quem ele é: um `OpenAICompatProvider` serve azure, groq, openai e ollama sem distinção.
  Derivar da config global mentiria assim que houvesse override por fase.
- **`RunTrace.describe()` (não previsto).** O trace nasce em `_run_session`, que só conhece
  o slug; nome do time e da receita só existem depois do loader.
- **Fase sintética `__quality_gate__`** além da `__deliverable__` prevista.
- **14 dublês de provider nos testes** precisaram aceitar `on_usage`. O fail-soft do
  runner mascarava o `TypeError` como "spawn falhou" — o sintoma aparecia como asserção de
  conteúdo, não como erro de assinatura.

### Achado

A contagem estática de chamadas do `innovation-crew-v3` na análise anterior estava errada:
são **24**, não 23. A fase 3 (`converge-cluster`) binda `squad.synthesizer` sob demanda e
gasta spawn + consolidação. 24 é exatamente a medição de campo dos 11min27s.

---

## T1 — Módulo coletor `src/trace.py`

**O quê:** `RunTrace` — fila + thread consumidora + agregação + emissão da linha JSON.

**Onde:** `apps/api-ai-squad/src/trace.py` (novo).

**Depende de:** —

**Reusa:** o padrão de `src/events.py` (`Broker`: `queue.Queue` in-process ligando a thread
da sessão a um consumidor). Mesma casa, mesmo estilo — não inventar abstração nova.

**Superfície:**
- `RunTrace(session_id, squad_slug, recipe, resume, interactive, resumed_from_phases)`
- `trace.call(kind, phase_id=…, phase_name=…, primitive=…, agent=…, role=…, round=…,
  provider=…, model=…)` → context manager que cronometra, captura `ok`/erro e recebe
  `prompt_chars` / `response_chars` / usage via métodos do objeto cedido.
- `trace.phase(phase_id, name, primitive, gate)` → context manager de fase.
- `trace.skipped_phase(phase_id, name)` → fase pulada na retomada (RT-11).
- `trace.finish(outcome, degraded=…, panel_ok=…, panel_total=…, models_effective=…)`
  → sentinela + `join(timeout)` + emissão.

**Done when:**
- Emite uma linha via logger `crew.trace` com `{"evt":"run_trace", …}` (RT-24).
- Envelope + config + `calls[]` + `phases[]` + `totals{}` conforme RT-8..RT-12.
- `parallel_ratio` calculado por fase e na sessão (RT-13).
- Guarda de 200 KB com `"truncated":true` (RT-25).
- `put` e `finish` são à prova de falha: nada levanta para o chamador (RT-6).
- A thread encerra sempre; `join` com timeout logando warning no estouro (RT-26).

**Tests:** `tests/test_trace.py` — agregação de fase (soma × parede), `parallel_ratio`,
sentinela encerra a thread, `finish` idempotente, guarda de tamanho, e o caso de thread
morta (a sessão continua).

---

## T2 — `on_usage` no provider + captura de tokens

**O quê:** expor o `usage` das chamadas sem alterar o contrato de quem já usa `complete()`.

**Onde:** `src/llm/provider.py` — `LLMProvider.complete`, `OpenAICompatProvider.complete`,
`AnthropicProvider.complete`, `StubProvider.complete`.

**Depende de:** —

**Done when:**
- `on_usage: Optional[Callable[[dict], None]] = None` em todas as implementações (RT-18).
- Não-streaming: lê `resp.usage` (RT-19).
- Streaming OpenAI-compat: envia `stream_options={"include_usage": True}` **só onde
  suportado** e lê o usage **antes** do `if not getattr(chunk, "choices", None): continue`
  de `provider.py:292` — hoje esse `continue` descarta exatamente o chunk do usage (RT-20).
- Fallback do RK-1: erro de parâmetro na chamada com `stream_options` → uma repetição sem
  ele + desliga a captura naquele provider pelo resto do processo. **Nenhuma geração pode
  falhar por causa de telemetria.**
- Anthropic: usage do `get_final_message()` (RT-22).
- Ausência de usage vira `None`, nunca `0` (RT-23).

**Tests:** `tests/test_provider_usage.py` — fake client que emite chunk final com `usage` e
`choices` vazio (prova que não é mais descartado); fake que levanta erro de parâmetro
desconhecido (prova o fallback e que o texto gerado sai íntegro); fake sem usage → `None`.

**⚠ Task de maior risco da feature (RK-1). Não paralelizar com T3.**

---

## T3 — Instrumentar o `CrewRunner`

**O quê:** cronometrar fases e as três chamadas de LLM do runner.

**Onde:** `src/engine/runner.py` — `run()` (laço de fases), `_spawn.one()` (linha 449),
`_run_round_robin` (486), `_orch_call` (606).

**Depende de:** T1, T2

**Done when:**
- `run()` aceita `trace: Optional[RunTrace] = None`; sem trace, comportamento idêntico ao
  atual (o caminho dos testes existentes não muda).
- Cada chamada de LLM abre um `trace.call(...)` com `kind` correto, `provider`/`model`
  lidos do provider efetivo da fase (`_provider_for`), e alimenta `prompt_chars`,
  `response_chars` e `on_usage`.
- Fase pulada na retomada registra `skipped` (RT-11).
- **Nada de conteúdo é passado ao trace** — só `len()` (RT-14). Revisar cada call site.

**Tests:** ampliar `tests/test_runner_stub.py` — com trace injetado e `StubProvider`,
o nº de `calls` bate com o esperado da receita e cada registro tem `phase_id` e `kind`
corretos; sem trace, os testes atuais passam sem alteração.

---

## T4 — Instrumentar a cauda (entregável + quality-gate)

**O quê:** as chamadas do provider de síntese, que hoje somam ~6 por sessão e já rodam
4-wide.

**Onde:** `src/engine/deliverable.py:452` (`_structure_fragment`, dentro do
`ThreadPoolExecutor` de `build_deliverable`) e `src/engine/verification.py:148`
(`verify_deliverable`, via `structured()`).

**Depende de:** T1, T2

**Done when:**
- `build_deliverable` e `verify_deliverable` aceitam um `trace` opcional e registram
  `kind="synth-fragment"` / `kind="quality-gate"` (RT-4).
- O fan-out de fragmentos é traçado corretamente **em concorrência** — é o primeiro lugar
  onde N chamadas paralelas escrevem no trace ao mesmo tempo, e o `parallel_ratio` da
  cauda tem de refletir isso.
- `structured()` do quality-gate: registrar duração e ok/erro. Tokens aqui só se saírem do
  caminho já existente — não abrir um segundo mecanismo por causa de `structured()`.

**Tests:** `tests/test_deliverable.py` e `tests/test_verification.py` — trace recebe N
registros para N fragmentos; uma seção que falha aparece com `ok=false` sem derrubar as
outras (o fail-soft atual tem de continuar valendo).

---

## T5 — Wiring em `_run_session`

**O quê:** criar o trace, alimentar o envelope, encerrar em todos os desfechos.

**Onde:** `src/routes/sessions.py:90-170`.

**Depende de:** T1, T3

**Done when:**
- Trace criado no início, com `resume`, `interactive`, `squad_slug` e
  `resumed_from_phases` (tamanho de `done_artifacts`).
- `finish()` no **`finally`** (`sessions.py:168`) — cobre `done`, `error`, o `return` da
  pausa em gate (linha 146) e exceção não tratada (RT-2, RK-2).
- Envelope leva `models_effective` e a config de RT-9 lida de `config` no momento da run.
- `degraded`/`panel_ok`/`panel_total` do resultado entram no envelope quando existirem.

**Tests:** `tests/test_api_flow.py` — sessão completa emite um trace; sessão que falha
emite; sessão que pausa em gate emite com `outcome="paused"`.

---

## T6 — Testes de garantia (segurança e métrica)

**O quê:** os dois testes que dão sentido à feature. Não são cobertura acessória.

**Onde:** `tests/test_trace_no_leak.py`, `tests/test_trace_parallel_ratio.py`

**Depende de:** T1–T5

**Done when:**
- **Não-vazamento (RT-14/RT-16):** roda uma sessão com um `challenge` e uma persona
  contendo sentinelas únicas; o JSON serializado não contém nenhuma delas. Seguir o padrão
  de `tests/test_nao_vaza_llm.py`. Verificar também que nenhuma resposta HTTP expõe o
  trace.
- **Métrica (RT-13, critério de aceite 4):** provider artificial com `sleep`; com
  `max_workers=1` o `parallel_ratio` da fase ≈ 1.0, com `max_workers=N` fica > 1.5.
  Se este teste não distinguir os dois casos, a métrica não serve e a feature falhou.

---

## T7 — Documentar

**O quê:** seção de observabilidade no README do serviço.

**Onde:** `apps/api-ai-squad/README.md`

**Depende de:** T1–T6

**Done when:** descreve o formato do payload, cada campo, e traz uma query de CloudWatch
Insights pronta para (a) tempo médio por fase e (b) `parallel_ratio` por sessão. Registra
RK-3 (uma sessão com gate produz 2+ traces; correlacionar por `session_id`) e RK-4
(`duration_ms` inclui retry de 429 invisível).

---

## Ordem

```
T1 ──┬── T3 ──┬── T5 ── T6 ── T7
T2 ──┘        │
       T4 ────┘
```

T1 e T2 são independentes e podem ir em paralelo. T3 e T4 dependem das duas. T2 é a de
maior risco (RK-1) — se `stream_options` se mostrar inviável em Ollama/Groq, a feature
segue **sem tokens** e as demais tasks não mudam: `prompt_tokens`/`completion_tokens`
ficam `null` e o resto do histórico continua íntegro.
