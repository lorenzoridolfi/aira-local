# Tasks — motor de sessão em LangGraph (onda 1)

**Status (09/10/2026): todas concluídas** na branch `feat/api-ai-squad-v4`:
- T3 `c4e0bf9c`
- T8 `c7ca0ef2`
- T2+T12 `a59d4e9d`
- T6 `fa540e66`
- T4+T5 `e75e7e76`
- T7 `ef19d11f`
- T13 `f1242d6f`
- T9a `34b40437`
- T9 `f0355025`
- T10+T11 `b6f60ace`
- T14 `9d35e86f`
- T15 (este commit)

O T1 foi removido pela D-4 revisada.

Gate de cada task. Rodar só o que foi alterado, sem suíte inteira e sem install desnecessário:
`uv run ruff check <arquivos>`, `uv run mypy --strict <arquivos>`, `uv run lint-imports` e
`uv run pytest <testes da task>`.

`[P]` marca tasks que podem rodar em paralelo depois que as dependências delas fecharem.

| # | Task | Onde | Depende | Pronto quando | Testes | Req |
|---|---|---|---|---|---|---|
| T2 | Dependências `langgraph==1.2.14`, `langchain-openai==1.7.0` e `langchain-core==1.6.9` (uv lock). Contratos do import-linter da LG-42. | `apps/api-ai-squad-v4/pyproject.toml` | — | `lint-imports` verde com os contratos novos. Um import proibido de propósito em application faz o lint falhar. | lint | LG-42 |
| T3 [P] | Domínio `session_plan.py` (`SessionPlan`, `PhaseSpec`, `Seat`) e funções puras portadas (`compose_prior`, `slice_lens`, `phase_word_cap`, `phase_units`, `strip_declarations`, `sanitize`, `compile_record`, `join_contribs`) | `orchestration/domain/` | — | Paridade com os casos da v2 | unit, com casos espelhados dos testes da v2 | LG-10, LG-18 |
| T4 | Mirror de orquestração lendo as colunas que o admin grava (LG-31) e a porta `SessionCatalog.load_plan` (tabela do design §4: participantes em 3 formas, persona por settings, slices e métodos por `uses_*`). Adaptador SQLAlchemy com cache Redis. | `orchestration/infrastructure/persistence/` | T3 | `load_plan` monta o plano completo de um squad criado por `POST /api/v1/admin/squads` (fixture com papéis, membros, fases e agentes com métodos e slices) | integração (testcontainers) + conformance fake × SQL | LG-31, LG-32, LG-33 |
| T5 [P] | Porta `SessionMaterial` (slices de dossiê e métodos publicados) + adaptador + fake | `orchestration/application/ports`, `infrastructure` | T3 | O catálogo da lente e o conteúdo vêm do banco | integração + fake | LG-13 |
| T6 [P] | Prompts `prompts/session/*.v1.txt` e `.json`, verbatim, mais o script de goldens que roda o legado e gera os fixtures | `application/engine/prompts/session/`, `scripts/`, `tests/unit/.../prompts_golden/` | T3 | Todo prompt da tabela do design §6 tem arquivo e golden | unit de goldens | LG-20, LG-21, LG-22 |
| T7 | Builders de prompt (`SessionPromptBuilder`): system e user da lente, material (ferramenta e pré-injeção), enquadramento, síntese, fase sem membros, consolidações e round-robin | `application/engine/phases/prompts.py` | T6 | Os goldens batem byte a byte | unit | LG-11 a LG-17, LG-21 |
| T8 | Migration v4 `orch_*`: `orch_run.engine` e os kinds `LENS`, `PHASE` e `TURN`. No domínio, `Run.engine`, os `StepKind` novos e a chave de idempotência por fase. | `migrations/versions/`, `domain/run.py`, `domain/step.py`, mappers e repos | — | Migração ida e volta. O `StartRun` grava o engine a partir de `RUN_ENGINE_DEFAULT`. | integração `test_migrations` + unit do domínio | LG-01, LG-03 |
| T9a | Porta `LlmGateway` para o motor `graph`: `response_format` opcional (None = texto livre → `LlmResult.text`), `max_output_tokens`, `tool_choice` (`auto`/`required`) e `LlmTerminalError(LlmError)` para 401, 403 e quota. Nos adaptadores SDK e LangChain e nos fakes. | `ports/outbound/llm.py`, `infrastructure/llm/`, `tests/fakes/llm.py` | T12 | Os adaptadores fazem chamada de texto, aplicam teto, forçam ferramenta e classificam erro terminal. O motor `loop` fica intacto. | unit (MockTransport) dos 2 adaptadores + fakes | LG-06, LG-12, LG-13 |
| T9 | `SessionPhaseService` (porta inbound `PhaseExecutionApi`): `resume_state`, `run_orchestrator_phase`, `run_lens` (com o laço de ferramentas), `consolidate`, `round_robin_turn`, `consolidate_debate`, `close_phase` e `finish`. Cobre checagem de cancelamento, limites, begin e finish com fencing, e fail-soft com erro terminal. | `application/engine/phases/service.py` | T4, T5, T7, T8, T9a | Todos os caminhos testados com o `ScriptedLlm` fake | unit (harness como o `engine_harness`) | LG-03 a LG-06, LG-12 a LG-17 |
| T10 | `LangGraphRunExecutor`: grafo (`resume`, `route`, `fan_out`/`Send`, `lens`, `consolidate`, `orchestrator_phase`, `round_robin`, `close_phase`, `finish`) e mapeamento de `RunStopped`, `LeaseLostError` e `ConcurrentModificationError` para `ExecutionResult` | `infrastructure/engine/graph/` | T9, T2 | Run fake completo. Retomada no meio do fan-out não refaz as lentes `SUCCEEDED`. | unit do executor com o serviço fake + integração com worker | LG-02, LG-03, LG-04, LG-12 |
| T11 | `EngineDispatcher` (RunExecutor que despacha por `run.engine`) e wiring no `container.py`, mais as settings do design §8 | `application/engine/`, `bootstrap/` | T10 | O worker executa `loop` e `graph` lado a lado | unit + e2e | LG-01 |
| T12 [P] | `LangChainAzureLlmGateway`, `retry.py` extraído e a factory por `LLM_CLIENT`. Verificar a API no Context7 antes de escrever. | `infrastructure/llm/` | T2 | Paridade de contrato com o adaptador SDK (respx: structured, tools, usage, 429, timeout e erros) | unit (respx) + external smoke | LG-40, LG-41 |
| T13 | SSE e detalhe para runs `graph`: o `build_snapshot` usa o artefato PHASE, mais `contributors*`, `phase_ok`, `primitive` e o readout da síntese | `domain/session_stream.py`, `use_cases/session_stream.py`, router do detalhe | T8, T9 | Os frames batem com o formato do `PhaseArtifact` da v2. Runs `loop` sem mudança. | unit + e2e | LG-50 a LG-52 |
| T14 | Aceite: e2e completo de um squad no formato do `opportunity-committee` **cadastrado pelo admin** no próprio teste, com LLM fake (SSE do início ao fim), retomada, cancelamento no round-robin e smoke Azure `external` | `tests/e2e`, `tests/integration`, `tests/external` | T11, T12, T13 | Critérios de aceite 1 a 6 da spec | e2e, integração e external | todos |
| T15 | Docs: `docs/decisions.md` (AD-24, com o LangGraph superando a FONTE §3 e §15), README (settings), memória e STATE | `apps/api-ai-squad-v4/docs`, `.specs/project/STATE.md` | T14 | Decisões registradas | — | — |

## Ordem e paralelismo

```
T2 ─────────────────────────┬─► T10 ─► T11 ─┐
T3 ─┬─► T4 ─┐                                │               ├─► T14 ─► T15
    ├─► T5 ─┼─► T9 ─────────────────────────┘               │
    └─► T6 ─► T7 ─┘     T8 ─► (T9, T13)       T12 ───────────┤
                                               T13 ──────────┘
```

As tasks começam em três frentes paralelas: T2 + T12, T3 → (T4, T5, T6) e T8. Não há migration no `ai_crew` (D-4 revisada).
