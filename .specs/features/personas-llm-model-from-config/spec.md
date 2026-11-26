# LLM_MODEL no config + geração de personas governada pelo secret

## Problem Statement

Na `api-personas-sinteticas-quali`, o `config.py` carrega configuração do AWS Secrets
Manager mas **nunca lê a chave `LLM_MODEL`** — só lê `LLM_PROVIDER`. Por isso o
`config.LLM_MODEL` não existe, mesmo o secret (`dev/aira/app` / `local/aira/app`) já contendo
`LLM_MODEL` (provisionado em `scripts/dev/provision-aws.mjs:644`, default `gpt-5.4`).

Como consequência, a **geração de personas sintéticas ignora o config**: o modelo usado em runtime
vem do banco SQLite (`db.get_setting("llm_model", "gpt-4o")` em `infra/llm_client.py:42`), com
fallback hardcoded `gpt-4o`. O modelo definido no secret nunca chega ao gerador — toda persona é
gerada com `gpt-4o` (ou o que estiver salvo no DB), nunca com o `LLM_MODEL` do secret.

## Goals

- [ ] `config.LLM_MODEL` passa a existir e é carregado do Secret Manager (e do `.env` no fallback dev).
- [ ] A geração de personas (e demais chamadas LLM via `get_llm_provider`) usa `config.LLM_MODEL`
      como fonte **autoritativa** do modelo — espelhando o comportamento já existente do `LLM_PROVIDER`.
- [ ] O modelo salvo no banco SQLite deixa de governar a geração (passa a ser ignorado, como o provider já é).
- [ ] Os scripts CLI legados passam a usar `config.LLM_MODEL` como default do modelo (com fallback seguro), mantendo o override por `--model`.
- [ ] A chave `LLM_MODEL` existe no secret `dev/aira/app` (prod) com o valor `gpt-5.4`.

## Decisão (usuário, 2026-06-29)

**Secret manda (espelha o provider).** `config.LLM_MODEL` é autoritativo e SEMPRE usado na geração;
o valor `llm_model` do banco é ignorado. A tela de Configurações deixa de controlar o modelo
(vira read-only/vestigial, exatamente como o `provider` já é hoje — ver `services/settings.py:16-17,38-49`).

Os parâmetros `temperature`, `max_tokens`, `top_p` continuam vindo do banco (fora do escopo desta mudança).

## Out of Scope

| Item | Razão |
| --- | --- |
| Mudança no schema/UI do frontend de Configurações (dropdown de modelo) | O campo apenas deixa de surtir efeito (vestigial), como o provider. Ajuste de UI é mudança separada. |
| `temperature` / `max_tokens` / `top_p` | Continuam governados pelo DB; o pedido é só sobre o modelo. |
| Provisionar `LLM_MODEL` no `local/aira/app` (ministack) | Já está provisionado (`provision-aws.mjs:644`). |
| `LLM_PROVIDER` default dos scripts CLI legados | O pedido é sobre o modelo; o provider dos scripts permanece `os.getenv("LLM_PROVIDER","openai")`. |

---

## User Stories

### P1: config.py carrega LLM_MODEL do secret ⭐ MVP

**User Story**: Como operador da plataforma, quero que o `LLM_MODEL` definido no Secret Manager
seja lido pelo `config.py`, para que a configuração central reflita o modelo realmente em uso.

**Why P1**: Sem isso `config.LLM_MODEL` não existe e nada downstream consegue usá-lo.

**Acceptance Criteria**:

1. WHEN `AWS_SECRET_ARN`/`AWS_SECRET_NAME` está definido e o secret contém `LLM_MODEL`
   THEN `config.LLM_MODEL` SHALL ser igual ao valor do secret.
2. WHEN o secret não contém `LLM_MODEL` THEN `config.LLM_MODEL` SHALL usar o default `"gpt-4o"`.
3. WHEN não há secret (dev sem ministack) THEN `config.LLM_MODEL` SHALL ser lido de
   `os.getenv("LLM_MODEL", "gpt-4o")`, simétrico ao branch do secret.

**Independent Test**: `pytest tests/test_config.py` com mock de secret contendo/omitindo `LLM_MODEL`.

---

### P1: geração usa config.LLM_MODEL como fonte autoritativa ⭐ MVP

**User Story**: Como operador, quero que toda geração de personas use o modelo do config/secret,
para que mudar o `LLM_MODEL` no secret mude o modelo efetivo sem depender do banco.

**Why P1**: É o sintoma reportado — a geração não usa o config.

**Acceptance Criteria**:

1. WHEN `get_llm_provider()` é chamado THEN o `LLMProvider.model` SHALL ser `config.LLM_MODEL`
   (não `db.get_setting("llm_model")`).
2. WHEN o provider é `azure` THEN o deployment enviado à API SHALL ser `config.LLM_MODEL`.
3. WHEN o provider é `openai` THEN o `model` enviado SHALL ser `config.LLM_MODEL`.
4. WHEN uma persona é gerada THEN o `model_base` estampado nos metadados SHALL ser `config.LLM_MODEL`.
5. WHEN `config.LLM_MODEL` está vazio (caso degenerado) THEN o comportamento SHALL ser o erro/validação
   já existente para deployment vazio no branch azure (HTTPException 422) — sem regressão.

**Independent Test**: `pytest tests/test_llm_client_provider.py` com `config.LLM_MODEL` mockado;
assert `result.model == config.LLM_MODEL` e que `db.get_setting("llm_model", ...)` não é mais consultado.

---

### P2: tela de Configurações reflete o modelo do secret (read-only)

**User Story**: Como usuário da tela de Configurações, quero ver o modelo efetivo (do secret),
e não um valor de banco desatualizado.

**Why P2**: Coerência da UI; não bloqueia a correção da geração.

**Acceptance Criteria**:

1. WHEN `get_settings()` é chamado THEN o campo `model` SHALL ser `config.LLM_MODEL`.
2. WHEN `save_settings(...)` é chamado THEN o `model` do payload SHALL ser ignorado
   (governado pelo secret), assim como o `provider` já é ignorado — `temperature`/`max_tokens`/`top_p`
   continuam sendo persistidos.

**Independent Test**: chamar `get_settings()` com `config.LLM_MODEL` mockado e verificar o retorno;
chamar `save_settings()` e verificar que `db.set_setting("llm_model", ...)` não é chamado.

---

### P3: scripts CLI legados defaultam para config.LLM_MODEL

**User Story**: Como operador rodando os scripts de laboratório, quero que o default do modelo
venha de `config.LLM_MODEL`, para que os scripts fiquem consistentes com o secret sem exigir
variável de ambiente manual — mantendo o override por `--model`.

**Why P3**: São ferramentas de laboratório, não o runtime da API; consistência é desejável mas não bloqueia o MVP.

**Acceptance Criteria**:

1. WHEN um script CLI legado (`generate_persona_flow.py` raiz, `metodologia_testes/generate_persona_flow{,_v2,_v3}.py`,
   `metodologia_testes/generate_interview_responses{,_v2}.py`) inicia THEN o `default` do argumento `--model`
   SHALL ser `config.LLM_MODEL`.
2. WHEN `config.py` não pode ser importado (ex.: `DATABASE_URL` ausente/ inválido em ambiente de lab)
   THEN o script SHALL degradar para `os.getenv("LLM_MODEL", "gpt-4o")` em vez de quebrar (import protegido `try/except`).
3. WHEN o usuário passa `--model X` THEN `X` SHALL prevalecer (override de CLI preservado).

**Independent Test**: invocar `--help` de cada script com e sem `config` importável e confirmar o default exibido.

---

### P2: chave LLM_MODEL garantida no secret dev/aira/app (prod)

**User Story**: Como operador, quero que o secret `dev/aira/app` contenha `LLM_MODEL=gpt-5.4`,
para que prod use o modelo pretendido em vez do default de código.

**Why P2**: Operacional; o código degrada para `gpt-4o` se ausente, então não bloqueia o MVP de código, mas é necessário para o efeito em prod.

**Acceptance Criteria**:

1. WHEN o secret `dev/aira/app` é inspecionado THEN ele SHALL conter a chave `LLM_MODEL` com valor `gpt-5.4`.
2. WHEN a chave já existir com outro valor THEN a alteração SHALL ser confirmada com o usuário antes de sobrescrever
   (mudança outward-facing em prod).
3. WHEN a api-personas reiniciar/recarregar o secret THEN `config.LLM_MODEL` SHALL refletir `gpt-5.4`.

**Independent Test**: `aws secretsmanager get-secret-value --secret-id dev/aira/app` (via VPN/creds) e verificar a chave.

---

## Edge Cases

- WHEN o secret não tem `LLM_MODEL` THEN config usa `"gpt-4o"` (sem crash).
- WHEN existe valor antigo `llm_model` salvo no DB THEN ele é ignorado (não afeta geração nem UI).
- WHEN `config.LLM_MODEL` é `""` em azure THEN HTTPException(422) "deployment não configurado" (comportamento atual preservado).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| LMC-01 | P1: config carrega LLM_MODEL (secret + env, default gpt-4o) | T1 | ✅ Verified |
| LMC-02 | P1: get_llm_provider usa config.LLM_MODEL (azure+openai) | T2 | ✅ Verified |
| LMC-03 | P1: model_base estampado = config.LLM_MODEL (fallback chain coerente) | T4 | ✅ Verified |
| LMC-04 | P2: get_settings retorna config.LLM_MODEL | T3 | ✅ Verified |
| LMC-05 | P2: save_settings ignora model do payload | T3 | ✅ Verified |
| LMC-06 | P3: scripts CLI legados defaultam para config.LLM_MODEL (fallback seguro + override --model) | T6 | Pending |
| LMC-07 | P2: secret dev/aira/app contém LLM_MODEL=gpt-5.4 (operacional) | T7 | Pending |

**Coverage:** 7 total, 7 mapeados a tasks.

---

## Problemas pós-implementação (2026-06-29)

### A — "mudei o modelo na UI e não foi identificado" (esperado, não-bug)
Consequência direta de "secret manda": o modelo vem de `config.LLM_MODEL` (secret), a tela de
Configurações/DB é ignorada. **Resolução (decisão do usuário):** manter "secret manda"; o modelo
muda atualizando o secret + restart. Secret local `local/aira/app` atualizado para `LLM_MODEL=gpt-5.4-mini`
(merge, 87 chaves preservadas). Em prod permanece a T7 (`dev/aira/app`).

### B — `'AzureOpenAI' object has no attribute 'responses'` (bug corrigido)
`openai==1.58.1` não possui a Responses API. `CamadaPsicografica._llm_structured` roteava qualquer
`gpt-5+` para `client.responses.parse` → `AttributeError` (3 retries) → fallback JSON manual (degradado).
**Fix** (`camada_psicografica.py`): guard `... and hasattr(self.client, "responses")` na branch da Responses
API → `gpt-5+` passa a usar `client.beta.chat.completions.parse`; e `temperature` omitida nessa branch para
reasoning models (`is_reasoning_model`), espelhando `_llm_chat`. Testes: `tests/test_camada_structured_output.py`
(3) + `tests/test_camada_helper.py` (3) verdes; consumidores (`test_persona_count_reconciliation`,
`test_questionario_service`) 11/11 sem regressão.

**Scripts CLI legados — mesmo guard aplicado (2026-06-29):** o fix foi estendido a
`metodologia_testes/generate_interview_responses.py`, `..._v2.py` e `generate_persona_flow_v3.py`
(6 sites `client.responses.*`): guard `and hasattr(client, "responses")` + `temperature` omitida no
branch `else` para `gpt-5+`. Parse AST OK nos 3. (O default `--model` do argparse — T6 original — segue
pendente, decisão separada.) Pré-existente não relacionado: `SyntaxWarning` de escape em
`generate_persona_flow_v3.py:1199`.

### C — 400 `additionalProperties is required ... to be false` no structured output (bug corrigido)
Após o fix B (gpt-5+ passou a usar `beta.chat.completions.parse`), surgiu um 400 do Azure strict
structured outputs: `Invalid schema for response_format 'PersonaSchemaV3': In context=('properties',
'localizacoes'), 'additionalProperties' is required to be supplied and to be false`. **Independente do
modelo** (ocorreria com gpt-4o também). **Causa raiz:** bug do `openai==1.58.1` — `to_strict_json_schema`
inlina o `$ref` aninhado (`LocalizacoesV3` dentro de `DemografiaV3.properties.localizacoes`) **sem**
copiar `additionalProperties: false`; o `$defs` órfão tem, a cópia inlinada não. Provado dumpando o
`type_to_response_format_param`. O fallback JSON manual mascarava (200), mas com 3 retries inúteis.
**Fix (decisão do usuário: centralizado):** novo `CamadaPsicografica._strict_response_format(model_cls)`
monta o `response_format` e percorre o schema garantindo `additionalProperties: false` em todos os objetos;
o branch `else` de `_llm_structured` passou a chamar `client.chat.completions.create` com esse schema
corrigido (fallback a `beta.chat.completions.parse` se a API interna do SDK sumir). Cobre TODOS os
~15+ response_models de uma vez, sem subir o SDK nem mudar a semântica de validação Pydantic.
Testes: `tests/test_camada_structured_output.py` (4, inclui regressão direta com `PersonaSchemaV3`) +
consumidores 18/18 verdes.

> **Nota (Parte 1):** o secret local reverteu para `LLM_MODEL=gpt-5.4` (re-seed da ministack/provision,
> cujo default é `gpt-5.4`). Para `gpt-5.4-mini` persistir, definir no ambiente que o provision lê ou
> mudar o default; o bug C é independente do modelo.

## Success Criteria

- [ ] `config.LLM_MODEL` reflete o secret; default `gpt-4o` quando ausente.
- [ ] Geração de personas usa `config.LLM_MODEL`; nenhuma leitura de `db.get_setting("llm_model")` em runtime.
- [ ] `model_base` das personas geradas == `config.LLM_MODEL`.
- [ ] Scripts CLI legados exibem `config.LLM_MODEL` como default de `--model` (com fallback seguro).
- [ ] Secret `dev/aira/app` contém `LLM_MODEL=gpt-5.4`.
- [ ] `pytest` da api-personas verde (exceto a falha de isolamento pré-existente `test_chama_boto3_com_regiao_correta`, documentada na spec `fix-secret-loader-aws-secret-var`).
</content>
</invoke>
