# Tasks — Coleta de consumo de LLM (`llm_usage`) no motor v2 do AI Squad

> Spec: [`spec.md`](spec.md) · Design: [`design.md`](design.md) · Serviço: `apps/api-ai-squad`
> **22 tasks** em 6 fases · paralelismo máximo de 4 vias na Fase 2
> Fase 5 (T18–T22) é posterior à entrega original: reverte a RN-014 e preenche o `user_id`.

## Convenções desta execução

| Item | Valor |
| --- | --- |
| **Gate padrão** (toda task) | `cd apps/api-ai-squad && .venv/bin/pytest -q` — Windows: `.venv/Scripts/pytest -q` |
| **Lint** (toda task) | `ruff check src tests` |
| **Baseline do gate** | Zero falhas em Linux/CI. ⚠️ Em **Windows**, **3 falhas** ambientais: `test_corpus_load.py` (separador de caminho) + `tests/v2/test_config_ancoras.py` ×2 (colidem com a fixture de telemetria de escopo de sessão). Compare contra essa baseline, não contra zero. <br>⚠️ **Corrigido na execução de T3:** as 14 de `test_config_*.py` que `TESTING.md:244-262` registra como baseline **não existem mais** — eram `SystemRoot` ausente no `env` de `_boot` (`WinError 10106`), consertado em `chore(test): destrava os 14 testes de boot`. Aquele registro do `TESTING.md` está desatualizado; a família de boot agora roda de verdade em Windows. |
| **Commits** | Conventional em PT-BR, um por task: `feat(llm_usage): <resumo>` · `test(llm_usage): …` · `chore(llm_usage): …` |
| **Marcador de desvio** | `SPEC_DEVIATION: <o quê> — <por quê>` no relatório da task, nunca silencioso |
| **`[P]`** | Task paralelizável com as outras `[P]` da mesma fase — arquivos disjuntos, sem dependência cruzada |

**Estado:** ⬜ pendente · 🟡 em andamento · ✅ concluída · 🔴 bloqueada

---

## Fase 0 — Base (sem dependência do motor)

### ✅ T1 — Tipos e taxonomia em `src/llm/usage.py` `[P]`

- **O quê:** Criar o módulo com as 9 constantes `OP_*`, `OPERACOES_CONHECIDAS`, e os dois frozen dataclasses `UsageIdentity` e `UsageEvent` (com `to_payload()`).
- **Onde:** `src/llm/usage.py` (novo)
- **Depende de:** —
- **Reusa:** Formato do payload em `apps/api-app/src/presentation/internal/dto/record-llm-usage.dto.ts`. Padrão de taxonomia em `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/llm_usage_context.py:14-45`.
- **Feito quando:**
  - As 9 `operation` da spec §Taxonomia existem como constantes e estão em `OPERACOES_CONHECIDAS`.
  - `UsageIdentity(tenant_id, correlation_id, operation)` é `frozen=True, slots=True` e tem `com_operacao(op) -> UsageIdentity`.
  - `UsageEvent.to_payload()` calcula `total_tokens = input + output` (**nunca** lê do provedor) e emite `user_id: None`.
  - `occurred_at` serializa em ISO-8601 **com offset** (`datetime.now(timezone.utc).isoformat()`) — o DTO exige.
  - O módulo **não importa** `provider`, `config`, `engine` nem `v2` (dependência de sentido único, design §1).
- **Testes:** `tests/test_llm_usage_payload.py` — `to_payload()` produz exatamente as chaves do DTO; `total_tokens` recalculado mesmo se divergente; `user_id is None`; `occurred_at` com offset.
- **Gate:** padrão
- **Requisitos:** RN-001, RN-014, RN-017, RN-022

---

### ✅ T2 — `UsageSink`: fila, despachante, retry e breaker

- **O quê:** Implementar `UsageSink` com `queue.Queue(maxsize=1000)`, uma thread daemon despachante, `httpx.Client` compartilhado, retry em transitórios, circuit breaker e `close(timeout)`. Mais `init_usage_sink` / `get_usage_sink` / `close_usage_sink`.
- **Onde:** `src/llm/usage.py`
- **Depende de:** T1
- **Reusa:** `apps/api-personas-sinteticas-quali/.../adapters/usage/api_app_usage_client.py` — retry (`:41-42`), breaker (`:45-46`), cliente compartilhado (`:78-83`), singleton (`:243-266`). **Porte síncrono**, não cópia: lá é `httpx.AsyncClient` + `asyncio.sleep`.
- **Feito quando:**
  - `enqueue()` usa `put_nowait`, **nunca** bloqueia e **nunca** levanta.
  - `queue.Full` descarta o evento **novo** (não o antigo — design §4) e loga no máximo 1×/30 s.
  - Retry: máx. 3 tentativas, backoff `(0.25, 0.75)`, timeout 2 s/tentativa. **Só** timeout / erro de conexão / 5xx. `4xx` desiste na 1ª com `logger.error`.
  - Breaker: 5 falhas consecutivas → aberto por 30 s; aberto descarta **sem I/O de rede**; 2xx zera o contador.
  - Evento com `tenant_id` vazio é descartado no despachante com `logger.error`, sem POST (RN-015).
  - `close(timeout=3.0)` drena, encerra a thread e fecha o `httpx.Client` — em `finally`, mesmo com fila cheia.
  - `sleep` e `monotonic` injetáveis no construtor.
- **Testes:** `tests/test_llm_usage_sink.py` — cobrir: 2xx zera falhas · 4xx sem retry · 5xx com 3 tentativas · breaker abre em 5 e fecha em 30 s (relógio injetado) · fila cheia descarta sem bloquear · `close` drena · `close` com fila cheia não pendura · tenant vazio não vira POST.
- **Gate:** padrão
- **Requisitos:** RN-015, RN-023 – RN-029

---

### ✅ T3 — Três envs de configuração `[P]`

- **O quê:** `CREW_LLM_USAGE_ENABLED` (bool, sempre obrigatória), `CREW_API_APP_INTERNAL_URL` (string, obrigatória **só** com `ENABLED=true`), `CREW_LLM_USAGE_STRICT` (bool, sempre obrigatória). Documentar em `.env.example`.
- **Onde:** `src/config.py`, `.env.example`
- **Depende de:** —
- **Reusa:** `_required_bool` / `_raw` (`config.py:120-127`) e o padrão de exigência **condicional** de `_require_provider_block` (`config.py:158-163`) — é ele que permite cobrar uma env só quando o bloco está selecionado.
- **Feito quando:**
  - Com `ENABLED=false`, a ausência de `CREW_API_APP_INTERNAL_URL` **não** impede o boot.
  - Com `ENABLED=true` e URL ausente, o boot falha com a mensagem agregada de `_raise_on_config_errors`.
  - `.env.example` documenta as três, com o motivo de cada uma.
  - Nenhuma das três tem default no código — regra "nada default" (`config.py:165-...`).
- **Testes:** estender `tests/test_config_required.py` — os 4 casos (on/off × URL presente/ausente).
  ⚠️ Esse arquivo é da família que falha em Windows por env raspado. Validar em Linux/CI antes de dar a task por fechada.
- **Gate:** padrão
- **Requisitos:** RN-030, RN-031, RN-032

---

### ✅ T4 — Ciclo de vida no `lifespan` + log de boot

- **O quê:** Inicializar o sink no boot quando ligado, fechá-lo no shutdown, e logar o estado da coleta.
- **Onde:** `src/main.py`
- **Depende de:** T2, T3
- **Reusa:** O `lifespan` (`main.py:31`) e o precedente do `log.info("[Crew] corpus=%s", …)` (`main.py:55`) — a mesma razão vale aqui: o operador precisa ler no boot se a coleta está de pé e para onde aponta.
- **Feito quando:**
  - `ENABLED=true` → `init_usage_sink(config.API_APP_INTERNAL_URL)` antes do `yield`.
  - `close_usage_sink(timeout=3.0)` roda **depois** do `yield`, dentro de `try/finally`.
  - `log.info("[Crew] llm_usage=%s url=%s", …)` no boot; com desligado, informa `off` sem citar URL.
  - Falha ao subir o sink **não** derruba o boot: loga `error` e segue sem coleta.
- **Testes:** `tests/test_boot_llm_usage.py` — boot com ligado/desligado; `close` chamado no shutdown; sink que levanta no init não derruba o app.
- **Gate:** padrão
- **Requisitos:** RN-029, RN-031, RN-032

---

## Fase 1 — Provider (o choke point)

### ✅ T5 — `medindo(usage_id=…)` e a identidade no thread-local

- **O quê:** `medindo()` passa a aceitar `usage_id: UsageIdentity | None = None` (posicional-ou-nomeado, **antes** do `**contexto`) e guarda em `_medicao.identidade`, com save/restore simétrico ao de `alvo`.
- **Onde:** `src/llm/provider.py:343` (`medindo`), `:319` (`_medicao`)
- **Depende de:** T1
- **Reusa:** O próprio `medindo`/`_medicao` — o `threading.local()` já existe e já resolve a propagação entre worker threads (`provider.py:317-321`).
- **Feito quando:**
  - Nenhum call site atual quebra: `usage_id` tem default e não colide com as chaves de `contexto` em uso (`session`, `bloco`, `phase`, `agent`, `role`, `fragmento`, `claims`, `amostra`).
  - `identidade` é restaurada ao valor anterior na saída, inclusive em blocos aninhados e em exceção.
  - `usage_id` **não** vaza para `timing.record` — o evento local mantém as chaves de hoje.
  - O `finally` continua **sem `return`** (a armadilha do `@contextmanager` documentada em `provider.py:355-363` permanece válida).
- **Testes:** `tests/test_llm_usage_scope.py` — identidade visível dentro / ausente fora; restauração em aninhamento e em exceção; `timing.record` recebe as mesmas chaves de antes.
  Regressão obrigatória: `tests/test_medindo.py` verde **sem alteração**.
- **Gate:** padrão
- **Requisitos:** RN-002

---

### ✅ T6 — `_emit_usage` monta, enfileira e cobra o escopo

- **O quê:** Estender a assinatura com `provider`, `model`, `response_id` (keyword-only, com default); montar o `UsageEvent`; enfileirar; implementar o strict mode.
- **Onde:** `src/llm/provider.py:211` (`_emit_usage`)
- **Depende de:** T2, T5
- **Reusa:** A ordem e o blindamento já existentes (`_acumular_usage` → `on_usage`, cada um com `except` amplo e comentário de "telemetria nunca propaga").
- **Feito quando:**
  - Ordem: `_acumular_usage` → **enfileirar** → `on_usage`. Cada etapa com `try/except` próprio; nenhuma propaga.
  - Guardas na ordem do design §6: `usage is None` → retorna · `get_usage_sink() is None` → retorna · `identidade is None` → levanta se `STRICT`, senão `logger.error("usage_scope_missing …")`.
  - `input_tokens`/`output_tokens` ausentes → evento **descartado com log**, nunca enviado com `0` (RN-018).
  - Os 3 novos parâmetros têm default: um 7º call site que nasça sem eles degrada a medição remota, **não** quebra a geração.
- **Testes:** `tests/test_llm_usage_scope.py` — com escopo enfileira 1 evento; sem escopo + strict levanta; sem escopo sem strict só loga; sink desligado nunca levanta; `usage=None` nunca levanta nem enfileira; token ausente descarta; exceção do sink não sobe.
- **Gate:** padrão
- **Requisitos:** RN-003, RN-004, RN-006, RN-018

---

### ✅ T7 — Extração de tokens: helper único + caminhos OpenAI

- **O quê:** Criar `_extrai_tokens(usage) -> dict` que tenta os dois nomes de cada par, e atualizar os call sites OpenAI-compat / Responses API para passar `provider`, `model`, `response_id`.
- **Onde:** `src/llm/provider.py` — call sites `:697`, `:724`, `:779`; Responses API `:855`
  <br>⚠️ **SPEC_DEVIATION na execução:** as duas rotas de `chat.completions` dentro de `_structured_once` também foram instrumentadas. Elas não emitiam **nada** (nem local, nem remoto) e são a via de `provider.structured()` — logo, das rotas de triagem R1/R2 (T13/T14) e de todo provider compat não-gpt-5. Design §5 já as classifica na coluna `chat.completions`; faltava a enumeração aqui. Efeito colateral desejado: `structured()` passa a contar no `medindo()` local.
- **Depende de:** T6
- **Reusa:** `provider.provider_name` (`:381`) e a extração tolerante do quali (`openai_client.py:201-220`).
- **Feito quando:**
  - `_extrai_tokens` cobre a tabela normativa do design §5: `prompt_tokens`→`input_tokens`, `completion_tokens`→`output_tokens`, `prompt_tokens_details`→`input_tokens_details`, `completion_tokens_details`→`output_tokens_details`.
  - `cached_tokens` e `reasoning_tokens` extraídos quando presentes; ausentes viram `None`, **nunca** `0`.
  - `model` = `getattr(resp, "model", None) or self.model`; `response_id` = `resp.id`.
  - O caminho de **streaming** (`:724`) passa os mesmos três — o `usage` vem de `stream_options` e o id do chunk final.
  - `StubProvider` (`:966`) segue chamando `_emit_usage(on_usage, None)` e **não** publica (RN-021).
- **Testes:** estender `tests/test_openai_compat_provider.py` — usage fake de cada forma (chat.completions, Responses API, streaming) → evento esperado. Um caso com `usage` sem `details` (provider que não reporta) → `None` nos opcionais.
- **Gate:** padrão
- **Requisitos:** RN-016, RN-018, RN-020, RN-021

---

### ✅ T8 — Anthropic: tokens de cache no `_Usage`

- **O quê:** Estender `_Usage` e `_anthropic_usage` para carregar `cache_read_input_tokens` → `cached_tokens` e `cache_creation_input_tokens` → `cache_write_tokens`; atualizar os dois call sites.
- **Onde:** `src/llm/provider.py:868` (`_Usage`), `:877` (`_anthropic_usage`), call sites `:925` e `:934`
- **Depende de:** T6
- **Reusa:** `_Usage` existente — é a **única** classe existente que esta feature altera em vez de estender (design §5).
- **Feito quando:**
  - `_Usage` ganha os dois campos, com default `None`.
  - `_anthropic_usage` lê os dois campos do `msg.usage` quando presentes; ausentes viram `None`.
  - `_acumular_usage` continua somando **só** `prompt_tokens`/`completion_tokens` — não pode passar a somar cache no timing local (mudaria o significado do evento `kind="usage"`).
  - Os dois call sites (não-stream `:925` e stream `:934`) passam `provider`, `model`, `response_id`.
- **Testes:** estender `tests/test_anthropic_provider.py` — `msg.usage` com e sem campos de cache; verificar que o `medindo()` local não mudou de valor.
- **Gate:** padrão
- **Requisitos:** RN-019

---

## Fase 2 — Motor v2 (4 vias em paralelo)

> ⚠️ **A armadilha desta fase** (design §3.1): o bloco `medindo()` tem de ser aberto **dentro**
> do callable submetido ao pool, nunca em volta do `ex.map`/`submit`. `threading.local()` não
> atravessa `ThreadPoolExecutor`. Um escopo aberto no lugar errado compila, roda, não emite
> erro e **mede zero**.

### ✅ T9 — Runner v2: tenant, identidade e os dois pontos cegos `[P]`

- **O quê:** `CrewRunner.__init__` aceita `tenant_id`; os 3 blocos `medindo()` existentes passam `usage_id`; abrir 2 blocos **novos** em `_uma_fala` e `answer`.
- **Onde:** `src/v2/engine/runner.py` — `:826` (`__init__`), `:2380` (`_spawn`), `:2392` (`_uma_fala`), `:2938` (`_orch_call`), `:2964` (`answer`)
- **Depende de:** T5
- **Reusa:** `self._session_id` (`:863`, `:1169`) já é o `correlation_id`; `one_medido` (`:2367-2386`) já é o exemplo canônico de escopo aberto dentro da worker thread.
- **Feito quando:**
  - `__init__` aceita `tenant_id: str = ""` → `self._tenant_id`.
  - `_spawn` → `OP_SPAWN`; `_orch_call` → `OP_ORCHESTRATION`; todos com `tenant_id=self._tenant_id, correlation_id=self._session_id`.
  - **`_uma_fala` ganha `medindo(usage_id=…, bloco="round_robin", …)`** em volta de `:2411` — hoje não é medido nem localmente.
  - **`answer` ganha bloco com `OP_CHAT`** e `correlation_id = uuid4().hex` (roda fora de sessão).
  - `_spawn` continua abrindo o bloco dentro de `one_medido`, **não** em volta do `ex.map` (`:2389`).
  - `_provider_for`/`_with_phase_effort` **não** mudam: override de modelo por fase é ortogonal à medição.
- **Testes:** `tests/v2/test_llm_usage_runner.py` — provider dublê + `ThreadPoolExecutor` **real**; `_spawn` com N membros gera N eventos `squad_spawn`; round-robin gera `squad_round_robin`; `answer` gera `squad_chat` com correlation próprio.
- **Gate:** padrão
- **Requisitos:** RN-007, RN-008, RN-010

---

### ✅ T10 — Deliverable v2: identidade até o fragmento `[P]`

- **O quê:** `build_deliverable` e `_Montagem` recebem `usage_id`; o `medindo()` de `_structure_fragment` passa a carregá-lo.
- **Onde:** `src/v2/engine/deliverable.py` — `:3697` (`build_deliverable`), `:2827` (`_Montagem`), `:2594` (`medindo` de `_structure_fragment`)
  <br>⚠️ **SPEC_DEVIATION na execução:** `runner.py:1012` (a chamada de `build_deliverable`) também mudou. Sem ela o parâmetro existiria e ninguém o passaria — T10 seria letra morta. A omissão é do `Onde` **e** da tabela do design §2.3.
  <br>⚠️ **Desvio do design §2.3:** `_Montagem.usage_id` ficou **sem default** — num `@dataclass` sem `kw_only`, um default obriga todos os campos seguintes a terem um, e `synth_provider`/`cluster_legend` não têm. Dar-lhe default exigiria movê-lo para depois do estado mutável.
- **Depende de:** T5
- **Reusa:** `_Montagem.session_id` (`:2846`) já viaja por todo o caminho — `usage_id` acompanha o mesmo trajeto, como campo só-leitura ao lado dele.
- **Feito quando:**
  - `build_deliverable(..., usage_id: UsageIdentity | None = None)`; `_Montagem` ganha o campo na seção só-leitura (antes dos mutáveis).
  - `_structure_fragment` abre `medindo(usage_id=m.usage_id.com_operacao(OP_SYNTHESIS), …)`.
  - Os **dois** pools (`:2794` e `:3312`) continuam recebendo o escopo **dentro** do callable — em `_run_wave`, dentro de `_timed_fragment` (`:3282`).
  - `usage_id=None` (default) mantém o comportamento atual: nenhum evento, nenhum erro.
- **Testes:** `tests/v2/test_llm_usage_deliverable.py` — `_run_wave` com pool real e N fragmentos gera N eventos `squad_synthesis`; com `usage_id=None`, zero eventos e zero exceções.
- **Gate:** padrão
- **Requisitos:** RN-011

---

### ✅ T11 — Verification v2: juiz e grounding `[P]`

- **O quê:** Propagar `usage_id` por `verify_deliverable` → `_colhe_amostras` → `_le_uma_amostra`, e por `_aplica_grounding` → `ground_claims`.
- **Onde:** `src/v2/engine/verification.py` — `:947`, `:743`, `:711`, `:728` (medindo), `:928`, `:444`, `:491` (medindo)
  <br>⚠️ **SPEC_DEVIATION na execução:** `runner.py:_build_verify_fn` (a chamada de `verify_deliverable`) também mudou, pela mesma razão de T10 — sem ela o parâmetro seria letra morta.
- **Depende de:** T5
- **Reusa:** O parâmetro `sessao: str` já percorre exatamente essas cinco assinaturas — `usage_id` viaja junto.
- **Feito quando:**
  - `verify_deliverable(..., usage_id=None)` repassa a `_colhe_amostras` e a `_aplica_grounding`.
  - `_le_uma_amostra` → `medindo(usage_id=usage_id.com_operacao(OP_QUALITY_GATE), …)`.
  - `ground_claims` → `medindo(usage_id=usage_id.com_operacao(OP_GROUNDING), …)`.
  - **A releitura de amostra** (`:711-742`, orçamento de 1 por verificação) gera **evento próprio** — é chamada de provider de verdade e custa token.
  - Com `samples=N`, saem N eventos `squad_quality_gate` (+1 se houve releitura).
  - Fail-soft preservado: `verify_deliverable` continua **nunca** levantando.
- **Testes:** `tests/v2/test_llm_usage_verification.py` — `samples=3` → 3 eventos; releitura → +1; grounding → 1 evento `squad_grounding`; amostra perdida (provider levanta) **não** gera evento; contrato "nunca levanta" intacto.
- **Gate:** padrão
- **Requisitos:** RN-011

---

### ✅ T12 — Rota de sessão v2: o tenant chega no worker

- **O quê:** `_run_session_v2` recebe `tenant_id` e o repassa ao `CrewRunner`; as duas construções de `Thread` passam o valor.
- **Onde:** `src/v2/routes/sessions.py` — `:244` (assinatura), `:263` (`CrewRunner()`), `:418` (create), `:491` (rerun)
- **Depende de:** T9
- **Reusa:** `Depends(get_resolved_tenant_id)` já injetado em `create_session_v2` (`:366`) e em `rerun_session_v2` (`:432`) — o valor existe, só é descartado hoje.
- **Feito quando:**
  - `_run_session_v2(sid, squad_slug, challenge, tenant_id, *, done_artifacts=None)`.
  - `CrewRunner(tenant_id=tenant_id)` em `:263`.
  - `:418` e `:491` passam o tenant no `args`/`kwargs` da `Thread`.
  - **No rerun, o tenant vem do `Depends` da rota**, não da sessão persistida — a rota já barra sessão de outro tenant com 404 (`:452`), então o `Depends` é a fonte correta e evita confiar em dado gravado.
  - A ordem do `finally` (vaga de concorrência → registro vivo) **não** muda.
- **Testes:** `tests/v2/test_llm_usage_sessions.py` — create e rerun propagam o tenant até o runner (spy no construtor); sessão de outro tenant segue 404.
- **Gate:** padrão
- **Requisitos:** RN-009, RN-013

---

## Fase 3 — Rotas de triagem

### ✅ T13 — Triagem v2: tenant + escopo dentro do threadpool `[P]`

- **O quê:** Injetar `tenant_id` e abrir a identidade **dentro** da função enviada ao `run_in_threadpool`.
- **Onde:** `src/routes/triage_v2.py:55` (assinatura), `:72-82` (chamada)
- **Depende de:** T5, T6
- **Reusa:** `from tenant import get_resolved_tenant_id` — mesmo `Depends` das rotas de sessão.
- **Feito quando:**
  - `suggest_squads_v2(req, tenant_id: str = Depends(get_resolved_tenant_id))`.
  - O `medindo(usage_id=…, OP_TRIAGE_V2)` é aberto **dentro** do callable passado a `run_in_threadpool`, não em volta do `await`. Abrir fora mede zero (design §3.1).
  - `correlation_id = uuid.uuid4().hex`.
  - Chamador sem `x-user-sub` → **401 antes de qualquer chamada LLM** (mudança de comportamento: a rota passa a exigir identidade).
  - Os 502 existentes (catálogo vazio, provider fora) seguem idênticos, com a mesma mensagem opaca.
- **Testes:** `tests/test_llm_usage_triagem.py::test_v2` — 1 evento `squad_triage_v2` com o tenant do chamador; sem `x-user-sub` → 401 e **zero** eventos; provider fora → 502 e zero eventos.
- **Gate:** padrão
- **Requisitos:** RN-012, RN-013

---

### ✅ T14 — Triagem v1: mesmo tratamento `[P]`

- **O quê:** Idem T13, na rota v1.
- **Onde:** `src/routes/triage.py:135` (assinatura), `:152-165` (chamada)
- **Depende de:** T5, T6
- **Reusa:** O que T13 fizer — mesmo padrão, `operation` diferente.
- **Feito quando:** Mesmas condições de T13, com `OP_TRIAGE`.
  ⚠️ Esta rota vive na árvore `src/routes/` da v1, mas é **rota**, não motor — o motor v1 é que está fora de escopo. Confirmado com o solicitante.
- **Testes:** `tests/test_llm_usage_triagem.py` — a v1 entra como linha nova em `ROTAS`, na bateria parametrizada de T13 (um arquivo por rota deixaria as listas divergirem).
  <br>⚠️ **Achado na execução:** `tests/test_triage_v2_regressao.py` também exercita `POST /squad/triage/suggest` e passou a receber 401. O nome não menciona triagem v1, e ele **não apareceu nas rodadas dirigidas** — foi o gate completo que o pegou. Evidência concreta de que, para mudança de contrato de rota, rodar só os arquivos obviamente relacionados não substitui a suíte inteira.
- **Gate:** padrão
- **Requisitos:** RN-012, RN-013

---

## Fase 4 — Blindagem e cobertura

### ✅ T15 — Fixture: a suíte não publica em lugar nenhum

- **O quê:** Fixture autouse de sessão garantindo que nenhum teste faça POST real de usage.
- **Onde:** `conftest.py`
- **Depende de:** T2
- **Reusa:** `_telemetria_nao_vaza_para_producao` (`conftest.py:118`) — **precedente direto e caro**: sem ela, `data/timing.jsonl` chegou a 472.177 linhas com ~1% de conteúdo real. Um sink que faz rede é a mesma classe de vazamento, com destino pior.
- **Feito quando:**
  - Por padrão, `get_usage_sink()` devolve `None` ou um dublê em memória em **todo** teste — nunca um sink com `httpx.Client` real.
  - Quem quer medir opta explicitamente por uma fixture nomeada (ex.: `usage_sink_fake`) que coleta eventos numa lista.
  - Um teste que tentar POST real falha de forma óbvia (transporte dublê que levanta), não silenciosamente.
  - A fixture é documentada com o **porquê**, no mesmo tom da `:118`.
- **Testes:** o próprio conftest é exercitado pela suíte inteira. Um teste-canário afirma que `get_usage_sink()` não é um sink real sob a fixture.

> **Como ficou:** a guarda troca a **classe** `UsageSink` no módulo `llm.usage` (fixture de
> sessão) e desvia só o `transport=None` — quem passa transporte próprio, como o `faz_sink`,
> segue com o dele. Não dá para trocar o `httpx.Client`: alcançaria o cliente HTTP do
> processo inteiro, que é o erro que `_sem_espera_entre_tentativas` já documenta ter custado
> 6 testes vermelhos.
>
> ⚠️ **Achado na execução:** levantar no transporte **não bastava**. O sink é fail-open por
> contrato (`_post_com_retry` engole qualquer exceção e loga), então o `AssertionError` morria
> dentro do produto e o teste que publicasse de verdade seguiria VERDE. A tentativa também
> fica **registrada**, e `acusar_publicacao_real()` a converte em falha no teardown —
> limpando o registro, para um teste que publique não derrubar os 300 seguintes em cascata.
>
> A `_singleton_limpo` de `test_llm_usage_sink.py` saiu: o fechamento do singleton em volta de
> cada teste passou para o conftest, onde vale para a suíte inteira e não só para quatro casos.
>
> Canário em `tests/test_llm_usage_sem_rede.py` (10 testes). Mutação: 4 mutantes, 4 mortos.
- **Gate:** padrão — **a suíte inteira precisa seguir verde** contra a baseline
- **Requisitos:** RN-031 (aplicado ao ambiente de teste)

---

### ✅ T16 — Unidades restantes do sink e do payload `[P]`

- **O quê:** Fechar as lacunas unitárias que T1–T8 não cobriram, com a fixture de T15 disponível.
- **Onde:** `tests/test_llm_usage_payload.py`, `tests/test_llm_usage_sink.py`, `tests/test_llm_usage_scope.py`
- **Depende de:** T15
- **Reusa:** Padrão de injeção de relógio do `test_medindo.py` e das fixtures de dublê de provider já existentes em `conftest.py`.
- **Feito quando:**
  - Todo requisito RN-016 – RN-029 tem pelo menos um teste que o exercita diretamente.
  - Nenhum teste dorme em relógio real (`sleep`/`monotonic` injetados) — a suíte não pode crescer em tempo de parede. Precedente: `_sem_espera_entre_tentativas` (`conftest.py:161`) existe porque a suíte já pulou de 26 s para 133 s por isso.
  - Regressão: `test_medindo.py`, `test_run_trace*.py`, `test_openai_compat_provider.py`, `test_anthropic_provider.py` verdes.
- **Gate:** padrão
- **Requisitos:** RN-016 – RN-029

> **Como ficou:** auditoria RN por RN contra o que T1–T8 já cobriam. Quatro afirmações
> normativas não tinham teste que as exercitasse: cliente HTTP compartilhado, timeout de 2 s,
> uma única thread despachante e o `finally` do `close` com dreno incompleto — este último era
> o caminho de shutdown **mais provável em produção** (api-app lento = fila cheia) e o único
> sem teste. Mais três no payload (`provider_response_id`, ausência de default nas contagens
> obrigatórias, zero legítimo em ambas).
>
> **RN-021 não precisou de teste novo:** `test_openai_compat_provider.py::test_stub_provider_nao_publica`
> já exercita o `StubProvider` real dentro de escopo.
>
> ⚠️ **Achado na execução (teste fraco, corrigido):** a primeira versão do teste de "uma
> thread" contava `threading.enumerate()` num instante. Uma thread por evento **morre logo
> depois de publicar**, então o mutante passou. Passou a medir a IDENTIDADE da thread que
> executa o POST — e aí o mutante realista (despachar cada evento numa thread nova) morre.
>
> ⚠️ Dois mutantes descartados por serem inócuos: uma thread no-op por enqueue (não muda
> comportamento) e um `return` dentro do `try` (o `finally` roda de todo jeito — para mutar o
> `finally` é preciso tirar a estrutura).
>
> Mutação: 6 mutantes, 6 mortos.

---

### ✅ T17 — Cobertura de fluxo e strict ligado na suíte

- **O quê:** O teste que barra a regressão: sessão v2 completa com provider dublê e pools reais, contagem **exata** por `operation`. Ligar `CREW_LLM_USAGE_STRICT=true` na suíte.
- **Onde:** `tests/v2/test_llm_usage_cobertura_v2.py` (novo), `conftest.py`
- **Depende de:** T9, T10, T11, T12, T13, T14, T15
- **Reusa:** As receitas de `crew_data/` já usadas por `tests/v2/test_contrato.py` e `test_isolamento_e_reuso.py`.
- **Feito quando:**
  - Uma sessão v2 completa roda com provider dublê e **`ThreadPoolExecutor` real** — mockar o executor deixaria a armadilha de §3.1 passar batido, que é justamente o que este teste existe para pegar.
  - A contagem de eventos **por `operation`** é comparada com um dicionário esperado exato. Falha se um ponto novo aparecer sem escopo **e** se aparecer com `operation` fora de `OPERACOES_CONHECIDAS`.
  - As 9 `operation` alcançáveis pela receita de teste aparecem; `squad_chat` é exercitado à parte (não tem rota v2).
  - `STRICT=true` está ativo para os testes de fluxo. Testes de provider isolado seguem com `ENABLED=false` (guarda 2 do design §6) — nenhum deles precisa mudar.
  - Todos os eventos da sessão têm `correlation_id == sid` e o `tenant_id` da rota.
- **Testes:** é o teste.
- **Gate:** padrão + `ruff check src tests`. **Última task: comparar o gate completo contra a baseline** (Linux: zero; Windows: as 15 conhecidas).
- **Requisitos:** RN-005, RN-006 · valida G-A, G-B, G-C, G-E

> **SPEC_DEVIATION: a receita alcança 4 das 9 `operation`, não as 9** — a task dizia "as 9
> `operation` alcançáveis pela receita de teste aparecem". Medido: `opportunity-committee`
> publica 16 `spawn`, 6 `orchestration`, 28 `synthesis` e 4 `quality_gate`. As outras cinco
> **não são alcançáveis por ela**: não há squad em `crew_data/squads` com fase `round-robin`
> (só as receitas `structured-debate` e `synthetic-focus-group` a usam, e nenhum squad as
> aponta), o grounding exige amostras que parseiam (o texto do stub não parseia, então o
> veredito sai "não disponível" antes dele), `squad_chat` não tem rota v2 e as duas triagens
> são rotas HTTP. Em vez de inventar um squad de teste só para o número fechar, o arquivo
> carrega a tabela `_ONDE_CADA_OPERACAO_E_COBERTA` e um teste a compara com
> `OPERACOES_CONHECIDAS` **nos dois sentidos**: operação nova sem lugar que a exercite falha,
> e nome fora da taxonomia deixa a tabela mentindo.
>
> ⚠️ **Achado na execução:** o `StubProvider` puro não serve de dublê. Ele chama
> `_emit_usage(on_usage, None)`, e `usage=None` é o predicado de "não gastou token" (RN-021) —
> uma sessão inteira de stub publica **zero** eventos, e esse é o resultado CERTO. O dublê
> herda o stub real (o motor pergunta ao provider se ele fala ferramenta e `json_schema` antes
> de escolher o caminho do spawn) e passa a reportar contagem.
>
> **`STRICT` é opt-in por fixture (`usage_strict`), não env global** — é o que os critérios de
> aceite pedem ("testes de provider isolado seguem com `ENABLED=false`"). Um teste do arquivo
> afirma que o default da suíte segue desligado, para o dia em que alguém mudar o `_TEST_ENV`.
>
> ⚠️ **Observação sobre T10/T11:** a `operation` que o runner passa em
> `build_deliverable`/`verify_deliverable` é **decorativa** — `deliverable.py` e
> `verification.py` a reescrevem com `com_operacao(...)`. O que importa naquele call site é
> tenant + correlation. Um mutante que troque `OP_QUALITY_GATE` lá **não muda nada**; feito
> onde a operação é de fato decidida, morre em dois testes.
>
> Mutação: 4 mutantes, 4 mortos — inclusive a armadilha do design §3.1 (escopo em volta do
> `ex.map` em vez de dentro do callable).

---

## Fase 5 — `user_id`: a RN-014 revista (2026-09-02)

Motivação medida em produção-local: 46 de 46 eventos do squad com `user_id` nulo, contra
247 de 247 preenchidos no quali. A RN-014 original fixava `null` porque "o worker não
recebe o `x-user-sub`" — a rota recebe, e o `sub` já É o `users.id`, então o trabalho é
propagação, não resolução. Ver RN-034 – RN-037.

### ✅ T18 — `usage.py`: o campo, o payload e a guarda de forma

- **O quê:** `UsageIdentity.user_id`, `com_operacao` propagando, `UsageEvent.user_id`, `to_payload` emitindo, e o helper `user_id_do_sub` que só deixa passar UUID.
- **Onde:** `src/llm/usage.py`
- **Depende de:** —
- **Reusa:** O padrão de campo derivado no `to_payload` (`total_tokens`) e a disciplina de descarte antes do POST (RN-015).
- **Feito quando:** o payload carrega o `user_id` recebido; `sub` não-UUID vira `None` com log; `com_operacao` não perde o campo; o dataclass segue `frozen`.
- **Testes:** `tests/test_llm_usage_payload.py` — inverter `test_user_id_e_sempre_nulo`.
- **Requisitos:** RN-014, RN-034, RN-035, RN-036

### ✅ T19 — `_monta_evento` repassa a identidade completa `[P]`

- **O quê:** O choke point do provider passa `user_id=identidade.user_id` ao montar o evento.
- **Onde:** `src/llm/provider.py`
- **Depende de:** T18
- **Feito quando:** nenhuma guarda nova — o campo viaja como o `tenant_id` já viaja.
- **Requisitos:** RN-036

### ✅ T20 — As duas rotas de triagem `[P]`

- **O quê:** `get_current_user_id` em `tenant.py` (o port que a C-1 dispensou por falta de consumidor — agora há um) e as duas rotas montando a identidade com ele.
- **Onde:** `src/tenant.py`, `src/routes/triage.py`, `src/routes/triage_v2.py`
- **Depende de:** T18
- **Reusa:** O 401 já existente por `x-user-sub` ausente — a dependency nova não acrescenta modo de falha.
- **Feito quando:** o evento das duas rotas sai com o `sub` do chamador.
- **Testes:** `tests/test_llm_usage_triagem.py` — bateria parametrizada já cobre as duas.
- **Requisitos:** RN-034, RN-037

### ✅ T21 — Sessão v2: rota → worker → runner

- **O quê:** As duas construções de thread passam o `user_id`; `_run_session_v2` e `CrewRunner.__init__` o aceitam; `_usage_id` o inclui em toda operação.
- **Onde:** `src/v2/routes/sessions.py`, `src/v2/engine/runner.py`
- **Depende de:** T18
- **Reusa:** Exatamente o caminho do `tenant_id` (RN-009/RN-010) — mesma assinatura, mesmo keyword-only.
- **Feito quando:** todos os eventos de uma sessão v2 (spawn, orquestração, síntese, gate, grounding) saem com o `user_id` de quem disparou; `deliverable.py`/`verification.py` não mudam, porque recebem a identidade e usam `com_operacao`.
- **Requisitos:** RN-036, RN-037

### ✅ T22 — Cobertura da propagação

- **O quê:** Os testes que fazem a regressão aparecer em vermelho: propagação ponta a ponta na sessão v2, guarda de UUID, e o nulo legítimo de execução sem chamador.
- **Onde:** `tests/test_llm_usage_payload.py`, `tests/test_llm_usage_triagem.py`, `tests/v2/test_llm_usage_runner.py`, `tests/test_llm_usage_sink.py`
- **Depende de:** T18, T19, T20, T21
- **Feito quando:** um `user_id` que pare de ser propagado em qualquer das 4 bordas falha; um `sub` não-UUID chegando ao payload falha.
- **Gate:** padrão + `ruff check src tests`.
- **Requisitos:** RN-014, RN-034 – RN-037

> **Execução da Fase 5 (2026-09-02) — o que a implementação ensinou**
>
> ⚠️ **A dependency nova custou 6 arquivos de teste, e o motivo é dívida anterior.** A
> fixture `identidade_de_teste` do `conftest.py` existe para injetar chamador nas rotas,
> mas SEIS arquivos de `tests/v2/` a reimplementam localmente
> (`dependency_overrides[get_resolved_tenant_id] = …`). Com `get_current_user_id` no
> caminho, os seis passaram a responder **401** — e o sintoma aponta para a rota, não
> para a montagem do teste. A correção foi a segunda linha de override em cada um, mais
> o `SUB_DE_TESTE` no `conftest.py`. A alternativa considerada e recusada: ler o header
> direto do `Request` nas 4 rotas, que não custaria teste nenhum — recusada porque
> identidade por `Depends` é o seam declarado do serviço e é o do personas, que este
> módulo porta.
>
> **`user_id` é keyword-only COM default, ao contrário do `tenant_id`** (posicional
> obrigatório). A assimetria está justificada no docstring de `_run_session_v2` e o
> critério é o que cada ausência custa: sem tenant o evento é DESCARTADO antes do POST
> (RN-015) e o custo desaparece; sem autor ele é publicado e atribuído ao cliente, só
> não diz quem disparou. Degradar não é perder. Dois testes fixam os dois lados
> (`test_o_worker_constroi_o_runner_com_o_tenant` e
> `test_o_worker_sem_user_id_ainda_constroi_o_runner`).
>
> **O teste que de fato barra a regressão é o de fluxo, não os de borda.** Síntese,
> quality-gate e grounding não recebem a identidade do runner: recebem a que
> `deliverable.py`/`verification.py` derivam com `com_operacao`. Um campo esquecido lá
> renderia eventos de FASE com autor e eventos de ENTREGÁVEL sem — meio ledger
> atribuído, que mente para baixo sem nada indicar. `test_todo_evento_da_sessao_carrega_
> o_autor` compara o conjunto inteiro contra `{_USER}`.
>
> **`deliverable.py` e `verification.py` não foram tocados** — recebem `UsageIdentity` e
> usam `com_operacao`, então propagar o campo no dataclass bastou. É o retorno do desenho
> do T11.
>
> **Gate medido, tronco vs. agora:** `pytest` 1606 → **1610** passando, com as MESMAS 3
> falhas de baseline (`test_config_ancoras` ×2 e `test_corpus_load`, todas de âncora de
> diretório em tmpdir do Windows — verificadas em árvore limpa via `git stash`).
> `ruff check src` limpo antes e depois; `ruff check tests` 308 antes e **308** depois
> (todas `ARG001` de fixture do pytest usada por efeito, dívida pré-existente).

---

## Grafo de dependências

```mermaid
graph LR
    T1["T1 tipos"] --> T2["T2 sink"]
    T1 --> T5["T5 medindo"]
    T3["T3 config"] --> T4["T4 lifespan"]
    T2 --> T4
    T2 --> T6["T6 _emit_usage"]
    T5 --> T6
    T6 --> T7["T7 OpenAI"]
    T6 --> T8["T8 Anthropic"]
    T5 --> T9["T9 runner"]
    T5 --> T10["T10 deliverable"]
    T5 --> T11["T11 verification"]
    T9 --> T12["T12 sessions"]
    T6 --> T13["T13 triage v2"]
    T6 --> T14["T14 triage v1"]
    T2 --> T15["T15 fixture"]
    T15 --> T16["T16 unidades"]
    T9 & T10 & T11 & T12 & T13 & T14 & T15 --> T17["T17 cobertura"]

    style T1 fill:#1f6feb,color:#fff
    style T5 fill:#1f6feb,color:#fff
    style T6 fill:#1f6feb,color:#fff
    style T15 fill:#bf8700,color:#fff
    style T17 fill:#8957e5,color:#fff
```

**Gargalos:** T1 → T5 → T6. Nada da Fase 2 em diante começa antes de T6 fechar.
**Paralelismo real:** T9 ‖ T10 ‖ T11 (4ª via: T13 ‖ T14, que só dependem de T6).
**T15 é pré-requisito de T17** e deveria vir cedo — a fixture protege toda a suíte a partir do momento em que o sink existe.

---

## Rastreabilidade

| Requisito | Task(s) | Tipo de verificação |
| --- | --- | --- |
| RN-001, RN-014, RN-017, RN-022 | T1 | Unit — payload |
| RN-015, RN-023 – RN-029 | T2, T16 | Unit — sink (relógio injetado) |
| RN-030 – RN-032 | T3, T4 | Unit — config + boot |
| RN-002 | T5 | Unit — escopo + regressão do `medindo` |
| RN-003, RN-004, RN-006, RN-018 | T6 | Unit — escopo + strict |
| RN-016, RN-020, RN-021 | T7 | Unit — provider OpenAI/Responses/stream |
| RN-019 | T8 | Unit — provider Anthropic |
| RN-007, RN-008, RN-010 | T9 | Unit v2 — pool real |
| RN-011 | T10, T11 | Unit v2 — pool real |
| RN-009, RN-013 | T12, T13, T14 | Unit de rota |
| RN-012 | T13, T14 | Unit de rota |
| RN-005 | T17 | Cobertura de fluxo (strict) |

**Cobertura:** 32 requisitos → 17 tasks, sem órfãos nos dois sentidos.

---

## Verificação manual (após T17)

Fora do gate automatizado, com `api-app` local:

```sql
SELECT operation, count(*), sum(total_tokens)
FROM llm_usage_events
WHERE correlation_id = '<sid>'
GROUP BY 1 ORDER BY 3 DESC;
```

Conferir: (a) as `operation` batem com as fases que a receita exercitou; (b) o total supera a
soma dos eventos `kind="usage"` do `data/timing.jsonl` da mesma sessão — a diferença é
exatamente E5 (round-robin) e as rodadas extras de `complete_tools`, que o timing agrega e o
ledger não.
