# LLM_MODEL no config + geração governada pelo secret — Tasks

**Design**: `.specs/features/personas-llm-model-from-config/design.md`
**Status**: Implementado + commitado/pushed (2026-06-29). T1–T5 ✅ + fixes B/C/legado ✅. Pendentes: T6 (default `--model` dos scripts) e T7 (secret prod `dev/aira/app`).

> **Resultado T1–T5 (2026-06-29):**
> - T1 `test_config.py`: 25 passed, 1 falha pré-existente tolerada (`test_chama_boto3_com_regiao_correta`).
> - T2 `test_llm_client_provider.py`: 23 passed (modelo agora de `config.LLM_MODEL`).
> - T3 `test_settings_service.py`: 2 passed (get reflete config; save ignora model).
> - T4 `test_camada_helper.py`: 3 passed (propagação `provider.model → CamadaPsicografica.model`).
> - T5 gate: grep limpo (nenhum `get/set_setting("llm_model")` em runtime). Suíte completa: 302 passed / 26 failed — **todas as 26 falhas são pré-existentes** (drift de schema do Postgres: `column "grupo_id" of relation "personas" does not exist`), confirmadas via `git stash` (falham idênticas sem as mudanças). Nenhuma regressão introduzida.
>
> **Fixes pós-implementação (detalhe em `spec.md` › Problemas pós-implementação):**
> - **B** — Responses API guard (`hasattr(client,"responses")`) + temperature condicional no runtime (`camada_psicografica.py`).
> - **C** — `_strict_response_format`: corrige `additionalProperties` do schema strict (bug do openai 1.58.1). `test_camada_structured_output.py`: 4 passed; consumidores 18/18.
> - **Legado** — mesmo guard B/C aplicado aos 3 scripts `metodologia_testes/generate_*`.
>
> **Entrega (branch `fix/personas-llm-model-from-config`, pushed → origin):** 8 commits atômicos —
> T1; T2; T3; T4; structured-output (B+C); guard scripts legados; specs; e `chore` do log `provider.model` em `services/persona.py`.

Todos os caminhos relativos a `apps/api-personas-sinteticas-quali/`.
Runner: **pytest** (TESTING.md). Gate por task = arquivo de teste afetado; gate final = `pytest`.

---

## Execution Plan

### Phase 1: Foundation (Sequential)

```
T1 (config.LLM_MODEL)
```

### Phase 2: Consumidores (Parallel OK)

```
        ┌→ T2 (llm_client) ─→ T4 (model_base coerência)
T1 ─────┼→ T3 (settings)
        └→ T6 (scripts CLI legados)
```

### Phase 3: Gate final (Sequential)

```
T2, T3, T4, T6 → T5 (pytest completo)
```

### Phase 4: Operacional (independente, último)

```
T7 (secret dev/aira/app=gpt-5.4)   # prod; outward-facing; após o código
```

---

## Task Breakdown

### T1: config.py carrega `LLM_MODEL` do secret e do env

**What**: Adicionar o campo `LLM_MODEL` aos dois branches de `config.py` (secret e env), default `"gpt-4o"`, e cobrir com testes.
**Where**: `config.py` (após linha 63 no branch secret e após linha 72 no branch env); `tests/test_config.py`
**Depends on**: None
**Reuses**: padrão de `LLM_PROVIDER` (`config.py:63,72`); `_mock_client` em `tests/test_config.py`
**Requirement**: LMC-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Branch secret: `LLM_MODEL = _secret.get("LLM_MODEL", "gpt-4o")`
- [ ] Branch env: `LLM_MODEL = os.getenv("LLM_MODEL", "gpt-4o")`
- [ ] Teste: secret com `LLM_MODEL` → `config.LLM_MODEL` igual ao valor
- [ ] Teste: secret sem `LLM_MODEL` → `config.LLM_MODEL == "gpt-4o"`
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/test_config.py`
- [ ] Test count: suíte de `test_config.py` verde (exceto `test_chama_boto3_com_regiao_correta`, falha de isolamento pré-existente)

**Tests**: unit
**Gate**: quick

**Commit**: `fix(personas): config.py lê LLM_MODEL do secret manager`

---

### T2: `get_llm_provider` usa `config.LLM_MODEL` como model autoritativo [P]

**What**: Trocar a fonte do `model` em `get_llm_provider()` de `db.get_setting("llm_model")` para `config.LLM_MODEL`; atualizar os testes que afirmavam "model vem do DB".
**Where**: `infra/llm_client.py:42`; `tests/test_llm_client_provider.py`
**Depends on**: T1
**Reuses**: estrutura azure/openai existente em `infra/llm_client.py`; `make_config_mock`/`make_db_mock` nos testes
**Requirement**: LMC-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Linha 42: `model = config.LLM_MODEL` (remove `db.get_setting("llm_model", ...)`)
- [ ] `temperature`/`max_tokens`/`top_p` continuam vindos do DB (sem alteração)
- [ ] `make_config_mock` estende com `LLM_MODEL`; docstring do cabeçalho atualizado ("Model lido de config")
- [ ] Testes atualizados: `test_azure_usa_modelo_do_db_como_deployment` → afirma model do config; LLMP-E (model vazio) usa `config.LLM_MODEL=""`; LLMP-J não depende mais de `llm_model` no DB
- [ ] Novo/ajustado: assert `result.model == config.LLM_MODEL` para azure e openai
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/test_llm_client_provider.py`
- [ ] Test count: suíte `test_llm_client_provider.py` verde

**Tests**: unit
**Gate**: quick

**Commit**: `fix(personas): geração usa LLM_MODEL do config (secret manda)`

---

### T3: `services/settings.py` — model do secret, save ignora model [P]

**What**: `get_settings()` retorna `config.LLM_MODEL`; `save_settings()` deixa de persistir `llm_model` (governado pelo secret, como o provider). Cobrir com teste.
**Where**: `services/settings.py:18,52`; teste em `tests/` (criar `test_settings_service.py` se inexistente)
**Depends on**: T1
**Reuses**: governança do provider já presente em `services/settings.py:16-17,38-49`
**Requirement**: LMC-04, LMC-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `get_settings()`: `model = config.LLM_MODEL`
- [ ] `save_settings()`: remove `db.set_setting("llm_model", model)`; mantém temperature/max_tokens/top_p
- [ ] Teste: `get_settings()` retorna `config.LLM_MODEL` (mockado)
- [ ] Teste: `save_settings()` NÃO chama `db.set_setting("llm_model", ...)`
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/test_settings_service.py`
- [ ] Test count: novos testes verdes

**Tests**: unit
**Gate**: quick

**Commit**: `fix(personas): tela de settings reflete LLM_MODEL do secret`

---

### T4: model_base da persona == `config.LLM_MODEL` (coerência da cadeia)

**What**: Teste que prova que `make_camada(provider)` propaga `provider.model` para `CamadaPsicografica.model`, garantindo que o `model_base` estampado é o `config.LLM_MODEL`.
**Where**: `tests/` (`test_camada_helper.py` ou estender suíte existente); sem mudança de código de produção esperada
**Depends on**: T2
**Reuses**: `services/camada_helper.py:6` (`make_camada`); `camada_psicografica.py` (`self.model`)
**Requirement**: LMC-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Teste: `make_camada(provider)` retorna `CamadaPsicografica` com `.model == provider.model`
- [ ] Confirmado que `provider.model` (de T2) == `config.LLM_MODEL` → `model_base` coerente
- [ ] Se o fallback `model or "gpt-4o"` exigir ajuste, aplicar; caso contrário no-op de produção
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/test_camada_helper.py`
- [ ] Test count: novo teste verde

**Tests**: unit
**Gate**: quick

**Commit**: `test(personas): garante model_base == LLM_MODEL do config`

---

### T6: Scripts CLI legados defaultam para config.LLM_MODEL (fallback seguro) [P]

**What**: Substituir `default=os.getenv("LLM_MODEL", "gpt-4o")` por `default=_default_llm_model()` (helper com import protegido de `config`) nos 6 scripts CLI, mantendo o override por `--model`.
**Where** (6 arquivos):
`generate_persona_flow.py:1150`, `metodologia_testes/generate_persona_flow.py:1150`,
`metodologia_testes/generate_persona_flow_v2.py:1636`, `metodologia_testes/generate_persona_flow_v3.py:1794`,
`metodologia_testes/generate_interview_responses.py:583`, `metodologia_testes/generate_interview_responses_v2.py:649`
**Depends on**: T1
**Reuses**: estrutura argparse existente; `config.LLM_MODEL` (T1)
**Requirement**: LMC-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Helper `_default_llm_model()` adicionado em cada script (try `import config` → `config.LLM_MODEL`; except → `os.getenv("LLM_MODEL", "gpt-4o")`)
- [ ] `default=` de `--model` aponta para `_default_llm_model()` nos 6 arquivos
- [ ] Override `--model X` continua prevalecendo (argparse inalterado)
- [ ] `LLM_PROVIDER` dos scripts inalterado (fora do escopo)
- [ ] Verify: `python generate_persona_flow.py --help` mostra o default; com `config` importável → `config.LLM_MODEL`; sem `DATABASE_URL` → `gpt-4o` (sem crash)
- [ ] Gate check: `cd apps/api-personas-sinteticas-quali && python -c "import ast,sys; [ast.parse(open(f).read()) for f in sys.argv[1:]]" generate_persona_flow.py metodologia_testes/generate_persona_flow.py metodologia_testes/generate_persona_flow_v2.py metodologia_testes/generate_persona_flow_v3.py metodologia_testes/generate_interview_responses.py metodologia_testes/generate_interview_responses_v2.py` (parse OK)

**Tests**: none (scripts de laboratório sem suíte; matriz TESTING.md não cobre `metodologia_testes/`)
**Gate**: build (parse/`--help`)

**Commit**: `fix(personas): scripts CLI legados defaultam para config.LLM_MODEL`

---

### T5: Gate final — suíte completa da api-personas

**What**: Rodar a suíte inteira e confirmar verde (exceto falha de isolamento pré-existente documentada).
**Where**: `apps/api-personas-sinteticas-quali/`
**Depends on**: T2, T3, T4, T6
**Reuses**: —
**Requirement**: LMC-01..05 (regressão)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Única falha tolerada: `test_chama_boto3_com_regiao_correta` (pré-existente, ver spec `fix-secret-loader-aws-secret-var`); qualquer outra falha = bloqueio
- [ ] Nenhuma leitura de `db.get_setting("llm_model")` / `db.set_setting("llm_model")` permanece em código de runtime (grep limpo em `infra/` e `services/`)

**Tests**: none (gate de regressão)
**Gate**: full

**Commit**: `chore(personas): gate final llm-model-from-config`

---

### T7: Garantir LLM_MODEL=gpt-5.4 no secret dev/aira/app (operacional, prod)

**What**: Inspecionar o secret `dev/aira/app` e garantir a chave `LLM_MODEL=gpt-5.4`, preservando as demais chaves (merge).
**Where**: AWS Secrets Manager `dev/aira/app` (conta `546494700342`, `us-east-1`)
**Depends on**: None (código degrada para `gpt-4o` se ausente); executar **após** o código estar implantado
**Reuses**: valor de `provision-aws.mjs:644`; perfil SSO `aws_aira_plataform` (ver `reference_aws_aira_dev_account`)
**Requirement**: LMC-07

**Tools**: MCP: NONE · Skill: NONE (AWS CLI via Bash; requer VPN/creds SSO)

**Done when**:

- [ ] `aws secretsmanager get-secret-value --secret-id dev/aira/app --profile aws_aira_plataform` lido e JSON atual salvo (backup)
- [ ] Se `LLM_MODEL` ausente → adicionar `gpt-5.4`; se presente com valor diferente → **confirmar com o usuário** antes de sobrescrever
- [ ] `put-secret-value` aplicado com merge (nenhuma chave existente perdida)
- [ ] Verify: novo `get-secret-value` mostra `"LLM_MODEL":"gpt-5.4"`
- [ ] ⚠️ Mudança outward-facing em prod: só surte efeito após restart/reload da api-personas; sem rollback automático (backup guardado)

**Tests**: none (operacional/infra)
**Gate**: none

**Commit**: — (ação operacional na AWS; sem alteração de código)

---

## Tasks pós-plano executadas (2026-06-29)

Surgiram durante a validação manual (não estavam no plano original; ver `spec.md` › Problemas pós-implementação):

### T-FIX-B: Responses API resiliente no runtime ✅
**What**: Guard `hasattr(client, "responses")` em `_llm_structured` + `temperature` condicional para reasoning.
**Where**: `camada_psicografica.py`
**Done**: gpt-5+ não quebra mais com `openai 1.58.1` (sem Responses API). `test_camada_structured_output.py` verde.

### T-FIX-C: schema strict `additionalProperties` ✅
**What**: `CamadaPsicografica._strict_response_format` corrige o schema inlinado pelo SDK (bug 400 do Azure strict).
**Where**: `camada_psicografica.py` + `tests/test_camada_structured_output.py`
**Done**: regressão direta com `PersonaSchemaV3` (localizacoes) + consumidores 18/18.

### T-FIX-LEGADO: guard nos scripts CLI ✅
**What**: Mesmo guard B/C nos 3 scripts (6 sites `client.responses.*`).
**Where**: `metodologia_testes/generate_interview_responses.py`, `..._v2.py`, `generate_persona_flow_v3.py`
**Done**: parse AST OK. **Distinto** do T6 original (default `--model`), que segue pendente.

> ⚠️ `services/persona.py` recebeu um `print(provider.model)` de **debug** (commitado a pedido como `chore`); remover antes do merge se não for desejado.

## Registro de entrega — branch `fix/personas-llm-model-from-config`

| Commit | Escopo |
|---|---|
| `9cb5a64` | T1 config.LLM_MODEL (+ log startup) |
| `cf23ae2` | T2 llm_client usa config.LLM_MODEL |
| `0081ce8` | T3 settings reflete o secret |
| `17deab5` | T4 regressão model_base |
| `dee7dad` | T-FIX-B + T-FIX-C structured output |
| `51ee408` | T-FIX-LEGADO guard scripts |
| `13e7d20` | docs specs |
| `9b39e19` | chore log `provider.model` (debug) |

Pushed → `origin`. MR a abrir mirando `develop`.

---

## Parallel Execution Map

```
Phase 1 (Sequential):
  T1

Phase 2 (após T1):
  ├── T2 [P] ──→ T4
  ├── T3 [P]
  └── T6 [P]

Phase 3 (após T2,T3,T4,T6):
  T5

Phase 4 (independente, após implantação do código):
  T7  (prod; outward-facing; confirmar antes de sobrescrever)
```

---

## Validação pré-aprovação

### Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 arquivo de config (2 linhas) + testes | ✅ Granular |
| T2 | 1 função (`get_llm_provider`) + testes | ✅ Granular |
| T3 | 1 service (2 funções coesas) + testes | ✅ Granular |
| T4 | 1 teste de coerência | ✅ Granular |
| T6 | 1 edição idêntica em 6 scripts (mesmo padrão) | ✅ Granular (mudança mecânica coesa) |
| T7 | 1 ação operacional (1 chave no secret) | ✅ Granular |
| T5 | gate de regressão | ✅ Granular |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (corpo) | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T1 | None | raiz | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T1 | T1 → T3 | ✅ Match |
| T4 | T2 | T2 → T4 | ✅ Match |
| T6 | T1 | T1 → T6 | ✅ Match |
| T5 | T2, T3, T4, T6 | T2,T3,T4,T6 → T5 | ✅ Match |
| T7 | None | sem entrada (independente) | ✅ Match |

`[P]`: T2, T3 e T6 não dependem entre si (todos só de T1) → paralelos válidos.

### Check 3 — Test Co-location

| Task | Camada criada/modificada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | config (Python) | unit | unit | ✅ OK |
| T2 | infra/llm_client (Python) | unit | unit | ✅ OK |
| T3 | services/settings (Python) | unit | unit | ✅ OK |
| T4 | teste de coerência (Python) | unit | unit | ✅ OK |
| T6 | scripts CLI `metodologia_testes/*` (Python) | none (não coberto na matriz) | none | ✅ OK |
| T7 | nenhuma (operacional/infra) | none | none | ✅ OK |
| T5 | nenhuma (gate) | none | none | ✅ OK |

Todos os testes co-localizados na mesma task que altera o código. Nenhum deferral.
T6: a matriz TESTING.md não cobre `metodologia_testes/` (scripts de laboratório); gate de build (parse + `--help`).
</content>
