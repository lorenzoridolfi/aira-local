# Spec — LLM provider da api-ai-squad com paridade de capacidades do api-personas

## Contexto

A `api-personas-sinteticas-quali` (hexagonal, async) tem um cliente LLM maduro em
`adapters/llm/openai_client.py` com capacidades que a `api-ai-squad` (Crew Engine
flat, **sync**, `llm/provider.py`) **não** tem:

1. **Structured output tipado** — `structured(messages, response_model) -> T` com
   pydantic, roteando por Responses API (gpt-5+), `response_format` json_schema
   strict (com o fix de `additionalProperties` do bug do openai 1.58.1), fallback
   `beta.chat.completions.parse` e fallback final de parse manual + `model_validate`.
2. **Roteamento de reasoning models** — `is_reasoning_model()` (o1/o3/o4/gpt-5):
   não envia `temperature` (esses modelos devolvem 400) e usa
   `max_completion_tokens` em vez de `max_tokens`.
3. **Responses API** — `client.responses.parse` para gpt-5+ (version-tolerant via
   `hasattr`; no openai 1.58.1 o atributo não existe e o caminho é ignorado).
4. **Provider Azure OpenAI** — `AzureOpenAI` (endpoint/api_version/deployment),
   `_normalize_endpoint`. Hoje a ai-squad só tem ollama/groq/openai/anthropic/stub.

Hoje o motor consome JSON via `_extract_json(provider.complete(...))` (parse manual,
lenient) em `engine/verification.py` e `engine/deliverable.py`.

## Objetivo

Trazer as 4 capacidades acima para a `api-ai-squad`, de forma **ADITIVA**: o Crew
Engine continua funcionando exatamente como está (`complete(system, user, on_delta=…)`
síncrono, streaming SSE, sanitização de tom Aira, providers ollama/groq/openai/
anthropic/stub **todos preservados**). Azure e structured output são **somados**,
não substituem nada.

Decisão do usuário (2026-07-23):
- Escopo = **trazer as capacidades do personas** (aditivo), não port fiel substitutivo.
- Cobertura = **manter todos os providers + acrescentar** (Azure).

## Restrição de forma: personas é async, ai-squad é sync

O personas usa `AsyncOpenAI`/`AsyncAzureOpenAI` e `async def chat/structured`. A
ai-squad roda o motor em threads (`MAX_WORKERS`) e chama `.complete()` de forma
síncrona. Portanto a paridade é **de comportamento/lógica**, portada para a forma
**síncrona** da ai-squad (cliente `OpenAI`/`AzureOpenAI` sync, métodos sync). A
lógica de roteamento (reasoning/Responses/strict/fallbacks) é copiada 1:1.

## Requisitos

### R1 — Reasoning-model routing no OpenAICompatProvider
- **R1.1** Helper `is_reasoning_model(model)` idêntico ao personas: `True` para
  `o1*`, `o3*`, `o4*`, `gpt-5*`.
- **R1.2** Em `complete()`: quando o modelo é reasoning, **não** enviar `temperature`
  e usar `max_completion_tokens` no lugar de `max_tokens`.
- **R1.3** Providers não-reasoning (ollama, groq, qwen, gpt-4o…) mantêm o
  comportamento atual **sem regressão** (`temperature` + `max_tokens` como hoje).
- **R1.4** Método `is_reasoning()` exposto no provider (paridade com o port).

### R2 — Structured output tipado
- **R2.1** Novo método `structured(system, user, response_model, *, temperature=None,
  retries=…) -> T` na interface `LLMProvider`.
- **R2.2** No `OpenAICompatProvider`, portar a lógica do personas:
  - gpt-5+ **e** cliente com `responses` → `client.responses.parse`.
  - senão → `chat.completions.create` com `_strict_response_format` (fix de
    `additionalProperties` do openai 1.58.1); se o helper interno do SDK sumir,
    `client.beta.chat.completions.parse`.
  - fallback final → `complete()` com instrução JSON + `_parse_json_response` +
    `response_model.model_validate`.
  - respeitar R1 (sem temperature em reasoning model).
- **R2.3** `AnthropicProvider` e `StubProvider` ganham um `structured()` de base
  (complete + extração de JSON + `model_validate`) para completar a interface.
- **R2.4** `FallbackProvider` encadeia `structured()` como já faz com `complete()`.
- **R2.5** Toda saída de texto do structured continua passando pela sanitização de
  tom Aira quando cai no caminho de texto (fallback manual).

### R3 — Provider Azure OpenAI
- **R3.1** Novo provider `azure` construído com `AzureOpenAI` (sync), usando
  `api_key`, `azure_endpoint` (via `_normalize_endpoint`), `api_version` e
  `deployment` = modelo. Reusa `OpenAICompatProvider` (mesma árvore `.chat`).
- **R3.2** Wired em `_make_provider`, `_client_for`, `build_provider` (spec
  `azure:<deployment>`), `available_models` e `_default_model`; `config.active_model`.
- **R3.3** Sem key/endpoint/deployment → `RuntimeError` claro (padrão da ai-squad,
  equivalente ao `ProviderNaoConfigurado` do personas).

### R4 — Config + .env.example
- **R4.1** Novas envs (nomes alinhados ao ecossistema Aira/personas):
  `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`
  (default `2024-10-21`), `CREW_AZURE_OPENAI_MODEL` (deployment).
- **R4.2** `.env.example` documenta o bloco Azure (comentado, opt-in) no mesmo
  estilo dos blocos groq/openai existentes.

### R5 — Adoção no motor (structured output em uso)
- **R5.1** `engine/verification.py` passa a usar `provider.structured(...)` com um
  modelo pydantic do payload de veredito (`_SCHEMA`), preservando o fail-soft
  (`Verdict(ok=False)` em qualquer exceção) e o mapeamento para `Verdict`.
- **R5.2** NÃO tocar o caminho de síntese do `deliverable.py` (roda em Ollama
  local, onde strict/Responses não se aplicam bem) — segue com `_extract_json`.
  Registrar como decisão explícita, não como pendência.

### R6 — Testes (sem rede, fakes)
- **R6.1** Testes de unidade no estilo `tests/test_anthropic_provider.py` (cliente
  fake que captura kwargs; nenhuma chamada de rede):
  - reasoning routing (o-series/gpt-5 sem `temperature`, com `max_completion_tokens`).
  - não-reasoning mantém `temperature` + `max_tokens`.
  - `structured()`: caminho strict `response_format`, caminho `beta.parse`,
    fallback manual.
  - `build_provider("azure:<deployment>")` resolve provider Azure; sem credencial → `RuntimeError`.
  - `verification.verify_deliverable` com provider stub estruturado → `Verdict` ok;
    provider que levanta → `Verdict(ok=False)` (fail-soft).
- **R6.2** Suíte existente da ai-squad continua verde (`pytest`).

## Fora de escopo
- Reescrever o motor para async ou trocar `complete()` por `chat(messages)`.
- Remover qualquer provider existente (ollama/groq/openai/anthropic/stub ficam).
- Migrar a síntese do `deliverable.py` para structured (R5.2).
- Wiring de settings via banco/Secret Manager (a ai-squad é protótipo local; lê do
  `.env`/ambiente).

## Critérios de aceite
- [ ] R1: gpt-5/o-series não recebem `temperature` e recebem `max_completion_tokens`;
      ollama/groq inalterados (provado por teste com cliente fake).
- [ ] R2: `structured()` retorna a instância pydantic nos 3 caminhos (strict,
      beta.parse, fallback manual), provado por teste.
- [ ] R3: `build_provider("azure:dep")` monta `AzureOpenAI` com endpoint
      normalizado e api_version; falta de credencial levanta `RuntimeError`.
- [ ] R4: `.env.example` e `config.py` com o bloco Azure; nenhum default muda para
      quem não configura Azure.
- [ ] R5: `verify_deliverable` usa `structured()` e mantém fail-soft.
- [ ] R6: novos testes passam e a suíte da ai-squad segue verde.
