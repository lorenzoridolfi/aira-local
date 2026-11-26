# DATABASE_URL do api-ai-squad exclusivamente do Secret Manager

**Status:** EXECUTADA 2026-07-20 (SQDB-01..06 ✅ · SQDB-07 pendente do usuário) — **não commitada**
**Criada:** 2026-07-20
**Escopo:** Large (multi-arquivo, muda contrato de configuração e de testes, sensível a segurança)
**Serviço:** `apps/api-ai-squad`

## Problema

O `Settings` do `api-ai-squad` (`src/config.py:88`) resolve `database_url` por cinco
fontes — `init > AwsSecretSource > env > .env > file_secret` — e carrega um **default
literal com endereço e credencial de banco embutidos no código**. Consequências reais:

1. **Endereço de banco versionado no app.** O default do campo e o `.env.example`
   carregam hoje a URL do RDS `aira-postgres-dev` com usuário e senha. Um serviço que
   não consegue ler o secret não falha: ele conecta silenciosamente no banco errado.
2. **Fail-silent no lugar de fail-loud.** Sem `AWS_SECRET_ARN`, o boot sobe usando o
   default. O operador não tem sinal de que a configuração de produção não chegou.
3. **A guarda anti-RDS dos testes é frágil por construção.** `tests/integration/conftest.py`
   documenta que é preciso rodar com `AWS_SECRET_ARN=` zerado porque o secret vence o env
   — e o fixture `prepared_db` executa `DROP SCHEMA ai_squad CASCADE`. A precedência
   atual põe a suíte a uma variável de distância de destruir schema no RDS de dev.

Achado colateral, **fora do escopo desta spec mas bloqueante para fechá-la**: a mesma
senha do RDS dev já está commitada no repositório em `scripts/dev/provision-aws.mjs`
(commit `13af75fc`, presente no `HEAD`). Remover a credencial do `api-ai-squad` não a
remove do histórico do git. Ver SQDB-07.

## Objetivo

`database_url` passa a vir **exclusivamente** do AWS Secret Manager, apontado por
`AWS_SECRET_ARN`/`AWS_SECRET_NAME`. Nenhum endereço de banco permanece versionado dentro
de `apps/api-ai-squad`. A ausência do secret vira erro de boot explícito.

## Decisões do usuário (2026-07-20)

| Gray area | Decisão |
|---|---|
| Sem ARN ou sem `DATABASE_URL` no secret | **Fail-loud, sem fallback.** Sem default no código; `env`/`.env` ignorados para este campo. |
| Testes de integração (`-m pg`) sem AWS | **Escape hatch nomeado `AI_SQUAD_TEST_DB`** reconhecido pelo `Settings`, nunca `DATABASE_URL` cru. |
| `.env.example` / `README.md` | **Remover a URL**, documentar apenas o ponteiro do secret. |

## Requisitos

### SQDB-01 — O secret é a única fonte de produção de `database_url`
O `Settings` não deve aceitar `database_url` vindo de `env_settings`, `dotenv_settings`
nem `file_secret_settings`. A chave `DATABASE_URL` presente no ambiente ou no `.env`
deve ser **ignorada** para este campo.

**Aceite:** com `DATABASE_URL` exportado no ambiente e `AWS_SECRET_ARN` ausente, a
construção do `Settings` falha (não usa o valor do ambiente).

### SQDB-02 — Nenhum endereço de banco default no código
O campo `database_url` não tem default apontando para banco algum (nem local, nem RDS).
`git grep` por host de banco em `apps/api-ai-squad/src/` retorna vazio.

**Aceite:** `src/config.py` não contém `localhost:5432`, `rds.amazonaws.com` nem
credencial literal.

### SQDB-03 — Fail-loud com mensagem acionável
Quando `database_url` não é fornecido por nenhuma fonte válida, o erro nomeia a causa e
a correção: que a URL vem do Secret Manager e que `AWS_SECRET_ARN`/`AWS_SECRET_NAME`
precisa estar definido. A mensagem **não** pode vazar valor de credencial.

**Aceite:** teste que constrói `Settings` sem ARN e sem secret e assere que o erro cita
`AWS_SECRET_ARN`.

### SQDB-04 — Escape hatch de teste explícito e nomeado
`AI_SQUAD_TEST_DB` é reconhecido pelo `Settings` como origem de `database_url`, com
precedência **abaixo** do `AwsSecretSource` (o secret continua vencendo quando existe) e
acima de qualquer outra fonte. O nome deixa evidente no código de produção que é caminho
de teste.

Precedência final:
```
init > AwsSecretSource > AI_SQUAD_TEST_DB > env (sem database_url) > .env (sem database_url) > file_secret
```

**Aceite:** com ARN presente, o secret vence `AI_SQUAD_TEST_DB`; com ARN zerado,
`AI_SQUAD_TEST_DB` é usado; `DATABASE_URL` cru nunca é usado em nenhum dos dois casos.

### SQDB-05 — Suíte `-m pg` continua verde sem AWS
Os testes de integração que hoje injetam `DATABASE_URL` em **subprocessos**
(`test_pg_catalog_migration.py:50`, `test_pg_checkpoint_cross_process.py:50`) passam a
injetar `AI_SQUAD_TEST_DB`. A guarda anti-RDS (`guard_not_rds`) permanece intacta e
exercitada por `test_rds_guard.py`.

**Aceite:** `pnpm test:pg` (ou `pytest -m pg`) verde com `AI_SQUAD_TEST_DB` apontando
para o banco descartável, sem exportar `DATABASE_URL`.

### SQDB-06 — Docs sem endereço nem credencial
`.env.example` e `README.md` não contêm URL de banco com credencial. Ambos documentam
que a URL vem do secret e qual chave o secret precisa ter (`DATABASE_URL`). O
`AI_SQUAD_TEST_DB` continua documentado na seção de testes com URL **local** (sem
segredo real).

**Aceite:** `grep -r "rds.amazonaws.com" apps/api-ai-squad/.env.example README.md` vazio.

### SQDB-07 — Rotação da credencial exposta (não é código)
A senha do RDS `aira-postgres-dev` está no histórico do git
(`scripts/dev/provision-aws.mjs`, commit `13af75fc`, presente no `HEAD`). Esta spec
**não** a remove do histórico. Ação requerida do usuário, fora do fluxo de código:

1. Rotacionar a senha do usuário `airaadmin` no RDS dev.
2. Atualizar o valor no secret `dev/aira/app` (e no `local/aira/app` do LocalStack).
3. Decidir sobre o `provision-aws.mjs` no `HEAD` — ele lê credenciais do secret ou as
   mantém hardcoded? (O working tree tem 344 linhas removidas ali, não commitadas.)

**Aceite:** confirmação do usuário. Não bloqueia SQDB-01..06, mas a spec não fecha sem.

## Fora de escopo

- Remoção da credencial do histórico do git (rewrite/`filter-repo`) — decisão do usuário.
- Mudanças em `scripts/dev/provision-aws.mjs` e `bootstrap-local.mjs` (ambos com
  alterações não commitadas no working tree; mexer neles agora misturaria trabalhos).
- Comportamento do `LlmEnvSettings` — já lê do mesmo secret e não muda.
- Migração de dados ou mudança de schema.

## Riscos

| Risco | Mitigação |
|---|---|
| Alembic (`alembic/env.py:34`) passa a exigir o secret para rodar migrations | Documentar no README; `AI_SQUAD_TEST_DB` cobre o caminho local |
| Boot local sem LocalStack semeado deixa de funcionar | Já é o fluxo vigente (memória: local usa `local/aira/app` via `AWS_ENDPOINT_URL`); README ganha o passo explícito |
| `test_defaults_match_the_services_own_convention` e outros testes de unidade dependem do default removido | Reescritos na T1; o gate cobre |
| Serviço em dev/ECS sem `DATABASE_URL` no secret passa a não subir | Verificar a chave no secret **antes** do deploy (T6) |

## SPEC_DEVIATION — a validação saiu do pydantic

O plano previa o fail-loud num `@model_validator`. Na execução isso se provou **inseguro**
e foi mudado: o `ValidationError` do pydantic anexa `input_value` à mensagem, e esse dict
é o **merge das settings sources** — inclusive o secret. Um secret malformado despejava a
senha inteira do banco na mensagem de erro, e portanto no log de boot e em qualquer
agregador de erro.

Isso foi **verificado empiricamente**, não deduzido: o teste
`test_non_postgres_error_does_not_leak_the_secret_value` falhou com a senha visível
enquanto o validador estava dentro do pydantic. (Um primeiro probe deu falso negativo
porque exercitava o caminho de init kwargs, onde o dict é vazio — o caminho que produção
nunca usa. O teste foi reescrito para o caminho real, do secret.)

Solução: a validação virou `require_valid_database_url()`, uma função de módulo chamada
por `get_settings()` — o ponto de entrada único (usado por `dependencies.py` e por
`alembic/env.py`), então nenhum caminho de produção escapa. A exceção é
`DatabaseUrlError`, nossa, e a mensagem é exatamente o que escrevemos.

**Consequência para quem for mexer:** construir `Settings(...)` cru NÃO valida a URL.
Quem precisa da validação chama `get_settings()` ou a função diretamente.

**Dívida relacionada (não tratada):** o mesmo vazamento vale para o `LlmEnvSettings`, que
carrega chaves de API pelo mesmo mecanismo. Não foi tocado — está fora do escopo desta
spec, mas é o mesmo defeito.

## Verificação final

- `pytest tests/unit` verde
- `AI_SQUAD_TEST_DB=... pytest -m pg` verde, sem `DATABASE_URL` no ambiente
- `git grep -nE "rds\.amazonaws\.com|localhost:5432" apps/api-ai-squad/src apps/api-ai-squad/.env.example` vazio
- Boot local real com LocalStack semeado: `/health/ready` OK
