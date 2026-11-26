# Log de sistema (CloudWatch) de toda chamada LLM da api-personas

**Escopo:** Medium. Sem design.md nem tasks.md: o ponto de instrumentação é um só.
**App:** `apps/api-personas-sinteticas-quali`. **Branches:** `feat/api-personas-log-llm-cloudwatch` (base `develop`) e `feat/api-personas-log-llm-cloudwatch-main` (cherry-pick em `main`, sem a parte do LiteLLM, que `main` não tem).

## Problema

Hoje o consumo de LLM da personas só vai para o ledger do api-app (`LLMUsageSink`).
No CloudWatch não há nenhuma linha por chamada: não dá para ver em que momento a LLM
foi usada, qual modelo, em qual URL nem quantos tokens custou.

## Requisitos

| ID | Requisito |
|----|-----------|
| PLL-01 | Toda chamada de rede à LLM (chat, structured via chat, structured via Responses API, fallback JSON) emite **uma** linha `llm_call` no log da aplicação (stdout → awslogs → CloudWatch). |
| PLL-02 | A linha traz o **momento**: `operacao` (a chave estável de `llm_operation_scope`, ex.: `persona_narrative`), `descricao` legível em PT-BR dessa operação e `metodo` do adapter (`chat`, `structured`, `structured_fallback`). Sem operação no contexto: `operacao=sem_operacao`. |
| PLL-03 | A linha traz o **modelo**: `modelo` pedido (deployment/alias) e `modelo_resposta` (o que o provedor devolveu, quando vier), além de `provider` e `api` (`chat.completions` / `responses`). |
| PLL-04 | A linha traz a **URL** real da chamada: Azure `…/openai/deployments/{deployment}/chat/completions?api-version=…`; OpenAI `https://api.openai.com/v1/…`; LiteLLM `{LITELLM_BASE_URL}/chat/completions` (só em `develop`, onde o provider existe). Nunca a key. |
| PLL-05 | A linha traz o **resultado em tokens**: `input_tokens`, `output_tokens`, `total_tokens` (e `cached_tokens`/`reasoning_tokens` quando vierem), mais `latencia_ms` e `status=ok`. |
| PLL-06 | Chamada que falhou emite `llm_call` com `status=erro`, `erro=<Tipo: msg>` (≤ 300 chars), mesmos campos de momento/modelo/URL/latência e nível WARNING. |
| PLL-07 | Quando houver contexto de geração, a linha traz `tenant_id`, `user_id` e `correlation_id`, para cruzar com o ledger do api-app. |
| PLL-08 | **Nunca** loga prompt nem texto da resposta, só tamanhos e contagens. |
| PLL-09 | Logar nunca derruba a chamada: qualquer falha ao montar a linha vira `llm_call_log_falhou` e a geração segue. |
| PLL-10 | Sempre ligado, sem flag. Formato `chave=valor` na mesma linha, consultável no Logs Insights com `parse`. |

## Fora de escopo

- `GET /settings/.../models` (lista modelos, não consome tokens) e scripts de `scripts/migrations/`.
- Mudar o formato global de log (`main.py` segue texto; não vira JSON).

## Verificação

- Unit (`tests/unit/test_llm_call_log.py`), com `caplog`: um caso por API (chat, structured chat, Responses; + LiteLLM em `develop`), um de erro, um sem contexto e um de log que falha sem quebrar a chamada.
- Testes existentes do adapter seguem verdes (`test_llm_client.py`, `test_litellm_http.py` (só em `develop`), `test_llm_usage_capture.py`, `test_spy_usage_llm_client.py`).

## Consulta no CloudWatch Logs Insights

```
fields @timestamp, @message
| filter @message like /llm_call /
| parse @message /operacao=(?<operacao>\S+)/
| parse @message /modelo=(?<modelo>\S+)/
| parse @message /input_tokens=(?<input>\d+)/
| parse @message /output_tokens=(?<output>\d+)/
| stats count(*) as chamadas, sum(input) as tokens_in, sum(output) as tokens_out by operacao, modelo
```
