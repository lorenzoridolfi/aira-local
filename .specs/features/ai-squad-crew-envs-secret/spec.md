# Spec — CREW_* no AWS Secret Manager (LocalStack + AIRA-DEV)

## Contexto

As 4 variáveis de serviço do motor (`CREW_CONFIG`, `CREW_CONTENT`, `CREW_SESSIONS`,
`CREW_API_PORT`) vivem hoje **apenas** no `.env` da `apps/api-ai-squad`. Em ECS não há
`.env` (o `.dockerignore` exclui), então o container roda com os **defaults do código**
(`config.py`), sem configuração explícita por ambiente.

A `api-ai-squad` já lê o AWS Secret Manager no boot — mas **só para credenciais de LLM**
(`LlmEnvSettings` + `AwsSecretSource`, spec `ai-squad-aws-secret-manager`). O `Settings`
de `src/config.py`, dono dos `CREW_*`, lê **somente env/`.env`**.

**Consequência:** gravar as chaves no secret sem tocar em código as deixa inertes.
Por isso esta spec cobre secret **e** código.

## Descobertas que moldam o design

| # | Achado | Impacto |
|---|--------|---------|
| D1 | `AwsSecretSource.__call__` faz `str(x).lower()` nas chaves do secret. O prefixo `CREW_` é aplicado pelo `env_settings` do pydantic, **não** por sources customizadas. `CREW_CONTENT` → `crew_content` ≠ campo `content`. | A source precisa virar *prefix-aware* antes de ser plugada no `Settings`. É o núcleo técnico da spec. |
| D2 | Container: `WORKDIR /app` + `COPY . /app`; local: cwd = `apps/api-ai-squad`. Layout relativo **idêntico**. | Os mesmos 4 valores servem em `local/aira/app` e `dev/aira/app`. Sem divergência por ambiente. |
| D3 | Precedência do `AwsSecretSource` é `init > secret > env > .env` — **o secret vence o `.env`**. | Valor errado no secret quebra o boot local mesmo com `.env` correto. Exige valores exatos + log de boot. |
| D4 | `.env` local tem o bloco `AWS_*` **duplicado**, com `AWS_SECRET_ARN` divergente: `-8dd172` (stale) e `-38f26c` (real, confirmado no LocalStack). Vence o último (python-dotenv). | Funciona por acidente. Limpar junto (baixo custo, alto risco se alguém reordenar). |
| D5 | `src/content/` e `config.yaml` são gitignored mas **não** dockerignored → só entram na imagem se existirem na máquina de build. Corpus externo ausente em CI. | **Fora de escopo** (gap pré-existente D4 da migração). Esta spec configura o *ponteiro*, não provisiona o corpus. |
| D6 | Secret `dev/aira/app` tem 99 chaves, nenhuma `CREW_*`. Acesso via `AWS_PROFILE=aws_aira_plataform` confirmado (conta 546494700342). Secrets Manager é endpoint público — **não exige VPN**. | Escrita em dev é executável nesta sessão. |
| D8 | **`Settings.api_port` não é lido por nenhum código Python** (`config.py:29` define, ninguém consome). A porta real vem do shell em `entrypoint.sh:7` — `--port "${CREW_API_PORT:-5803}"` — avaliada **antes** do Python subir e buscar o secret. | `CREW_API_PORT` "somente do secret" é inalcançável sem mudar como o processo sobe. Resolução: seguir o modo da `api-personas` (levantamento em curso). |
| D7 | Com os `CREW_*` fora do `.env` (R4), o único fallback vira o **default do código**. E os defaults divergem dos valores reais: `content` (código) vs `src/content` (local/imagem). Se o LocalStack estiver fora do ar, `AwsSecretSource` é no-op silencioso e o `Settings` resolve `content` — path errado, sem erro de config. | O erro aparece só depois, no Registry ("corpus não encontrado"), com mensagem enganosa. Mitigado por R6. |

## Requisitos

### R1 — `AwsSecretSource` respeita o `env_prefix` do settings class
- **R1.1** Quando `settings_cls.model_config` define `env_prefix` não-vazio, a source
  considera **apenas** chaves do secret que começam com esse prefixo (case-insensitive),
  e devolve o nome **sem** o prefixo, lowercased. `CREW_CONTENT` → `content`.
- **R1.2** Quando `env_prefix` é vazio/ausente, o comportamento atual é **preservado
  byte a byte** (todas as chaves, lowercased) — `LlmEnvSettings` não pode regredir.
- **R1.3** `_BOOTSTRAP_FIELDS` continua excluído em ambos os modos.

### R2 — `Settings` (`src/config.py`) lê do Secret Manager
- **R2.1** `Settings.settings_customise_sources` insere `AwsSecretSource` com a mesma
  precedência do `LlmEnvSettings`: `init > secret > env > .env > file_secret`.
- **R2.2** Sem `AWS_SECRET_ARN`/`AWS_SECRET_NAME`, a source é no-op e o boot resolve por
  env/`.env` — dev local sem LocalStack segue funcionando, sem tocar `boto3`.
- **R2.3** `get_settings()` permanece `@lru_cache` (um fetch por processo).

### R3 — Chaves semeadas nos dois secrets
Valores idênticos nos dois ambientes (ver D2):

| Chave | Valor |
|---|---|
| `CREW_CONFIG` | `config.yaml` |
| `CREW_CONTENT` | `src/content` |
| `CREW_SESSIONS` | `sessions` |
| `CREW_API_PORT` | `5803` |

- **R3.1** `local/aira/app` (LocalStack :4566) recebe as 4 chaves via
  `scripts/dev/provision-aws.mjs`, de modo **idempotente** e sobrevivendo a
  re-execuções do bootstrap (mesmo padrão das demais chaves: `e('CREW_*', '<default>')`).
- **R3.2** `dev/aira/app` (conta AIRA-DEV) recebe as mesmas 4 chaves, **preservando as
  99 existentes** (merge, nunca replace do SecretString inteiro).
- **R3.3** `CREW_API_HOST` **não** entra: é `0.0.0.0` fixo em todo deploy e já tem default
  no código e no `entrypoint.sh`.

### R4 — `.env` deixa de declarar os `CREW_*`
- **R4.1** As 4 chaves `CREW_*` são **removidas** do `.env` local, **depois** de semeadas
  no secret e com o código já lendo de lá. O secret vira a fonte única; o `.env` fica só
  com o bloco de bootstrap AWS (o ponteiro para o secret).
- **R4.2** `.env.example` passa a listar os 4 `CREW_*` **comentados**, documentando que o
  valor real vem do Secret Manager, com a precedência explícita (secret > env > `.env`)
  e o alerta de D7.
- **R4.3** O bloco `AWS_*` duplicado do `.env` local é consolidado em um só, com o ARN
  real (`-38f26c`).
- **R4.4** Ordem obrigatória: semear (T5) → código lendo do secret (T3) → **só então**
  remover do `.env`. Remover antes deixa o app rodando em defaults de código.

### R5 — Não-regressão
- **R5.1** Suíte da `api-ai-squad` verde (baseline: 50 testes).
- **R5.2** Boot da app com LocalStack no ar resolve os 4 `CREW_*` **a partir do secret**
  (verificável: alterar um valor no secret muda o `Settings` sem editar `.env`).

### R6 — Secret é a fonte única quando há ARN (fail-fast condicional)
Decisão do usuário: *"as 4 variáveis devem ser UTILIZADAS SOMENTE DO AWS SECRET MANAGER"*,
com fail-fast **condicionado ao ARN** — e seguindo **o mesmo modo da `api-personas`**.

- **R6.1** Com `AWS_SECRET_ARN`/`AWS_SECRET_NAME` definido: as chaves são **obrigatórias**
  no secret. Ausência → erro claro no boot (fail-fast), sem cair em env nem em default.
- **R6.2** Sem ARN definido: resolve por env/`.env`/default — boot offline segue possível
  (dev sem LocalStack, testes). É o comportamento que o `LlmEnvSettings` já tem.
- **R6.3** Quando o secret é a fonte, env/`.env` **não** podem sobrescrevê-lo (já garantido
  pela precedência de R2.1) — mas agora também não servem de fallback silencioso.
- **R6.4** O boot loga em INFO os valores resolvidos e a **origem** (secret vs env/default),
  para tornar D7 diagnosticável em segundos.
- **R6.5** O mecanismo espelha a `api-personas-sinteticas-quali` — a spec não inventa
  padrão novo. Detalhes travados após o levantamento dessa app (ver D8).

## Fora de escopo

- Provisionar o corpus `CREW_CONTENT` na imagem/ECS (gap pré-existente, ver D5).
- Rebuild/redeploy da task ECS `AIRA-SQUAD-SERVICE` (hoje roda a imagem antiga do CRUD —
  ver memória `project_api_ai_squad_dev_deploy_gap`). Esta spec deixa o secret pronto;
  o efeito em dev só aparece após o redeploy da branch `feat/api-ai-squad`.
- IAM: a task role precisa de `secretsmanager:GetSecretValue` (pendência de infra já
  registrada na spec `ai-squad-aws-secret-manager`).

## Riscos

| Risco | Mitigação |
|---|---|
| Secret vence `.env` (D3) → valor errado quebra boot local | Valores idênticos aos do `.env` atual; verificação R5.2 antes de fechar |
| Regressão silenciosa no `LlmEnvSettings` ao mexer na source compartilhada | R1.2 + teste dedicado de não-regressão (prefixo vazio) |
| Chave genérica do secret colidir com campo do `Settings` | R1.1 filtra por prefixo: só `CREW_*` chega ao `Settings` |
| **LocalStack fora do ar → path errado silencioso** (D7) | R6.1 (log de origem no boot) + R4.4 (ordem) + R4.2 (`.env.example` comentado documenta como restaurar) |
| Remoção do `.env` feita cedo demais | R4.4 torna a ordem um requisito, não uma convenção; T7 depende de T3 **e** T5 |

## Rastreabilidade

R1 → T1, T2 · R2 → T3, T4 · R3 → T5, T6 · R4 → T7, T8 · R5 → T9 · R6 → T6b
