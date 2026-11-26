# Execução de uma SESSÃO no `api-ai-squad`: motores v2 e v1

Base: `/Users/user/Projetos/Aira/Plataform/apps/api-ai-squad/src`. Todas as referências usam `arquivo:linha` relativo a essa pasta.

## 0. Pontos principais

- **O front já não usa a v2 para criar nem acompanhar sessões ao vivo.** Commits de hoje (`e125eb8d`, `f7a48261`, 2026-10-09) mudaram isso em `web/src/features/aira-squad/lib/squad-engine.ts:26`: `SESSIONS_PATH = "/squad/v1/session"`, servido por **outro serviço, o `api-ai-squad-v4`**. Por esse caminho passam:
  - criar: `createSquadSession` (l.690–716);
  - emitir o ticket: l.831;
  - abrir o stream: l.871;
  - cancelar: l.776.

  Do `/squad/v2` (`SQUAD_RUN_BASE`, `web/src/lib/env.ts:62`) o front ainda usa só três coisas:
  - `POST /squad/v2/sessions/{id}/rerun` (l.742);
  - `GET .../logs.md` (l.1043). Essa rota **não existe** neste repositório: `audit_render.py` não está ligado a nenhuma rota;
  - `GET /squad/v2/knowledge/{dossie}/{arquivo}` (l.1094).

  Ler, listar, renomear, excluir, chat, approve e hitl ficam em `/squad/sessions...` (rotas v1).
- **LangGraph/LangChain não é usado em lugar nenhum.** O grep em `api-ai-squad/src`, nos `requirements*.txt` e em `scripts`, e também no `api-ai-squad-v4` (`app/`, `pyproject.toml`), voltou vazio. Os dois motores são orquestração própria em Python: laço de fases, `ThreadPoolExecutor` e `provider.complete`.
- **A v2 lê o corpus do DISCO, não do banco.** Lê `crew_data/` (receitas, agentes, métodos, dossiês, templates) e `crew_data/squads/*.yaml` (`v2/engine/loader.py`), mesmo com `CREW_CORPUS_SOURCE=db`. A v1 lê o banco (tabelas `crew_*`) via `engine/loader.load_run_bundle`.
- **Configuração que parece valer e não vale.** O pasta `crew_data/engine/session-primitives/` não existe; só existe `session-recipes/`. Com `CREW_SKILL_DIR=crew_data` (o valor do `.env.example`), `loader.load_primitive` (`v2/engine/loader.py:232`) devolve sempre um `Primitive` vazio: `mode=""`, `record_unit=""`, `budget_per_unit=0`. Consequências:
  - `declare_count` é sempre False;
  - o filtro de métodos por modo fica aberto (todo método passa);
  - `_no_verdict_rule` vale em todas as fases, porque `mode != "convergence"`;
  - a regra de grounding de divergência nunca entra;
  - o teto de palavras só vem do `budget:` da receita ou de `CREW_SPAWN_WORD_CAP`.

  Outros botões da v2 também não têm efeito:
  - `PHASE_EFFORT`: `_with_phase_effort` (`runner.py:2964`) procura `provider.with_effort`, que não existe no `llm/provider.py` deste repo;
  - `REASONING_EFFORT`, `REASONING_TOKEN_RESERVE`, `llm_timeout()` e `synth_timeout()`: definidos em `v2/config.py`, sem nenhum uso.

  O provider é montado com o `config` da **v1** (`src/config.py`): `CREW_LLM_*`, `CREW_SYNTH_*`, `AZURE_*`.

---

## 1. Entrada: rotas, thread de execução e persistência

### 1.1 Rotas v2 (`v2/routes/sessions.py`, montadas em `/squad/v2`, `main.py:168`)

| Rota | Função | Linha | O que faz |
|---|---|---|---|
| `POST /squad/v2/sessions` | `create_session_v2` | 384 | Body `CreateSessionV2` com `extra="forbid"` (l.101): `challenge`, `squad`, `client_key?`. Checa o desafio (422) e `loader.load_squad(slug)` (404). Se há `client_key`, `store.find_alive_by_client_key` devolve a sessão viva existente (`reused`). `_session_gate.try_acquire()` responde 429. Cria `sid = uuid4().hex[:12]` e chama `store.create_session(..., hitl=False, squad_slug, client_key, models_effective=_modelos_efetivos())`. Depois `session_live.start` e uma `threading.Thread(target=_run_session_v2, args=(sid, squad, challenge, tenant_id), kwargs={"user_id": user_id_do_sub(sub)}, daemon=True)`. |
| `POST /squad/v2/sessions/{sid}/rerun` | `rerun_session_v2` | 458 | Só para status `interrupted` ou `error` (senão 409). Lê `get_resume_info` → `squad_slug`. Reconstrói o `artifact` de cada fase com `_trilhos_da_receita` e `_para_v2`. Faz `set_status("running")`, `cancel.clear` e abre uma thread com `done_artifacts`. |
| `POST /squad/v2/sessions/{sid}/cancel` | `cancel_session_v2` | 543 | Só para `running` (senão 409). Chama `cancel.request(sid)`, que é um `set.add` em memória (`v2/engine/cancel.py`). Responde `{"status":"cancelling"}`. |
| `POST /squad/v2/sessions/{sid}/stream/ticket` | `mint_stream_ticket_v2` | 570 | Usa `stream_ticket.emitir(sid)`: mesmo segredo e mesmo Redis da v1. |
| `GET /squad/v2/sessions/{sid}/stream?ticket=` | `stream_session_v2` | 684 | SSE síncrono, valida o ticket (401 se inválido). Detalhe na §4. |
| `GET /squad/v2/knowledge/{dossier}/{arquivo}` | `v2/routes/knowledge.py:36` | — | Leitura de slice para o chip de fonte. Não roda LLM. |

**Worker `_run_session_v2` (l.245–381):**
1. Cria `CrewRunner(tenant_id, user_id)`.
2. Monta o plano com `_montar_plano` (l.186): fases da receita mais a cauda `__deliverable__`, se a receita tiver `readout_template`.
3. `session_live.set_plan` e `broker.publish("plan")`; marca a primeira fase pendente como `running`.
4. `runner.run(squad_slug, challenge, session_id, on_phase, done_artifacts, on_token=None, gate_pause=None, should_cancel=lambda: cancel.is_requested(sid), interactive=False)`.
5. `on_phase` (l.296) faz `store.add_artifact(sid, _para_v1(a))`, publica `phase` e avança o progresso.
6. Sucesso: `set_readout`, `set_deliverable(...)`, `set_status("done")`, publica `ended`.
7. `cancel.SessionCancelled` → `set_status("interrupted", "sessão interrompida pelo usuário")`, publica `ended{status:interrupted}`.
8. `ProviderUnavailable` → `set_status("error", motivo legível)`.
9. Qualquer outra `Exception` → `set_status("error", str(exc))`.
10. `finally`: `cancel.clear(sid)`, `_session_gate.release()`, `session_live.end(sid)`.

### 1.2 Rotas v1 (`routes/sessions.py`, em `/squad`)

| Rota | Linha | O que faz |
|---|---|---|
| `POST /squad/sessions` | 274 | Aceita `hitl`. Carrega o squad via `corpus_source.load_squad` (async). Thread em `_run_session(sid, squad, challenge, False, tenant_id)`. |
| `POST /sessions/{sid}/approve` | 338 | Retomada de gate HITL. Grava ajuste/vencedora com `add_adjustment`, `clear_gate`, `set_status running`, e abre thread com `resume=True`. |
| `GET /sessions/{sid}`, `GET /sessions`, `PATCH /sessions/{sid}`, `PATCH /sessions/{sid}/hitl`, `DELETE /sessions/{sid}` | 396–473 | Leitura e manutenção. |
| `POST /sessions/{sid}/stream/ticket`, `GET /sessions/{sid}/stream` | 476, 581 | Ticket e SSE. |
| `POST /sessions/{sid}/chat` | 632 | Chama `CrewRunner().answer`. |
| `GET /sessions/{sid}/chat` | 667 | Histórico do chat. |

**`_run_session` (l.109):**
1. `loader.load_run_bundle(slug, sid, resume)` é a **única ida ao banco**: traz manifesto, receita, agentes, dossiês, rubrica, template e, na retomada, os artefatos e ajustes (`engine/loader.py:157`).
2. Cria `run_trace.RunTrace`.
3. `runner.run(bundle, ..., on_phase, on_token (heartbeat), on_plan, on_progress, gate_pause=lambda phase: phase.gate and session_live.get_hitl(sid))`.
4. Se pausar: `set_gate`, `set_status("awaiting")`, publica `gate`.

A v1 não tem status `interrupted` nem cancelamento.

### 1.3 Persistência (Postgres, schema `crew`, ORM em `src/models.py`, store em `src/store.py`)

**`sessions` (`models.py:66`):**
- `id`, `squad`, `recipe`, `challenge`;
- `status`: `running`, `awaiting` (só v1), `done`, `error`, `interrupted` (só v2);
- `error`, `readout` (HTML ou markdown), `created`;
- `readout_format`, `degraded`, `panel_ok`, `panel_total`, `deliverable_data` (JSON);
- `gate_kind`, `gate_phase_id`, `hitl`, `gate_adjustments` (JSON);
- `squad_slug`, `models` (legado), `models_effective` (JSON `{"geral": "provider:model", "synth": ...}`), `client_key`, `tenant_id`.

**`artifacts` (`models.py:123`):**
- `session_id`, `ordinal`, `phase_id`, `name`, `primitive`, `text`, `contributors` (JSON), `contributors_ok`, `contributors_total`, `phase_ok`.
- A v2 **descarta** `contributions` (as contribuições cruas por lente) e `artifact` (o nome do trilho) ao gravar (`_para_v1`, l.167).

**`chat`:** `session_id`, `ordinal`, `role`, `text`.

**Ciclo de status:** `create_session` (`running`) → `set_status` (`done`, `error`, `interrupted`, `awaiting`). No boot, `store.reconcile_interrupted` (`main.py:103`, `store.py:56`) marca as sessões `running` órfãs como `error`.

O status interno do runner (`SessionResult.status`: `running`, `paused`, `degraded`) **não é persistido**. A rota grava `done`; o sinal de degradação fica em `deliverable.degraded` e em `data.degradacao`.

**Estado em memória:**
- `session_live` (`src/session_live.py`): `hitl`, último `plan`, último `progress`;
- `events.broker` (`src/events.py`): uma `Queue` por assinante;
- `v2/engine/cancel._requested`;
- `_session_gate`: `BoundedSemaphore(MAX_CONCURRENT_SESSIONS)`, em `routes/sessions.py:41`.

---

## 2. Fluxo de execução: motor v2 (`v2/engine/runner.py`)

### 2.1 `CrewRunner.__init__` (l.839)

- `self.provider = get_llm_provider()`: o provider das fases (`llm/provider.py:1364`). É `OpenAICompatProvider` para azure, openai, groq ou ollama, `AnthropicProvider` ou `StubProvider`.
- `self.synth_provider = get_synth_provider()` (l.1607). Herda o stub se o provider das fases for stub.
- `max_workers = config.MAX_WORKERS` (`CREW_MAX_WORKERS`, default 1; o `.env.example` usa 4).

### 2.2 `run()` (l.1164)

1. `loader.load_squad(slug)` lê `crew_data/squads/<slug>.yaml` ou `<slug>/manifest.yaml`; `loader.load_recipe(squad.recipe)` lê `crew_data/engine/session-recipes/<slug>.md`, só o frontmatter.
2. `_abre_a_sessao` (l.918):
   - `loader.load_agent` por membro (`library/agents/<slug>.md`, corpo = persona);
   - `_build_dossiers` (l.1654) resolve o dossiê por agente com `dossier.resolve`;
   - guarda `_dossier_binds` e `_session_roles`;
   - registra os eventos de auditoria `session_start` e `dossier`.
3. Retomada: `_prior_das_feitas` (l.1086) semeia `result.artifacts` e o `prior_blocks`.
4. Para cada `phase` da receita:
   - pula se já está em `done_ids`;
   - **cancelamento:** `_raise_if_cancelled()` (l.1227);
   - `_executa_fase` (l.1104).
5. Monta o prior do entregável com `_compose_prior(todos os blocos, direct=PRIOR_DIRECT_SYNTHESIS=3)` (l.1259) e chama `_monta_o_entregavel` (l.1005).
6. Auditoria `session_end` e retorno do `result`.

### 2.3 `_executa_fase` (l.1104): montagem do prior

1. `direct = phase.inject_direct` ou, se ausente, 3 na síntese e 1 nas demais.
2. `_prior_blocks_for` (l.1673) filtra pelos ids de `inject.prior`. Sem declaração (ou sem casamento), entram todos.
3. `_compose_prior(blocos, direct, record=inject.record)` (l.430):
   - os últimos `direct` blocos entram inteiros, com teto de `PRIOR_DIRECT_MAX_CHARS` = 8000;
   - se `inject.record` estiver ligado, entra o registro verbatim; senão, o cabeçalho;
   - os anteriores entram resumidos por `_resumo` (cabeçalho do record, ou bloco `## Resumo`, ou recorte inicial), com teto de `PRIOR_SUMMARY_MAX_CHARS` = 3500.
   - Formato: `"## {nome}\n{corpo}"`, unidos por `\n\n`.
4. `_run_phase` (l.1604), timing `phase_total`, `on_phase(artifact)`. O primeiro artefato da sessão vira `_briefing_text`.
5. Gate: `gate_pause` é None na v2, então nunca pausa.

### 2.4 `_run_phase` (l.1604): despacho por primitiva

**a) `frame-challenge`** (`_fase_de_orquestrador`, l.1500)
- Uma chamada do orquestrador via `_orch_artifact` → `_orch_call`.
- O artefato tem `contributors=[orchestrator_title]`.

**b) `synthesis`** (l.1514)
- Uma chamada do orquestrador, com o prior inteiro (já limitado por `_compose_prior`).

**c) `round-robin`** (`_run_round_robin`, l.2502)
- Sequencial: para cada rodada (`phase.rounds`, default `["rodada única"]`) e cada membro, chama `_uma_fala` (l.2446).
- Cada fala é uma chamada `provider.complete(_agent_system(...), user, max_tokens=_spawn_max_tokens())` dentro de `medindo(OP_ROUND_ROBIN)`.
- O transcript acumula; no fim, o orquestrador consolida.
- Fail-soft: uma lente que falha vira o texto `"_(contribuição indisponível: …)_"`.
- **Não há checagem de cancelamento dentro das rodadas.**

**d) Fase com participantes**
1. `_resolve_members` (`participants` ou `"all"`); sem membros, tenta `_binda_synthesizer` (l.1530), que binda o `squad.synthesizer` com papel `synthesizer`.
2. Ainda sem membros → `_consolida_sem_membros` (l.1570): uma chamada do orquestrador.
3. Com membros → `_spawn` (l.2405): `ThreadPoolExecutor(max_workers)` sobre `one_medido`. Cada thread checa cancelamento e abre `medindo(OP_SPAWN)`.
4. `_uma_lente` (l.2321), por lente:
   - **cancelamento** (l.2330);
   - `units = _phase_units`: `units:` da receita, senão 1 ou `UNITS_PER_SPAWN`=5;
   - `task = phase.tasks[role]` ou `_GENERIC_TASK[primitiva]` ou `_DEFAULT_TASK`;
   - `provider = _provider_for(phase.id)`;
   - `_material_da_lente` (l.2055) escolhe o material:
     - **caminho de ferramenta** quando `CREW_SPAWN_TOOLS != off` e `provider.supports_tools()` (True no OpenAI-compat): `toolbox.build(...)` gera um catálogo e as tools `abrir_dossie` / `abrir_metodo`;
     - **senão, pré-injeção**: dossiê (já resolvido, ou re-resolvido com `inject.dossier: N`) seguido do bloco de métodos (`methods.resolve` filtrado pelo modo da primitiva). O dossiê vem antes dos métodos para favorecer o cache de prefixo.
   - `meu_prior = _slice_lens(prior, role, papéis)` quando a fase declara `inject.lens`: remove os blocos `### Nome (outro-papel)`.
   - `user = base + _output_contract(...)`; `system = _agent_system(persona, language, context, word_cap, mode, posture)`.
   - `_ctx_estruturado` (l.2112): só na `converge-decision-matrix`, com `CREW_PHASE_JSON_SCHEMA != off` e `supports_json_schema()`. Monta `structured.build_matrix_ctx` com `response_format` json_schema strict.
   - `_chama_a_lente` (l.2180):
     - `maxt = _spawn_max_tokens(word_cap)`, que é `min(LLM_MAX_TOKENS, cap*3*1.4)`, ou None quando cap=0;
     - se estruturado: `_tenta_estruturado` → `_spawn_structured` (l.2014), com `maxt*1.25`, via `complete_tools(..., response_format)` ou `complete(..., response_format)`, seguido de `structured.render_matrix`. Se falhar, refaz no contrato de texto;
     - texto: `_chama_em_texto` (l.2167) com `complete_tools(tools, dispatch, max_rounds=SPAWN_TOOL_ROUNDS=4, force_first=SPAWN_TOOLS_FORCE=True)` ou `complete`;
     - qualquer exceção passa por `raise_if_terminal` (que sobe `ProviderUnavailable` em quota, chave inválida, 401/403) ou vira contribuição indisponível com `ok=False`.
   - `_registra_a_lente`: timing `spawn` (marca `degenerado` se a resposta tem menos de 150 chars) e auditoria `spawn` (system, user, output, dossiê, métodos, catálogo).
5. `_texto_da_fase` (l.1585) decide o artefato pelo `consolidate:` da fase:
   - `none`: `_compile_record(contribs)`, sem LLM; o texto é `"### Nome (papel)\n{texto}"` por lente.
   - `record`: `_consolidate_record` (l.2868). O orquestrador escreve só o cabeçalho; o artefato fica `cabeçalho + "\n\n## Registro das contribuições (na íntegra)\n\n" + registro`.
   - `transpose`: `_transpose_units` (l.264) reagrupa os `### G1…` por unidade em código; o orquestrador escreve o resumo e os campos de nível de fase; `_merge_transpose` costura tudo. Se nenhuma lente usou `###`, cai no modo `synthesize`.
   - `synthesize` (default): `_consolidate` (l.2667), uma chamada do orquestrador com tudo.
   - Em todos os modos, o contexto da consolidação recebe `Desafio`, `Briefing da sessão` (enquadramento limitado a `ORCH_SECTION_MAX_CHARS`) e, se a fase declara `inject.record`, as "Unidades da fase anterior" (prior limitado a `ORCH_CONTEXT_MAX_CHARS`). As contribuições entram por `_join_contribs` (l.2586), cada uma com fatia de `max(SECTION, CONTEXT/n)`.

**`_orch_call` (l.2987)**
- `system = _ORCH_SYSTEM.format(...) + _squad_system_extras(squad)`.
- `provider.complete(system, user)`, sem `max_tokens` (vale o `LLM_MAX_TOKENS` do provider), dentro de `medindo(OP_ORCHESTRATION)`.
- Fail-soft: devolve `"_(consolidação indisponível: …)_"` com `ok=False`. Erro terminal sobe.

### 2.5 Entregável (`_monta_o_entregavel`, l.1005 → `deliverable.build_deliverable`, `v2/engine/deliverable.py:3728`)

**1. `verify_fn = _build_verify_fn(...)` (l.1293)**, só se `quality_gate.enabled` no manifesto:
- `rubric = _load_rubric(slug)`: `library/knowledge/methods/{slug}.md`, sem frontmatter;
- `judge = _judge_provider`: `build_provider(qg.judge_model)` (ex.: `openai:gpt-5.4`), ou o provider de síntese;
- `samples = CREW_GATE_SAMPLES` ou `qg.samples`;
- corpus de grounding = `_corpus_do_grounding(artifacts)`, com cabeçalhos `"{artifact}.md — {nome}"`.

**2. `build_deliverable`:**
1. Template `recipe.readout_template` (ex.: `library/visual-artifacts/readout-opportunity-committee.html`) mais o contexto de exemplo `<template>.context.json`, que funciona como **schema**. Sem template, devolve None e o readout vira o markdown da última síntese ou do último artefato; a verificação ainda roda sobre esse texto, sem reparo.
2. `fragments = _fragmentos_do_exemplo` (l.3537): um fragmento por chave de topo dict/list do exemplo; os escalares (ex.: `titulo`, `contexto_uma_linha`) vão juntos num único fragmento. Chaves `_*` são ignoradas.
3. `capped_prior = _cap_prior(prior, nomes das fases)` (l.292): teto por seção `SYNTH_PRIOR_SECTION_MAX_CHARS` e total `SYNTH_PRIOR_MAX_CHARS`, com redistribuição.
4. **Onda 1**: fragmentos com `decisao` ou `conceitos`, via `_run_wave` (l.3295), um pool de até 4 threads.
5. Calcula o vencedor com `_winner_name`.
6. **Onda 2**: os demais fragmentos, com `extra=winner_extra`.
7. Cada fragmento passa por `_structure_fragment` (l.2568):
   - `_section_prompt(challenge, fragment, prior focado, members, extra)`;
   - `synth_provider.complete(_SYNTH_SYSTEM, prompt)` dentro de `medindo(OP_SYNTHESIS)`, **sem `response_format`**;
   - `_extract_json` e `_pick_fragment`;
   - **2 tentativas** (`_SYNTH_RETRIES=1`).
   - O prior focado vem de `_focused_prior` (l.2756) segundo `_SECTION_SOURCES` (l.2635); por exemplo `titulo` e `contexto_uma_linha` recebem `frame-challenge` + `synthesis`.
8. `_finaliza` (l.2811), toda determinística: coerção ao schema, reconciliação da matriz (totais, ranking, vencedora), cards de conceito, recomendação, legenda de clusters G#, enums da grade de crise e normalização (campo vazio vira `"não disponível"`, com lista de `missing`).
9. **Título:** não existe chamada própria para o título. `titulo` é um campo escalar do `context.json`. No opportunity-committee o valor-guia é *"Título curto e neutro do tema da sessão (4 a 8 palavras). Nomeie o assunto ou a tendência de origem; não repita a pergunta literal."* Ele é preenchido no fragmento de escalares, com o prior focado em `frame-challenge` + `synthesis`.
10. `_repara_headline` (l.3625): se `sintese.nome_da_recomendacao` difere do vencedor, re-estrutura `sintese` e `plano` uma vez.
11. Fallbacks item a item, cada um uma chamada por item, em série:
    - `_ensure_decisao` (l.3037): linha a linha da matriz, até 6;
    - `_ensure_parity` (l.3154): um card por conceito faltante;
    - `_ensure_matriz_parity` (l.3260): uma linha por lente na matriz de impacto da receita de crise.
12. `_roda_o_gate` (l.3666):
    - três dentes em código: `_matrix_integrity_defect`, `_mapa_integrity_defect` e `_fonte_defect` (uma `[fonte: X]` que não foi injetada ou aberta, ou que não existe);
    - juiz: `verify_fn(_projection(meta, analysis), _extract_claims(analysis))`. A projeção é o JSON da análise por seção mais `_legenda_da_matriz`; no máximo 10 claims;
    - se reprovar (`fail`, item `alta` ou algum dente), `_talvez_reparar` (l.3484) roda **um único** reparo: `_run_wave(todos os fragmentos, extra="Um verificador independente apontou correções OBRIGATÓRIAS…")`, depois `_reconfere` (fallbacks de novo, dentes de novo, juiz de novo);
    - se ainda reprovar → `degraded_reason="reprovado no quality-gate: …"`; se o veredito não for pass nem pass-com-ressalvas → `"quality-gate indisponível: entregável não verificado"`.
13. `_degradacao` (l.3599) marca degradado por: estruturação que falhou, fase com `phase_ok=False`, painel incompleto ou motivo do gate.
14. `_contexto_do_template`: `meta`, `**analysis`, `fontes` (inventário navegável), `avisos_deterministicos` (sizing), `degradacao`, `verificacao`.
15. Render Jinja (`autoescape`, filtros `clean_refs` e `committee_order`) → `Deliverable(html, degraded, degraded_reason, panel_ok, panel_total, missing_slots, data=context)`.

**3. `verify_deliverable` (`v2/engine/verification.py:961`):**
1. As dimensões do enum são as 6 canônicas mais as da tabela da rubrica.
2. `rf = _response_format(dims)` (json_schema strict) quando `CREW_GATE_JSON_SCHEMA != off` e o juiz anuncia suporte. Há um prompt `user` estruturado e outro em texto.
3. `_colhe_amostras`: `samples` vezes, com `temperature` 0.0 (ou 0.3 se houver mais de uma amostra). **Atenção:** com modelo gpt-5/o-series, `temperature` não é enviada.
   - `_pede`: se o juiz recusar o schema, cai no texto;
   - uma releitura por verificação quando o JSON vem ilegível.
4. `_rebaixa_acusacao_sem_lastro`: item `alta` cuja citação não se confere no entregável vira `media`.
5. Voto majoritário (`_consolida_amostras`) e severidade por dimensão vinda da rubrica.
6. `_aplica_grounding` → `ground_claims`: **uma chamada extra** (`OP_GROUNDING`, temperatura 0) com os artefatos da sessão. Cada claim `sem-lastro` vira item `alta`, ou `media` se o corte do corpus escondeu a evidência.
7. `derive_verdict` (l.105): item `alta` → fail; dimensão em falha com severidade `alta` → fail; qualquer ressalva → pass-com-ressalvas; tudo ok → pass.

### 2.6 Resumo de concorrência, retentativas, limites e cancelamento (v2)

**Concorrência**
- Lentes de uma fase: `ThreadPoolExecutor(CREW_MAX_WORKERS)`.
- Ondas do entregável: até 4 threads.
- Fallbacks por item: em série.
- Sessões simultâneas: `CREW_MAX_CONCURRENT_SESSIONS`.

**Retentativas**
- SDK: `max_retries=CREW_LLM_MAX_RETRIES`.
- Fragmento do entregável: 2 tentativas.
- Juiz: 1 releitura.
- Laço de ferramentas: 4 rodadas mais uma chamada final sem tools.
- Caminho estruturado: falha → refaz em texto.
- `tool_choice=required` recusado → modo livre.

**Timeouts e tetos**
- Fases: `CREW_LLM_TIMEOUT`; síntese: `CREW_SYNTH_TIMEOUT`.
- `max_tokens`: `LLM_MAX_TOKENS` e `SYNTH_MAX_TOKENS`.
- Com gpt-5/o-series vira `max_completion_tokens`, sem temperatura (`provider.py:929`).

**Pontos de cancelamento**
- Entre fases: l.1227.
- Antes de cada lente: l.2330 e l.2431.
- **Não há checagem** em round-robin, consolidação nem no entregável/gate.

**Erros terminais**
- `raise_if_terminal` em spawn, round-robin, orquestrador e estruturação → `ProviderUnavailable` → sessão `error`.
- No gate, não: lá a falha só degrada o entregável.

### 2.7 v1 (`engine/runner.py`): diferenças em relação à v2

**Fluxo**
- `run(bundle, …)` (l.266) recebe tudo do banco.
- O prior é string concatenada `"\n\n## {nome}\n{texto}"` mais `## Ajuste do facilitador (substitui o acima)` (`_bloco_do_prior`, l.129). Limitado por `_cap_context` (por seção e no total) no spawn e na síntese.
- Gate HITL: pausa quando `phase.gate` e o hitl estão ligados.
- Cauda `_cauda` (l.374):
  1. `_quality_verdict` **antes** do entregável, sobre o **prior** (e não sobre a projeção), com `provider.structured(system, user, VerdictPayload)`; usa o synth provider, sem grounding e sem reparo;
  2. `build_deliverable` (`engine/deliverable.py:660`): um fragmento por chave, pool de 4, 2 tentativas, coerção e normalização, render via `DictLoader` com os templates vindos do banco (`crew_visual_artifacts`).

**O que a v1 não tem**
- Dossiê "declared", métodos, ferramentas, `structured`, contrato de saída, modos `record`/`transpose`/`none`, reparo, dentes determinísticos.
- Cancelamento e status `interrupted`.
- `raise_if_terminal`: tudo é fail-soft.
- Spawn: dossiê legado (pasta inteira, com cap) e `_agent_system` simples.

**Observabilidade**
- `run_trace` (v1).
- Progresso com `elapsed_s` e heartbeat `activity:"generating"`.
- O plano inclui as fases sintéticas `__quality_gate__` e `__deliverable__`.

---

## 3. Prompts (texto literal; `{x}` = valor injetado, `[se …]` = trecho condicional)

### 3.1 Regra comum: `NO_DASH_RULE` (`llm/provider.py:522`)
```
Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```
Toda saída passa ainda por `_sanitize` (l.163): remove `<think>`, desembrulha a cerca de documento e troca `—` por `, `.

### 3.2 v2: system do orquestrador (`runner.py:483` `_ORCH_SYSTEM` + `_squad_system_extras`, l.761)
```
Você é o {squad.orchestrator_title}, que conduz uma sessão de trabalho com um time de especialistas e escreve em {squad.language}. Sintetize com fidelidade, mas SEM amaciar: preserve o que cada lente trouxe de mais específico, concreto e contundente (exemplos, números, táticas, discordâncias reais). Corte platitude e generalidade: se uma frase serviria para qualquer projeto, ela não entra. Não invente além do que o time trouxe. Preserve as tags [fonte: …] e [premissa: …] junto de cada dado que as carrega — elas são o lastro do dado, nunca as remova nem as separe dele. EXCEÇÃO: em célula de tabela numérica vai SOMENTE o número; a tag fica na justificativa em texto, nunca dentro da célula. Nunca escreva tag vazia ('[premissa]:') como rótulo. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.[se squad.context:]

Contexto do domínio deste time:
{squad.context}[se squad.posture:]

Posturas sempre ativas deste time:
- {posture[0]}
- {posture[1]}…
```

### 3.3 v2: system da lente (`runner.py:695` `_agent_system`)
A persona passa antes por `_strip_declarations` (l.688): sai o comentário HTML, saem as **tabelas** de `## Seus dossiês` e `## Seus instrumentos` e o próprio título da seção, mas a prosa da seção fica.
```
{persona limpa}[se context:]

Contexto do domínio desta sessão:
{squad.context}[se posture:]

Posturas sempre ativas deste time:
- {p}…

Escreva em {language}, com qualidade de especialista:
- Seja concreto: mecanismos reais, exemplos nomeados, números/estimativas quando couber, táticas acionáveis.
- Proibido floreio e platitude. Se uma frase serviria para qualquer desafio ('é importante alinhar stakeholders', 'garantir qualidade'), corte-a.
- Fique 100% na sua lente: não seja equilibrado nem cubra todos os lados; seu valor é o ângulo afiado.
{GROUNDING_DIVERGENCE_RULE se mode=='divergence', senão GROUNDING_TAG_RULE}{depth}- Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```
`depth` com `cap > 0` (cap = `_phase_word_cap`: `budget:` da fase, ou `budget_per_unit × units`, ou `CREW_SPAWN_WORD_CAP`):
```
- Responda em até ~{cap} palavras: cada frase deve mudar uma decisão; corte contexto que o time já tem.
- Esse teto é orçamento: distribua-o entre os itens que a tarefa pede, para caberem TODOS. Prefira cada item mais curto a entregar os primeiros completos e faltar com os últimos, e sempre feche o raciocínio, nunca pare no meio de uma frase.
```
`depth` com `cap == 0`:
```
- Profundidade sobre brevidade: 3 pontos densos e específicos valem mais que 8 genéricos.
```
`_GROUNDING_TAG_RULE` (l.501):
```
- Todo dado específico que você escrever (número, valor monetário, percentual, data, norma ou regulação, valuation, base de clientes, métrica de player nomeado) leva uma tag inline IMEDIATAMENTE APÓS o dado: [fonte: {arquivo/registro de onde veio}] quando tem origem no seu dossiê ou nos registros da sessão, ou [premissa: {base da suposição}] quando é estimativa sua. Dado específico sem tag é falha de output; plausibilidade não substitui rastreabilidade. Nunca use nome de fase como fonte.
```
Aqui as chaves `{…}` são literais: fazem parte do texto enviado.

`_GROUNDING_DIVERGENCE_RULE` (l.518):
```
- NÃO pontue a ideia com tags inline: aqui você está propondo, não reportando. Se um campo do formato pedir o embasamento, é nele que entram o dado e a origem ([fonte: …] do seu dossiê, ou [premissa: …] quando a base é sua). Ideia sem lastro é legítima nesta fase — declare-a como aposta em vez de vesti-la de fato.
```

### 3.4 v2: user da lente (`runner.py:2351` base + `_output_contract`, l.1791)
```
Desafio: "{challenge}".

{material}Registros das fases anteriores:
{meu_prior ou '(nenhum ainda)'}

Sua tarefa nesta fase ({phase.name}): {task}{contrato de saída}
```
**`task`:** `phase.tasks[role]` (da receita), senão `_GENERIC_TASK` (l.535), senão `_DEFAULT_TASK`:
- parallel-inquiry: `Analise o desafio pela sua lente. Entregue conclusões concretas e específicas a ESTE caso — nada que sirva para qualquer desafio.`
- parallel-diverge: `Gere ideias ousadas e específicas pela sua lente. Para cada uma, o mecanismo concreto de como funciona — não só o rótulo. Crítica suspensa.`
- anonymous-peer-review: `Critique as ideias dos registros pela sua lente: para cada uma, COMO exatamente ela falha (modo de falha concreto) e uma mitigação específica.`
- round-robin: `Apresente sua posição pela sua lente, com o argumento concreto que a sustenta.`
- converge-decision-matrix: `Monte a matriz de decisão grade-completa: TODAS as ideias finalistas (>=3 quando houver opções distintas reais) nas linhas x TODOS os critérios-guia nas colunas. Pontue cada célula de 1 a 5 com justificativa de 1 linha; total de cada ideia = score normalizado de 0 a 100, isto é round(100 × Σ células / (5 × nº de critérios)), todos os critérios com o mesmo peso (com `peso` numérico declarado no formato, total = Σ (nota × peso)). Para CADA ideia dê também impacto (0-100) e viabilidade (0-100) derivados das notas. Ordene por total e recomende a vencedora com o porquê específico. Se só há um conceito real, diga isso em vez de encenar comparação.`
- converge-cluster: `Organize as ideias dos registros anteriores em clusters temáticos nomeados (rótulo curto + as ideias que agrupa), sem julgar o mérito ainda. Preserve as ideias mais distintas e contrastantes; não funda tudo num bloco genérico.`
- `_DEFAULT_TASK`: `Contribua para esta fase pela sua lente, de forma concisa e específica.`

**`material` na pré-injeção:** `{bloco de dossiê}\n\n{bloco de métodos}\n\n`.

Bloco de dossiê no modo declared (`dossier.py:255` `_header` + slices):
```
Seu dossiê (base factual desta lente). Estas são as ÚNICAS fontes que você pode citar em [fonte: …]:
- {dossie/arq.md}, {dossie/arq2.md} — {coluna "Para que serve" do card}
…
Fora desta lista, declare premissa explícita — não cite fonte que você não recebeu.

### {arquivo.md}
{corpo da slice sem comentário HTML e sem as chaves dossier/slice do frontmatter, com teto de DOSSIER_FILE_MAX_CHARS}

### {arquivo2.md}
…
```
O total por agente é limitado a `DOSSIER_AGENT_MAX_CHARS` (100000).

Moldura do modo legacy (`runner.py:2093`):
```
Seu dossiê (base factual desta lente; ancore afirmações setoriais nele e declare premissa explícita quando ele não cobrir o dado):
{pasta inteira concatenada, INDEX.md primeiro}
```

Bloco de métodos (`methods.py:191` `_header` + cards):
```
Seu repertório de métodos[ para o modo desta fase ({mode})]. Escolha o que melhor serve à tarefa (pode ser mais de um) e EXECUTE-O de fato, não o descreva:
- {slug}: {para que serve}
…
Ao final do output, numa linha isolada: 'método-usado: <slug>' (ou 'método-usado: nenhum' se nenhum ajudou).

### {slug}
{card de library/knowledge/methods/{slug}.md sem frontmatter, com teto de 6500}
```
O total é limitado a `METHOD_AGENT_MAX_CHARS` (9000).

**`material` no caminho de ferramenta** (`toolbox.py:312`):
```
Material disponível para esta tarefa. Nada dele está neste prompt: você abre o que precisar, uma chamada por item, antes de responder. O que você NÃO abrir não pode ser citado como fonte — nesse caso declare premissa explícita.

Seu dossiê (até {N} aberturas nesta fase). Abra pela ferramenta `abrir_dossie` o que a tarefa exigir, e só isso:
- `{dossie/arq.md}`, `{…}` — {para que serve}

Seu repertório de métodos[ para o modo desta fase ({mode})] (até {M} aberturas). Abra pela ferramenta `abrir_metodo` o que melhor servir à tarefa e EXECUTE-O de fato, não o descreva:
- `{slug}` — {para que serve}
Ao final do output, numa linha isolada: 'método-usado: <slug>' (ou 'método-usado: nenhum' se nenhum ajudou).
```
Definição das tools (`toolbox.py:54`, formato OpenAI function, `enum` fechado):
- `abrir_dossie`
  - description: `Abre uma slice do seu dossiê e devolve o conteúdo integral. Chame ANTES de afirmar qualquer coisa factual sobre o setor: só o que você abrir pode ser citado em [fonte: …].`
  - parâmetro `arquivo`: `Referência da slice, no formato 'dossie/arquivo.md' do catálogo.`
- `abrir_metodo`
  - description: `Abre o card de um método do seu repertório e devolve o passo a passo. Chame quando quiser EXECUTAR o método, não para citá-lo.`
  - parâmetro `metodo`: `Slug do método, exatamente como aparece no catálogo.`

Respostas do `dispatch` (l.104–172):
- `'{chave}' não está no seu catálogo. Abra apenas o que foi listado.`
- `'{ref}' já foi aberto nesta tarefa — o conteúdo está acima.`
- `Você atingiu o número de aberturas de dossiê desta fase. Trabalhe com o que já abriu e declare premissa explícita para o resto.`
- `'{ref}' está declarado no seu card mas não existe no acervo.`
- `'{ref}' não cabe no que resta do seu orçamento de leitura. Escolha uma slice menor ou siga com o que já abriu.`
- `'{slug}' não está no seu repertório para esta fase.`
- `Você atingiu o número de aberturas de método desta fase.`
- `'{slug}' não cabe no que resta do seu orçamento de leitura.`
- `Ferramenta desconhecida: {name}.`

**Contrato de saída** (`_output_contract`, l.1898; só aparece se a fase declara `fields.per_unit`):
```


Formato da saída (obrigatório).[ {quantos}] {estrutura}{cabecalho}{linhas}
Tudo entre <> é instrução do que escrever ali: substitua pelo conteúdo, nunca copie o texto do <> nem o nome do campo.
{bloco_exemplo}Até ~{budget_por_unidade} palavras por {unidade}. Se um campo não tiver base, escreva 'não disponível' — nunca invente.
Cada {unidade} tem de se sustentar POR SI SÓ, para quem não leu as fases anteriores: nomeie o que citar (o dado, o público, o mecanismo) em vez de apontar para ele ('o problema acima', 'esse público', 'o dado citado').{phase_level_tail}
```
Peças do contrato:
- `unidade`: `unit:` da fase, senão `_UNIT_LABEL[record_unit]` (item→ideia, group→grupo, idea→ideia, concept→conceito, participant→lente, session→registro), senão `bloco`.
- `estrutura` quando units ≤ 1: `Escreva SÓ estes campos, nesta ordem, sem parágrafo de introdução e sem conclusão:\n`
- `estrutura` quando units > 1: `Um bloco por {unidade}, sem parágrafo de introdução, sem conclusão e sem texto entre os blocos:\n`
- `cabecalho` (só multi): `### <{nota do 1º campo ou nome dele}>\n`.
- `linhas`: `**{campo}:** <{nota}>` ou `**{campo}:** <…>`.
- `quantos` (`_quantos_blocos`, l.798):
  - divergência com units > 1: `Produza exatamente {units} {plural}.`
  - `units_from: prior`: `Um bloco para CADA {unidade} que chegou das fases anteriores, todos, na ordem em que aparecem lá. Não pule nenhum, não funda dois e não invente um {unidade} novo. O orçamento de palavras desta fase foi dimensionado para {units} — se chegarem mais, encurte cada um para caberem todos.`
  - outros casos com units > 1: `NÃO existe número-alvo de {plural} neste formato: quantos são é conclusão sua, tirada do material — a não ser que a tarefa desta fase declare uma quantidade, e aí vale a dela. Se o material render poucos, sobra orçamento; se render muitos, encurte cada {unidade} para caberem TODOS. Nunca funda {plural} distintos nem invente um para bater um número.`
- `bloco_exemplo` (se `fields.example`):
  ```
  Exemplo só de FORMATO, de outro setor, para você ver a disposição dos campos. O conteúdo não serve para esta sessão e não pode ser reaproveitado, nem reescrito com outras palavras:
  <exemplo>
  {example}
  </exemplo>
  Nada de dentro de <exemplo> pode aparecer na sua resposta: nem o público, nem as palavras, nem o desenho das frases. Se um trecho seu puder ser lido como paráfrase do exemplo, refaça.
  ```
- `phase_level_tail` (`consolidate: none`, um único participante, `phase_level` declarado):
  ```

  Depois de TODOS os blocos, e só depois deles, feche com os campos de nível de fase, um por seção, com o título legível derivado do nome do campo ('como_podemos' vira '## Como podemos'):
     - {campo}: {nota}
  Esta lista é exaustiva: nada além dela pode vir fora dos blocos.
  ```

**Contrato estruturado da matriz** (`structured.py:154`; substitui o contrato de texto: `user = base + contract`):
```


Formato da saída (obrigatório). Responda SÓ com o JSON do schema pedido, nada fora dele. Um item em `conceitos` para CADA conceito que chegou das fases anteriores, todos, na ordem em que aparecem lá. Não pule nenhum, não funda dois e não invente um conceito novo. O orçamento de palavras desta fase foi dimensionado para {units} — se chegarem mais, encurte cada um para caberem todos.
[se a task contém ELIMINADO:]Conceito eliminado entra SÓ em `eliminados` (nome + motivo) e fora de `conceitos` — eliminado não recebe nota.
As linhas de marcador da tarefa ('NOTA …'[ e 'ELIMINADO …']) serão geradas pelo motor a partir dos campos do JSON: preencha os campos, não escreva as linhas.
Até ~{per_unit_words} palavras por conceito. Se um campo de texto não tiver base, escreva 'não disponível' — nunca invente.
Cada conceito tem de se sustentar POR SI SÓ, para quem não leu as fases anteriores: nomeie o que citar (o dado, o público, o mecanismo) em vez de apontar para ele ('o problema acima', 'esse público', 'o dado citado').
```
Schema (l.111–152): `name = "pontuacao_{role}"`, `strict: true`.
- `{conceitos: [item]}` mais, opcionalmente, `eliminados: [{nome, motivo}]`.
- `item` tem os campos `per_unit` do papel: `score*` é inteiro de 1 a 5; `impacto`/`esforco` é `{valor: int 0-100, justificativa: str}`; o resto é string.
- `description` de cada campo = `field_notes`.
- Os rótulos de NOTA são derivados do regex `NOTA\s+(…)\s+—` sobre a task.
- O render (`render_matrix`, l.240) produz `### {nome}\n**campo:** v…`, depois as linhas `NOTA {label} — {nome}: {n}` e as linhas `ELIMINADO — {nome}: {motivo}`.

### 3.5 v2: user do orquestrador por caso

**Enquadramento** (`runner.py:1504`):
```
Enquadre o desafio num briefing curto e específico para o time: o problema real (não a versão genérica), o resultado buscado, e 2-3 hipóteses ou tensões iniciais concretas.{phase_guidance}

ABRA com uma seção '## Resumo' de no máximo 120 palavras, em texto corrido: o enquadramento em uma passada, suficiente para quem só ler isso conseguir trabalhar em cima. Depois dela, o briefing em si. Isto é um ENQUADRAMENTO, não o readout final e não um registro de sessão: não reproduza a estrutura do documento de entrega (mapa de oportunidades, mapa de riscos, recomendação executiva), não liste nem ordene soluções e não decida nada que o time ainda vai produzir. Fica em torno de 400 palavras.

Desafio: "{challenge}".
```
`{phase_guidance}` (`_phase_guidance`, l.2556) = `" Orientação de condução: {orch_task}"` + `" Modo desta fase: {variant}."`, quando existem.

`_orch_task` (l.2543): no modo autônomo usa `tasks.orchestrator_auto`; se a fase tem gate e não há `orchestrator_auto`, usa `_AUTO_GATE_GUIDANCE`; nos demais casos usa `tasks.orchestrator`.
```
Modo autônomo, sem usuário presente para responder: derive o resultado desta fase diretamente do desafio e dos registros anteriores, em uma única passada. Não faça perguntas, não proponha turnos de conversa e não aguarde confirmação.
```

**Síntese** (l.1515):
```
Sintetize a sessão num readout final DECISIVO e concreto para o cliente: a recomendação vencedora com o racional específico, os trade-offs reais, riscos nomeados e próximos passos acionáveis (quem faz o quê). Evite generalidade — se uma frase serviria para qualquer projeto, corte.{phase_guidance}

Registros:
{prior ou '(vazio)'}
```

**Fase sem membros** (l.1578):
```
{orch_task ou _ORCH_PHASE[prim] ou "Consolide os registros anteriores para esta fase."}[ Modo desta fase: {variant}.]

ABRA o registro com uma seção '## Resumo' de no máximo 120 palavras, em texto corrido: o que esta fase concluiu, suficiente para quem só ler isso conseguir trabalhar em cima. Depois dela, o registro completo.

Registros:
{prior ou '(vazio)'}
```
`_ORCH_PHASE["converge-cluster"]` = `Organize as ideias dos registros anteriores em clusters temáticos nomeados, sem julgar o mérito ainda.`

**Contexto comum às consolidações** (l.2678–2714):
```
Desafio: "{challenge}".

Briefing da sessão (o enquadramento a que estas lentes reagem):
{briefing}

[se inject.record:]Unidades da fase anterior (o objeto desta fase; as lentes abaixo as detalham e as citam por id, nunca as repetem na íntegra):
{prior com teto de ORCH_CONTEXT_MAX_CHARS}

```
`joined` (`_join_contribs`) = `### {agent_name} ({role})\n{texto com teto}` unidos por `\n\n`.

`_no_verdict_rule` (vazio quando `mode == convergence`; como as primitivas não existem no disco, hoje entra **sempre**):
```
Esta fase REGISTRA, não decide: não ranqueie, não elimine, não recomende, não eleja vencedor nem trate um item como já escolhido. Divergência entre as lentes é resultado, não problema a resolver: registre-a como divergência. A escolha é de outra fase, com outro método. 
```

**`consolidate: synthesize`** (`_consolidate`, l.2731):
```
{contexto}Fase: {phase.name}.{phase_guidance} Consolide as contribuições abaixo num registro único em markdown, PRESERVANDO o que cada lente trouxe de mais específico e afiado (exemplos, números, táticas, discordâncias). Não suavize em resumo genérico nem repita platitude. Não invente além do que veio. {no_verdict_rule}ABRA o registro com uma seção '## Resumo' de no máximo 120 palavras: o que esta fase concluiu, em texto corrido, suficiente para quem só ler isso conseguir trabalhar em cima. Depois dela, o registro completo. Este é um registro INTERMEDIÁRIO de fase, não o readout final: não reproduza a estrutura do documento de entrega (brief, mapas, recomendação executiva), não repita o briefing e não abra seção que esta fase não produziu. NÃO comente o processo nem a qualidade do insumo: nada de 'material truncado', 'pendências para fechar a fase', 'não encerrar', pedido de reenvio ou avaliação de completude. Registre o que veio; a checagem de qualidade é de outra etapa. PRESERVE A AUTORIA: mantenha os cabeçalhos '### Nome (papel)' exatamente como aparecem nas contribuições — mesmos nomes, mesma grafia — e ao citar um ponto de uma lente, atribua-o a esse nome. Nunca mencione um especialista que não esteja entre os cabeçalhos abaixo.

{joined}
```

**`consolidate: record`** (`_consolidate_record`, l.2886):
```
{contexto}Fase: {phase.name}.{phase_guidance}

As contribuições das lentes desta fase estão abaixo. Elas serão gravadas NA ÍNTEGRA logo depois do que você escrever: não as reescreva, não as repita e não as resuma uma a uma.

Escreva SOMENTE o cabeçalho do registro:
1. Uma seção '## Resumo' de no máximo 120 palavras, em texto corrido: o que esta fase concluiu como um todo, com o que há de específico (nomes, números, discordâncias reais).
2. Uma seção '## Por lente' com UM parágrafo curto por contribuição abaixo, na mesma ordem e com o mesmo nome do cabeçalho dela ('**Nome (papel):** …'): o que só aquela lente trouxe, com o dado concreto que a sustenta. Nunca funda duas lentes num parágrafo, nem omita uma.
{phase_level_rule('3')}
{no_verdict_rule}Nada além disso: sem introdução, sem conclusão, sem comentário sobre a qualidade ou a completude do insumo, e sem reproduzir a estrutura do readout final (brief, mapas, recomendação executiva) — este é um cabeçalho de fase. Preserve as tags [fonte: …] e [premissa: …] de qualquer dado que você citar.

{joined}
```
`_phase_level_rule` (l.2612), sem `phase_level`:
```
3. Nada além disso. Esta fase não tem campo de nível de fase: não escreva seção de validação, de conferência, de decisão, de recomendação nem de próximo passo.
```
Com `phase_level`:
```
3. Só então, os campos de nível de fase que ESTA fase pede, um por seção, com o título legível derivado do nome do campo ('como_podemos' vira '## Como podemos'):
   - {campo}: {nota}
   Esta lista é exaustiva: nenhuma outra seção sua entra no registro. Se a orientação de condução acima fala do que as LENTES deviam entregar, ela já foi cumprida por elas — não vire isso em seção de validação, conferência ou checagem de formato.
```

**`consolidate: transpose`** (`_consolidate_transpose`, l.2830):
```
{contexto}Fase: {phase.name}.{phase_guidance}

Os {n} blocos desta fase, na ordem, são:
- {título 1}
…

As contribuições das lentes já estão reagrupadas por bloco e serão gravadas NA ÍNTEGRA: não as reescreva, não as repita e não as resuma.

Escreva SOMENTE:
1. Uma seção '## Resumo' de no máximo 120 palavras, em texto corrido: o que esta fase concluiu como um todo, com o que há de específico (nomes, números, discordâncias reais).
[se phase_level:]2. Depois do resumo, uma seção '## <id e nome>' para CADA um dos {n} blocos abaixo, na mesma ordem e com o id e o nome exatamente como aparecem lá. Dentro de cada seção, SÓ esta linha (**c:**) | SÓ estas linhas (**a:**, **b:**), uma por linha:
   - {campo}: {nota}
   Nada mais entra nessas seções: o texto das lentes já está gravado e será reinserido embaixo do que você escrever — não o copie e não o comente.

Tudo o que você escrever tem de se sustentar POR SI SÓ, para quem não leu as lentes: nomeie o que citar (o dado, o público, o mecanismo) em vez de apontar para ele ('o problema acima', 'esse público', 'o dado citado').

{no_verdict_rule}Nada além disso: sem introdução, sem conclusão, sem comentário sobre a qualidade ou a completude do insumo, e sem reproduzir a estrutura do readout final (brief, mapas, recomendação executiva). Preserve as tags [fonte: …] e [premissa: …] de qualquer dado que você citar — exceto em campo cuja definição acima diga o contrário: a regra do campo vence esta.

{joined}
```

**Round-robin, uma fala** (`_uma_fala`, l.2455). O system é `_agent_system(persona, language, context, posture=…)`, sem word_cap e sem modo, portanto com a regra de tag padrão:
```
Desafio: "{challenge}".

Contexto das fases anteriores:
{prior ou '(nenhum)'}

Debate até agora nesta fase:
{transcript com teto de ORCH_CONTEXT_MAX_CHARS, ou '(início do debate)'}

Rodada «{rnd}» — sua vez. {task} Responda à luz do que já foi dito, seja específico e mantenha sua posição (não mude de lado sem argumento novo).
```
O transcript acumula `\n\n### [{rnd}] {agent.name} ({role})\n{texto}`.

**Round-robin, consolidação** (l.2526):
```
Fase: {phase.name}. Abaixo está o debate por rodadas. Consolide num registro fiel em markdown, preservando os argumentos específicos e como cada posição evoluiu ao longo das rodadas. Não invente além do que foi dito.

{transcript com teto de ORCH_CONTEXT_MAX_CHARS}
```

**Chat** (`answer`, l.3027; sem rota v2, a v1 usa o seu):
- system `_CHAT_SYSTEM` (l.526):
  ```
  Você conduziu uma sessão de trabalho com um time de especialistas e agora responde perguntas do cliente sobre o resultado, em pt-BR. Seja direto e específico, ancorado no que a sessão produziu. Não invente além disso; se a pergunta pede algo que a sessão não cobriu, diga o que faltaria para responder. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
  ```
- user:
  ```
  Desafio original: "{challenge}".

  Resultado da sessão:
  {context ou '(vazio)'}

  [Conversa até agora:
  {history}

  ]Pergunta do cliente: {question}
  ```

### 3.6 v2: estruturação do entregável (`deliverable.py`)

**`_SYNTH_SYSTEM`** (l.2091):
```
Você estrutura o entregável final de uma sessão de time. Recebe os registros das fases e devolve SOMENTE um objeto JSON no formato pedido, em pt-BR. REGRA ABSOLUTA: preencha cada campo apenas com o que os registros realmente trazem. Se um campo não tem fonte nos registros (porque a fase faltou ou veio vazia), use null — NUNCA invente, suponha ou complete de cabeça. Quando um dado dos registros carrega uma tag [fonte: …] ou [premissa: …], copie a tag junto do dado, imediatamente após ele — a tag é o lastro do dado; nunca a descarte nem crie tag para dado que não a tem. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final. Responda só o JSON, sem comentários.
```

**`_section_prompt`** (l.2455). A ordem é estável de propósito, para o cache de prefixo:
```
Desafio: "{challenge}".

Registros das fases (única fonte de verdade):
{prior focado ou '(nenhum)'}

Você preenche UMA parte do entregável final: {chaves separadas por ', '}. {hints}[ {extra}][ Participantes (lentes) reais desta sessão, nesta ordem: {nomes}. Nos campos de nome/autor (ex.: ideias_por_participante, critica_por_participante), use EXATAMENTE estes nomes reais — NUNCA rótulos genéricos como 'Nome do participante 1'.]

Devolva SOMENTE um objeto JSON com EXATAMENTE as chaves e os tipos do bloco abaixo. O bloco é FORMA, não conteúdo: cada valor DESCREVE o que entra naquele campo. Nada de dentro de <schema> pode aparecer na sua resposta — nem as palavras, nem o desenho das frases. Substitua cada valor pelo que os registros trazem, ou null se faltar; em listas, inclua TODOS os itens, não só um. REGRA DE LASTRO: todo dado específico (número, valor, %, norma, métrica) que você copiar dos registros leva junto, no mesmo campo, a tag [fonte: …] ou [premissa: …] que o registro traz após o dado — nunca a descarte. A tag IDENTIFICA a origem — o arquivo do dossiê, ou a suposição em poucas palavras — e NUNCA repete a frase à qual está colada: tag que reescreve o próprio texto não acrescenta lastro nenhum e não deve ser escrita.
<schema>
{json.dumps(fragmento do context.json, indent=2)}
</schema>
```

**`_REGRA_DE_ESCRITA`** (l.2115):
```
ESCRITA (vale para todo campo de texto desta seção): escreva para quem NÃO esteve na sessão e não conhece o jargão do time. NOMEIE as coisas — o público, o gatilho, o mecanismo, o canal — em vez de qualificá-las; elogio abstrato não conta como conteúdo, e frase que serviria para qualquer outro conceito deve ser reescrita. Cada frase tem um sujeito que AGE e um verbo de ação: quem faz o quê. Verbo de ligação seguido de lista de atributos ('é uma X com A, B e C') é o que produz a frase de sessenta palavras que ninguém lê — não use. Nenhuma frase passa de 30 palavras. 
```

**`_NAO_REPITA`** (l.2134):
```
NÃO REPITA o que outra seção do mesmo entregável já mostra — o leitor tem o documento inteiro à frente, e a segunda vez que um dado aparece não acrescenta nada e ainda arrisca divergir da primeira. 
```

**`_SECTION_HINTS`** (l.2144), texto final de cada chave:
- **decisao**:
  ```
  Extraia TODOS os critérios e TODAS as ideias avaliadas: uma linha por ideia no ranking e na matriz, com as notas que aparecem nos registros. Para cada ideia do ranking, dê impacto e viabilidade de 0 a 100 DERIVADOS das notas/argumentos reais daquela ideia nos registros (impacto = tamanho do efeito; viabilidade = facilidade de executar; esforço = custo de executar — preencha os que o formato pedir). Use números DISTINTOS por ideia que reflitam os registros; NUNCA copie os valores do exemplo. Se os registros não derem base para estimar, deixe-os null. Na matriz, o `total` de cada ideia é o score normalizado de 0 a 100: round(100 × Σ células / (5 × nº de critérios)), todos os critérios com o mesmo peso — calcule a partir das células, não copie o total do exemplo. (Com `peso` numérico declarado no formato, total = σ (nota × peso).) Duas ideias DISTINTAS não podem ter células e total IDÊNTICOS: pontue cada uma pela sua própria evidência. Quando o formato pedir células na escala 1 a 5, TODA célula é 1, 2, 3, 4 ou 5 — nunca 0, nunca nota 0-100 na célula. Conceito ELIMINADO pelo avaliador (violação crítica sem mitigação) não entra na matriz nem no ranking: vai para a lista de eliminados (conceito + motivo), quando o formato a declarar. Quando o formato pedir `justificativas` na matriz, é UMA por célula, na MESMA ordem dos critérios: copie o racional de 1 linha que a lente daquele critério escreveu para aquele conceito nos registros, com a tag [fonte: …]/[premissa: …] que vier junto. Nunca invente racional para célula que não tem um: use null naquela posição.
  ```
  O `σ` minúsculo é real: `.capitalize()` em `SCORE_FORMULA_PESOS` passa o Σ para minúscula.
- **bastidores** (genérico):
  ```
  Em listas por participante (ex.: ideias_por_participante, posicoes_iniciais), inclua CADA participante e TUDO que ele trouxe nos registros. Em ideias_por_participante, liste APENAS as ideias concretas (descrições de solução) que cada lente GEROU na fase de divergência — NUNCA títulos de fase ou de tarefa como 'Crítica por Pares', 'Ranking de Conceitos', 'Planejar o Teste', 'Critérios-Guia' ou 'Mapeamento de…' (isso é nome de etapa, não ideia). Em critica_por_participante, inclua a crítica mais afiada de cada lente que criticou (em especial o avaliador crítico), atribuída pelo nome dela; se os registros não atribuem crítica a ninguém, deixe a lista vazia.
  ```
- **plano**:
  ```
  Liste todos os responsáveis (por papel/função, nunca pessoas inventadas; distintos de 'com quem testar'), recursos e riscos citados nos registros. hipotese_central é a HIPÓTESE FALSIFICÁVEL a testar, no formato 'Acreditamos que [ação] para [grupo] vai gerar [resultado mensurável]; saberemos que erramos se [sinal/limiar]', DISTINTA de o_que_medir (que é a métrica/sinal). Escreva a hipótese real que os registros trazem; NUNCA repita o texto do exemplo nem deixe a métrica de o_que_medir no lugar dela.
  ```
- **sintese**: `Seja concreto e específico ao caso; corte platitude.`
- **veredito**: `Seja específico ao caso; preserve o racional e a dissidência reais.`
- **stakeholders**: `Inclua TODOS os stakeholders citados, um por item.`
- **mapa_posicoes**: `Para cada conselheiro/lente, a posição (favor, contra ou dividido) em cada aspecto-chave e a posição geral, a partir das análises independentes e do peer review. Use só os aspectos que de fato apareceram nos registros.`
- **papeis**: `Extraia os NOMES de quem fez cada papel: proponente, oponente e mediador, a partir dos registros das rodadas. Não invente nomes.`
- **tese**: `Diga se a tese foi sustentada, refutada ou parcial e qual argumento decidiu o veredito, conforme o mediador concluiu. resultado é um destes: sustentada, refutada, parcial.`
- **argumentos**: `Liste os argumentos que SOBREVIVERAM ao ataque e os que CAÍRAM (um por item), com as ressalvas do veredito, a partir do registro do debate.`
- **debate**: `Resuma cada turno (defesa, contestacao, replica, mediacao) fiel ao que foi dito; replica null quando não houve um terceiro turno.`
- **mapa_convergencia**: `Liste as áreas de acordo e os pontos de tensão que persistiram (um por item), a partir das rodadas de negociação.`
- **brief**: `{_REGRA_DE_ESCRITA}` + `O brief nasce do enquadramento e da leitura setorial. desafio_qualificado é o desafio REESCRITO com precisão após a leitura, não a pergunta original. como_podemos é a frase 'Como podemos…' que a leitura setorial produziu, copiada dos registros — o reenquadramento do desafio à luz do que as lentes revelaram; null quando os registros não a trazem, NUNCA inventada aqui. contexto_de_mercado sintetiza players, movimentos competitivos e o contexto regulatório que os registros citam.`
- **conceitos**: `{_REGRA_DE_ESCRITA}` + `Um item por conceito clusterizado/priorizado nos registros, na ordem do ranking (rank 1 = vencedor; score da matriz de priorização). conceito usa o **resumo_do_conceito:** do refinamento quando os registros o trouxerem — é o texto já escrito para o leitor —, condensado ao tamanho do campo; na falta dele, a síntese unificada da oportunidade do clustering. justificativa vem do texto real daquele conceito. maturidade usa exatamente um destes valores, conforme a avaliação de refinamento: exploratório, validável ou pronto para piloto. sizing usa a estimativa E a premissa central citadas nos registros, NUNCA números sem fonte. proximo_passo é a ação concreta citada para aquele conceito. Em lentes, as notas 1 a 5 DAQUELE conceito por lente, iguais às células da matriz de priorização. impacto e esforco são 0 a 100 conforme a estimativa dos registros. parceiro_sugerido usa o parceiro e modelo citados, ou 'nenhum parceiro necessário' quando os registros o disserem. Em sizing, copie junto da estimativa a tag [fonte: …] ou [premissa: …] que o registro traz. Campo sem fonte fica null.`
- **riscos**: `{_REGRA_DE_ESCRITA}` + `Uma linha em por_conceito para CADA conceito avaliado no refinamento e na priorização, com o risco regulatório e o de mercado mais críticos DAQUELE conceito (concretos e específicos, nunca genéricos). tecnico vem do risco de EXECUÇÃO que o Analista de Mercado registrou no refinamento (é a lente de Viabilidade que o cobre) — só quando os registros o citam, nunca inventado; nivel é alto, medio ou baixo conforme a avaliação; mitigacao usa a mitigação real ('isso seria mitigado se…'). Em premissas_criticas, liste TODAS as premissas declaradas pelos agentes nos registros (em substituição a dado ausente), uma por item. Todo número, norma ou métrica citada preserva a tag [fonte: …]/[premissa: …] herdada do registro, imediatamente após o dado.`
- **recomendacao**: `{_REGRA_DE_ESCRITA}` + `principal é o que abre o entregável para quem não esteve na sessão: qual oportunidade foi escolhida, o que ela é na prática e por que começar por ela agora. Elogio abstrato não conta como conteúdo ('valor percebido claro', 'monetização defensável', 'caminho de piloto visível' não dizem o que a coisa É). NENHUM número aqui: nem score da matriz, nem percentual, nem prazo (a matriz vem logo abaixo e é lá que o leitor lê a nota), e nunca id de cluster. racional sustenta a escolha para quem vai questioná-la — como isso funciona, por que esta e não outra, o que pode dar errado —, nessa ordem. NUNCA uma seção por lente ('Pela lente do X…'): as lentes já aparecem na matriz e nos bastidores, e lente sem contribuição não vira linha. Divergência entre lentes entra só quando muda a decisão. O racional responde às premissas críticas e pontos cegos registrados na sessão: a premissa que mais ameaça a recomendação aparece tratada (condição, salvaguarda ou monitoramento) no racional ou na condicao do conceito recomendado — nunca ignorada. Em recomendados e descartados, aloque cada conceito avaliado em exatamente um dos dois grupos, com condicao/motivo específicos daquele conceito. Em plano_de_acao, uma linha por conceito recomendado com a ação concreta citada nos registros, o responsavel sugerido (papel ou área citada, ex.: 'Diretoria de Produtos Digitais' — nunca pessoa inventada) e o parceiro envolvido ('não aplicável' quando não houver), conforme os registros; campo sem fonte fica null. Em primeira_acao vai UMA só ação, a que destrava o conceito VENCEDOR: nunca uma lista, nunca frentes paralelas, nunca 'e também'. Em `recursos` vão os que a organização já tem segundo os registros, nunca orçamento novo. Em criterio_de_sucesso, escreva a comparação e a direção, nunca um número: `o_que_medir` é a métrica observável, `comparado_a` é a referência contra a qual medir (a prática atual, o mesmo público, o período anterior — o que os REGISTROS sustentarem) e `direcao` é para que lado o resultado prova a hipótese. NÃO escreva meta, percentual, limiar, prazo nem valor de investimento em nenhum desses campos, mesmo que os registros citem números soltos.`
- **recomendacao_estrategica**: `postura é exatamente um destes: Proativa, Defensiva-Preventiva ou Monitoramento, ancorada nos impactos de maior severidade. sintese_executiva tem 2 a 3 frases ligadas a esses impactos. acoes_prioritarias lista de 3 a 5 ações REAIS dos registros (acao, responsavel por área/papel, prazo, esforco Baixo/Médio/Alto). custo_de_inacao descreve o que acontece se nada for feito, quantificado quando os registros derem base. confianca é Alta, Média ou Baixa. Campo sem fonte nos registros fica null.`
- **mapa_impactos**: `Um item por impacto priorizado (5 a 8 no total), derivado da deliberação do painel: area é onde o impacto recai; descricao tem 1-2 frases específicas ao cenário (nomeando produto, processo ou segmento real); horizonte é exatamente um destes: imediato, curto prazo, medio-longo prazo; severidade e probabilidade são alta, media ou baixa; acao_dependencia diz o que precisa acontecer a seguir e de qual área depende. Sem fonte nos registros, deixe a lista vazia.`

**`_HINT_BASTIDORES_COMITE`** (l.2360; usado quando o schema de `bastidores` tem `leitura_setorial`):
```
Esta seção CONTA O PERCURSO da sessão para quem não participou dela. Cada campo narra uma fase: o que ela fez e o que ela DESCOBRIU — não o inventário do que ela emitiu. Onde as lentes convergiram, onde colidiram e o que a colisão mudou é o conteúdo desta seção; o que a fase apenas listou pertence às outras. leitura_setorial: o que a leitura do setor revelou de contexto competitivo e regulatório. voz_cliente: quem é o público e qual dor decidiu o enquadramento. inventario_conceitos: de onde vieram as ideias e que padrão elas formaram. pressao: onde as lentes concordaram, onde colidiram e o que a crítica mudou nos conceitos. viabilidade: o que sustenta ou derruba os modelos avaliados. parcerias (quando o campo existir): que tipo de parceiro o desafio exige, e por quê. NÃO REPITA o que outra seção do mesmo entregável já mostra — o leitor tem o documento inteiro à frente, e a segunda vez que um dado aparece não acrescenta nada e ainda arrisca divergir da primeira. Aqui isso significa: a nota de cada conceito está na matriz, o risco por conceito está na seção de riscos, e o racional de cada célula está na própria matriz. Chamada nominal conceito a conceito, lente a lente ('Em <conceito>, <Lente> defendeu…, <Lente> apontou…'), reescreve a matriz em prosa: não faça. Cite uma lente pelo nome só quando a posição DELA, especificamente, mudou a decisão. NENHUMA NOTA nesta seção: não escreva score, total nem posição de ranking — número de matriz vive na matriz, e a prosa que o repete envelhece quando a matriz é recalculada. Campo sem fase correspondente nos registros fica null.
```

**Extras injetados no `{extra}` do `_section_prompt`:**
- vencedor, na onda 2 (l.3824): `A ideia vencedora da priorização desta sessão é «{winner}». A recomendação, o plano e qualquer campo que nomeie a vencedora devem se referir a ELA, com exatamente esta grafia.`
- reparo de headline (l.3657): `ATENÇÃO: a vencedora da priorização é «{winner}». A recomendação e o plano DEVEM tratar dela (mesmo nome, mesmo mecanismo); não recomende nem planeje outro conceito.`
- linha da matriz (l.2953): `Gere APENAS a linha da matriz do conceito «{nome}»: um único item em matriz, com as {n_cols} células DAQUELE conceito, na escala 1 a 5[, na ordem das lentes: {lentes}]. Extraia as notas das pontuações dos registros; total pode ficar null (será recomputado).`
  - O prior dessa chamada (`_foco_da_decisao`) é `## {fase} — notas por lente (fonte primária)\n### Lente (papel)\n…` mais `## {fase} (consolidado)\n…`.
- card de conceito (l.3102): `Gere APENAS o card do conceito «{nome}»: um único item na lista, com os dados DESSE conceito nos registros — nunca os do vencedor nem de outro conceito.`
- linha da lente (l.3209): `Gere APENAS a linha da lente «{nome}» da matriz de impacto: um único item na lista, com especialista exatamente «{nome}» e os impactos/efeitos/recomendações que ESSA lente registrou na deliberação — nunca material de outra lente, nunca lente fundida ou inferida.`
- reparo do gate (l.3520): `Um verificador independente apontou correções OBRIGATÓRIAS neste entregável; aplique-as ao estruturar: {fixes}.`
  - `fixes` (`_instrucoes_de_reparo`, l.3397) = itens do juiz e `dimensão «X» reprovada: {obs}`, unidos por `; `, mais:
    - `{matrix_defect}: células SEMPRE de 1 a 5; total = score normalizado de 0 a 100 (round(100 × Σ células / (5 × nº de critérios))); com `peso` numérico declarado no formato, total = Σ (nota × peso)`
    - `{parity_defect}`
    - `{mapa_defect}. Horizonte: imediato | curto prazo | medio-longo prazo; severidade e probabilidade: alta | media | baixa (só o enum, sem prosa); postura: Proativa | Defensiva-Preventiva | Monitoramento; de 3 a 5 ações com responsável, prazo e esforço`
    - `{fonte_defect}. Cite APENAS as fontes que aparecem no bloco de dossiê recebido; quando o dossiê não cobrir o dado, escreva [premissa: …] em vez de [fonte: …]`
  - Textos dos defeitos: `matriz de decisão ausente (nenhuma linha estruturada)`, `matriz de decisão incompleta ou não numérica (…)`, `seção de conceitos incompleta: {a} card(s) para {b} conceito(s) avaliados na decisão; gere UM card por conceito, na ordem do ranking (rank 1 = vencedor), cada um com os dados DAQUELE conceito`, `fonte citada mas não injetada neste spawn: …`, `fonte inexistente no dossiê: …`, `matriz de impacto sem a autoria de N lente(s) do painel (…): a matriz deve ter UMA linha por especialista, com o nome real do membro — nunca lentes fundidas nem inferidas` (l.1129–1555).

### 3.7 v2: quality-gate (`verification.py`)

**`_SYSTEM`** (l.186):
```
Você é o Verificador Independente de uma sessão de trabalho colaborativa, e escreve em {language}. Você NÃO participou da sessão: chega com contexto fresco e vê o entregável como o receptor final o veria. Sua função é tentar QUEBRAR o entregável, não validá-lo: aplique a rubrica dimensão a dimensão, com ceticismo. Avalie estrutura e qualidade do entregável, não o mérito das ideias. Devolva SOMENTE um objeto JSON no formato pedido. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```

**User (`_build_user`, l.355).** `deliverable_text` = `_projection` (l.1794):
```
Entregável final da sessão do time «{squad}».
Desafio: {question}

## {chave}
{json da seção com indent=1}
[para decisao, acrescenta:]
### Legenda da matriz (como o entregável a apresenta ao leitor)
As colunas C1…Cn são, nesta ordem e com peso igual: C1=…, C2=….
Cada célula é uma nota inteira de 1 a 5. O Total de cada conceito é o score normalizado de 0 a 100, pela fórmula round(100 × Σ células / (5 × {n})) = round(100 × Σ células / {5n}).
- {ideia}: a + b + … = S; round(100 × S / 5n) = T (Total declarado: X)
```
Esse texto passa por `_cap_prior` e entra assim:
```
Desafio original da sessão: "{challenge}".

Entregável a verificar (a única coisa que você vê, como o receptor final veria):
"""
{body}
"""

Aplique cada dimensão abaixo, atribuindo ok/ressalva/falha e uma observação curta e específica (registre status 'falha' com observação 'não avaliado' se faltar base):
- Completude vs. contrato
    (o que verificar: todas as fases/seções prometidas estão presentes e preenchidas)
- Consistência interna
    (o que verificar: as partes não se contradizem; o vencedor é coerente com a matriz/critérios)
- Diversidade de lentes preservada
    (o que verificar: cada lente aparece como autor; nenhuma foi apagada na síntese)
- Grounding e proveniência
    (o que verificar: afirmações ancoradas no que a sessão produziu, sem confabulação)
- Pontos cegos preservados
    (o que verificar: riscos e dissidências não foram suavizados)
- Acionabilidade
    (o que verificar: recomendações e próximos passos são concretos e operáveis)[só no caminho de texto:]

Em `dimensao`, copie o nome EXATAMENTE como listado acima, sem a linha de 'o que verificar' e sem reescrever.[se rubrica:]

Rubrica de domínio adicional a aplicar:
{rubrica sem frontmatter}


REGRA DE CITAÇÃO: todo item que você apontar carrega em `citacao` o trecho LITERAL do entregável que sustenta a acusação — copiado, não parafraseado. Item sem citação verificável é rebaixado automaticamente e não reprova nada. E NUNCA afirme que o desafio, o briefing ou os registros EXIGEM algo sem citar o trecho onde isso está escrito: não encontrou o trecho, a exigência não existe — não a invente para sustentar um apontamento.

{fecho}
```
`fecho` no caminho estruturado: `Liste TODAS as dimensões avaliadas; inclua itens por severidade só se houver ressalva ou falha.`

`fecho` no caminho de texto:
```
Devolva SOMENTE este JSON (liste TODAS as dimensões avaliadas; inclua itens por severidade só se houver ressalva ou falha):
{
  "veredito": "pass | pass-com-ressalvas | fail",
  "dimensoes": [{"dimensao": "<nome da dimensão>", "status": "ok | ressalva | falha", "observacao": "<1-2 linhas>"}],
  "itens": [{"severidade": "alta | media | baixa", "item": "<o que corrigir>", "citacao": "<trecho LITERAL do entregável que sustenta isto>"}]
}
```
(É um `json.dumps(indent=2)` de `_SCHEMA`.)

Schema estruturado (`_response_format`, l.282): `name = "veredito_do_verificador"`, `strict`.
- `veredito`: enum `pass | pass-com-ressalvas | fail`.
- `dimensoes[]`: `{dimensao: enum(dimensões), status: enum ok/ressalva/falha, observacao}`.
- `itens[]`: `{severidade: enum alta/media/baixa, item, citacao}`.

**Grounding** (l.413). System:
```
Você audita o LASTRO de um entregável, em {language}. Recebe afirmações-chave do entregável e os registros reais das fases da sessão (a única fonte de verdade). Para cada afirmação, julgue apenas se os registros a SUSTENTAM: 'suportada' (lastro claro nos registros), 'parcial' (lastro incompleto, ou apenas premissa declarada), 'sem-lastro' (nada nos registros a sustenta). Não julgue o mérito da afirmação, só o lastro. Devolva SOMENTE o JSON pedido. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```
User (l.484):
```
Registros das fases da sessão (única fonte de verdade):
"""
{artefatos "## {artifact}.md — {nome}\n{texto}" passados por _cap_prior}
"""

Afirmações-chave do entregável:
1. {claim}
…

Julgue o lastro de CADA afirmação listada (todas, na mesma ordem) e devolva SOMENTE este JSON:
{"claims": [{"claim": "<a afirmação, copiada>", "suporte": "suportada | parcial | sem-lastro", "fonte": "<fase/trecho dos registros que dá o lastro, ou vazio>"}]}
```
(Também é `json.dumps(indent=2)`.)

### 3.8 v1: prompts que diferem da v2

**`_ORCH_SYSTEM`** (`engine/runner.py:77`):
```
Você é o {title}, que conduz uma sessão de trabalho com um time de especialistas e escreve em {language}. Sintetize com fidelidade, mas SEM amaciar: preserve o que cada lente trouxe de mais específico, concreto e contundente (exemplos, números, táticas, discordâncias reais). Corte platitude e generalidade: se uma frase serviria para qualquer projeto, ela não entra. Não invente além do que o time trouxe. Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```
Seguido do mesmo `_squad_system_extras` da v2.

**`_agent_system`** (l.176):
```
{persona}[

Contexto do domínio desta sessão:
{context}]

Escreva em {language}, com qualidade de especialista:
- Seja concreto: mecanismos reais, exemplos nomeados, números/estimativas quando couber, táticas acionáveis.
- Proibido floreio e platitude. Se uma frase serviria para qualquer desafio ('é importante alinhar stakeholders', 'garantir qualidade'), corte-a.
- Fique 100% na sua lente: não seja equilibrado nem cubra todos os lados; seu valor é o ângulo afiado.
- Profundidade sobre brevidade: 3 pontos densos e específicos valem mais que 8 genéricos.
- Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou ponto final.
```
Sem posture, sem regra de tag e sem limpeza da persona.

**User da lente** (l.626):
```
Desafio: "{challenge}".

[Seu dossiê (base factual desta lente; ancore afirmações setoriais nele e declare premissa explícita quando ele não cobrir o dado):
{dossier}

]Registros das fases anteriores:
{_cap_context(prior) ou '(nenhum ainda)'}

Sua tarefa nesta fase ({phase.name}): {task}
```
`_GENERIC_TASK` é igual ao da v2, exceto converge-decision-matrix: `Monte a matriz de decisão grade-completa: TODAS as ideias finalistas (>=3 quando houver opções distintas reais) nas linhas x TODOS os critérios-guia nas colunas. Pontue cada célula de 1 a 5 com justificativa de 1 linha; total de cada ideia = Σ(nota × peso). Para CADA ideia dê também impacto (0-100) e viabilidade (0-100) derivados das notas. Ordene por total e recomende a vencedora com o porquê específico. Se só há um conceito real, diga isso em vez de encenar comparação.`

**Enquadramento** (l.551):
```
Enquadre o desafio num briefing curto e específico para o time: o problema real (não a versão genérica), o contexto que de fato importa, o resultado buscado, e 2-3 hipóteses ou tensões iniciais concretas.{phase_guidance}

Desafio: "{challenge}".
```

**Síntese** (l.560): mesmo texto da v2, com `Registros:\n{_cap_context(prior) ou '(vazio)'}`.

**Consolidação sem membros** (l.576): `{instr}[ Modo desta fase: {variant}.]\n\nRegistros:\n{prior ou '(vazio)'}`. Não tem o `_PEDE_RESUMO`.

**`_consolidate`** (l.767):
```
Fase: {phase.name}.{phase_guidance} Consolide as contribuições abaixo num registro único em markdown, PRESERVANDO o que cada lente trouxe de mais específico e afiado (exemplos, números, táticas, discordâncias). Não suavize em resumo genérico nem repita platitude. Não invente além do que veio. PRESERVE A AUTORIA: mantenha os cabeçalhos '### Nome (papel)' exatamente como aparecem nas contribuições — mesmos nomes, mesma grafia — e ao citar um ponto de uma lente, atribua-o a esse nome. Nunca mencione um especialista que não esteja entre os cabeçalhos abaixo.

{joined}
```

**Round-robin** (l.707, l.682): mesmo texto da v2; o contexto usa `_cap_context(prior)`.

**`_CHAT_SYSTEM`, `_AUTO_GATE_GUIDANCE`, `_ORCH_PHASE`, `_DEFAULT_TASK`:** idênticos aos da v2.

**`_SYNTH_SYSTEM`** (`engine/deliverable.py:353`):
```
Você estrutura o entregável final de uma sessão de time. Recebe os registros das fases e devolve SOMENTE um objeto JSON no formato pedido, em pt-BR. REGRA ABSOLUTA: preencha cada campo apenas com o que os registros realmente trazem. Se um campo não tem fonte nos registros (porque a fase faltou ou veio vazia), use null — NUNCA invente, suponha ou complete de cabeça. Não use travessão (—) no meio de frases. Responda só o JSON, sem comentários.
```

**`_section_prompt`** (l.508). A ordem é diferente da v2: a tarefa vem antes do prior.
```
Desafio: "{challenge}".

Você preenche UMA parte do entregável final: {chaves}. {hints}{members_line}

Registros das fases (única fonte de verdade):
{prior ou '(nenhum)'}

Devolva SOMENTE um objeto JSON com EXATAMENTE estas chaves e tipos (o conteúdo abaixo é ilustrativo; substitua pelo que os registros trazem, ou null se faltar; em listas, inclua TODOS os itens, não só um exemplo):
{json.dumps(fragment, indent=2)}
```
`members_line` é idêntica à da v2.

**`_SECTION_HINTS` da v1** (l.366). bastidores (genérico), plano, sintese, veredito, stakeholders, mapa_posicoes, papeis, tese, argumentos, debate e mapa_convergencia são **idênticos** aos da v2. Diferem:
- decisao: `Extraia TODOS os critérios e TODAS as ideias avaliadas: uma linha por ideia no ranking e na matriz, com as notas que aparecem nos registros. Para cada ideia do ranking, dê impacto e viabilidade de 0 a 100 DERIVADOS das notas/argumentos reais daquela ideia nos registros (impacto = tamanho do efeito; viabilidade = facilidade de executar). Use números DISTINTOS por ideia que reflitam os registros; NUNCA copie os valores do exemplo. Se os registros não derem base para estimar, deixe impacto e viabilidade null. Na matriz, o `total` de cada ideia É a soma de (nota da célula × peso do critério) — calcule a partir das células e pesos, não copie o total do exemplo. Duas ideias DISTINTAS não podem ter células e total IDÊNTICOS: pontue cada uma pela sua própria evidência.`
- brief: `O brief nasce do enquadramento e da leitura setorial. desafio_qualificado é o desafio REESCRITO com precisão após a leitura, não a pergunta original. contexto_de_mercado sintetiza players, movimentos competitivos e o contexto regulatório que os registros citam. Em criterios_sucesso e restricoes_criticas, liste TODOS os critérios e restrições que os registros trazem (inclusive os do briefing e de ajustes do facilitador), um por item; sem fonte, listas vazias.`
- conceitos: `Um item por conceito clusterizado/priorizado nos registros, na ordem do ranking (rank 1 = vencedor; score da matriz de priorização). descricao e justificativa vêm do texto real daquele conceito. maturidade usa exatamente um destes valores, conforme a avaliação de refinamento: exploratório, validável ou pronto para piloto. sizing usa a estimativa E a premissa central citadas nos registros, NUNCA números sem fonte. proximo_passo é a ação concreta citada para aquele conceito. Campo sem fonte nos registros fica null.`
- riscos: `Uma linha em por_conceito para CADA conceito avaliado no refinamento e na priorização, com o risco regulatório e o de mercado mais críticos DAQUELE conceito (concretos e específicos, nunca genéricos). tecnico só quando os registros citam risco técnico/operacional; nivel é alto, medio ou baixo conforme a avaliação; mitigacao usa a mitigação real ('isso seria mitigado se…'). Em premissas_criticas, liste TODAS as premissas declaradas pelos agentes nos registros (em substituição a dado ausente), uma por item.`
- recomendacao: `principal é a recomendação executiva em UMA frase (onde investir esforço e capital agora), coerente com o ranking e com a confirmação do facilitador; racional resume o argumento real que a sustenta. Em recomendados e descartados, aloque cada conceito avaliado em exatamente um dos dois grupos, com condicao/motivo específicos daquele conceito. proximos_passos: até 4 ações concretas citadas nos registros, uma por item.`
- `_HINT_BASTIDORES_COMITE` (l.473): `Cada campo resume UMA fase da sessão: leitura_setorial (contexto competitivo e regulatório da leitura do setor), voz_cliente (grupos-alvo e dores), inventario_conceitos (o que cada lente gerou na divergência), pressao (crítica anonimizada sobre os conceitos), viabilidade (sizing e modelos avaliados). Resuma fiel ao que cada fase produziu, preservando os pontos mais específicos; campo sem fase correspondente nos registros fica null.`
- A v1 não tem recomendacao_estrategica nem mapa_impactos.

**`_SECTION_SOURCES` da v1** (l.583): não tem `titulo` nem `contexto_uma_linha` (caem no prior inteiro) e `conceitos` não inclui `parallel-inquiry` nem `synthesis`.

**Verificação v1** (`engine/verification.py:62`): `_SYSTEM` idêntico ao da v2. Diferenças no `_build_user` (l.80):
- dimensões no formato `- {d}: {ajuda}`, numa linha só;
- sem `REGRA DE CITAÇÃO`;
- `_SCHEMA` sem `citacao`;
- corpo = `deliverable_text[:SYNTH_PRIOR_MAX_CHARS]` sobre o **prior**;
- chamada via `provider.structured(system, user, VerdictPayload)`. Se as tentativas se esgotam, o `_structured_fallback` (`provider.py:844`) acrescenta `\n\nResponda APENAS com JSON válido seguindo este schema: {model_json_schema()}`.

---

## 4. Eventos, rastreio e contabilidade

### 4.1 SSE (broker em memória, `events.py`; formato `event: {tipo}\ndata: {json}\n\n`)

| Evento | Payload v2 | Diferença na v1 |
|---|---|---|
| `plan` | `{session_id, total, phases:[{phase_id, name, index, status: pending/done}]}`. Cauda: só `__deliverable__`. | Cauda com `__quality_gate__` e `__deliverable__`. |
| `progress` | `{phase_id, name, index, total, status: running/done}`. Derivado em `_avancar_progresso`: a fase que chega vira `done` e a próxima `running`. | Acrescenta `elapsed_s` e heartbeat `{…, activity:"generating"}` a cada 10 s (`routes/sessions.py:176–196`). |
| `phase` | `PhaseArtifact` v1 `model_dump()`: `phase_id, name, primitive, text, contributors, contributors_ok, contributors_total, phase_ok`. Deduplicado por `phase_id`. | Igual. |
| `ended` | Sucesso: `{status:"done", readout, readout_format, degraded, panel_ok, panel_total, data}`. Cancelado: `{status:"interrupted"}`. Erro: `{status:"error", error}`. | Sem `interrupted`. |
| `gate` | Na lista permitida da v2, mas sem produtor. | `{kind, phase_id}`. |
| `token` | Na lista permitida da v2, mas sem produtor (`on_token=None`). | — |

- **Catch-up** (`_catchup`, l.616): `plan` e `progress` de `session_live`, depois todas as fases do banco; se o status é terminal (`done`, `error`, `interrupted`), `ended`.
- **Laço ao vivo** (`_ao_vivo`, l.659): `queue.get(timeout=1)`; ao estourar o timeout, um watchdog consulta o store e emite `ended` ou `: keepalive`.

### 4.2 `run_trace` (só v1, `src/run_trace.py`)
- Uma linha JSON no logger `crew.trace`, com `evt: "run_trace"`, emitida no `finally` de `_run_session`.
- Envelope: `trace_id, session_id, tenant_id, squad_slug, recipe, resume, resumed_from_phases, interactive, started_at`.
- Fases com `duration_ms` e `skipped`; chamadas (`kind`: spawn, round-robin, orchestrator, synth-fragment, quality-gate) com `prompt_chars`, `response_chars`, tokens via `rec.on_usage`, erro, provider e modelo; `parallel_ratio`; `outcome`; `degraded`; `models_effective`.
- **Não registra conteúdo.** A v2 não usa `run_trace`.

### 4.3 Telemetria da v2
- **`v2/engine/timing.py`** grava `data/timing.jsonl`. Tipos: `spawn`, `round_robin`, `orch`, `synthesis` (com `tentativas`), `quality_gate`, `repair` (com `converteu`, `veredito_antes/depois`), `phase_total`, `deliverable_total`, `degradacao`, `usage` (vindo do `medindo()`).
- **`v2/engine/audit.py`**, opt-in com `CREW_AUDIT_LOG`, grava `crew_data/logs/{sid}.jsonl` com o prompt efetivo. Tipos: `session_start`, `dossier`, `spawn`, `round_robin`, `orch`, `synthesis`, `gate_prompt`, `quality_gate`, `repair`, `deliverable`, `degradacao`, `session_end`. `audit_render.py` gera o `logs.md`, mas não há rota ligada a ele.

### 4.4 Contabilidade de uso de LLM (`llm/provider.py:218` `_emit_usage` + `llm/usage.py`)
- Toda chamada emite para três coletores:
  1. `_acumular_usage`, para o bloco `medindo()` da thread;
  2. `_publica_usage`, que enfileira um `UsageEvent` no `UsageSink` e faz `POST {API_APP_INTERNAL_URL}/internal/llm-usage` (tabela `llm_usage_events` do api-app), com 3 tentativas e circuit breaker;
  3. `on_usage`, que alimenta o `run_trace` da v1.
- `UsageIdentity{tenant_id, correlation_id=sid, operation, user_id}`, aberta **dentro** da thread por `medindo(usage_id=…)`.
- Operações: `squad_spawn`, `squad_round_robin`, `squad_orchestration`, `squad_synthesis`, `squad_quality_gate`, `squad_grounding`, `squad_chat`.
- Evento: `input_tokens`, `output_tokens`, `cached_tokens`, `cache_write_tokens`, `reasoning_tokens`, `provider`, `model` (o devolvido pela API), `event_key` (do response id).
- No `complete_tools` sai um evento por rodada.
- A v1 não abre `medindo`: sem identidade, o evento não é publicado e só gera `logger.error` (`usage_scope_missing`).

---

## 5. Entradas do corpus

### 5.1 v2 (disco, `CREW_SKILL_DIR`, default `crew_data`, e `CREW_SQUADS_DIR`, default `crew_data/squads`)

- **Manifesto** (`loader.load_squad`, l.345):
  - `name`, `recipe`, `description`, `language`;
  - `orchestrator.title`;
  - `members[]{role, agent, dossier?}`;
  - `synthesizer`;
  - `quality_gate{enabled, rubric, grounding, judge_model, samples}`;
  - `context`, `posture[]`.
- **Receita** (`session-recipes/<slug>.md`, frontmatter, `load_recipe`, l.259):
  - `name`, `backbone`, `roles[]{id, archetype, hint}`, `readout-template`;
  - `phases[]`:
    - `id`, `name`, `primitive`, `participants`;
    - `tasks{role | orchestrator | orchestrator_auto}`;
    - `rounds`, `artifact`, `variant`, `gate`;
    - `fields{per_unit, notes, phase_level, example}`;
    - `inject{dossier, methods, record, direct, prior, lens}`;
    - `budget`, `consolidate`, `units`, `unit`, `units_from`.
- **Primitiva** (`engine/session-primitives/<slug>.md`): `mode` e `record{unit, budget_per_unit, invariants}`. **Ausente no repositório** (ver §0).
- **Agente** (`library/agents/<slug>.md`): título `#` = `name`; corpo = `persona`; frontmatter `archetype` e `description`. O motor também lê as tabelas `## Seus dossiês` (`| `dossie` | `arq.md` | para que serve |`) e `## Seus instrumentos` (`| `metodo` | para que serve | modos |`).
- **Dossiês:** `library/knowledge/dossiers/<slug>/*.md`.
- **Métodos e rubricas:** `library/knowledge/methods/<slug>.md`.
- **Templates:** `library/visual-artifacts/readout-*.html`, o `*.context.json` correspondente (schema e exemplo, com `_opcionais`) e os partials `_readout.html` e `_readout-base.css`.

### 5.2 v1 (banco via `store_corpus`, tabelas `crew_*` em `models.py:283–633`)
- Tabelas: `crew_squad_manifests`, `crew_squad_manifest_members`, `crew_recipes`, `crew_recipe_roles`, `crew_recipe_phases`, `crew_agents`, `crew_agent_dossiers`, `crew_agent_methods`, `crew_dossiers`, `crew_dossier_slices`, `crew_methods` (rubrica), `crew_visual_artifacts` (`html`, `context_schema`).
- Lidas por `fetch_squad`, `fetch_recipe`, `fetch_agent`, `fetch_dossier_parts`, `fetch_rubric` e `fetch_visual_bundle` (`store_corpus.py:102–424`).
- Com `CREW_CORPUS_SOURCE=files`, o mesmo `RunBundle` sai de `corpus_files.run_bundle_from_files`.
- A v1 só consome:
  - persona do agente;
  - dossiê **pelo binding do manifesto**, a pasta inteira com cap;
  - `tasks`, `variant`, `gate`, `participants`, `rounds`, `primitive` e `readout_template` da receita;
  - `context`, `posture`, `quality_gate` e `synthesizer` do manifesto.

---

## 6. LangGraph/LangChain

**Não aparece em nenhum lugar**, nem como import nem como dependência:
- `api-ai-squad/src`, `requirements.txt`, `requirements-dev.txt`, `scripts`;
- `api-ai-squad-v4/app` e `pyproject.toml`.

A orquestração é imperativa:
- laço `for phase in recipe.phases`;
- `ThreadPoolExecutor` para as lentes e para os fragmentos do entregável;
- clientes `openai` / `AzureOpenAI` / `anthropic` diretos, atrás de `LLMProvider.complete` / `complete_tools` / `structured`;
- estado em pydantic (`SessionResult`, `PhaseArtifact`);
- streaming por broker em memória e SSE.
