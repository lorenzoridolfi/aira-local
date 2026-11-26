# api-ai-squad v4 — log de sistema das chamadas à LLM (CloudWatch)

**Escopo:** Medium · **App:** `apps/api-ai-squad` · **Branch:** `feat/api-ai-squad-v4-log-sistema-llm`

## Problema

Toda chamada do motor de orquestração à LLM passa por `LlmGateway.complete`. Os adaptadores
(Azure SDK, LiteLLM, LangChain) já emitem `llm_call_completed` em JSON no stdout (o ECS manda
para o CloudWatch), mas a linha só tem `deployment`/`call_role`/tokens: no CloudWatch não dá
para saber **para quê** (operação, fase/propósito), **para quem** (tenant, usuário,
correlation) nem filtrar o que **começou e não terminou**; o erro só leva `error_type`.

O call log em banco (`orch_llm_call`, flag `LLM_CALL_LOG_ENABLED`) cobre auditoria com prompt,
mas é opcional e não é o lugar de observação operacional.

## Requisitos

| ID | Requisito |
|----|-----------|
| SL-01 | Toda chamada à LLM emite `llm_call_started` (INFO) antes de ir ao provedor, com `call_role`, `llm_operation`, `llm_purpose`, `model_id`, `response_format`, `tools`, `tool_choice`, `messages`, `prompt_chars`, `max_output_tokens`. |
| SL-02 | Os campos de contexto da chamada — `tenant_id`, `user_id`, `correlation_id`, `run_id` (quando houver), `call_role`, `llm_operation`, `llm_purpose` — ficam ligados no `log_context` durante a chamada, então **todas** as linhas emitidas dentro dela (`llm_call_completed`, `llm_throttled`, `llm_tool_choice_rejected`, `llm_call_failed`, `llm_price_missing`…) saem com eles. |
| SL-03 | Uma falha emite `llm_call_error` (ERROR) com `error_type`, `error` (mensagem truncada em 500 chars), `latency_ms` e `terminal` (bool), e a exceção original é relançada sem alteração. |
| SL-04 | O log de sistema **nunca** contém o conteúdo das mensagens nem da resposta (só tamanhos e metadados). Conteúdo continua atrás de `LOG_LLM_PAYLOADS` (DEBUG). |
| SL-05 | Sempre ligado, para qualquer provedor (inclusive `fake`), independente de `LLM_CALL_LOG_ENABLED`; envolve o gateway final no container. |
| SL-06 | Logar nunca faz a chamada falhar: erro ao montar os campos é engolido com um `llm_system_log_failed` (WARNING). |
| SL-07 | Sem `UsageScope` (chamada fora de um escopo), os campos de escopo são omitidos — a chamada é logada mesmo assim. |

## Design (inline)

- `app/modules/orchestration/infrastructure/llm/system_logging.py` — `SystemLoggingLlmGateway(inner)`,
  decorator ao lado de `CallLoggingLlmGateway`; lê `current_usage_scope()` e
  `current_call_context()` (mesma fonte do call log) e `purpose_for`/`OPERATION_BY_ROLE`.
- `container._llm` embrulha o retorno de todos os ramos (`fake`, Azure, LiteLLM) por fora do
  call log. `aclose`/`drain` do interno continuam registrados nos `closers` como hoje.
- `run_id` do `log_context` (já ligado pelo motor) prevalece; o do `CallContext` cobre chat.

## Fora de escopo

- Métricas CloudWatch (EMF) / alarmes; mudança no retention do log group.
- Remover `llm_call_completed`/`llm_call_failed` dos adaptadores (continuam, agora enriquecidos).

## Verificação

- Testes unitários novos em `tests/unit/orchestration/infrastructure/llm/test_system_logging.py`.
- Só os testes alterados (sem suíte inteira).
