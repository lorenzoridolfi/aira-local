# Design — paridade LLM personas → api-ai-squad

Todas as mudanças vivem em `apps/api-ai-squad/`. Fonte de verdade da lógica:
`api-personas-sinteticas-quali/src/personas_sinteticas_quali/adapters/llm/openai_client.py`.

## Componentes

### 1. `llm/provider.py` — capacidades novas (aditivas)

**Helpers portados do personas (idênticos, só copiados):**
```python
def is_reasoning_model(model: str) -> bool          # o1/o3/o4/gpt-5
def _is_responses_api_model(model: str) -> bool      # gpt-(\d+) >= 5
def _parse_json_response(texto: str) -> dict         # tira fences, json.loads
def _strict_response_format(model_cls) -> dict|None   # additionalProperties=False (fix 1.58.1)
```
Obs.: `_parse_json_response` do personas é equivalente ao `_extract_json` da
ai-squad; para structured usamos o do personas (fiel). O `_extract_json` do
`deliverable.py` continua existindo para os caminhos legados.

**`LLMProvider` (interface) ganha:**
```python
def structured(self, system, user, response_model, *, temperature=None, retries=3) -> Any:
    # default: complete() + _parse_json_response + response_model.model_validate
```
Assim Anthropic/Stub herdam um structured funcional sem código extra (R2.3).

**`OpenAICompatProvider`:**
- `is_reasoning()` → `is_reasoning_model(self.model)` (R1.4).
- `complete()`: quando `is_reasoning()`, remove `temperature` do payload e troca
  `max_tokens=` por `max_completion_tokens=` (R1.2). Caminho não-reasoning **não
  muda** — continua com `temperature` + `max_tokens` + `self._extra`
  (reasoning_effort do ollama) exatamente como hoje (R1.3). Streaming idem.
- `structured()` sobrescreve com a lógica completa do personas (R2.2):
  Responses API (guardado por `hasattr(self._client, "responses")`) → strict
  `response_format` → `beta.parse` → fallback manual. Retries com `time.sleep(1)`
  (versão sync do `asyncio.sleep`).

**`FallbackProvider.structured()`** — encadeia igual ao `complete()` (R2.4).

**Fábricas — ramo `azure`:**
- `_azure_client(*, timeout)` → `AzureOpenAI(api_key, azure_endpoint=_normalize_endpoint(...),
  api_version=..., max_retries=LLM_MAX_RETRIES, timeout=...)`. Sem key/endpoint/deployment → `RuntimeError`.
- `_make_provider("azure")`, `_client_for("azure")`, `build_provider("azure:<dep>")`,
  `_default_model` (`azure→CREW_AZURE_OPENAI_MODEL`), `available_models` (lista o
  deployment default quando há key), tudo espelhando o ramo `openai` (R3.2).
  O deployment é o "modelo" passado ao `OpenAICompatProvider`.

### 2. `config.py` — bloco Azure (R4)
```python
AZURE_OPENAI_API_KEY = os.getenv("AZURE_OPENAI_API_KEY", "")
AZURE_OPENAI_ENDPOINT = os.getenv("AZURE_OPENAI_ENDPOINT", "")
AZURE_OPENAI_API_VERSION = os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21")
AZURE_OPENAI_MODEL = os.getenv("CREW_AZURE_OPENAI_MODEL", "")  # deployment name
```
`active_model()` ganha `"azure": AZURE_OPENAI_MODEL`.

### 3. `.env.example` — bloco Azure comentado (R4.2), estilo dos blocos existentes.

### 4. `engine/verification.py` — adoção do structured (R5.1)
- Definir `VerdictPayload(BaseModel)` (pydantic) espelhando `_SCHEMA`
  (`veredito`, `dimensoes: list[VerdictDimension-like]`, `itens: list[VerdictItem-like]`).
  Reusar/estender os models de `engine/models.py` se casarem; senão um model local
  do payload (sem o campo `ok`, que é da ai-squad, não do LLM).
- `verify_deliverable`: trocar
  `_to_verdict(_extract_json(provider.complete(system, user)))` por
  `provider.structured(system, user, VerdictPayload)` → mapear para `Verdict`.
- Manter o `try/except` fail-soft intacto (`Verdict(ok=False)`), inclusive quando
  o provider stub não suporta o schema (cai no fallback manual do base `structured`).

## Decisões de engenharia (registrar no código)

- **DEV-1 — `max_completion_tokens` só em reasoning models.** O personas usa
  `max_completion_tokens` para TODA chamada (só fala com OpenAI/Azure). A ai-squad
  também fala com Ollama/Groq (servidores compat mais antigos que podem rejeitar
  `max_completion_tokens`). Portanto o port troca o parâmetro **apenas** no ramo
  reasoning; não-reasoning mantém `max_tokens`. Deviation consciente da forma do
  personas, preservando os providers locais (R1.3). Comentar no `complete()`.
- **DEV-2 — Responses API inerte no openai 1.58.1.** `client.responses` não existe
  nessa versão; o guard `hasattr` faz o caminho ser ignorado (idêntico ao personas).
  Fica pronto para quando o SDK subir. Sem upgrade de SDK neste escopo.
- **DEV-3 — síntese do `deliverable.py` fora do structured (R5.2).** Roda em Ollama
  local; strict `response_format`/Responses não se aplicam. Segue com `_extract_json`.

## Fluxo (structured no OpenAICompatProvider)
```
structured(system, user, Model)
  └─ is gpt-5+ e client tem .responses? ── sim ─→ responses.parse(text_format=Model)
        │ não
        ├─ _strict_response_format(Model) != None? ── sim ─→ chat.completions.create(response_format=…)
        │        │ None
        │        └─→ beta.chat.completions.parse(response_format=Model)
        ├─ msg.parsed? ─→ retorna
        └─ senão ─→ Model.model_validate(_parse_json_response(msg.content))
  (exceção após retries) ─→ fallback: complete(user+instrução JSON, json_mode) → validate
```

## Riscos
- **Regressão silenciosa em Ollama/Groq** se `max_completion_tokens` vazasse pra
  eles → mitigado por DEV-1 + teste explícito (R6.1).
- **`_strict_response_format` acoplado a API interna do openai** (`openai.lib._parsing`)
  → já é `try/except` no personas; retorna `None` e cai no `beta.parse`. Portado igual.
- **Stub em structured** — o `StubProvider` não devolve JSON do schema; o base
  `structured` tentará `model_validate` e falhará. Nos testes de `verify_deliverable`
  usar um stub que devolve JSON válido do `_SCHEMA`, ou o caminho fail-soft. Cobrir os dois.

## Diagramas
Não há mudança arquitetural (aditivo num módulo). Sem diagrama.
