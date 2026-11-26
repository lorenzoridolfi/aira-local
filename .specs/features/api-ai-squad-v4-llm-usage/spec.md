# api-ai-squad-v4 — publicar o consumo de LLM no ledger do api-app (`llm_usage`)

Pedido (14/10/2026): "a api-ai-squad precisa enviar para a api-app a mesma estrutura existente
na api-ai-squad-old de tokens utilizados".

## Problema

A v4 (`apps/api-ai-squad`, motor LangGraph) mede tokens e custo de cada chamada (`Usage` no
`LlmResult`), mas só os usa no orçamento do run (`orch_*`), em spans OTel e no log. Nada sai
para o api-app: desde a troca do serviço (14/10) as sessões de squad não entram em
`llm_usage_events`. Lacuna registrada em AD-22 (b) e em `admin_bridge.py:175`.

O legado (`apps/api-ai-squad-old/src/llm/usage.py`) publicava um evento por resposta do
provedor em `POST {API_APP_INTERNAL_URL}/internal/llm-usage`, fail-open (fila, retry, breaker).

## Contrato (inalterado — `api-app/src/presentation/internal/dto/record-llm-usage.dto.ts`)

```json
{"event_key", "provider_response_id", "tenant_id", "user_id", "correlation_id",
 "operation", "provider", "model", "input_tokens", "output_tokens", "cached_tokens",
 "cache_write_tokens", "reasoning_tokens", "total_tokens", "occurred_at"}
```

## Requisitos

- LU-01 Toda chamada **bem-sucedida** do `LlmGateway` (motor `graph` e `agentic`, entregável,
  juiz, triagem, chat e Estúdio) gera **um** evento no formato acima, com o mesmo
  `to_payload()` do legado: `total_tokens = input + output` calculado (nunca do provedor);
  `occurred_at` com offset (UTC), instante da resposta.
- LU-02 `provider = "azure"` (nome do legado para Azure OpenAI); `model` = deployment que
  respondeu (`LlmResult.deployment`).
- LU-03 `event_key = "azure:{provider_response_id}"` quando o provedor devolve id; senão
  `"azure:call:{uuid4}"`. `provider_response_id` = `response.id` (Responses), `completion.id`
  (Chat Completions) ou `AIMessage.response_metadata["id"]`/`AIMessage.id` (LangChain).
- LU-04 `cached_tokens` = o já medido; `reasoning_tokens` = `output_tokens_details.reasoning_tokens`
  (Responses) / `completion_tokens_details.reasoning_tokens` (Chat) /
  `output_token_details.reasoning` (LangChain), `null` se ausente; `cache_write_tokens = null`
  (Azure não informa).
- LU-05 `operation` com as strings **estáveis** do legado:

  | Ponto da v4 | operation |
  | --- | --- |
  | lente de fase (`run_lens`), turno de participante do motor `agentic` | `squad_spawn` |
  | turno de debate (`round_robin_turn`) | `squad_round_robin` |
  | convocação, consolidação/fase do orquestrador, turno do orquestrador `agentic` | `squad_orchestration` |
  | estruturação do entregável (`SYNTHESIS`) | `squad_synthesis` |
  | juiz do quality gate | `squad_quality_gate` |
  | checagem de grounding | `squad_grounding` |
  | chat da sessão | `squad_chat` |
  | sugestão da triagem | `squad_triage` |
  | sugestão de elenco do Estúdio | `squad_studio_experts` |

- LU-06 Identidade: `tenant_id` = tenant do run (`Run.tenant_id`) ou do principal na rota
  (mjv-admin: o cliente escolhido por `x-customer-id`); `user_id` = `Run.created_by` /
  `principal.sub` **só se for UUID** (senão `null`, log `usage_user_id_invalido`);
  `correlation_id` = id do run (= `session_id`) nas chamadas do run; `uuid4().hex` próprio na
  triagem, no chat e no Estúdio (como o legado).
- LU-07 Fail-open ponta a ponta (parâmetros do legado): publicar nunca bloqueia nem levanta
  no caminho da chamada; fila de 1000 (cheia descarta o novo, log ≤1×/30 s); até 3 tentativas
  com backoff 0,25/0,75 s só em timeout/conexão/5xx; 4xx não repete; breaker abre após 5
  falhas seguidas por 30 s (descarta sem I/O); timeout 2 s por tentativa; tenant vazio
  descarta sem POST.
- LU-08 Chamada sem escopo de uso (ponto de chamada novo que esqueceu de declarar
  identidade) não publica e loga `usage_scope_missing` com `call_role`; nunca levanta.
- LU-09 Destino: `API_APP_INTERNAL_URL` → `API_APP_URL` (env, depois o secret compartilhado
  `AWS_SECRET_ARN`), **sem default**. Com provider real (`azure_openai` ou `litellm`) e nenhuma
  das duas → o serviço não sobe, erro nomeando as duas chaves (lição de
  `llm-usage-perda-silenciosa`). Com `LLM_PROVIDER=fake` a URL é opcional (ver LU-11). O boot
  loga a URL efetiva (`llm_usage_on`, campo `url`).
- LU-10 Shutdown: a fila é drenada com teto de 3 s depois que o worker para; a cauda que não
  couber é descartada com log.
- LU-11 (26/10) O ledger independe do `LLM_PROVIDER`: todo provider é envolvido pelo
  `UsageReportingLlmGateway`, com `provider` = `azure` (`azure_openai`, como o old), `litellm`
  (como a api-personas grava) ou `fake`. Até 26/10 só o Azure publicava — com LiteLLM (homolog)
  o ledger ficava cego para squad. O `fake` só publica se a URL estiver configurada.

## Fora do escopo

| Item | Motivo |
| --- | --- |
| Chamadas que falham (sem resposta) | O legado também não publica: sem `usage` do provedor. |
| DLQ / buffer em disco | Igual ao legado: o breaker não garante entrega. |
| Mudar o api-app ou o DTO | O contrato é o mesmo. |
| Embeddings/rerank da Cohere | O legado não publicava; não são `LlmGateway`. |
| Escrever `API_APP_URL` nos secrets | Ação de ops; já populada por ambiente (é dela que o gateway tira o upstream). |

## Critérios de aceite

- WHEN um run `graph` completa THEN o api-app SHALL receber um evento por chamada LLM com
  `correlation_id = session_id` e as operations de LU-05.
- WHEN o api-app responde 5xx/timeout THEN a geração SHALL seguir sem atraso perceptível e o
  evento SHALL ser tentado até 3 vezes.
- WHEN o serviço sobe com Azure e sem `API_APP_INTERNAL_URL`/`API_APP_URL` THEN o boot SHALL
  falhar nomeando as duas chaves.
