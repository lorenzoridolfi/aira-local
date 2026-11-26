# 039 — Lentes com "provider returned HTTP 400" no LiteLLM (hml)

**Sintoma:** canvas `01a17a0b-3bfc-73f3-850b-2df2eaa7aacb/entregavel` (hml): as 13 lentes da
sessão saíram `_(contribuição indisponível: provider returned HTTP 400)_`; orquestrador e
síntese (mesmo alias `aira-gpt-5.4`) com 200. Em hml, 45/45 lentes com 400 desde 21/10
(`LLM_PROVIDER=litellm`).

**Causa (corpo do 400, reproduzido no gateway):** com `tools`, o LiteLLM converte o Chat
Completions em chamada à Responses API do Azure, e o model group usa api-version anterior a
`2025-03-01-preview`:
`AzureException - Azure OpenAI Responses API is enabled only for api-version 2025-03-01-preview and later`.
Só a lente manda tools (`abrir_dossie`/método/busca), por isso só ela falhava.

**Correção:**
- `LITELLM_API_VERSION` (settings) → `LiteLlmConfig.api_version` → o `LiteLlmGateway` manda
  `api_version` no corpo (`extra_body`) de toda chamada (Chat e Responses).
- Sem env, vem do secret compartilhado: `LITELLM_API_VERSION`, senão `AZURE_OPENAI_API_VERSION`
  (já `2025-03-01-preview` em `dev/aira/app`) — sem mudança de secret.
- `retry.py`: o motivo do provedor vai ao log do servidor (`llm_provider_rejected`); o texto ao
  cliente continua só `provider returned HTTP <n>`.

**Verificação:** testes de adapter/secrets/factory (82 passed), ruff, mypy; chamada real do
`LiteLlmGateway` alterado contra o gateway de hml: sem `api_version` → 400, com → `tool_calls`.
