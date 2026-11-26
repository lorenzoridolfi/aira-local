# Onda 2 — os 13 HIGH do `api-ai-squad` — Tarefas

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md) (D1–D4 fechadas)
**Status:** aprovado em 2026-08-03 — **Fases 0, A, B e C ✅** (13 HIGH → 0 no Sonar local).
Falta a T4.1: MR e medição no `sonarlab`.
**Base:** `develop` (`218daeec`), onde a onda 1 já está mergeada · **branch:**
`fix/sonar-api-squad-onda-2`
**Sem `design.md`:** nenhuma decisão arquitetural aberta. A única proposta de desenho (o template
method da Fase A) está marcada como *a validar na execução*, com plano B declarado.

---

## Alvo desta onda

| Condição | Hoje | Ao fim | Fase |
| --- | ---: | ---: | :-: |
| `new_software_quality_high_issues` | 1 | **0** | A |
| `software_quality_high_issues` | 13 | **0** | A + B + C |
| `security_hotspots_reviewed` | 0,0% | **0,0%** ❌ segue em ERROR | — (D1) |

⚠️ **O gate NÃO fica verde ao fim desta onda.** O hotspot está fora por decisão (D1) e a conta não
pode ser marcada como *reviewed* (`canChangeStatus: false`, medido). Quem executar não deve tratar
`alert_status = ERROR` como falha.

---

## Execution Plan

```
Fase 0 (sequencial, bloqueia tudo)
  T0.1 linha de base: suíte + cobertura + confirmar os 13 no código de hoje

Fase A — provider.py (2 achados, MESMO arquivo)     Fase B — o SSE
  T1.1 laço de retry na base (S2638)                  T2.1 teste de caracterização do stream
        ↓ (mesmo arquivo — sem [P])                          ↓ (obrigatório antes de T2.2)
  T1.2 complexidade do override (S3776 30)            T2.2 extrair o gen() (S3776 44)

Fase C — os 9 S3776 restantes (todos [P] entre si)
  T3.1 [P] engine/runner.py       (27, 19, 16 — 3 achados)
  T3.2 [P] engine/deliverable.py  (21, 16 — 2 achados)
  T3.3 [P] engine/loader.py       (27)
  T3.4 [P] corpus/graph.py        (27)
  T3.5 [P] config.py              (19)  ← teste dos 3 ramos ANTES (T0.1)
  T3.6 [P] corpus_files.py        (16)
  T3.7 [P] store.py               (16)

Fase D (sequencial, depois de tudo)
  T4.1 MR + medição no sonarlab
```

As fases A, B e C são **independentes entre si**. Dentro de cada uma, `[P]` marca o que não
compartilha arquivo.

⚠️ **Regra da working tree:** um commit por tarefa, e revisar `git diff` de **todos** os arquivos
antes de cada commit — este repositório já teve sessão concorrente capturando trabalho alheio.
Nenhuma tarefa aqui usa `git stash`.

**Gate de toda tarefa:** `cd apps/api-ai-squad && .venv/bin/pytest -q` (o gate default, **sem**
`-m pg`). `pnpm --filter api-ai-squad test` faz o mesmo passando pelo `scripts/test.mjs`.

---

## Fase 0 — Linha de base

### T0.1 — Medir antes de tocar em qualquer coisa

- **What:** registrar o estado real do repositório **antes** do primeiro diff.
- **Where:** nenhuma alteração de código; o resultado vira uma seção `✅ T0.1` neste arquivo.
- **Depends on:** —
- **Done when:**
  1. `.venv/bin/pytest -q` roda e o número de passes/falhas fica **escrito aqui** — não citado de
     doc. ⚠️ **`TESTING.md:16` diz "22 falhas ambientais pré-existentes" e isso está DESATUALIZADO**
     desde 31/07: elas foram removidas e o gate default fecha em zero. Medir, não citar.
  2. `pnpm --filter api-ai-squad test:coverage` roda e a cobertura local fica registrada, para
     comparar com os 86,2% do remoto
  3. **As 13 funções são localizadas no código de hoje** e as linhas conferidas contra o retrato
     da spec (a onda 1 deslocou linhas: `provider.py` 391→398, `runner.py` 468→473, `graph.py`
     91→98, `store.py` 285→292, `sessions.py` 451→456)
  4. **Confirmado se `fetch_session` é coberto pelo gate default** — `tests/test_store_fetchers.py`
     usa sessão falsa, sem banco, mas o arquivo `store.py` marca 39,2% no painel. Se `fetch_session`
     estiver de fato coberto, a T3.7 é de baixo risco; se não, sobe para o desenho da T2.1
     (teste antes)
- **Tests:** —
- **Gate:** a própria execução da suíte

#### ✅ T0.1 concluída — 2026-08-03

Tudo abaixo foi **executado**, não citado. Branch `fix/sonar-api-squad-onda-2`, base `develop`
`218daeec`. Venv Python **3.13.12** (a mesma do `Dockerfile:1`), Node v24.15.0.

**1. Suíte (gate default, `AWS_SECRET_ARN=` vazio):**

```
748 passed, 190 skipped, 13 warnings in 26,38s     → ZERO falhas
```

⚠️ **`TESTING.md:16` está desatualizado e foi confirmado como tal:** ele fala em "22 falhas
ambientais pré-existentes". Não existem. Quem medir baseline por aquele documento vai perseguir
falhas que foram removidas em 31/07.

**Os 190 skips têm uma única causa** (verificado com `-rs`, agrupado): todos dizem *"defina
AI_SQUAD_TEST_DB (banco descartável) para os testes de PostgreSQL"*. `-m pg --collect-only`
coleta 193 de 938. **Nenhum skip por dependência faltando ou por bug** — o gate default está
íntegro.

**2. Cobertura (`pnpm --filter api-ai-squad test:coverage`):**

```
TOTAL  3.851 stmts · 532 miss · 86%        remoto: 86,2%  ✅ batem
```

Por arquivo alvo, local × painel remoto: `sessions.py` 59% × 58,9 · `store.py` 39% × 39,2 ·
`provider.py` 82% × 81,8 · `runner.py` 90% × 90,0 · `deliverable.py` 92% × 91,8 · `corpus_files.py`
94% × 94,5 · `loader.py` 97% × 96,7 · `graph.py` 99% × 99,0. **A medição local prevê a remota** —
o que significa que dá para verificar cada tarefa antes da MR, sem esperar o CodeBuild.

⚠️ O `coverage.xml` traz `<source>src</source>` e `filename` **sem** o prefixo `src/`
(`config.py`, não `src/config.py`) — é o `relative_files = true` do `.coveragerc` funcionando.
Script que casar caminho do Sonar com o XML tem de remover o prefixo, ou mede 0 linha e conclui
"função descoberta" sobre uma função coberta.

**3. As 13 funções, localizadas por AST no código de hoje — 12/12 conferem na linha exata:**

`provider.py:398 structured` (:466) · `sessions.py:456 stream_session` (:561) ·
`runner.py:243 run` (:394) · `runner.py:473 _run_phase` (:543) · `runner.py:605 _run_round_robin`
(:662) · `loader.py:100 load_run_bundle` (:179) · `graph.py:98 validate` (:199) ·
`deliverable.py:165 _coerce` (:204) · `deliverable.py:495 build_deliverable` (:607) ·
`config.py:402 _provider_requirements` (:435) · `corpus_files.py:417 run_bundle_from_files` (:482)
· `store.py:292 fetch_session` (:350). O 13º achado (`S2638`) cai na mesma função do 2º.

**4. ⭐ Cobertura POR FUNÇÃO — o número que decide o risco de cada tarefa, e que a spec não tinha:**

| Função | stmts | cob. da **função** | cob. do arquivo | Leitura |
| --- | ---: | ---: | ---: | --- |
| `load_run_bundle` | 32 | **100%** | 96,7% | T3.3 é a mais segura da onda |
| `validate` | 56 | **100%** | 99,0% | T3.4 idem |
| `fetch_session` | 14 | **92,9%** | **39,2%** | ⭐ **hipótese da spec confirmada** |
| `_run_phase` | 28 | 92,9% | 90,0% | seguro |
| `run` | 61 | 90,2% | 90,0% | seguro |
| `run_bundle_from_files` | 19 | 89,5% | 94,5% | seguro |
| `build_deliverable` | 44 | 88,6% | 91,8% | seguro |
| `_coerce` | 26 | 84,6% | 91,8% | atenção nas 4 linhas descobertas (177, 189–191) |
| `_run_round_robin` | 29 | 82,8% | 90,0% | descobertas 640–643 = o `except` fail-soft |
| `_provider_requirements` | 17 | **76,5%** ⚠ | 86,2% | ver abaixo |
| `structured` | 41 | **75,6%** ⚠ | 81,8% | ver abaixo |
| `stream_session` (`gen`) | 59 | **42,4%** ⚠⚠ | 58,9% | **pior que o arquivo** |

⭐ **O item 4 da T0.1 está respondido: `fetch_session` é coberto a 92,9% pelo gate default**
(`tests/test_store_fetchers.py`, sessão falsa, sem banco). Os 39,2% do arquivo são do resto de
`store.py`, que só roda com `-m pg`. **T3.7 é de baixo risco** — o número do painel puxava para o
lado errado, como a spec suspeitava.

⚠️ **`stream_session` está a 42,4%, não a 58,9%.** A cobertura da função é **pior** que a do
arquivo — 34 das 59 linhas descobertas, e as descobertas são justamente o laço ao vivo, o watchdog
e o despacho por tipo (475, 476, 502, 509, 513–526, 532…), ou seja, **exatamente o que a T2.2 vai
refatorar**. A D4 (teste antes) fica ainda mais justificada do que quando foi decidida.

⚠️ **`_provider_requirements` a 76,5%: as 4 linhas descobertas são 410, 420, 426 e 431 — os
`return` de `groq`, `openai`, `anthropic` e o `CREW_OLLAMA_MODEL` do ramo `ollama` sem `synth`.**
Ou seja, **três dos cinco providers nunca são exercidos pela suíte**. Converter a cadeia de `if`
numa tabela (a ideia registrada na T3.5) mudaria três ramos que **nenhum teste olha** — e o modo
de falha aqui não é teste vermelho, é entregável vazio em runtime. A T3.5 deve **acrescentar teste
para os três ramos antes de tocar na estrutura**, no mesmo desenho da Fase B.

⚠️ **`structured` a 75,6%** (descobertas 417, 424–427, 447, 456–458, 466): o caminho da Responses
API e parte do fallback. A Fase A mexe justamente aí, e com `new_code_period = PREVIOUS_VERSION`
isso alimenta o risco R1 — o refactor vira código novo, e código novo descoberto derruba
`new_coverage`. Não é só o SSE que precisa de teste antes.

**Efeito nas tarefas:** T3.3, T3.4 e T3.7 confirmadas como baixo risco; **T3.5 ganha um passo de
teste** (não estava previsto); T1.1/T1.2 e T2.1/T2.2 seguem como planejadas, agora com o número
que justifica o cuidado.

---

## Fase A — `llm/provider.py` (SQ2-01, SQ2-02)

⚠️ **As duas tarefas mexem na MESMA função.** T1.2 depende de T1.1. Não paralelizar.

### T1.1 — Laço de retry real na base `LLMProvider.structured` (fecha o `S2638`)

- **What:** a base passa a aceitar `retries` **e a usá-lo**; as assinaturas de base e override
  voltam a casar.
- **Where:** `apps/api-ai-squad/src/llm/provider.py` — `LLMProvider.structured` (:269) e o override
  `OpenAICompatProvider.structured` (:398)
- **Depends on:** T0.1
- **Reuses:** `config.LLM_MAX_RETRIES` já é o default do override; o mesmo valor governa a base.
- **Done when:**
  1. `LLMProvider.structured` aceita `retries` e tenta **até N vezes** — nunca aceitar e ignorar
     (o no-op silencioso é exatamente o que a T1.3 da onda 1 recusou, e com razão)
  2. as assinaturas de base e override são **iguais** (nome, ordem e default de cada parâmetro)
  3. o **docstring da base é reescrito**: ele hoje argumenta contra aceitar `retries` ("seria um
     no-op silencioso… Não repor sem antes existir o laço"). A condição passou a estar satisfeita;
     deixar o texto antigo é criar um comentário que contradiz o código três linhas abaixo
  4. `AnthropicProvider` e `StubProvider` passam a ter retry **sem alteração própria**
- **Tests:** unit — teste **novo** em `tests/test_anthropic_provider.py` (ou arquivo próprio)
  provando que N falhas seguidas geram N tentativas e que o retorno da última tentativa boa é o
  usado. ⚠️ **Neutralizar o `sleep`** (monkeypatch em `time.sleep`): um teste que dorme 1 s por
  tentativa vira imposto em todo build. `tests/test_openai_compat_provider.py:156` já usa
  `retries=1` pelo mesmo motivo — não quebrar esse uso.
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **É mudança de comportamento** (D3), não refactor mecânico. Anthropic e Stub passam a repetir
  chamadas que hoje fazem uma vez só. Isso é o objetivo, não efeito colateral — mas tem de estar
  no commit message.

### T1.2 — Complexidade de `OpenAICompatProvider.structured`: 30 → ≤15

- **What:** decompor o override, cuja complexidade vem do laço + `try/except` + três rotas de API
  aninhadas (Responses API · `response_format` strict · `beta.parse`) + fallback JSON manual.
- **Where:** `apps/api-ai-squad/src/llm/provider.py:398`
- **Depends on:** **T1.1** (mesmo arquivo, mesma função)
- **Done when:** `python:S3776` some de `provider.py` na medição, e as três rotas de API continuam
  sendo escolhidas pelos mesmos critérios
- **Tests:** unit — `tests/test_openai_compat_provider.py` (198 linhas, já cobre as rotas) +
  `tests/test_provider_usage.py`
- **Gate:** `.venv/bin/pytest -q`
- 💡 **Proposta a validar, não decisão:** se a T1.1 subir o laço para a base como *template
  method* (base faz laço + fallback; cada provider implementa `_structured_once`), a maior parte
  da complexidade 30 sai junto e **as duas tarefas fecham num diff só**. Vale tentar primeiro,
  porque evita editar a mesma função duas vezes. **Plano B:** T1.1 mínima (laço na base) + T1.2
  extraindo helpers locais no override (`_via_responses_api`, `_via_response_format`,
  `_via_beta_parse`, `_fallback_manual`), dois commits.
- ⚠️ **O `except Exception as e:  # noqa: BLE001` é deliberado e tem justificativa no comentário
  acima dele.** Se a extração mover o `try`, o comentário vai junto. A onda 1 corrigiu a **sintaxe**
  dessa supressão (`S7632`); reintroduzir texto livre depois do código quebra de novo.

#### ✅ T1.1 e T1.2 concluídas — 2026-08-03 (commit `d29edb64`)

**A proposta do template method se confirmou: as duas fecharam num diff só.** A T1.2 **não teve
commit próprio** e isso não é pendência — é o resultado previsto na spec.

O override de `structured` **deixou de existir**. A base virou o laço + fallback; cada provider
especializa `_structured_once`. Não há duas assinaturas para divergir, agora nem depois.

**Medição no Sonar local (`pnpm sonar:scan --target=api-ai-squad --coverage`), working tree
principal:**

```
software_quality_high_issues  13 → 11        llm/provider.py SUMIU da lista
coverage 86,4% · ncloc 6.170 · medium 0 · cognitive_complexity 1.081
```

Os 11 restantes são exatamente os das outras tarefas, com as mesmas complexidades do remoto.
⭐ **O Sonar local prevê o remoto neste serviço** (11 = 13 − 2): dá para verificar cada tarefa
antes da MR, sem esperar o CodeBuild. Continua valendo que **nenhum veredito ✅/❌ do local vale
como decisão** — o que se usa aqui é a contagem, não o gate.

**Suíte:** 756 passed, 193 skipped, 0 falhas, **25,7 s** (baseline 26,4 s).
**Cobertura de `provider.py`:** 82% → **84%**.

**Dois achados de execução, ambos medidos — e o segundo é o mais instrutivo:**

1. 🔴 **A suíte foi de 26 s para 133 s (+107 s) sem trocar um único resultado.** Todo dublê de
   provider que falha passou a dormir 1 s × 5 tentativas. **Retry só serve para falha
   transitória**, e o `StubProvider` é offline e determinístico: o que falhou uma vez falha igual
   nas outras. Corrigido com `default_retries = 1` no Stub — **atributo de classe, não parâmetro**,
   porque parâmetro novo reintroduziria o próprio `S2638` que a tarefa fecha.
2. 🔴 **A primeira versão do fixture fazia `setattr(provider.time, "sleep", …)` — e isso alcança o
   módulo `time` do PROCESSO INTEIRO.** Seis testes de `test_trace_parallel_ratio` quebraram: eles
   dormem de propósito, para medir razão de paralelismo e wall time. A espera virou o atributo
   `retry_sleep_seconds`, que o fixture zera sem tocar em ninguém. **Neutralizar uma função de
   biblioteca em fixture autouse é ação de raio largo** — o alvo tem de ser do próprio módulo.

**Cobertura, e o R1:** o refactor isolou a rota da Responses API, que estava a **16,7%** escondida
dentro da função de complexidade 30. Ganhou teste no mesmo commit. Isso não é zelo: com
`new_code_period = PREVIOUS_VERSION`, **linha movida conta como linha nova**, e linha nova
descoberta derruba `new_coverage`.

**O teste que fica:** `test_assinatura_de_structured_nao_diverge_da_base` é parametrizado por
subclasse e fixa a propriedade que o `S2638` cobra — **sem depender do Sonar**. Se alguém
sobrescrever `structured` com outra assinatura, reprova no gate default, não três semanas depois
no painel.

---

## Fase B — o gerador do SSE (SQ2-03, SQ2-04)

### T2.1 — Teste de caracterização do stream, **contra o código atual**

- **What:** cobrir o caminho do `gen()` **antes** de tocá-lo. Esta tarefa não altera `src/`.
- **Where:** `apps/api-ai-squad/tests/` — estender `test_stream_catchup_progress.py` (141 linhas)
  ou arquivo novo `test_stream_protocolo.py`
- **Depends on:** T0.1
- **Reuses:** `test_stream_catchup_progress.py` já monta o cenário de catch-up; `test_api_flow.py`
  (415 linhas) já sobe o TestClient.
- **Done when:** o teste passa **sem nenhuma alteração em `src/`** (se precisar mudar produção, não
  é caracterização — é mudança de comportamento disfarçada) e exerce, no mínimo:
  1. catch-up de `plan` e `progress` a partir de `session_live.snapshot`
  2. catch-up de `phase` para artefatos já registrados, **com dedup** (a fase que veio no catch-up
     não pode ser reemitida quando chegar pela fila)
  3. `ended` imediato quando a sessão já está em `done`/`error`, **com** os campos de `deliverable`
     (`degraded`, `panel_ok`, `panel_total`, `data`) quando ele existe
  4. `gate` emitido **sem encerrar o stream** (é o caso que mais parece encerramento e não é)
  5. watchdog: `Empty` na fila + sessão terminal no store ⇒ `ended` a partir do store
  6. keepalive (`: keepalive\n\n`) quando a fila está vazia e a sessão segue viva
  7. `broker.unsubscribe` chamado no `finally`, inclusive quando o cliente abandona no meio
- **Tests:** esta tarefa **é** o teste.
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **Casar o TEXTO do evento** (`event: phase\ndata: {…}\n\n`), não só o efeito. É o texto que o
  `EventSource` do front lê; um teste que só verifica "chegou um phase" não pega troca de nome de
  evento nem de forma do JSON.

### T2.2 — Extrair o `gen()`: complexidade 44 → ≤15

- **What:** decompor o gerador em partes nomeadas, **sem mudar uma vírgula do protocolo**.
- **Where:** `apps/api-ai-squad/src/routes/sessions.py:456`
- **Depends on:** **T2.1** (obrigatório — D4)
- **Done when:**
  1. `python:S3776` some de `routes/sessions.py`
  2. **todos** os testes da T2.1 passam **sem alteração** — se um teste de caracterização precisou
     mudar, o protocolo mudou
  3. `broker.subscribe` continua **antes** da primeira leitura do store e `broker.unsubscribe`
     continua no `finally`
- **Tests:** unit — os da T2.1 + `test_api_flow.py` + `test_stream_ticket.py`
- **Gate:** `.venv/bin/pytest -q`
- 💡 Candidatos naturais a extração, todos internos ao arquivo: `_ended_payload(s)` (o dict de
  encerramento, hoje **duplicado** entre o caminho terminal e o watchdog), `_catchup(s, vivo)`
  (gerador dos eventos de recuperação) e `_despachar(ev)` (o `if/elif` por tipo de evento).
  ⚠️ Extrair para **módulo novo** não é necessário e aumenta a superfície do diff — decidir na
  execução, com o menor movimento que fecha o achado.
- ⚠️ **A rota é síncrona de propósito** (o gerador usa `queue.Queue.get` bloqueante e roda numa
  thread do pool do Starlette; os reads vão pela ponte `db.db_call`). Nenhuma extração pode
  transformá-la em `async def` — o comentário no código explica o porquê, e envolve vazamento de
  conexão asyncpg em SSE abortado, que já foi bug real aqui.

---

## Fase C — os 9 `S3776` restantes

Todas `[P]` entre si: arquivos distintos, nenhuma toca o protocolo.

**Regra comum a todas (D2):** se a extração deixar o código **pior de ler**, a tarefa **para** e
vira decisão registrada no `context.md` — não vira `NOSONAR` por conveniência.

### T3.1 [P] — `engine/runner.py`: 3 achados (27, 19, 16) — SQ2-05

- **Where:** `run` (:243, **27**) · `_run_phase` (:473, **19**) · `_run_round_robin` (:605, **16**)
- **Depends on:** T0.1
- **Done when:** os 3 `S3776` somem de `runner.py` e o motor roda idêntico
- **Tests:** unit — `test_runner_stub.py`, `test_run_progress.py`, `test_run_session_progress.py`,
  `test_run_session_trace.py`, `test_concept_ideation_sprint.py`, `test_crisis_committee.py`,
  `test_opportunity_committee.py`
- **Gate:** `.venv/bin/pytest -q`
- 💡 `run` é uma máquina de estados linear: setup → semear retomada → laço de fases (com `skipped`,
  gate e ajustes) → cauda sintética (verificação + entregável) → fallback de readout. As três
  últimas etapas são extraíveis (`_semear_retomada`, `_cauda_entregavel`, `_readout_fallback`) sem
  tocar no laço.
- ⚠️ **`_run_phase` despacha por `primitive`** (`frame-challenge`, `synthesis`, `round-robin`,
  default). Um dicionário de despacho fecha o achado, mas cada ramo monta um prompt diferente —
  **o texto dos prompts é comportamento do produto**. Copiar errado não quebra teste: produz
  entregável pior, em silêncio.
- ⚠️ `_run_round_robin` tem `except Exception` **fail-soft** deliberado (contribuição indisponível
  vira texto no transcript). Preservar, com o comentário.

### T3.2 [P] — `engine/deliverable.py`: 2 achados (21, 16) — SQ2-06

- **Where:** `_coerce` (:165, **21**) · `build_deliverable` (:495, **16**)
- **Depends on:** T0.1
- **Done when:** os 2 `S3776` somem de `deliverable.py`
- **Tests:** unit — `test_deliverable.py`
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **`_coerce` decide o que vira `_MISSING`**, ou seja, o que a UI mostra como degradado. Três
  comportamentos precisam sobreviver, e cada um tem um comentário no código explicando o porquê:
  (a) eco do hint do schema só conta para strings **≥ 30 chars**; (b) lista **numérica** posicional
  preserva `null` (posição = coluna da matriz) enquanto lista de objetos/strings descarta vazios;
  (c) bool aceita string em PT/EN. O despacho por tipo (`dict`/`list`/`bool`/`str`) é o candidato
  natural a virar funções separadas.
- ⚠️ `build_deliverable` só passa de 15 por causa do encadeamento fragmentos → `ThreadPoolExecutor`
  → merge → normalize. **Não mexer no `ThreadPoolExecutor`**: o paralelismo por seção é o que faz
  o modelo local acertar o JSON, e `test_trace_parallel_ratio.py` mede a razão de paralelismo.
- ⚠️ **Não tocar no `Environment` da linha 52** — é o hotspot `S5247`, e está **fora** desta onda
  por decisão (D1). Um `autoescape` "de brinde" aqui destrói a separação que a D1 comprou.

### T3.3 [P] — `engine/loader.py`: `load_run_bundle` (27) — SQ2-07

- **Where:** `apps/api-ai-squad/src/engine/loader.py:100`
- **Depends on:** T0.1
- **Done when:** o `S3776` some **e** a travessia de banco continua **uma só**
- **Tests:** unit — `test_run_bundle.py`, `test_loader_dispatch.py`, `test_run_session_db_once.py`
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **`test_run_session_db_once.py` existe exatamente para esta propriedade.** Extrair helper que
  **recebe** a sessão (`async def _agentes(s, squad)`) é seguro; extrair helper que **abre** sessão
  transforma 1 travessia em N e o teste pega — mas só se ele for de fato rodado. Rodá-lo.
- ⚠️ O `synthesizer` é **fail-soft** (warning + segue) enquanto membro morto é **fail-loud**
  (`CorpusNotFound`). Essa assimetria é decisão registrada no docstring, não descuido: preservar as
  duas, e o docstring junto.

### T3.4 [P] — `corpus/graph.py`: `CorpusGraph.validate` (27) — SQ2-08

- **Where:** `apps/api-ai-squad/src/corpus/graph.py:98`
- **Depends on:** T0.1
- **Done when:** o `S3776` some e **as mensagens de violação continuam idênticas**
- **Tests:** unit — `test_corpus_graph.py`, `test_corpus_entities.py`, `test_corpus_load.py`
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **A mensagem de erro é o contrato de diagnóstico** de quem edita o corpus (`crew_data/`), e
  `test_corpus_graph.py` casa texto. `validate` acumula **todas** as violações e levanta uma
  `CorpusError` só, com a contagem — essa propriedade ("todas, não a primeira") é o valor da
  função e não pode virar early-return.
- 💡 A função já tem um helper interno (`exige`). O caminho natural é agrupar as verificações por
  entidade (`_violacoes_agentes`, `_violacoes_receitas`, `_violacoes_manifestos`), cada uma
  devolvendo uma lista — mesmo desenho do `_violacoes_do_index` que já existe no arquivo.

### T3.5 [P] — `config.py`: `_provider_requirements` (19) — SQ2-09

- **Where:** `apps/api-ai-squad/src/config.py:402`
- **Depends on:** T0.1
- **Done when:**
  1. **primeiro** existe teste cobrindo os ramos `groq`, `openai` e `anthropic` (e o
     `CREW_OLLAMA_MODEL` do `ollama` sem `synth`), passando **contra o código atual**
  2. só então o `S3776` some, com **os mesmos envs continuando exigidos para cada provider**
- **Tests:** unit — `test_config_required.py`, `test_no_default_provider.py`,
  `test_config_secret_env.py`, `test_provision_parity.py` + **teste novo** dos 3 ramos descobertos
- **Gate:** `.venv/bin/pytest -q`
- 🔴 **Passo de teste ACRESCENTADO pela T0.1, não estava no plano original.** A função tem
  **76,5%** de cobertura e as 4 linhas descobertas são exatamente os `return` de `groq` (:420),
  `openai` (:426), `anthropic` (:431) e o `CREW_OLLAMA_MODEL` (:410). **Três dos cinco providers
  não são exercidos por teste nenhum.** Refatorar para tabela sem cobrir isso é mexer no escuro
  numa função cujo modo de falha não é teste vermelho.
- ⚠️ **É a spec "nada default" inteira em cinco `if`.** Cada ramo diz quais envs aquele provider
  exige, e o `synth=True` troca o modelo pelo da síntese. Um erro aqui não quebra teste: produz
  entregável **vazio** em runtime, que é o bug de `CREW_SYNTH_PROVIDER` caindo em ollama@localhost
  no Fargate. Uma tabela `dict[provider] -> requisitos` fecha o achado com menos risco que
  extrair funções — mas o ramo `ollama` **não é simétrico** (a chave do env muda com `synth`), e é
  aí que uma tabela ingênua erra.
- ⚠️ O módulo executa no import (`if LLM_PROVIDER: _require_provider_block(...)` logo abaixo). Toda
  mudança aqui roda no **boot** de todos os testes.

### T3.6 [P] — `corpus_files.py`: `run_bundle_from_files` (16) — SQ2-10

- **Where:** `apps/api-ai-squad/src/corpus_files.py:417`
- **Depends on:** T0.1
- **Done when:** o `S3776` some
- **Tests:** unit — `test_corpus_files.py`, `test_corpus_files_sem_banco.py`,
  `test_corpus_source_dispatch.py`, `test_run_bundle_model.py`
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **É o ramo `files` do `load_run_bundle` da T3.3** — as duas montam o mesmo `RunBundle` por
  caminhos diferentes, e o docstring avisa: "se esta montagem divergir da do banco, o teste passa e
  a produção quebra". Se a T3.3 extrair helpers, **avaliar reusar os mesmos nomes aqui** para que a
  simetria fique visível. Não forçar: unificar as duas montagens é outra onda.
- ⚠️ O `from engine.loader import cap_dossier` é **import tardio para evitar ciclo**, com
  `# noqa: PLC0415`. Mover para o topo quebra o import.

### T3.7 [P] — `store.py`: `fetch_session` (16) — SQ2-11

- **Where:** `apps/api-ai-squad/src/store.py:292`
- **Depends on:** T0.1 (item 4 — confirmar a cobertura real desta função)
- **Done when:** o `S3776` some e o `SessionResult` sai idêntico
- **Tests:** unit — `test_store_fetchers.py` (sessão falsa, sem banco, roda no gate default);
  `-m pg` — `test_pg_store.py` **não** roda no gate default; se for rodado, nunca em paralelo com
  outro agente (o fixture faz `DROP SCHEMA crew CASCADE`)
- **Gate:** `.venv/bin/pytest -q`
- 💡 A função monta três coisas independentes: a lista de `PhaseArtifact`, o `paused_gate` e o
  `Deliverable`. Três helpers puros (`_artifacts_de`, `_gate_de`, `_deliverable_de`) fecham o
  achado sem tocar na consulta.
- ⚠️ `store.py` marca **39,2%** no painel porque a maior parte do arquivo só é exercida com
  Postgres real. **Isso não descreve `fetch_session`**, que tem teste sem banco — mas o número
  puxa a intuição para o lado errado. Confirmar na T0.1 antes de decidir o cuidado.

---

## ✅ Fases B e C concluídas — 2026-08-03

**Sonar local, working tree principal, depois da T3.5:**

```
software_quality_high_issues   13 → 0        medium_issues 0 (mantido)
coverage 86,4% → 87,5%   ·   cognitive_complexity 1.090 → 1.021   ·   ncloc 6.274
```

**R3 (achado novo disfarçado de vitória) — conferido por inventário completo, não pelo
total:** as 16 issues abertas são **14 `S7498` + 1 `S1481` (LOW)** e **1 `S1135` (INFO,
um TODO em `runner.py:69`, de 30/07)**. Os LOW estavam fora de escopo desde a onda 1 e
seguem intactos; **nenhuma regra nova apareceu**, em nenhuma severidade.

**R1 (`new_coverage`) — o refactor SUBIU a cobertura de 10 das 12 funções, e nenhuma
caiu:**

| Função | Antes | Agora | | Função | Antes | Agora |
| --- | ---: | ---: | --- | --- | ---: | ---: |
| `stream_session` | 42,4% | **100%** | | `_coerce` | 84,6% | **100%** |
| `_provider_requirements` | 76,5% | **100%** | | `run_bundle_from_files` | 89,5% | **100%** |
| `structured` | 75,6% | 93,8% | | `fetch_session` | 92,9% | **100%** |
| `_run_round_robin` | 82,8% | 94,1% | | `build_deliverable` | 88,6% | 90,9% |
| `run` | 90,2% | 95,1% | | `load_run_bundle` | 100% | 100% |
| `_run_phase` | 92,9% | 94,4% | | `validate` | 100% | 100% |

Com `new_code_period = PREVIOUS_VERSION` todo esse código conta como **novo**; entrar
mais coberto do que saiu é o que protege a condição `new_coverage ≥ 80`.

**Commits da onda:** `d29edb64` (T1.1+T1.2) · `70495dac` (T2.1) · `4639d22d` (T2.2) ·
`7ab158e2` (T3.3+T3.4+T3.7) · `57e5d1bc` (T3.1+T3.2+T3.6) · `9be130c8` (T3.5).

**Duas tarefas ganharam passo de teste que a spec não previa** — e nos dois casos a
medição é que pediu, não o gosto de quem executou:

- **T2.1** era prevista (D4). O que não era: `stream_session` estava a **42,4%**, pior
  que os 58,9% do arquivo.
- **T3.5** ganhou o passo pela T0.1: três dos cinco providers não tinham teste nenhum. Os
  5 testes novos passaram contra o código **antigo** antes de qualquer alteração.

**O que NÃO foi tocado, de propósito:** o `Environment` de `deliverable.py:52` (hotspot
`S5247`, fora por D1), o `ThreadPoolExecutor` da estruturação por seção
(`test_trace_parallel_ratio` mede aquela razão), o laço de fases do `run`, e a natureza
**síncrona** da rota de stream.

---

## Fase D — Verificação

### T4.1 — MR e medição no `sonarlab`

- **What:** abrir a MR para `develop` e **medir depois que o CodeBuild publicar a análise**.
- **Depends on:** todas
- **Done when:**
  1. `software_quality_high_issues = 0` e `new_software_quality_high_issues = 0`
  2. `coverage ≥ 80` **e `new_coverage ≥ 80`** — as duas, não só a primeira (R1)
  3. as outras 10 condições verdes seguem verdes
  4. o inventário é comparado **por regra**, não só pelo total: um `S3776` que virou dois achados
     de outra regra não é vitória (R3)
  5. `security_hotspots_reviewed` segue em 0,0% e o gate segue em ERROR — **registrar como
     esperado** (D1), não como falha
- **Gate:**
  ```bash
  T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad
  curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"
  curl -s -u "$T:" "$B/api/issues/search?componentKeys=$P&impactSeverities=HIGH&resolved=false&ps=100"
  curl -s -u "$T:" "$B/api/measures/component?component=$P&metricKeys=coverage,new_coverage,ncloc,cognitive_complexity"
  ```
- ⚠️ **`resolved=false` é obrigatório** — sem ele a contagem inclui resolvidos.
- ⚠️ **Confirmar qual branch git alimenta o CodeBuild `API-SQUAD`.** A análise chega na branch que
  o Sonar chama `main`; no front, quem a alimenta é `homolog`. Merge em `develop` pode não produzir
  análise nenhuma.
- ⚠️ **O passo de cobertura do buildspec é não bloqueante:** suíte quebrada no CI ⇒ sem
  `coverage.xml` ⇒ cobertura publicada 0,0% ⇒ **duas** condições verdes viram ERROR em silêncio.
- ⚠️ **O token não entra em arquivo nenhum** desta spec, nem em commit, nem em log.

---

## Cruzamento diagrama × dependências

| Tarefa | `Depends on` | Confere com o diagrama |
| --- | --- | :-: |
| T0.1 | — | ✅ raiz |
| T1.1 | T0.1 | ✅ |
| T1.2 | T1.1 | ✅ mesmo arquivo — **sem `[P]`** |
| T2.1 | T0.1 | ✅ só toca `tests/` |
| T2.2 | T2.1 | ✅ sequencial dentro da fase B (D4) |
| T3.1–T3.7 | T0.1 | ✅ `[P]`, sete arquivos distintos |
| T4.1 | todas | ✅ folha |

**Conflito de arquivo entre fases:** nenhum. A Fase A só toca `llm/provider.py`, a B só
`routes/sessions.py` + `tests/`, e a C os outros sete. `tests/` é tocado por T1.1 e T2.1, em
arquivos diferentes.

## Cruzamento com a matriz de testes (`TESTING.md`)

| Tarefa | Camada | Tipo exigido | Está na tarefa | Paralelo-seguro |
| --- | --- | :-: | :-: | :-: |
| T1.1 | `src/llm/` | unit (+ teste **novo**) | ✅ | ✅ |
| T1.2 | `src/llm/` | unit | ✅ | ✅ |
| T2.1 | `src/routes/` | unit (TestClient) | ✅ | ✅ |
| T2.2 | `src/routes/` | unit (TestClient) | ✅ | ✅ |
| T3.1 | `src/engine/` | unit | ✅ | ✅ |
| T3.2 | `src/engine/` | unit | ✅ | ✅ |
| T3.3 | `src/engine/` | unit | ✅ | ✅ |
| T3.4 | `src/corpus/` | unit | ✅ | ✅ |
| T3.5 | `src/config.py` | unit | ✅ | ✅ |
| T3.6 | `src/corpus_files.py` | unit | ✅ | ✅ |
| T3.7 | `src/store.py` | unit sem banco | ✅ | ✅ |

Nenhuma tarefa desta onda é `-m pg`, que é o único bloco **não** paralelo-seguro do serviço.

---

## Rastreabilidade

| ID | Tarefas | Efeito | Status |
| --- | --- | --- | --- |
| SQ2-01 | T1.1 | `new_high` 1→0 · `high` −1 | ✅ `d29edb64` |
| SQ2-02 | T1.2 | `high` −1 | ✅ mesmo diff da T1.1 |
| SQ2-03 | T2.1 | rede de segurança + `new_coverage` | ✅ `70495dac` |
| SQ2-04 | T2.2 | `high` −1 (o de 44) | ✅ `4639d22d` |
| SQ2-05 | T3.1 | `high` −3 | ✅ `57e5d1bc` |
| SQ2-06 | T3.2 | `high` −2 | ✅ `57e5d1bc` |
| SQ2-07 | T3.3 | `high` −1 | ✅ `7ab158e2` |
| SQ2-08 | T3.4 | `high` −1 | ✅ `7ab158e2` |
| SQ2-09 | T3.5 | `high` −1 | ✅ `9be130c8` |
| SQ2-10 | T3.6 | `high` −1 | ✅ `57e5d1bc` |
| SQ2-11 | T3.7 | `high` −1 | ✅ `7ab158e2` |
| SQ2-12 | T4.1 | as 12 verdes não regridem | Pending |
| SQ2-13 | — | hotspot `S5247` / C4 | **Fora — D1** |

**Soma:** 1+1+1+3+2+1+1+1+1+1 = **13** achados fechados. Confere com o inventário.
**Cobertura:** 13 requisitos · 12 mapeados para tarefas · 1 fora de escopo por decisão.
