# Histórico detalhado de execução do `_run_session`

**Serviço:** `apps/api-ai-squad` (Crew Engine)
**Escopo:** Large — módulo novo + instrumentação do runner + mudança no provider de LLM
**Decisões do usuário:** [context.md](context.md)

## Problema

Hoje uma sessão emite 4 linhas de log úteis: `fase ok` por fase (`engine/runner.py:255`),
`entregável: degraded=… painel=X/Y` (`runner.py:289`), `done: N artefatos`
(`routes/sessions.py:163`) e o `[LLM] provider=…` do boot. Nenhuma delas tem **tempo**.

Não há como responder, a partir de uma execução real:

- Quanto durou cada fase e cada chamada de LLM.
- Qual lente é a lenta (e se é sempre a mesma).
- Se `CREW_MAX_WORKERS` está de fato paralelizando — a métrica que prova isso é
  `soma das durações das chamadas ÷ tempo de parede da fase`, e nenhum dos dois é medido.
- Quantos tokens cada chamada consumiu.
- Onde foi o tempo quando uma sessão levou 11min27s.

Esse histórico é pré-requisito da medição do degrau de `CREW_MAX_WORKERS`: sem baseline
por fase, subir o worker vira mudança sem evidência.

## Requisitos

### Coleta

- **RT-1** — Toda execução de `_run_session` produz **um** registro de histórico, emitido
  no log ao final, em **uma linha JSON**.
- **RT-2** — O registro é emitido nos **quatro** desfechos: `done`, `error`, `paused`
  (parada em gate, `sessions.py:141-146`) e exceção não tratada. Sessão que morre sem
  emitir é falha de requisito.
- **RT-3** — Granularidade dupla (D-2): o payload carrega a lista de **chamadas de LLM** e
  a lista de **fases**, além dos totais da sessão.
- **RT-4** — São traçadas **todas** as chamadas de LLM que acontecem dentro de
  `_run_session`, incluindo a cauda:
  - spawn de membro (`runner.py:449`),
  - turno de round-robin (`runner.py:486`),
  - consolidação / orquestrador (`runner.py:606`),
  - fragmentos do entregável (`engine/deliverable.py:452`, já 4-wide),
  - quality-gate (`engine/verification.py:148`, via `structured()`).
  Fora do escopo: `CrewRunner.answer()` (rota de chat, não roda dentro de `_run_session`).
- **RT-5** — A coleta usa uma **fila + thread consumidora** por execução (D-1). O caminho
  quente só faz `put` não-bloqueante; toda agregação e a serialização final acontecem na
  thread coletora.
- **RT-6** — A coleta **nunca** derruba nem atrasa a sessão: falha ao enfileirar, thread
  coletora morta ou serialização quebrada viram `log.warning` e a sessão segue. Não há
  caminho em que o trace levante para dentro do runner.
- **RT-7** — Sem env nova. O trace é sempre ativo. *(Justificativa: todas as envs do
  serviço são `_required*` fail-loud — `config.py:300-345`. Uma env nova quebra o boot até
  o Secret Manager ser atualizado; já aconteceu com `API_PORT`.)*

### Conteúdo do registro

- **RT-8 — Envelope da sessão:** `trace_id`, `session_id`, `squad_slug`, `recipe`,
  `resume` (bool), `resumed_from_phases` (nº de fases já feitas na retomada), `interactive`,
  `outcome` (`done|paused|error`), `started_at`, `ended_at`, `wall_ms`,
  `degraded`, `panel_ok`, `panel_total`.
- **RT-9 — Config do momento:** `max_workers`, `max_concurrent_sessions`, `llm_timeout`,
  `llm_max_retries`, `llm_max_tokens`, `orch_context_max_chars`, e `models_effective`
  (`{"geral": "provider:model", "synth": "…"}`). Sem isso, duas medições não são
  comparáveis — é o que transforma o histórico em evidência de um A/B de `MAX_WORKERS`.
- **RT-10 — Por chamada:** `seq`, `phase_id`, `phase_name`, `primitive`,
  `kind` (`spawn|round-robin|orchestrator|synth-fragment|quality-gate`),
  `agent_slug`, `agent_name`, `role` (só em spawn/round-robin), `round` (só round-robin),
  `provider`, `model`, `started_at`, `duration_ms`, `ok`, `error` (truncado),
  `prompt_chars`, `response_chars`, `prompt_tokens`, `completion_tokens`, `thread`.
- **RT-11 — Por fase:** `phase_id`, `name`, `primitive`, `gate`, `skipped` (retomada),
  `duration_ms` (parede), `n_calls`, `sum_call_ms`, **`parallel_ratio`**
  (`sum_call_ms ÷ duration_ms`), `contributors_ok`, `contributors_total`, `phase_ok`.
- **RT-12 — Totais:** `n_calls`, `sum_call_ms`, `wall_ms`, `parallel_ratio` da sessão,
  `n_calls_failed`, `prompt_tokens`, `completion_tokens`.
- **RT-13 — `parallel_ratio` é a métrica de aceite do trabalho de performance.** Com
  `CREW_MAX_WORKERS=1` ela vale ~1.0 em toda fase; numa fase de 5 lentes com workers=5 ela
  deve tender a ~5. É o número que prova (ou refuta) que o paralelismo está acontecendo.

### Segurança

- **RT-14** — O registro **nunca** contém conteúdo gerado ou de entrada: nada de prompt,
  resposta, `challenge`, persona, dossiê ou texto de artefato. Só tamanhos (`*_chars`) e
  contagens. *(O `challenge` é texto do cliente; dossiê e persona são propriedade do
  produto. Log não é lugar de nenhum dos dois.)*
- **RT-15** — `provider` e `model` **entram** no registro. Isto é auditoria, e o log é
  destino legítimo dela — o mesmo raciocínio que mantém `models_effective` persistido e
  fora da resposta HTTP (`sessions.py:285-289`).
- **RT-16** — Nenhuma rota nova, nenhum campo novo em resposta existente (D-4). Um teste
  deve garantir que o payload do trace não é alcançável por HTTP.
- **RT-17** — Mensagem de erro do provider entra truncada (≤300 chars). Ela pode conter
  endpoint/deployment; aceitável no CloudWatch, jamais numa resposta.

### Tokens (D-3)

- **RT-18** — `LLMProvider.complete()` ganha `on_usage: Optional[Callable[[dict], None]]`,
  no mesmo padrão do `on_delta` já existente. Assinatura retrocompatível: quem não passa o
  callback não muda de comportamento.
- **RT-19** — Caminho **não-streaming** (fragmentos do entregável, `structured()`): lê
  `resp.usage` direto. É o caso fácil e cobre a cauda da sessão sem risco.
- **RT-20** — Caminho **streaming** (todas as fases): exige
  `stream_options={"include_usage": True}`. ⚠ O laço atual descarta exatamente o chunk que
  carrega o usage — `if not getattr(chunk, "choices", None): continue` (`provider.py:292`)
  pula o chunk final, que vem com `choices` vazio. A leitura do usage tem de acontecer
  **antes** desse `continue`.
- **RT-21** — `stream_options` só é enviado a provider que o suporta. Ver RK-1.
- **RT-22** — `AnthropicProvider` já chama `get_final_message()` (`provider.py:413`); o
  `usage` sai de lá sem mudança de protocolo.
- **RT-23** — Token indisponível é `null`, nunca zero. Zero é uma medição; ausência não é.

### Emissão

- **RT-24** — Uma linha, logger dedicado (ex.: `crew.trace`), com chave `"evt":"run_trace"`
  para filtro no CloudWatch Insights. JSON compacto (`separators=(",",":")`,
  `ensure_ascii=False`).
- **RT-25** — Guarda de tamanho: acima de ~200 KB o payload é emitido sem a lista de
  chamadas (mantendo fases + totais) e marcado `"truncated":true`. *(Limite de 256 KB por
  evento do CloudWatch Logs; sem conteúdo, uma sessão de 30 chamadas fica na casa dos KB —
  a guarda é rede de segurança, não o caso normal.)*
- **RT-26** — `finish()` envia sentinela e faz `join` com timeout; estouro vira
  `log.warning`, não trava a thread da sessão.

## Fora de escopo

- Tabela no Postgres e qualquer migration (D-1).
- Endpoint de leitura (D-4).
- Métrica agregada / dashboard / CloudWatch Metrics — o log é o entregável.
- Tracing distribuído (OpenTelemetry). Se um dia entrar, este módulo é o ponto de troca.
- Alterar `CREW_MAX_WORKERS`. Esta feature **mede**; a mudança de valor é trabalho à parte.

## Riscos

**RK-1 (alto) — `stream_options` pode quebrar Ollama e Groq.**
É a mesma armadilha já documentada no código: `max_completion_tokens` quebrava servidores
compat locais, e o `_create_kwargs` (`provider.py:257-273`) só o envia para reasoning model
por causa disso (DEV-1). Um parâmetro desconhecido no corpo pode virar **400 em toda
chamada de fase** — ou seja, sessão inteira degradada por causa de telemetria.
Mitigação obrigatória, em duas camadas: (a) `stream_options` só para os providers em que
foi verificado; (b) se a chamada com `stream_options` falhar com erro de parâmetro,
repetir **uma vez** sem ele e desligar a captura de usage naquele provider pelo resto do
processo. Telemetria nunca pode custar uma geração.

**RK-2 (médio) — a thread coletora é mais um thread por sessão.**
Com `MAX_CONCURRENT_SESSIONS=4` são até 4 threads extras, ociosas quase o tempo todo
(bloqueadas em `q.get`). Aceitável. O que não é aceitável é vazá-las: cada trace tem de
encerrar sua thread no `finally` da sessão, inclusive no caminho de pausa em gate, que
retorna cedo (`sessions.py:146`).

**RK-3 (baixo) — retomada de gate gera dois traces.**
`approve` roda `_run_session(resume=True)` numa thread nova (`sessions.py:269`), então uma
sessão com um gate produz 2+ registros. É correto e desejável, mas quem consultar precisa
saber: correlacionar por `session_id`, ordenar por `started_at`, e `resume=true` marca os
segmentos seguintes. Não há tentativa de numerar segmentos (exigiria estado no store, que
D-1 excluiu).

**RK-4 (baixo) — o trace mede o que o SDK esconde.**
`LLM_MAX_RETRIES=6` faz o cliente OpenAI retentar 429 internamente, sem expor a contagem.
Uma chamada de 90s pode ser uma geração lenta ou três 429 com backoff — o `duration_ms`
não distingue. Está documentado, não resolvido.

## Critérios de aceite

1. Uma sessão do `innovation-crew-v3` com `CREW_LLM_PROVIDER=stub` produz **um** JSON com
   **24** registros de chamada de fase (8 do orquestrador + 16 de spawn) + os fragmentos
   do entregável, e 8 registros de fase + 2 sintéticas.
   *(Correção pós-execução: a análise estática desta feature dizia 23. A fase 3
   `converge-cluster` binda `squad.synthesizer` sob demanda e gasta spawn + consolidação
   como qualquer outra. 24 bate com a medição de campo — 24 chamadas em 11min27s. Fixado
   em `tests/test_trace_no_leak.py::test_call_counts_match_the_recipe`.)*
2. Uma sessão que falha no meio e uma que pausa em gate também emitem o registro.
3. `grep` no JSON emitido não encontra nenhum trecho do `challenge` nem de persona/dossiê.
4. Com `max_workers=1` num teste com provider artificialmente lento, `parallel_ratio` de
   uma fase de N lentes ≈ 1.0; com `max_workers=N`, > 1.5. *(É o teste que dá sentido a
   toda a feature: se ele não distinguir os dois casos, a métrica não serve.)*
5. Nenhuma env nova; `.venv/bin/pytest` verde sem `-m pg`.
6. Suite existente intacta — em especial `tests/test_nao_vaza_llm.py`.
