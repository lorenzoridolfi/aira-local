# Tasks — api-ai-squad-v4-llm-usage

Gate de cada task: `uv run pytest <testes da task> -q` + `uv run ruff check` + `uv run mypy` nos
arquivos tocados (só o alterado — memória "testar só o alterado").

- [x] T1 Escopo e taxonomia — `app/shared/application/llm_usage.py`. Done: testes de
  aninhamento, derivação de operation, propagação para `asyncio.gather`/tasks, guarda de UUID.
  (LU-05, LU-06, D-2, D-3)
- [x] T2 Evento e porta — `ports/outbound/usage.py`. Done: `to_payload` igual ao legado
  (total calculado, datetime ingênuo → UTC), `event_key_for`. (LU-01, LU-03) [P com T1]
- [x] T3 `LlmResult` + adaptadores Azure (SDK Responses/Chat, LangChain) preenchem
  `provider_response_id` e `reasoning_tokens`. Done: testes dos adaptadores. (LU-03, LU-04, D-4)
- [x] T4 `UsageReportingLlmGateway`. Depende de T1–T3. Done: publica 1 evento por sucesso,
  nada em erro, `usage_scope_missing` sem escopo, publish que levanta não afeta a chamada.
  (LU-01, LU-02, LU-08)
- [x] T5 `ApiAppUsagePublisher` (sem `NullUsagePublisher`: fake não envolve o gateway). Depende de T2. Done: testes com
  `httpx.MockTransport`: 201/200 ok, 4xx sem retry, 5xx 3×, breaker 5/30 s, fila cheia,
  tenant vazio, `aclose` drena com teto. (LU-07, LU-10)
- [x] T6 Config + composição: `api_app_internal_url` (aliases; o secret chega pela env), exigência
  com Azure, decorator e closer no container, log `llm_usage_on`. Depende de T4, T5. (LU-09)
- [x] T7 Escopos nos pontos de entrada: `RunEngine`, `LangGraphRunExecutor`, triagem, chat,
  Estúdio; overrides `round_robin_turn` e `ground_claims`; remover a nota "no usage publisher"
  do `admin_bridge.py` e atualizar AD-22 (b) / nova AD em `docs/decisions.md`. Depende de T1.
  Done: teste de ponta a ponta com fake gateway + publicador em memória num run `graph`
  (operations e correlation corretos). (LU-05, LU-06)
