# Design — motor de sessão em LangGraph (onda 1)

## 1. Ponto de partida (v4 hoje)

- `RunScheduler` (`application/engine/scheduler.py`) faz o claim por lease e chama
  `RunExecutor.execute(run_id, owner)`. O `RunEngine` é a única implementação.
- `RunEngine` alterna `OrchestratorTurn` e `ParticipantTurn`. Cada passo segue o padrão
  `_begin` (commit `RUNNING`) → LLM fora de transação → `_finish_*` (commit com fencing por
  `version` e `lease_owner`).
- O `LlmGateway` é uma porta com `LlmRequest`, `LlmResult` e `Usage`. O adaptador
  `AzureOpenAiLlmGateway` usa a Responses API, e há também o fake determinístico.
- O SSE deriva tudo do banco. `build_snapshot` monta uma fase por `WorkflowStep` com os TASK
  `SUCCEEDED`.
- Os prompts ficam em arquivos `prompts/*.v1.txt`, lidos pelo `FilePromptRepository`. A versão vai
  para `RunStep.prompt_version`.

## 2. Visão

```
RunScheduler ──► EngineDispatcher (RunExecutor)
                   ├─ run.engine == "loop"  → RunEngine (inalterado)
                   └─ run.engine == "graph" → LangGraphRunExecutor   [infrastructure/engine/graph]
                                                  │ topologia + estado do grafo
                                                  ▼
                                   SessionPhaseService               [application/engine/phases]
                                   (cancel check · begin/finish step · prior · prompts · LLM)
                                                  │ portas
                         ┌────────────────────────┼─────────────────────────┐
                    UnitOfWork (orch_*)     LlmGateway (SDK | LangChain)   SessionCatalog (ai_crew)
```

Regra de camadas (LG-42):
- `domain` e `application` não importam `langgraph` nem `langchain*`.
- O grafo só conhece o serviço por uma porta inbound, `PhaseExecutionApi` (Protocol).

## 3. Grafo

O grafo usa `StateGraph(SessionState)` (`langgraph.graph`, `langgraph.types.Send`). É compilado
**uma vez por run**, a partir do `SessionPlan`, e sem checkpointer.

```
START → resume ──► route ──┬─ "orchestrator" → orchestrator_phase ─────────────┐
                           ├─ "lenses"       → fan_out ─Send×N→ lens ─► consolidate ┤
                           ├─ "round_robin"  → round_robin (laço interno) ─────┤
                           └─ "end"          → finish → END                    │
                                     ▲                                          │
                                     └──────────── close_phase ◄────────────────┘
```

| Nó | Faz |
|---|---|
| `resume` | Lê do banco as fases fechadas (artefatos), o briefing e as lentes já `SUCCEEDED` da fase corrente, e semeia o estado. É ele que implementa a retomada (LG-03) sem checkpointer. |
| `route` | É uma aresta condicional. Escolhe o caminho pela `primitive` e pelos membros da fase `current_step_index`, ou `end` quando passou da última. |
| `fan_out` | Devolve `[Send("lens", LensInput) …]`, um por membro que ainda não tem contribuição `SUCCEEDED`. |
| `lens` | Chama `service.run_lens(...)`. O reducer `contributions: Annotated[list, operator.add]` junta os resultados. |
| `consolidate` | Chama `service.consolidate(phase, contributions)` conforme o `consolidate`. |
| `orchestrator_phase` | Cobre `frame-challenge`, `synthesis` e fase sem membros. |
| `round_robin` | Itera rodadas × membros com `service.round_robin_turn`, persistindo cada fala e checando cancelamento, e depois `service.consolidate_debate`. |
| `close_phase` | `service.close_phase` grava o artefato, faz `run.advance_step()` e publica `step.completed`. |
| `finish` | `service.finish` completa o run com o readout. |

**Concorrência.** O grafo roda com `max_concurrency = SESSION_LENS_CONCURRENCY` no config do
`ainvoke`. Cada chamada de LLM ainda pega um slot do `LlmRateLimiter`.

**Parada.** Cada método do serviço relê o run antes de chamar o LLM. Se o run não estiver
`RUNNING`, lança `RunStopped`. O executor captura a exceção e encerra sem gravar.
`LeaseLostError` e `ConcurrentModificationError` também propagam para fora do grafo, e o executor
devolve o mesmo `ExecutionResult` que o `RunEngine` devolveria.

**Recursion limit.** Calculado como `fases × (3 + membros × rodadas) + 10`.

## 4. Domínio novo (`domain/session_plan.py`)

Os dataclasses são frozen. O mapper monta o plano **só a partir do que o admin do v4 grava**
(LG-31, LG-32). A tabela abaixo mostra de onde vem cada campo:

| Campo do plano | Origem (gravada pelo admin) |
|---|---|
| `orchestrator_title`, `language`, `context`, `posture` | `squad_version` |
| `synthesizer_key` | `squad_version.synthesizer_fallback_expert_id` → `expert.slug` |
| fase: `key`, `name`, `primitive`, `tasks`, `rounds`, `variant`, `consolidate` | `squad_phase` (`consolidate` nulo = `synthesize`) |
| membros da fase | `squad_phase.participants` (`all`, slug de agente ou `role_id`, D-11) × `squad_expert` (assento e `role_id`) × expert publicado e visível ao tenant |
| `Seat.persona` | `orch_expert_settings.system_prompt` → `expert_version.persona` |
| `Seat.dossier_slices` | `expert_dossier_slice` (+ `purpose`), senão as slices do `squad_expert.dossier_id` / `expert_dossier`, só se `uses_dossiers` |
| `Seat.methods` | `expert_method` (+ `purpose`, `modes`) → `method_version` publicado, só se `uses_methods` |
| conteúdo aberto pela ferramenta | `dossier_slice_version.body` / `method_version.body` (versão publicada) |

Não entram, por não existirem na estrutura do v4 (D-10): `fields`, `inject`, `units`, `unit` e
`units_from`. `budget` é ignorado (D-9).


- `SessionPlan`: `squad_title`, `orchestrator_title`, `language`, `context`, `posture`,
  `synthesizer_key | None` e `phases: tuple[PhaseSpec]`.
- `PhaseSpec`: `key`, `name`, `primitive`, `members: tuple[Seat]`, `tasks` (role ou slug → texto,
  mais `orchestrator` e `orchestrator_auto`), `rounds`, `variant` e `consolidate`.
- `Seat`: `expert_key`, `version`, `name`, `role`, `persona`, `dossier_slices`
  (ref → `para_que_serve`) e `methods` (slug → `para_que_serve` e modos).
- Funções puras portadas da v2, com testes unitários espelhando a v2:
  - `compose_prior`, `slice_lens`, `phase_word_cap`, `phase_units`, `strip_declarations` e
    `sanitize`;
  - `compile_record` e `join_contribs`.

`Workflow` e `WorkflowStep` continuam como estão. O `SessionPlan` é uma visão a mais do mesmo
`squad_version`, carregada pela porta `SessionCatalog.load_plan(workflow_id, tenant_id)`.

## 5. Persistência

**Migration v4, `orch_*`:**
- Adiciona `orch_run.engine text not null default 'loop'`.
- Estende `orch_run_step.kind` com `LENS`, `PHASE` e `TURN` (fala de round-robin).
- O conteúdo vai para `orch_artifact`:
  - LENS: `{text, ok, agent_name, role}`;
  - PHASE: `{text, primitive, contributors[], contributors_ok, contributors_total, phase_ok}`.
- `idempotency_key` segue o formato `"{run_id}:{phase}:{lens|turn|phase}"`, em vez de sequência
  pura. Assim a retomada encontra o passo por chave.

**Sem migration no `ai_crew`** (D-4 revisada). O mirror de orquestração ganha só o mapeamento das
colunas que já existem e que o admin grava (LG-31).

**Leitura de material da lente:**
- Slices: `dossier_slice_version.body`, a versão publicada.
- Métodos: `method_version.body`.

As duas leituras passam pela porta `SessionMaterial`, com cache Redis como os demais catálogos.

## 6. Prompts (LG-20, LG-21)

Os arquivos ficam em `application/engine/prompts/session/`, com placeholders `string.Template`:

| Arquivo | Origem (legado) |
|---|---|
| `orchestrator_system.v1.txt` (+ `squad_extras` em código) | v2 `runner.py:483` `_ORCH_SYSTEM`, l.761 |
| `lens_system.v1.txt`, `grounding_tag.v1.txt`, `grounding_divergence.v1.txt`, `depth_cap.v1.txt`, `depth_free.v1.txt` | `runner.py:695`, 501, 518 |
| `lens_user.v1.txt` | `runner.py:2351` |
| `generic_tasks.v1.json` | `_GENERIC_TASK`, `_DEFAULT_TASK` |
| `material_tools.v1.txt`, `material_dossier.v1.txt`, `material_methods.v1.txt` | `toolbox.py:312`, `dossier.py:255`, `methods.py:191` |
| `tools.v1.json` (descrições e mensagens do dispatch) | `toolbox.py:54`, 104–172 |
| `frame_challenge.v1.txt`, `auto_gate_guidance.v1.txt` | `runner.py:1504`, 2543 |
| `synthesis.v1.txt` | `runner.py:1515` |
| `phase_without_members.v1.txt` | `runner.py:1578` |
| `consolidate_context.v1.txt`, `consolidate_synthesize.v1.txt`, `consolidate_record.v1.txt`, `phase_level_rule.v1.txt`, `no_verdict_rule.v1.txt` | `runner.py:2678–2886`, 2612 |
| `round_robin_turn.v1.txt`, `round_robin_consolidate.v1.txt` | `runner.py:2455`, 2526 |

Os prompts atuais do v4 (`orchestrator_system.v1`, `participant_envelope.v1`) continuam, porque
servem ao motor `loop`.

**Goldens.** `tests/unit/orchestration/application/engine/prompts_golden/` guarda, para cada
prompt, um par `(input.json, expected.txt)`. O `expected.txt` sai do legado, por um script
pontual que importa o runner v2 com o mesmo input. O script e os fixtures entram no repositório.

## 7. LangChain (LG-40, LG-41)

`infrastructure/llm/langchain_azure.py`:
- `AzureChatOpenAI(azure_endpoint, api_version, api_key, azure_deployment=resolve_deployment(...),
  use_responses_api=True, max_retries=0, timeout, reasoning={"effort": ...})`.
- Mensagens: `LlmMessage` → `SystemMessage`, `HumanMessage`, `AIMessage(tool_calls)` ou
  `ToolMessage`.
- Saída estruturada: `bind(response_format={"type": "json_schema", ...strict})` ou
  `with_structured_output(schema, method="json_schema", strict=True, include_raw=True)`. Usar
  `include_raw` para obter o `usage_metadata`.
- Ferramentas: `bind_tools([...], strict=True)` com `LlmTool` → `{"type": "function", ...}`.
- Usage: `AIMessage.usage_metadata` (`input_tokens`, `output_tokens`,
  `input_token_details.cache_read`) → `Usage`, e custo pela mesma `PriceTable`.
- O retry em 429 reaproveita a função de backoff do adaptador SDK, extraída para
  `infrastructure/llm/retry.py`.

**A verificar na implementação (Context7):** o formato exato de `reasoning` e de
`with_structured_output(include_raw=True)` na Responses API do `langchain-openai` 1.7.

**Versões checadas no PyPI em 09/10/2026:**
- `langgraph==1.2.14` (exige `langchain-core<2,>=1.4.7`);
- `langchain-openai==1.7.0` (exige `openai<4,>=2.45`, compatível com o `openai==3.24.0` fixado);
- `langchain-core==1.6.9`.

## 8. Settings novas

Todas ficam em `bootstrap/settings.py`. No AWS, vêm do Secret Manager.

| Setting | Valores e default |
|---|---|
| `RUN_ENGINE_DEFAULT` | `loop` ou `graph`, default `loop` até o aceite |
| `LLM_CLIENT` | `sdk` ou `langchain`, default `sdk` |
| `SESSION_LENS_CONCURRENCY` | default 4 |
| `SESSION_SPAWN_TOOLS` | `on` ou `off` |
| `SESSION_TOOL_ROUNDS` | 4 |
| `PRIOR_DIRECT_MAX_CHARS` | 8000 |
| `PRIOR_SUMMARY_MAX_CHARS` | 3500 |
| `ORCH_CONTEXT_MAX_CHARS` | paridade com a v2 |
| `ORCH_SECTION_MAX_CHARS` | paridade com a v2 |
| `DOSSIER_AGENT_MAX_CHARS` | 100000 |
| `METHOD_AGENT_MAX_CHARS` | 9000 |
| `SPAWN_WORD_CAP` | paridade com a v2 |

## 9. Riscos

- **Tamanho dos prompts.** Lentes paralelas com dossiê aberto por ferramenta custam caro. Os
  limites do run (tokens e custo) precisam de defaults compatíveis com uma sessão da v2. Medir no
  smoke.
- **Paridade de cache de prefixo.** A ordem system → material → prior foi pensada para o cache.
  Mantê-la.
- **Sem `fields`, `inject` e `units`** na estrutura do v4, as fases de convergência (matriz,
  refinamento por conceito) perdem o contrato de saída que a v2 aplicava ao `opportunity-committee`
  em disco. A saída fica mais livre que a da v2 para esse squad. Se fizer falta, o caminho é o
  admin passar a gravar esses campos, numa spec própria.
