# Tasks — paridade LLM personas → api-ai-squad

Base: `apps/api-ai-squad/`. Sem rede nos testes (clientes fake). `pytest` = gate.

---

## T1 — Helpers portados + config Azure  `[P]`
**What:** Copiar do personas os helpers `is_reasoning_model`, `_is_responses_api_model`,
`_parse_json_response`, `_strict_response_format`, `_normalize_endpoint` para
`llm/provider.py`. Adicionar bloco Azure em `config.py` e `active_model()`.
**Where:** `llm/provider.py`, `config.py`.
**Reuses:** `adapters/llm/openai_client.py` (fonte 1:1).
**Done when:** helpers importáveis; `config.AZURE_OPENAI_*` existem; `active_model`
retorna deployment quando `LLM_PROVIDER=azure`.
**Tests:** T6 cobre indiretamente; smoke `python -c "import llm.provider, config"`.
**Gate:** `pytest -q` verde (nada quebrado).

## T2 — Reasoning routing no `complete()`  (depende: T1)
**What:** `is_reasoning()` no `OpenAICompatProvider`; em `complete()`, se reasoning
→ sem `temperature`, `max_completion_tokens` no lugar de `max_tokens`. Não-reasoning
inalterado. Comentar DEV-1.
**Where:** `llm/provider.py` (`OpenAICompatProvider.complete`).
**Done when:** kwargs corretos por tipo de modelo (verificável por cliente fake).
**Tests:** T6.1 (reasoning sem temperature + max_completion_tokens; não-reasoning igual hoje).
**Gate:** `pytest -q`.

## T3 — `structured()` (interface + OpenAICompat + Fallback)  (depende: T1)
**What:** `structured()` default na `LLMProvider` (complete + `_parse_json_response`
+ `model_validate`); override completo no `OpenAICompatProvider` (Responses→strict→
beta.parse→fallback manual, retries com `time.sleep`); `FallbackProvider.structured`
encadeado. Sanitização preservada no caminho de texto.
**Where:** `llm/provider.py`.
**Reuses:** lógica `structured()` do personas (async→sync).
**Done when:** `provider.structured(sys, usr, Model)` retorna instância pydantic nos
3 caminhos; Anthropic/Stub herdam o default.
**Tests:** T6.2.
**Gate:** `pytest -q`.

## T4 — Provider Azure nas fábricas  (depende: T1)
**What:** `_azure_client(timeout)`; ramos `azure` em `_make_provider`, `_client_for`,
`build_provider` (`azure:<dep>`), `_default_model`, `available_models`. Falta de
credencial → `RuntimeError` claro.
**Where:** `llm/provider.py`.
**Done when:** `build_provider("azure:dep")` → `OpenAICompatProvider` sobre
`AzureOpenAI`; endpoint normalizado; sem credencial levanta.
**Tests:** T6.3.
**Gate:** `pytest -q`.

## T5 — `.env.example` Azure  `[P]`  (depende: T1)
**What:** Bloco Azure comentado (opt-in) no `.env.example`, estilo groq/openai.
**Where:** `apps/api-ai-squad/.env.example`.
**Done when:** documenta `AZURE_OPENAI_API_KEY/ENDPOINT/API_VERSION` +
`CREW_AZURE_OPENAI_MODEL` e `CREW_LLM_PROVIDER=azure`.
**Gate:** n/a (doc).

## T6 — Testes de unidade  (depende: T2, T3, T4)
**What:** `tests/test_openai_compat_provider.py` (novo) no estilo do
`test_anthropic_provider.py` (cliente fake captura kwargs):
- reasoning routing (o-series/gpt-5): sem `temperature`, com `max_completion_tokens`.
- não-reasoning (gpt-4o-mini/qwen): `temperature` + `max_tokens` como hoje.
- `structured()`: strict `response_format`, `beta.parse`, fallback manual → instância.
- `build_provider("azure:dep")` monta Azure; sem credencial → `RuntimeError`;
  endpoint normalizado.
**Where:** `apps/api-ai-squad/tests/`.
**Done when:** novos testes passam; suíte inteira verde.
**Gate:** `pytest -q` (contagem antes/depois; sem regressão).

## T7 — Adoção do structured em `verification.py`  (depende: T3, T6)
**What:** `VerdictPayload(BaseModel)` (espelha `_SCHEMA`, sem `ok`); `verify_deliverable`
usa `provider.structured(system, user, VerdictPayload)` → mapeia para `Verdict`;
fail-soft (`Verdict(ok=False)`) intacto. `deliverable.py` NÃO muda (DEV-3).
**Where:** `engine/verification.py` (+ model no arquivo ou `engine/models.py`).
**Done when:** verificação usa structured; com stub JSON válido → `Verdict` ok;
provider que levanta → `Verdict(ok=False)`.
**Tests:** T6-style para `verify_deliverable` (stub estruturado + stub que levanta).
**Gate:** `pytest -q` + `tests/test_verification.py` verde.

---

### Ordem / paralelismo
- **T1** primeiro (base).
- **T2, T3, T4, T5** em paralelo após T1 (`[P]` = T1/T5 doc; T2/T3/T4 tocam o mesmo
  arquivo `provider.py` — se paralelizados por sub-agentes, revisar `git diff` do
  `provider.py` antes de commitar, ver [[feedback_parallel_agents_git_stash]]).
- **T6** depois de T2–T4. **T7** por último.

### Gate final
`cd apps/api-ai-squad && .venv/bin/pytest -q` — tudo verde, sem regressão na
contagem pré-existente.
