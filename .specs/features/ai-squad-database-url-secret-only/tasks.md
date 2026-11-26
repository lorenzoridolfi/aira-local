# Tasks — ai-squad-database-url-secret-only

**Status:** T1–T7 ✅ executadas 2026-07-20 · T8 pendente do usuário · **nada commitado**
Todos os caminhos são relativos a `apps/api-ai-squad/`.

## Resultado

| Task | Status | Nota |
|---|---|---|
| T1 | ✅ | `ExcludeFieldsSource` + default removido |
| T2 | ✅ | **desviou:** validação saiu do pydantic (ver SPEC_DEVIATION na spec) |
| T3 | ✅ | `TestDbUrlSource` abaixo do secret |
| T4 | ✅ | +6 testes; conftest injeta URL dummy, o arquivo de settings a desliga |
| T5 | ✅ | só `test_pg_catalog_migration` injetava URL; o cross-process usa argumento |
| T6 | ✅ | `.env.example` sem `DATABASE_URL`; README com a precedência nova + nota do Alembic |
| T7 | ✅ | secret local tem a chave; boot real com `/health/ready` 200 |
| T8 | ⏳ | rotação da credencial — ação do usuário |

**Gates:** `pytest tests -m "not pg"` 273 passed · `pytest tests -m pg` 93 passed.

## Abordagem técnica (decidida, não é design formal)

Não há arquitetura nova: é um **estreitamento** das fontes que o
`settings_customise_sources` já monta. Duas peças pequenas em `src/adapters/config/`:

- `ExcludeFieldsSource` — wrapper que envolve `env_settings`/`dotenv_settings` e remove
  a chave `database_url` do dict devolvido. É o que implementa SQDB-01 sem tocar em
  `validation_alias` (o comentário em `config.py:80-87` explica por que alias quebraria
  a precedência do secret — a decisão continua válida).
- `TestDbUrlSource` — lê `AI_SQUAD_TEST_DB` e devolve `{"database_url": ...}` ou `{}`.
  Entra **abaixo** do `AwsSecretSource`.

O campo mantém `default=""`; quem produz o erro acionável é o `_require_postgres`, que
ganha um ramo dedicado para URL vazia. Assim SQDB-03 não depende de mensagem genérica do
pydantic.

---

## T1 — Estreitar as fontes do `database_url` e remover o default

**O quê:** criar `ExcludeFieldsSource`, aplicá-lo a `env_settings`/`dotenv_settings` para
`database_url`, remover o default literal do campo (`default=""`) e reescrever o
comentário do bloco (que hoje descreve a precedência antiga).
**Onde:** `src/adapters/config/exclude_fields_source.py` (novo), `src/config.py:75-102,146-163`
**Depende de:** —
**Reusa:** o padrão de `PydanticBaseSettingsSource` de `aws_secret_source.py`
**Requisitos:** SQDB-01, SQDB-02
**Pronto quando:**
- `DATABASE_URL` no ambiente é ignorado pelo `Settings`
- `src/config.py` não contém host nem credencial de banco
- o comentário explica a precedência nova, não a antiga
**Testes:** unit — `DATABASE_URL` no env é ignorado; secret ainda vence (regressão de
`test_database_url_comes_from_aws_secret`)
**Gate:** `pytest tests/unit -q`

## T2 — Erro de boot acionável quando falta a URL

**O quê:** ramo dedicado no `_require_postgres` para `database_url` vazio, com mensagem
citando o Secret Manager e `AWS_SECRET_ARN`/`AWS_SECRET_NAME`. Garantir que a mensagem
não ecoe valor de credencial (o ramo não-Postgres hoje faz `{self.database_url!r}` —
avaliar se mantém, já que agora só o secret alimenta o campo).
**Onde:** `src/config.py:104-112`
**Depende de:** T1
**Requisitos:** SQDB-03
**Pronto quando:** `Settings()` sem ARN e sem secret levanta `ValidationError` citando
`AWS_SECRET_ARN`
**Testes:** unit — mensagem cita `AWS_SECRET_ARN`; mensagem não contém senha
**Gate:** `pytest tests/unit -q`

## T3 — Escape hatch `AI_SQUAD_TEST_DB`

**O quê:** `TestDbUrlSource` lendo `AI_SQUAD_TEST_DB`, inserida entre `AwsSecretSource` e
`env_settings`.
**Onde:** `src/adapters/config/test_db_url_source.py` (novo), `src/config.py:146-163`
**Depende de:** T1
**Requisitos:** SQDB-04
**Pronto quando:** precedência
`init > AwsSecret > AI_SQUAD_TEST_DB > env > .env > file_secret` verificada por teste
**Testes:** unit — (a) com ARN, o secret vence `AI_SQUAD_TEST_DB`; (b) sem ARN,
`AI_SQUAD_TEST_DB` é usado; (c) `DATABASE_URL` cru perde nos dois casos
**Gate:** `pytest tests/unit -q`

## T4 — Reescrever os testes de unidade acoplados ao default

**O quê:** `test_defaults_match_the_services_own_convention` (asserta o default removido),
`test_database_url_is_not_prefixed_by_crew` (asserta que env alimenta o campo — agora o
contrário), `test_async_url_is_idempotent_when_already_asyncpg` (usa o default). Passam a
usar `init` ou `AI_SQUAD_TEST_DB`. Manter `tests/unit/conftest.py` limpando
`DATABASE_URL` **e** passando a limpar `AI_SQUAD_TEST_DB`.
**Onde:** `tests/unit/test_settings_database_url.py`, `tests/unit/conftest.py`
**Depende de:** T1, T2, T3
**Requisitos:** SQDB-01, SQDB-02, SQDB-04
**Pronto quando:** nenhum teste de unidade depende de um default de URL
**Gate:** `pytest tests/unit -q` — contagem igual ou maior que a de hoje

## T5 — Subprocessos dos testes de integração usam `AI_SQUAD_TEST_DB`

**O quê:** trocar a injeção de `DATABASE_URL` no env dos subprocessos por
`AI_SQUAD_TEST_DB`. Revisar os comentários dos dois arquivos e do
`tests/integration/conftest.py`, que descrevem a precedência antiga e o ritual de zerar o
ARN — parte dele deixa de ser necessária e o texto vira mentira se não for atualizado.
**Onde:** `tests/integration/test_pg_catalog_migration.py:50`,
`tests/integration/test_pg_checkpoint_cross_process.py:50`, `tests/integration/conftest.py`
**Depende de:** T3
**Requisitos:** SQDB-05
**Pronto quando:** `-m pg` verde sem `DATABASE_URL` no ambiente; `guard_not_rds` intacta e
ainda exercitada por `test_rds_guard.py`
**Gate:** `AI_SQUAD_TEST_DB="postgresql://aira:aira@localhost:5432/aira_ai_squad_test" pytest -m pg -q`
⚠ **Nunca rodar dois agentes com `-m pg` em paralelo** (o fixture dropa o schema).

## T6 — Docs: `.env.example` e `README.md`

**O quê:** remover a URL do RDS do `.env.example` (some a chave `DATABASE_URL`;
documentar que vem do secret e que o secret precisa ter essa chave). No `README.md`:
tabela de envs (linha 53), a nota das três conexões (71) e a seção de testes (196-208)
passam a refletir a fonte única + o `AI_SQUAD_TEST_DB`. Incluir o passo de rodar Alembic
localmente com o secret do LocalStack.
**Onde:** `.env.example`, `README.md`
**Depende de:** T1–T5
**Requisitos:** SQDB-06
**Pronto quando:** `grep -rE "rds\.amazonaws\.com" .env.example README.md` vazio
**Gate:** revisão manual

## T7 — Verificação de boot real + checagem do secret

**O quê:** antes de considerar pronto, confirmar que o secret `local/aira/app`
(LocalStack) e o `dev/aira/app` têm a chave `DATABASE_URL` — sem ela, o serviço deixa de
subir por design. Subir o serviço local e bater `/health/ready`.
**Onde:** ambiente, não código
**Depende de:** T1–T6
**Requisitos:** SQDB-03, risco "serviço em dev sem `DATABASE_URL` no secret"
**Pronto quando:** `/health/ready` OK local; presença da chave confirmada no secret de dev
**Gate:** manual — o resultado (incluindo falha) é reportado, não presumido

## T8 — Rotação da credencial exposta (usuário)

**O quê:** ver SQDB-07. Não é tarefa de código; fica registrada para a spec não fechar
com a credencial ainda válida no histórico do git.
**Depende de:** —
**Requisitos:** SQDB-07
**Pronto quando:** usuário confirma rotação + atualização dos secrets

---

## Ordem e paralelismo

```
T1 ─┬─ T2 ─┐
    └─ T3 ─┼─ T4 ─┐
           └─ T5 ─┴─ T6 ─ T7
T8 (independente, usuário)
```

T2 e T3 são paralelizáveis após T1, mas ambos editam `src/config.py` — rodar em
sequência evita o conflito de working dir já registrado como lição do projeto.
