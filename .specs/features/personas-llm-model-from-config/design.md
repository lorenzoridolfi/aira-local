# LLM_MODEL no config + geração governada pelo secret — Design

**Spec**: `.specs/features/personas-llm-model-from-config/spec.md`
**Status**: Draft

---

## Architecture Overview

A mudança é uma extensão direta do padrão já existente para `LLM_PROVIDER`: o Secret Manager é a
fonte única da verdade para a configuração do LLM. Hoje o **provider** já segue esse padrão; o
**model** é a única peça que ainda vem do banco SQLite. Esta feature alinha o model ao provider.

```mermaid
graph TD
    SM[AWS Secrets Manager<br/>LLM_PROVIDER + LLM_MODEL] --> CFG[config.py<br/>config.LLM_PROVIDER<br/>config.LLM_MODEL ← NOVO]
    CFG --> GLP[get_llm_provider<br/>infra/llm_client.py]
    DB[(SQLite settings<br/>temperature/max_tokens/top_p)] --> GLP
    GLP --> LP[LLMProvider.model = config.LLM_MODEL]
    LP --> CH[camada_helper.make_camada]
    CH --> CP[CamadaPsicografica.model]
    CP --> GEN[GeradorPersonas → personas<br/>model_base = config.LLM_MODEL]
    CFG -.read-only.-> SET[services/settings.py<br/>get_settings.model = config.LLM_MODEL]
    DBX[(SQLite llm_model)]:::dead -.ignorado.-> GLP
    classDef dead fill:#fdd,stroke:#c00,stroke-dasharray: 5 5;
```

O nó `SQLite llm_model` passa a ser código morto em runtime (mantido no schema, mas não lido).

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Padrão de leitura do secret (`LLM_PROVIDER`) | `config.py:63` (secret) e `config.py:72` (env) | Replicar idêntico para `LLM_MODEL` |
| `get_llm_provider()` | `infra/llm_client.py:40-74` | Trocar fonte do `model` de DB → `config.LLM_MODEL` |
| Governança "secret manda" do provider | `services/settings.py:16-17,38-49` | Aplicar a mesma lógica ao `model` |
| Fixtures de teste de secret | `tests/test_config.py` (`_mock_client`) | Adicionar casos `LLM_MODEL` |
| `make_config_mock` / `make_db_mock` | `tests/test_llm_client_provider.py:35-48` | Estender com `LLM_MODEL` e remover dependência de `llm_model` do DB |

### Integration Points

| System | Integration Method |
| --- | --- |
| Secret `dev/aira/app` / `local/aira/app` | Já contém `LLM_MODEL` (`provision-aws.mjs:644`); só faltava o código lê-lo |
| Camada de geração (`gerador_personas`, `camada_psicografica`) | Recebe o model via `LLMProvider.model`; nenhuma mudança de assinatura |

---

## Components

### config.py (modificar)

- **Purpose**: Expor `config.LLM_MODEL` carregado do secret (ou env no fallback dev).
- **Location**: `apps/api-personas-sinteticas-quali/config.py`
- **Mudança**:
  - Branch secret (após linha 63): `LLM_MODEL = _secret.get("LLM_MODEL", "gpt-4o")`
  - Branch env (após linha 72): `LLM_MODEL = os.getenv("LLM_MODEL", "gpt-4o")`
- **Dependencies**: nenhuma nova.
- **Reuses**: padrão idêntico ao `LLM_PROVIDER`.

### infra/llm_client.py (modificar)

- **Purpose**: Usar `config.LLM_MODEL` como model autoritativo.
- **Location**: `apps/api-personas-sinteticas-quali/infra/llm_client.py:40-74`
- **Mudança**: linha 42 `model = db.get_setting("llm_model", "gpt-4o")` → `model = config.LLM_MODEL`.
  Mantém `temperature`/`max_tokens`/`top_p` vindos do DB (linhas 44-46).
- **Dependencies**: `config` (já importado).
- **Reuses**: estrutura existente azure/openai inalterada — `deployment = model` continua válido.

### services/settings.py (modificar)

- **Purpose**: UI reflete o model do secret; save ignora o model.
- **Location**: `apps/api-personas-sinteticas-quali/services/settings.py:15-56`
- **Mudança**:
  - `get_settings()` linha 18: `model = config.LLM_MODEL` (em vez de `db.get_setting("llm_model", ...)`).
  - `save_settings()`: remover `db.set_setting("llm_model", model)` (linha 52) — model governado pelo secret,
    como o provider já é. Continua salvando temperature/max_tokens/top_p.
- **Dependencies**: `config` (já importado).
- **Reuses**: comentários e padrão de governança do provider já presentes no arquivo.

### Scripts CLI legados (modificar)

- **Purpose**: Defaultar o argumento `--model` para `config.LLM_MODEL`, com fallback seguro quando
  `config` não for importável (ambiente de lab sem `DATABASE_URL` postgres válido — `config.py:75-83` faz `raise`).
- **Location** (6 arquivos):
  - `generate_persona_flow.py:1150`
  - `metodologia_testes/generate_persona_flow.py:1150`
  - `metodologia_testes/generate_persona_flow_v2.py:1636`
  - `metodologia_testes/generate_persona_flow_v3.py:1794`
  - `metodologia_testes/generate_interview_responses.py:583`
  - `metodologia_testes/generate_interview_responses_v2.py:649`
- **Mudança** (padrão idêntico nos 6): substituir `default=os.getenv("LLM_MODEL", "gpt-4o")` por
  `default=_default_llm_model()`, onde um helper local faz import protegido:
  ```python
  def _default_llm_model() -> str:
      try:
          import config
          return config.LLM_MODEL
      except Exception:
          return os.getenv("LLM_MODEL", "gpt-4o")
  ```
- **Dependencies**: `config.LLM_MODEL` (T1). Import protegido evita acoplamento rígido.
- **Reuses**: a estrutura argparse existente; o override `--model` continua intacto (argparse já o suporta).
- **Nota**: `LLM_PROVIDER` dos scripts permanece `os.getenv("LLM_PROVIDER","openai")` (fora do escopo).

### Secret `dev/aira/app` (operacional, prod)

- **Purpose**: Garantir `LLM_MODEL=gpt-5.4` no secret real de prod, para que `config.LLM_MODEL`
  reflita o modelo pretendido (provider prod = azure → valor é o nome do deployment).
- **Location**: AWS Secrets Manager, secret `dev/aira/app` (conta AIRA-DEV `546494700342`, region `us-east-1`).
- **Procedimento**:
  1. `aws secretsmanager get-secret-value --secret-id dev/aira/app` (via VPN/creds SSO `aws_aira_plataform`).
  2. Se `LLM_MODEL` ausente → adicionar `gpt-5.4`. Se presente com outro valor → **confirmar com o usuário** antes de sobrescrever.
  3. `aws secretsmanager put-secret-value` com o JSON atualizado (merge, sem perder chaves existentes).
- **Dependencies**: acesso AWS (papel SSO escreve no Secrets Manager — ver memória `reference_aws_aira_dev_account`); VPN.
- **Riscos**: mudança outward-facing em prod; só surte efeito após restart/reload da api-personas (o secret é lido no import do `config.py`). Sem rollback automático — guardar o JSON anterior.
- **Reuses**: padrão de valores já em `provision-aws.mjs` (espelha para o secret real).

### camada_psicografica.py (modificado — fixes pós-implementação B/C)

- **Purpose**: Propagar `provider.model` (= `config.LLM_MODEL`) ao `model_base` e tornar o
  structured output resiliente ao SDK `openai 1.58.1`.
- **Location**: `apps/api-personas-sinteticas-quali/camada_psicografica.py`
- **Mudanças**:
  - Fallback `self.model = model or "gpt-4o"` (linha ~202-204) permanece defensivo (`config.LLM_MODEL` sempre populado).
  - **Fix B** — em `_llm_structured`, guard `_is_responses_api_model(model) and hasattr(self.client, "responses")`:
    com SDK sem Responses API, gpt-5+ usa `chat.completions` em vez de quebrar; `temperature` omitida para reasoning.
  - **Fix C** — novo `_strict_response_format(model_cls)`: monta o `response_format` e injeta
    `additionalProperties: false` recursivamente, contornando o bug do SDK que inlina `$ref` aninhado sem ele
    (Azure strict 400). O branch `else` passou a chamar `client.chat.completions.create` com o schema corrigido
    (fallback a `beta.chat.completions.parse` se a API interna do SDK sumir).
- **Tests**: `tests/test_camada_helper.py` (propagação) + `tests/test_camada_structured_output.py` (B/C + regressão `PersonaSchemaV3`).
- **Reuses**: `is_reasoning_model` (`infra/llm_client.py`); `type_to_response_format_param` (openai, via import protegido).

---

## Data Models

Sem novos modelos. A chave SQLite `llm_model` permanece no schema (compat.) mas não é mais lida em runtime.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| `LLM_MODEL` ausente no secret | `.get("LLM_MODEL", "gpt-4o")` → default | Gera com `gpt-4o`; sem crash |
| `config.LLM_MODEL` vazio + provider azure | HTTPException(422) "deployment não configurado" (já existe) | Erro 422 claro |
| Valor antigo `llm_model` no DB | Ignorado silenciosamente | Nenhum — secret manda |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Fonte do model | Secret (`config.LLM_MODEL`), DB ignorado | Decisão do usuário (2026-06-29): espelha o provider; fonte única da verdade |
| Manter chave `llm_model` no DB | Sim (não remover do schema) | Evita migração; é apenas código morto inofensivo |
| Default do model | `"gpt-4o"` | Mantém o default histórico já presente no código |
| Params (temp/tokens/top_p) | Continuam no DB | Fora do escopo; só o model foi pedido |
| Scripts CLI: fonte do default | `config.LLM_MODEL` via import protegido | Decisão do usuário (2026-06-29): consistência sem quebrar lab sem DATABASE_URL |
| Valor de `LLM_MODEL` em prod | `gpt-5.4` | Decisão do usuário (2026-06-29): alinha com `provision-aws.mjs:644` (deployment azure) |
| Sobrescrever secret existente | Só com confirmação | Mudança outward-facing em prod; merge preservando chaves |

---

## Tips de implementação

- A simetria secret-branch / env-branch em `config.py` é obrigatória (LMC-01.3).
- Atualizar os testes que hoje afirmam "model vem do DB" (`test_llm_client_provider.py`:
  `test_azure_usa_modelo_do_db_como_deployment`, LLMP-E, LLMP-J e o docstring do cabeçalho).
- Não tocar nos scripts CLI legados nem no frontend.
</content>
