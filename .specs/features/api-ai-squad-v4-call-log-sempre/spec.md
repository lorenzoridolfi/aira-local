# api-ai-squad v4 — call log SEMPRE gravado (`ai_crew.orch_llm_call`)

**Pedido (26/10/2026):** cada chamada à LLM do motor de orquestração tem de virar uma linha em
`ai_crew.orch_llm_call`, "independente de qualquer variável ou qualquer condição": sem isso o
relatório de uso (`/llm-report`, `scripts/llm_usage_report.py`) sai vazio.

**Causa:** o `CallLoggingLlmGateway` (AD-28) só era montado com `LLM_CALL_LOG_ENABLED=true`
(default `false`, desligada em homolog/prod), nunca no provedor `fake`, e descartava a chamada
sem `UsageScope`. Um INSERT que falhasse era perdido sem nova tentativa.

## Requisitos

| ID | Requisito |
|----|-----------|
| CLS-01 | O call log envolve o gateway da LLM SEMPRE, em todo `LLM_PROVIDER` (azure, litellm, fake); a flag `LLM_CALL_LOG_ENABLED` deixa de existir (se ainda vier no ambiente, é ignorada). |
| CLS-02 | Chamada sem `UsageScope` é gravada mesmo assim: `tenant_id = "unscoped"`, `correlation_id` = `run_id` do `CallContext` ou `"unscoped"`; continua o warning `llm_call_log_scope_missing`. |
| CLS-03 | Falha no INSERT é tentada de novo (3 tentativas, backoff curto) antes do `llm_call_log_failed`; o log continua nunca quebrando a chamada nem segurando o slot do rate limiter (RL-03/RL-06). |
| CLS-04 | Textos que citavam a flag (relatório, script, `.env.example`, AD-28) atualizados. |

## Fora do escopo
Retenção/expurgo da tabela (RL-21) e privacidade do conteúdo: a gravação em homolog/prod
passa a ter o desafio e trechos de dossiês — decisão explícita do usuário.
