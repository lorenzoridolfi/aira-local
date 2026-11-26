# api-ai-squad v4 — call log das tools do motor e da Cohere (`ai_crew.orch_llm_call`)

**Pedido (26/10/2026):** "quando as tools dentro do motor de orquestração requisitam a llm, não está
gravando dados na tabela orch_llm_call". Na pergunta de esclarecimento, o usuário escolheu **as duas
coisas**: gravar as chamadas da Cohere e uma linha por execução de tool.

**Diagnóstico (banco local):** as chamadas à LLM que oferecem tools JÁ são gravadas (174 de lente
com tools; 89 rodadas com a resposta da tool). Não eram gravadas:
1. a execução da tool em si (`abrir_dossie`, `abrir_metodo`, `buscar_conhecimento` no motor de
   grafo; `search_dossier` no motor loop);
2. o embedding e o rerank da Cohere que a busca de conhecimento/dossiê faz, que saem direto pelo
   SDK sem passar pelo `LlmGateway`.

Continua valendo a [CLS-01..03](../api-ai-squad-v4-call-log-sempre/spec.md): sempre gravar, sem flag.

## Requisitos

| ID | Requisito |
|----|-----------|
| CLT-01 | Cada execução de tool pedida pela LLM vira uma linha: `call_role="tool"`, `operation="squad_tool"`, `input` = a mensagem do assistente com a tool call (nome, argumentos, id), `prompt` = `render_prompt` dela, `output.text` = o texto devolvido ao modelo, `latency_ms`, `status` ok/error (erro relançado intacto). Cobre os dois motores (grafo: `SessionPhaseService._tool_loop`; loop: `_Conversation._answer`). |
| CLT-02 | Cada chamada de embedding vira uma linha: `call_role="embedding"`, `operation="squad_embedding"`, `model` = modelo de embedding, `input` = os textos (`role` = `input_type`), `request_meta` com `input_type` e a quantidade de textos, `output.json` = `{vectors, dimensions}` (sem os vetores). |
| CLT-03 | Cada rerank vira uma linha: `call_role="rerank"`, `operation="squad_rerank"`, `model`, `input` = a consulta (`role="query"`) e os documentos (`role="document"`), `request_meta.top_n`, `output.json` = `[{index, score}]`. |
| CLT-04 | Identidade igual à da LLM: `tenant_id`/`user_id`/`correlation_id` do `UsageScope` (sem ele, `unscoped`), `run_id`/`user_name`/`challenge_digest` do `CallContext`; `purpose` do catálogo + detalhe (nome da tool, tipo de entrada). |
| CLT-05 | Um só gravador (`ScheduledCallRecorder`) para LLM, tools e Cohere: agendado (fora do slot do rate limiter), fail-open, 3 tentativas, drenado no shutdown. Gravar nunca falha nem altera a chamada original. |
| CLT-06 | Vale para todo embedding/rerank do processo, inclusive ingestão de documentos e a rota `/rag`, sem condição (CLS-01). |

## Design

- `application/ports/outbound/llm_call_log.py`: port `CallRecorder.submit(entry)` (não bloqueia, não
  lança) + `call_entry(...)`, que preenche a identidade (CLT-04) para todo tipo de linha.
- `infrastructure/llm/call_logging.py`: `ScheduledCallRecorder(log, retry_delays)` (agendamento,
  tentativas, drain); `CallLoggingLlmGateway(inner, recorder)` passa a usá-lo.
- `application/engine/tool_calls.py`: `recorded_tool(recorder, now, call, execute)`, usado pelos dois
  motores; o recorder é injetado (`SessionPhaseService`, `ParticipantTurn`).
- `bootstrap/search_call_log.py`: `CallLoggingEmbeddingGateway` / `CallLoggingReranker` sobre os ports
  de `dossiers` (o import-linter proíbe `dossiers` → `orchestration`; só o bootstrap liga os dois).
- `container.py`: um `ScheduledCallRecorder` criado em `build_container` vai para o gateway da LLM,
  os provedores de busca (antes do `_dossier_parts`) e os dois motores.
- `OP_TOOL` / `OP_EMBEDDING` / `OP_RERANK` em `llm_usage` + descrições em `PURPOSE_BY_OPERATION`;
  o relatório já põe operação desconhecida em "Sessão de trabalho".

## Tarefas
1. Port `CallRecorder` + `call_entry`; `ScheduledCallRecorder`; refatorar `CallLoggingLlmGateway` (testes atuais verdes).
2. `recorded_tool` + uso no `_tool_loop` e no `_Conversation._answer` (testes unitários).
3. Decorators da Cohere no bootstrap (testes unitários).
4. Fiação no container + teste de container; OPs/descrições; legenda do relatório.
5. Gates: testes alterados, ruff, mypy, lint-imports.

## Fora do escopo
Tokens da Cohere (`billed_units`): os ports não os devolvem; ficam `null`. Retenção (RL-21).
