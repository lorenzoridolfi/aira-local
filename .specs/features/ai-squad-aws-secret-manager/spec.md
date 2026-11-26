# Carregar env do AWS Secret Manager no api-ai-squad (como a personas-quali) Specification

## Problem Statement

O `api-ai-squad` só lê configuração de env vars/`.env` (`config.py` `CREW_*` +
`LlmEnvSettings` sem prefixo). Diferente da `api-personas-sinteticas-quali`, ele
**não** busca as variáveis do **AWS Secret Manager** no boot. Hoje, para o motor
falar com o Azure OpenAId, alguém precisa injetar `AZURE_OPENAI_API_KEY`/
`AZURE_OPENAI_ENDPOINT` como env vars no ECS (a spec anterior deixou o Secret
Manager como "evolução futura", `AWS_SECRET_ARN`). Queremos o **mesmo mecanismo**
da personas-quali: quando `AWS_SECRET_ARN` (ou `AWS_SECRET_NAME`) está definido, o
serviço busca o secret JSON e o injeta como fonte de configuração — sem depender
da injeção manual de env por serviço.

## Decisão de escopo

> **Replicar exatamente o mecanismo da personas-quali**: uma *pydantic settings
> source* (`AwsSecretSource`) inserida via `settings_customise_sources`, com
> precedência `init > AWS Secret > env > .env`. O secret **não** vai para
> `os.environ` — entra como fonte de settings.

**Alvo:** `LlmEnvSettings` (`src/adapters/config/llm_env.py`) — a superfície que
carrega as credenciais sensíveis (Azure/OpenAI) que vivem no secret compartilhado
`dev/aira/app`. O `config.py` (`CREW_*`) só carrega paths locais de serviço
(config/content/sessions/portas), que **não** estão no secret — fica fora.

### Decisões (confirmadas com o usuário)

- **Alvo = só `LlmEnvSettings`** (credenciais Azure/OpenAI).
- **Precedência = secret vence env** (`init > AWS Secret > env > .env`, igual à personas-quali).
- **Local via LocalStack:** as credenciais que hoje iriam para o `.env` devem viver no
  **Secret Manager também no ambiente local** (LocalStack, `AWS_ENDPOINT_URL=http://localhost:4566`,
  secret `local/aira/app`), espelhando a AWS. Ou seja, o `.env` local deixa de guardar
  chave de LLM — aponta o `AWS_SECRET_NAME`/`ARN` + `AWS_ENDPOINT_URL`; o env direto de
  LLM fica só como fallback opcional. (Seed do `local/aira/app` = ops/LocalStack, ver
  memória `project_localstack_secret_seed` — documentado, fora do gate de código.)

## Goals

- [ ] Quando `AWS_SECRET_ARN`/`AWS_SECRET_NAME` está definido, o boot busca o secret
      JSON no AWS Secret Manager e suas chaves passam a alimentar `LlmEnvSettings`
      (ex.: `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `LLM_MODEL`).
- [ ] Mesma precedência da personas-quali: `init > AWS Secret > env > .env`.
- [ ] Mesmos nomes de bootstrap: `AWS_SECRET_ARN` (+ alias `AWS_SECRET_NAME`),
      `AWS_REGION` (default `us-east-1`), `AWS_ENDPOINT_URL` (LocalStack).
- [ ] Skip gracioso quando não há ARN (dev local por env/`.env` **inalterado**).
- [ ] `boto3` declarado e instalado; import **lazy** (só quando há ARN).
- [ ] `.env.example` documenta o bloco AWS.

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Alimentar o `config.py` (`CREW_*`) com o secret | Só paths locais de serviço; não estão no secret compartilhado |
| Injetar o secret em `os.environ` | Espelhar personas: entra como *settings source*, não em `os.environ` |
| IAM/permissão da task role p/ `secretsmanager:GetSecretValue` | Infra (fora do código); `AiraTaskRole` já é gap conhecido |
| Cache/rotação/refresh do secret em runtime | `@lru_cache` no boot é suficiente (1 fetch/processo), como na personas |
| Suporte a secret binário (`SecretBinary`) | personas só usa `SecretString` JSON |

---

## User Stories

### P1: Boot busca credenciais no Secret Manager ⭐ MVP

**User Story**: Como operador do api-ai-squad no ECS, quero que, com `AWS_SECRET_ARN`
setado, o serviço leia as credenciais do Azure direto do Secret Manager (como a
personas-quali), sem eu ter de mapear cada chave como env var na task definition.

**Acceptance Criteria**:

1. WHEN `AWS_SECRET_ARN` está definido e o secret JSON traz `AZURE_OPENAI_API_KEY`/
   `AZURE_OPENAI_ENDPOINT`/`LLM_MODEL`/`LLM_PROVIDER` THEN `LlmEnvSettings` SHALL
   resolver esses campos a partir do secret (chaves UPPERCASE do JSON casadas com os
   campos lowercase).
2. WHEN a mesma chave existe no secret e no env THEN o **secret** SHALL vencer
   (precedência `AWS Secret > env`, idêntica à personas-quali).
3. WHEN `AWS_SECRET_ARN` está ausente THEN o sistema SHALL pular o fetch e resolver
   só de env/`.env` (comportamento atual **inalterado**; nenhuma chamada boto3).
4. WHEN `AWS_SECRET_NAME` é usado no lugar de `AWS_SECRET_ARN` THEN o fetch SHALL
   ocorrer igual (alias).
5. WHEN o fetch do secret falha (credencial/ARN inválido) THEN o sistema SHALL
   levantar erro claro (`RuntimeError` com o nome do secret) — não silenciar.

**Independent Test**: monkeypatch de `_load_aws_secret` (sem boto3 real) provando:
secret vence env; skip quando sem ARN; alias `AWS_SECRET_NAME`; erro propagado.

### P2: Convenções e dependência

**Acceptance Criteria**:

1. WHEN não há ARN e `boto3` não está instalado THEN o boot SHALL funcionar
   (import lazy — boto3 só é importado dentro do fetch).
2. WHEN abro `.env.example` THEN vejo `AWS_SECRET_ARN`/`AWS_SECRET_NAME`,
   `AWS_REGION`, `AWS_ENDPOINT_URL` documentados.
3. `boto3>=1.28` declarado no `pyproject.toml` (mesma faixa da personas-quali).

---

## Edge Cases

- WHEN o secret traz chaves de bootstrap (`AWS_SECRET_ARN`, etc.) THEN elas SHALL ser
  filtradas (o secret não sobrepõe seu próprio ponteiro), como na personas.
- WHEN o secret traz chaves que não são campo de `LlmEnvSettings` (ex.: `DATABASE_URL`)
  THEN SHALL ser ignoradas (`extra="ignore"`).
- WHEN `AWS_ENDPOINT_URL` está setado (LocalStack) THEN o client SHALL usá-lo.
- WHEN o ARN vem só do `.env` (não em `os.environ`) THEN o fetch SHALL ocorrer
  (bootstrap lê env + dotenv, como na personas — por isso os campos aws entram no
  `LlmEnvSettings`).

---

## Requirement Traceability

| Requirement ID | Story | Status |
| -------------- | ----- | ------ |
| SM-01 | `AwsSecretSource` + `_load_aws_secret` (boto3 lazy, JSON, endpoint opcional) | Verified |
| SM-02 | `LlmEnvSettings` secret-aware (bootstrap fields + `settings_customise_sources`, precedência) | Verified |
| SM-03 | Skip sem ARN + filtro de bootstrap + fail-loud no fetch | Verified |
| SM-04 | `boto3>=1.28` no `pyproject.toml` + install | Verified |
| SM-05 | `.env.example` bloco AWS | Verified |
| SM-06 | Testes de unidade (precedência/skip/alias/erro) mockando `_load_aws_secret` | Verified |

---

## Approach (design inline — Medium)

Espelha `personas_sinteticas_quali/config.py`, adaptado à superfície `LlmEnvSettings`.

1. **`adapters/config/aws_secret_source.py` (novo)**: `_load_aws_secret(name, region,
   endpoint_url) -> dict` (import lazy de boto3, `get_secret_value`, `json.loads`
   do `SecretString`; erro → `RuntimeError`) + `AwsSecretSource(PydanticBaseSettingsSource)`
   com `_bootstrap()` (lê env+dotenv, env vence dotenv) e `__call__` (resolve
   ARN/region/endpoint; `return {}` se sem ARN; lowercase das chaves; filtra
   `_BOOTSTRAP_FIELDS`).

2. **`adapters/config/llm_env.py`**: adicionar campos de bootstrap (`aws_secret_arn`
   com `AliasChoices("AWS_SECRET_ARN","AWS_SECRET_NAME")`, `aws_region="us-east-1"`,
   `aws_endpoint_url=""`) e `@classmethod settings_customise_sources` inserindo
   `AwsSecretSource` acima de `env`/`dotenv`. `get_llm_env()` (lru_cache) inalterado.

3. **`pyproject.toml`**: `boto3>=1.28`.

4. **`.env.example`**: bloco AWS Secret Manager.

5. **(opcional) `main.py` lifespan**: log de origem da config (secret vs env), como a
   personas — só observabilidade.

### Tasks (breakdown para aprovação)

| # | Task | Reqs | Tests | Depends |
| - | ---- | ---- | ----- | ------- |
| T1 | `AwsSecretSource` + `_load_aws_secret` em `adapters/config/aws_secret_source.py` (+export p/ teste) | SM-01/SM-03 | unit (via T2 wiring) | — |
| T2 | `LlmEnvSettings` secret-aware (bootstrap fields + `settings_customise_sources`) | SM-02/SM-03 | unit (precedência/skip/alias/erro, mock `_load_aws_secret`) | T1 |
| T3 | `boto3>=1.28` no `pyproject.toml` + install no venv | SM-04 | import smoke | — |
| T4 | `.env.example` bloco AWS | SM-05 | revisão | T2 |
| T5 | Suite verde: `pytest` (unit + integração) | SM-06 | gate | T1–T3 |

---

## Success Criteria

- [ ] Com `AWS_SECRET_ARN` setado (e `_load_aws_secret` mockado), `LlmEnvSettings`
      resolve as credenciais do secret, com o secret vencendo env.
- [ ] Sem ARN, comportamento atual intacto (nenhuma chamada boto3) — testes atuais verdes.
- [ ] `pytest` do api-ai-squad verde (unit + integração) + import smoke boto3.
- [ ] `build_settings()`/`get_llm_env()` seguem montando o `ModelEntry` Azure (integra
      com a spec `ai-squad-llm-azure-alignment`).

## Riscos

- **IAM (infra):** a task role do ECS precisa de `secretsmanager:GetSecretValue` no ARN
  — gap conhecido da `AiraTaskRole`. Fora do código; sem isso o fetch dá `AccessDenied`
  (o fail-loud da SM-03 torna isso visível no boot).
- **VPN/rede:** validação real contra o Secret Manager exige credenciais AWS/rede; o
  gate é código + testes com boto3 mockado (sem rede), como na personas-quali.
