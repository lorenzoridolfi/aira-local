# Design — api-ai-squad-v4-llm-usage

## Visão

```mermaid
flowchart LR
  subgraph app[application]
    S[usage_scope / usage_operation<br/>ContextVar] --- P((UsagePublisher port))
  end
  RE[RunEngine / LangGraphRunExecutor<br/>triagem · chat · Estúdio] -- abre escopo --> S
  CS[phases · deliverable · judge] -- troca operation --> S
  G[UsageReportingLlmGateway<br/>decorator] -- lê escopo + LlmResult --> P
  G --> A[Azure adapters<br/>SDK / LangChain]
  P --> H[ApiAppUsagePublisher<br/>asyncio.Queue + task + httpx]
  H -- POST /internal/llm-usage --> API[(api-app<br/>llm_usage_events)]
```

## Decisões

- **D-1 Decorator no gateway, não em cada call site.** Todas as chamadas passam pelo
  `LlmGateway` (`call_llm`, triagem, chat, `CastAdvisorBridge`). Envolver o gateway no
  bootstrap cobre todas de uma vez e mantém os call sites sem I/O novo.
- **D-2 Identidade por `ContextVar`** (como `log_context`), em `app/shared/application/llm_usage.py`.
  O `LlmRequest` não carrega tenant/usuário; colocar isso nele espalharia identidade por todo o
  motor. `asyncio` copia o contexto ao criar tasks, e o LangGraph roda nós async como tasks →
  o escopo aberto no `execute` do run chega às lentes paralelas (verificado em teste).
- **D-3 `operation` padrão por `call_role`**, sobrescrita só onde o papel é ambíguo:
  `ORCHESTRATOR→squad_orchestration`, `PARTICIPANT→squad_spawn`, `SYNTHESIS→squad_synthesis`,
  `JUDGE→squad_quality_gate`, `CHAT→squad_chat`, `TRIAGE→squad_triage`,
  `AUTHORING→squad_studio_experts`. Overrides: `round_robin_turn` → `squad_round_robin`,
  `Judge.ground_claims` → `squad_grounding`. O escopo guarda `operation: str | None`; `None` =
  derivar do papel.
- **D-4 `LlmResult` ganha `provider_response_id: str | None` e `reasoning_tokens: int | None`**
  (defaults `None`, compatível com o fake e testes). Os adaptadores Azure preenchem.
- **D-5 Publicador async** (a v4 é asyncio, o legado era thread): `asyncio.Queue(maxsize=1000)`
  + uma task despachante criada no primeiro `publish` (loop já rodando), `httpx.AsyncClient`
  compartilhado. Mesmos parâmetros do legado. `aclose(timeout=3)` drena e cancela; entra em
  `resources.closers`, que roda depois de `worker.stop()`.
- **D-6 URL** em `Settings.api_app_internal_url` com `AliasChoices("API_APP_INTERNAL_URL",
  "CREW_API_APP_INTERNAL_URL", "API_APP_URL")`. Não passa por `resolve_secrets`: o
  `load_shared_secret_into_env` (`env_secret.py`) já copia o secret compartilhado inteiro para a
  env no boot. A exigência é um erro de `Settings` (`_usage_errors`) só com Azure; com fake o
  gateway não é envolvido (SPEC_DEVIATION: sem `NullUsagePublisher`, desnecessário).

## Componentes

| Arquivo | Papel |
| --- | --- |
| `app/shared/application/llm_usage.py` | `OP_*`, `UsageScope`, `usage_scope()`, `usage_operation()`, `current_usage_scope()`, `user_id_from_sub()` |
| `app/modules/orchestration/application/ports/outbound/usage.py` | `UsageEvent` (+ `to_payload`, `event_key_for`), `UsagePublisher` Protocol |
| `app/modules/orchestration/infrastructure/llm/usage_reporting.py` | `UsageReportingLlmGateway` (D-1, D-3, LU-08) |
| `app/modules/orchestration/infrastructure/usage/api_app_publisher.py` | `ApiAppUsagePublisher` (LU-07, LU-10) |
| `ports/outbound/llm.py`, `azure_openai.py`, `langchain_azure.py` | D-4 |
| `bootstrap/settings.py`, `container.py` | D-6, composição |
| `run_engine.py`, `graph/executor.py` | escopo do run |
| `phases/service.py`, `deliverable/judge.py` | overrides de operation |
| `triage.py`, `session_chat.py`, `admin/.../cast.py` | escopo por request |
