# api-ai-squad-v4 — motor de sessão em LangGraph (onda 1: fases e síntese)

Escopo: **Complex**. Envolve um framework novo e mais de 25 prompts portados.

**Fonte de dados (D-4 revisada):** o motor lê só o que o **admin do v4** grava no `ai_crew` e nas
`orch_*_settings`. Não lê o `crew_data`, nem cria colunas novas no `ai_crew`.
Decisões em `context.md`. A pesquisa do legado está em `legado-execucao-e-prompts.md`.

## Problema

O v4 já cria, acompanha e cancela a sessão do front (`/squad/v1/session`). O que ele executa,
porém, é um laço genérico: o orquestrador decide e um participante executa uma tarefa por vez,
com só 4 prompts genéricos. Esse laço ignora o que o `ai_crew` descreve do squad: `primitive`,
`consolidate`, `rounds`, `context`, `posture`, `orchestrator_title`, `budget`, `tasks` por papel e
os dossiês e métodos do especialista. O resultado da sessão sai bem abaixo do que o motor v2 do
`api-ai-squad` entrega para o mesmo squad.

## Objetivo

Executar uma sessão no v4 com o **fluxo e os prompts do motor v2**, implementados como um grafo
LangGraph atrás do `RunExecutor`. A arquitetura do v4 se mantém: hexagonal, checkpoint por passo
no Postgres, lease, cancelamento e SSE derivado do banco.

## Fora do escopo (onda 2 ou depois)

- Entregável por template HTML e fragmentos, quality-gate, grounding, reparo e chat. A sessão
  termina com o readout em markdown da fase de síntese. Se a receita não tiver uma fase de síntese,
  o readout é a concatenação das fases, como hoje.
- Contrato de saída por campos (`fields.per_unit`), `inject` e `units`/`units_from`. Esses campos
  não existem na estrutura do v4 (D-4, D-10). Voltam só se o admin passar a gravá-los.
- Consolidação `transpose` e contrato estruturado da matriz (`converge-decision-matrix` em
  JSON schema). Nesta onda, a matriz segue pelo contrato de texto.
- Gate HITL (`phase.gate`). A v2 nunca pausa, e esta onda mantém isso.
- Evento de custo para o `api-app` (AD-22b).
- `PostgresSaver` e checkpointer do LangGraph (D-1).

## Requisitos

### Motor e seleção

| ID | Requisito |
|---|---|
| LG-01 | `orch_run.engine` (`loop` ou `graph`) é gravado na criação a partir de `RUN_ENGINE_DEFAULT`. O scheduler despacha cada run para o executor do motor gravado nele. |
| LG-02 | Um run `graph` executa as fases do `squad_version` publicado na ordem de `ordinal`, uma de cada vez, e avança `current_step_index` ao fechar cada fase. |
| LG-03 | Checkpoint: cada contribuição de lente e cada artefato de fase são gravados (`orch_run_step` + `orch_artifact`) antes de seguir. Quando o run é retomado por outro worker, o que já tem `SUCCEEDED` não é refeito. Isso vale para a fase inteira e também para cada lente de uma fase pela metade. |
| LG-04 | Cancelamento: entre nós e antes de cada chamada de LLM, o motor relê o run. Se o run não estiver `RUNNING`, para sem gravar o resultado em voo. Isso preenche as lacunas da v2, que não checava no round-robin nem na consolidação. |
| LG-05 | Os limites `max_steps`, tokens e custo do run valem por chamada. Ao estourar, o run termina `FAILED` com o motivo do limite. |
| LG-06 | Erro terminal do provedor (quota, 401 ou 403) leva o run a `FAILED`. Uma lente que falha vira a contribuição `_(contribuição indisponível: …)_` com `ok=false`, e a fase segue em fail-soft, como na v2. |

### Fluxo das fases (paridade com a v2)

| ID | Requisito |
|---|---|
| LG-10 | Prior por fase, com os defaults da v2 (D-10): as últimas `direct` fases entram inteiras (3 na síntese e 1 nas demais), com o teto `PRIOR_DIRECT_MAX_CHARS`. As anteriores entram por `## Resumo` ou recorte, com o teto `PRIOR_SUMMARY_MAX_CHARS`. Entram todas as fases fechadas. |
| LG-11 | `frame-challenge`: uma chamada do orquestrador com o prompt de enquadramento. O artefato traz `contributors=[orchestrator_title]` e o primeiro artefato vira o briefing da sessão. |
| LG-12 | Fase com participantes: as lentes rodam **em paralelo** (fan-out do LangGraph), limitadas pelo `LlmRateLimiter`. Cada lente recebe o system da lente e o user da lente da v2 (§3.3 e §3.4), já com o material, o prior e a tarefa. A tarefa é `squad_phase.tasks[role_id]`, senão `tasks[slug]`, senão a tarefa genérica da primitiva. O teto de palavras é `SPAWN_WORD_CAP` (D-9). Quem senta na fase segue `participants`, que pode ser `all`, slug de agente ou `role_id` (D-11). |
| LG-13 | Material da lente pelo caminho de ferramenta. São oferecidas `abrir_dossie` e `abrir_metodo`, com catálogo fechado só do que o admin gravou: as slices do especialista (`expert_dossier_slice` com `purpose`, conteúdo em `dossier_slice_version.body`), ou todas as slices do dossiê do assento (`squad_expert.dossier_id`), e os métodos dele (`expert_method` com `purpose`/`modes`, conteúdo em `method_version.body`). A ferramenta só é oferecida se `uses_dossiers`/`uses_methods` estiverem ligados. Valem os tetos de aberturas e de orçamento de leitura e até 4 rodadas, com as mesmas respostas do dispatch da v2. Sem suporte a ferramentas, o material entra por pré-injeção. |
| LG-14 | Consolidação conforme `consolidate`. `synthesize` é o default e roda o prompt da v2. `record` faz o orquestrador escrever o cabeçalho e grava as contribuições na íntegra. `none` só compila o registro, sem LLM. Todos recebem o contexto comum (desafio, briefing e, se houver, "Unidades da fase anterior"). |
| LG-15 | Fase sem membros: tenta o sintetizador (`squad_version.synthesizer_fallback_expert_id`, gravado pelo admin como `synthesizer_fallback_agent_slug`). Se não houver, faz uma consolidação pelo orquestrador com o prompt "fase sem membros". |
| LG-16 | `round-robin`: debate sequencial por `rounds` × membros, com o transcript acumulado, seguido da consolidação do debate. |
| LG-17 | `synthesis`: uma chamada do orquestrador com o prompt de readout decisivo sobre o prior. O texto vira o readout da sessão (`ended`). |
| LG-18 | Todo texto de saída passa pelo `_sanitize` da v2: remove `<think>`, desembrulha a cerca de documento e troca `—` por `, `. |

### Prompts

| ID | Requisito |
|---|---|
| LG-20 | Todos os prompts de fase da v2 (`legado-execucao-e-prompts.md` §3.1 a §3.5) viram arquivos versionados em `application/engine/prompts/` (`*.v1.txt`), carregados pelo `FilePromptRepository`. A versão de cada um é gravada em `RunStep.prompt_version`. |
| LG-21 | O texto é **verbatim** do legado. Só mudam os placeholders (`$var`, via `string.Template`). Um teste de golden compara cada prompt renderizado com um fixture tirado do legado. |
| LG-22 | Valores do system vêm do `squad_version` gravado pelo admin: `orchestrator_title`, `language`, `context` e `posture`. A persona vem de `orch_expert_settings.system_prompt` ou de `expert_version.persona`, com as tabelas `## Seus dossiês` e `## Seus instrumentos` removidas. A orientação do orquestrador vem de `tasks.orchestrator`/`orchestrator_auto`, e `variant` entra como "Modo desta fase". |

### Dados (D-4 revisada)

| ID | Requisito |
|---|---|
| LG-30 | Nenhuma migration no `ai_crew` e nenhuma leitura do `crew_data`. A única migration é a de `orch_*` do próprio v4 (LG-01, LG-03). |
| LG-31 | O mirror de orquestração (`ai_crew_models.py`) passa a ler colunas que o admin já grava. Em `squad_phase`: `primitive`, `rounds`, `variant`, `consolidate`, `artifact` e `writer` (este só informativo, D-12). Em `squad_version`: `language`, `orchestrator_title`, `context`, `posture` e `synthesizer_fallback_expert_id`. |
| LG-32 | A porta `SessionCatalog.load_plan(workflow_id, tenant_id)` monta o `SessionPlan` do mesmo `squad_version` publicado que o `WorkflowRepository` usa. Aplica a visibilidade por tenant de hoje (D-4 do v4) e resolve experts publicados. Um squad salvo e publicado pelo admin roda sem nenhum passo extra. |
| LG-33 | `squad_phase.budget` é ignorado pelo motor `graph` (D-9). `gate` e `hitl` não pausam nesta onda. |

### LangChain (D-2)

| ID | Requisito |
|---|---|
| LG-40 | O adaptador `LangChainAzureLlmGateway` implementa `LlmGateway` sobre `AzureChatOpenAI` (Responses API), com `with_structured_output(json_schema, strict)` e `bind_tools`. A escolha entre ele e o adaptador SDK é por `LLM_CLIENT` (`sdk` ou `langchain`). |
| LG-41 | O adaptador LangChain mantém o contrato do SDK: usage com tokens de entrada, saída e cache, custo pela `PriceTable`, span OTel, `max_retries=0` com retry só em 429 e o mapeamento de erros para `LlmError`/`LlmTimeoutError`. |
| LG-42 | import-linter: `langchain*` e `langgraph` ficam proibidos em domain e application. `langgraph` só aparece em `infrastructure/engine/graph`, e `langchain_*` só em `infrastructure/llm`. |

### SSE e leitura

| ID | Requisito |
|---|---|
| LG-50 | Para runs `graph`, `build_snapshot` usa o **artefato da fase** como texto da fase. Os campos `contributors`, `contributors_ok`, `contributors_total`, `phase_ok` e `primitive` aparecem no frame `phase`, com o mesmo formato do `PhaseArtifact` da v2. |
| LG-51 | `ended` (`done`) leva o readout da síntese em `readout_format: "markdown"`. O detalhe `GET /squad/v1/session/{id}` traz o mesmo. Os runs `loop` continuam como estão. |
| LG-52 | Os frames não carregam provider, modelo, tokens, custo nem prompts (regra "nunca expor a LLM ao cliente"). |

## Critérios de aceite

1. Um run `graph` do `opportunity-committee` **cadastrado pelo admin** (`POST /api/v1/admin/squads` no teste) com `LLM_PROVIDER=fake` passa por todas as fases. Para cada fase, o SSE mostra `plan`, `progress` e `phase`, e no fim `ended:done` com readout. Coberto por teste e2e.
2. Matar o worker no meio de uma fase paralela e retomar não refaz as lentes que já tinham `SUCCEEDED`. Coberto por teste de integração.
3. Cancelar durante o round-robin termina `interrupted` sem gravar a fala em voo.
4. Os goldens dos prompts batem, byte a byte, com os textos do legado para o mesmo input.
5. O gate passa: `ruff`, `mypy --strict`, `lint-imports` (com os contratos novos), unit com cobertura ≥ 85% em domain e application, integration e e2e.
6. Smoke real com Azure via `LLM_CLIENT=langchain` em uma sessão curta (`external`).
