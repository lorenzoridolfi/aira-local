# Alinhar LLM do api-ai-squad ao Azure OpenAI da personas-quali Specification

## Problem Statement

O `api-ai-squad` faz chamadas de LLM contra um **LM Studio local** (`base_url:
http://localhost:1234/v1`, `api_key: lm-studio`), fixado no `config.yaml` de
domínio. Isso impede o serviço de rodar contra o LLM real da plataforma e
diverge da forma como a `api-personas-sinteticas-quali` configura o LLM (Azure
OpenAI, dirigido por env vars `LLM_PROVIDER` / `LLM_MODEL` / `AZURE_OPENAI_*`).
Precisamos que o api-ai-squad passe a chamar o **mesmo Azure OpenAI**, usando as
**mesmas convenções de configuração** da personas-quali, sem reescrever o motor.

## Decisão de escopo (confirmada com o usuário)

> **Alinhar o provider para Azure, mantendo o adapter LangChain.**

O motor do squad depende de LangChain para dois recursos que o cliente de LLM da
personas-quali (`OpenAILLMClient`, SDK cru) **não possui**: agentes com
tool-binding (`create_agent` → `load_method`/`load_dossier`) e contagem de
tokens (`usage_metadata` → budget/pricing). Evidência decisiva: a própria
personas-quali **vendora uma cópia do motor `ai_squad`** (`src/ai_squad/…`) e
essa cópia **também usa LangChain** (`init_chat_model` + `create_agent`) — o
`OpenAILLMClient` é usado só pela geração psicográfica, nunca pelo motor.

Portanto, "usar exatamente a mesma estrutura de LLM" é honrado no nível de
**configuração/provider** (env vars, provider Azure, normalização de endpoint,
`api_version` default, `deployment = model`), **portando a lógica de resolução
de provider da personas-quali** (`get_llm_client` / `_normalize_endpoint`) para
o api-ai-squad — enquanto `LangchainLLMClient` e `LangchainAgentRunner`
permanecem **intactos**.

## Goals

- [ ] api-ai-squad deixa de usar LM Studio; o `default` de LLM passa a ser Azure
      OpenAI, resolvido das mesmas env vars da personas-quali.
- [ ] Configuração do LLM sai do `config.yaml` versionável e passa a ser dirigida
      por env (`LLM_PROVIDER`, `LLM_MODEL`, `AZURE_OPENAI_ENDPOINT`,
      `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_API_VERSION`), com os mesmos nomes,
      defaults e normalização da personas-quali.
- [ ] `LangchainLLMClient` e `LangchainAgentRunner` (tools + tokens) **inalterados**.
- [ ] Boot fail-fast e claro quando faltarem credenciais (mesma semântica do
      `ProviderNaoConfigurado` da personas-quali, aqui no boot).
- [ ] Dependência `langchain-openai` declarada e instalada (hoje ausente — quebra
      qualquer provider real).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Portar `OpenAILLMClient`/`get_llm_client` (SDK cru) para o motor | Quebra tool-binding e contagem de tokens; rejeitado na decisão de escopo |
| Roteamento Responses API / reasoning-effort para gpt-5+ | É lógica exclusiva do `OpenAILLMClient`; o caminho LangChain (mantido) usa chat.completions. Ver Edge Cases / risco RM |
| Suporte a Bedrock (`BEDROCK_LLM_MODEL_ID` visto em backups) | Fora do pedido; só Azure/OpenAI, como no código atual da personas-quali |
| Carregar credenciais via AWS Secret Manager dentro do processo | Em ECS o secret é injetado como env var; env é suficiente. `AWS_SECRET_ARN` fica como evolução futura |
| Alterar `config.yaml` para roles `synthesis`/`verificador` | Continuam caindo no `default` como hoje |

---

## User Stories

### P1: Squad chama o Azure OpenAI da plataforma ⭐ MVP

**User Story**: Como operador do api-ai-squad, quero que o motor chame o mesmo
Azure OpenAI que a personas-quali usa (via as mesmas env vars), para rodar
triagem/plan/execução contra o LLM real em vez do LM Studio local.

**Why P1**: É o núcleo do pedido — sem isso o serviço não sobe contra o LLM real.

**Acceptance Criteria**:

1. WHEN o boot ocorre com `LLM_PROVIDER=azure` + `AZURE_OPENAI_ENDPOINT` +
   `AZURE_OPENAI_API_KEY` (+ `LLM_MODEL`) definidos THEN o sistema SHALL construir
   um `ModelEntry` `default` com `provider="azure_openai"`, `model=LLM_MODEL`,
   `azure_deployment=LLM_MODEL`, `azure_endpoint` normalizado, `api_version` (default
   `2024-10-21`) e `api_key` resolvida — **sem** `base_url` de LM Studio.
2. WHEN `LangchainLLMClient.get_model("default")` é chamado com essa config THEN o
   sistema SHALL montar um `AzureChatOpenAI` via `init_chat_model` (nenhuma chamada
   de rede na construção — invariante de boot preservado).
3. WHEN `LLM_PROVIDER=openai` + `OPENAI_API_KEY` definidos THEN o sistema SHALL
   construir um `ModelEntry` `default` `provider="openai"`, `model=LLM_MODEL`, sem
   campos Azure (paridade com o ramo openai do `get_llm_client`).
4. WHEN nenhuma env de LLM está definida THEN o sistema SHALL falhar rápido no boot
   com erro claro de provider não configurado (não cair silenciosamente no LM Studio).

**Independent Test**: Com env Azure setada, `build_settings()` retorna `Settings`
cujo `models.default` é o `ModelEntry` Azure esperado; `build_llm(settings).get_model()`
retorna um `AzureChatOpenAI` sem tocar a rede. Teste de unidade cobre o mapeamento
azure/openai e o fail-fast.

---

### P2: Convenções idênticas às da personas-quali

**User Story**: Como dev da plataforma, quero os mesmos nomes de env, defaults e
normalização de endpoint da personas-quali, para configurar ambos os serviços com
o mesmo secret sem editar YAML por serviço.

**Why P2**: Garante consistência operacional; sem isso o "mesma estrutura" não se
sustenta.

**Acceptance Criteria**:

1. WHEN `AZURE_OPENAI_ENDPOINT` vem como `https://x.openai.azure.com/openai/deployments/...`
   THEN o sistema SHALL normalizar para `https://x.openai.azure.com/` (idêntico a
   `_normalize_endpoint`).
2. WHEN `AZURE_OPENAI_API_VERSION` não é fornecida THEN o sistema SHALL usar
   `2024-10-21` (mesmo default da personas-quali).
3. WHEN `LLM_PROVIDER` não é fornecido THEN o sistema SHALL assumir `openai`
   (mesmo default).

**Independent Test**: Testes de unidade parametrizados sobre a função pura de
resolução (endpoint com/sem sufixo `/openai/`, api_version ausente, provider ausente).

---

### P3: Documentação e exemplos atualizados

**User Story**: Como dev que sobe o serviço, quero `.env.example` e comentários do
`config.yaml` refletindo Azure, para não reintroduzir LM Studio por engano.

**Acceptance Criteria**:

1. WHEN abro `.env.example` THEN vejo o bloco LLM (`LLM_PROVIDER/LLM_MODEL/
   AZURE_OPENAI_*`) com os mesmos nomes da personas-quali.
2. WHEN abro o `config.yaml` de exemplo/comentário THEN a orientação de provider é
   Azure (LM Studio no máximo como nota opcional de dev local).

---

## Edge Cases

- WHEN o Azure deployment é um modelo **reasoning/gpt-5+** THEN o caminho LangChain
  (`AzureChatOpenAI`, chat.completions) SHALL ser usado como está — **sem** o
  roteamento Responses API/`reasoning.effort` que o `OpenAILLMClient` faz. Risco
  documentado (RM abaixo); recomenda-se deployment compatível com chat.completions
  (ex.: `gpt-4o`) ou aceitar o comportamento do LangChain.
- WHEN `langchain-openai` não está instalado THEN `init_chat_model` levanta
  ImportError — por isso a dependência entra explicitamente (hoje ausente).
- WHEN só `AZURE_OPENAI_ENDPOINT` existe mas falta `AZURE_OPENAI_API_KEY` (ou vice-versa)
  THEN o boot SHALL falhar com mensagem indicando o que falta.
- WHEN o YAML ainda traz um `models.default` legado (LM Studio) THEN a config de env
  SHALL prevalecer (env é a fonte de verdade do LLM).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| LLM-AZ-01 | P1: builder Azure puro (env→ModelEntry) | Execute | Verified |
| LLM-AZ-02 | P1: builder OpenAI puro (paridade) | Execute | Verified |
| LLM-AZ-03 | P1: fail-fast sem credenciais | Execute | Verified |
| LLM-AZ-04 | P1: leitor de env LLM (nomes personas-quali) | Execute | Verified |
| LLM-AZ-05 | P1: wiring no composition root (env sobrepõe YAML) | Execute | Verified |
| LLM-AZ-06 | P1: dependência `langchain-openai` | Execute | Verified |
| LLM-AZ-07 | P2: normalização de endpoint + defaults | Execute | Verified |
| LLM-AZ-08 | P3: `.env.example` + `config.yaml`/docs | Execute | Verified |
| LLM-AZ-09 | P1/P2: testes de unidade (mapeamento + fail-fast) | Execute | Verified |

**Status values:** Pending → In Tasks → Implementing → Verified

---

## Approach (design inline — Medium)

Fonte de verdade do LLM migra do `config.yaml` para **env vars**, resolvidas no
**composition root** e mapeadas para o `ModelEntry`/`ModelsConfig` que o
`LangchainLLMClient` já consome. Nada muda no adapter LangChain nem no agent runner.

1. **`domain/config` — função pura de resolução** (porta o miolo do
   `get_llm_client`/`_normalize_endpoint` da personas-quali, sem I/O):
   `model_entry_from_llm(provider, model, *, openai_api_key, azure_endpoint,
   azure_api_key, azure_api_version) -> ModelEntry`.
   - `azure` → `ModelEntry(provider="azure_openai", model=model,
     azure_deployment=model, azure_endpoint=_normalize_endpoint(endpoint),
     api_version=api_version or "2024-10-21", api_key=azure_api_key)`.
   - `openai` → `ModelEntry(provider="openai", model=model, api_key=openai_api_key)`.
   - Falta de credencial obrigatória → `ConfigError` (fail-fast, análogo a
     `ProviderNaoConfigurado`). Domínio permanece puro (sem `os`, sem pydantic).

2. **`adapters/config` — leitor de env do LLM**: pequeno `BaseSettings`
   (pydantic-settings, **sem** prefixo `CREW_`) com os campos e defaults idênticos
   ao bloco LLM da personas-quali (`llm_provider=openai`, `llm_model=gpt-4o`,
   `openai_api_key`, `azure_openai_endpoint`, `azure_openai_api_key`,
   `azure_openai_api_version=2024-10-21`).

3. **`dependencies.py` — wiring**: `build_settings` continua lendo YAML para
   `budget_ceiling_usd`/`content_root`, mas o `models.default` passa a ser
   construído a partir do leitor de env via a função pura, **sobrepondo** o YAML.
   Consequência: `parse_settings` deixa de exigir `models.default` no YAML quando o
   env provê o LLM (ajuste mínimo e testado). `build_llm` segue devolvendo
   `LangchainLLMClient(settings.models)`.

4. **Dependências**: adicionar `langchain-openai` ao `pyproject.toml` e instalar no
   `.venv`.

5. **Config/docs**: atualizar `.env.example` (bloco LLM) e comentários do
   `config.yaml` (Azure como padrão; LM Studio só nota de dev opcional).

### Tasks (breakdown para aprovação)

| # | Task | Reqs | Tests | Depends |
| - | ---- | ---- | ----- | ------- |
| T1 | Função pura `model_entry_from_llm` + `_normalize_endpoint` em `domain/config` (+ export) | LLM-AZ-01/02/03/07 | unit (azure/openai/normalização/fail-fast) | — |
| T2 | Leitor de env `LlmEnvSettings` em `adapters/config` (nomes personas-quali) | LLM-AZ-04 | unit (lê nomes/defaults) | — |
| T3 | Wiring em `dependencies.build_settings`: env→`ModelsConfig` sobrepondo YAML; relaxar `parse_settings` p/ `models` opcional | LLM-AZ-05 | unit boot + composition | T1, T2 |
| T4 | `langchain-openai` no `pyproject.toml` + install no venv | LLM-AZ-06 | import smoke (`AzureChatOpenAI`) | — |
| T5 | `.env.example` (bloco LLM) + comentário do `config.yaml` p/ Azure | LLM-AZ-08 | revisão | T3 |
| T6 | Suite verde: `pytest` (unit + integração) do api-ai-squad | LLM-AZ-09 | gate | T1–T4 |

---

## Success Criteria

- [ ] Com env Azure real, `build_settings()`/`build_llm()` produzem um
      `AzureChatOpenAI` apontando para `aira.openai.azure.com` (sem `base_url`
      LM Studio) — verificável sem rede.
- [ ] `pytest` do api-ai-squad verde (unit + integração), incluindo os novos testes.
- [ ] Zero referências ativas a LM Studio no caminho de boot padrão.
- [ ] `LangchainLLMClient`/`LangchainAgentRunner` sem alterações de comportamento
      (tools + contagem de tokens preservados).

## Riscos

- **RM (reasoning models / gpt-5+):** o caminho LangChain mantido não replica o
  roteamento Responses API/reasoning-effort do `OpenAILLMClient`. Se o deployment
  Azure for gpt-5+, params como `temperature`/`max_tokens` podem se comportar
  diferente. Fora de escopo corrigir; mitigar usando deployment chat.completions
  (ex.: `gpt-4o`) ou aceitar o comportamento do LangChain.
- **Credenciais/VPN:** validação ponta-a-ponta contra o Azure real exige rede/VPN
  (memória: UAT do api-ai-squad bloqueada). O gate desta feature é código + testes
  sem rede; a chamada real fica para UAT quando houver acesso.
