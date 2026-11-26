# Design — Sessões do AI Squad em Postgres

**Spec:** `spec.md` (SQSP-01..14)
**Status:** Draft — aguardando aprovação para Tasks/Execute
**Data:** 2026-07-19
**Decisão do usuário (2026-07-19):** implementar `AsyncPostgresSaver` com **psycopg v3**. R1 resolvido:
o terceiro driver é aceito.

---

## 1. Decisão de arquitetura

Três preocupações distintas, hoje todas no disco local do container, passam para Postgres — mas por
**três caminhos diferentes**, e é isso que estrutura o trabalho:

| Preocupação | Hoje | Depois | Custo |
|---|---|---|---|
| Checkpoint do grafo | SQLite por sessão (`run_session.py:36-37`) | `AsyncPostgresSaver` (psycopg3, pool próprio) | adapter novo + ciclo de vida |
| Metadado da sessão | **não existe** | tabela `ai_squad.sessions` (SQLAlchemy async + asyncpg) | tabela + repo + escrita nas rotas |
| Artefato de fase | `.md` em disco (`filesystem_artifact_repository.py:25-30`) | tabela `ai_squad.session_artifacts` | **mudança de contrato do port** |

**Dois pools, de propósito.** O `AsyncPostgresSaver` exige psycopg3 com `autocommit=True`,
`row_factory=dict_row` e `prepare_threshold=0`; a aplicação usa SQLAlchemy async sobre asyncpg. Não dá
para compartilhar conexão entre os dois. Serão dois pools sobre o **mesmo** `DATABASE_URL`, com
schemes distintos:

- App: `postgresql+asyncpg://…` (via `async_database_url`, espelhando `personas-quali/config.py:234-236`)
- Checkpoint: `postgresql://…` (psycopg3 aceita a URL libpq crua)
- Alembic: `postgresql://…` com psycopg2 (`personas-quali/alembic/env.py:25`)

Isso é feio e vale dizer em voz alta: **três drivers no mesmo serviço**. É consequência direta do
acoplamento do LangGraph a psycopg3, não de preferência. A alternativa (checkpoint fora do Postgres)
foi descartada porque anula o critério de aceite 8.

## 2. Ciclo de vida do pool — o ponto mais delicado

O código atual chama `build_checkpoint_store(db_path)` **por request**, dentro de
`dependencies.start_team_session` / `start_resume_session` / `start_dispatch_session`
(`dependencies.py:197, 331, 345`). Com SQLite isso é um `sqlite3.connect` barato. Com Postgres, seria
**um pool por request** — vazamento de conexões e esgotamento do RDS.

Mudança: o pool e o saver nascem **uma vez** no `lifespan` e viram campo do `AppState`. O
`main.py:101-103` já reserva o lugar ("Nada de pool/conexão de longa duração para descartar… mantém o
hook explícito para quando houver") — o hook de shutdown passa a fechar o pool.

```
lifespan (main.py)
├── AsyncConnectionPool(conninfo, max_size=N,
│       kwargs={autocommit: True, row_factory: dict_row, prepare_threshold: 0})
├── saver = AsyncPostgresSaver(pool)
├── await saver.setup()            # cria/migra as tabelas de checkpoint — idempotente
├── AppState(..., checkpoints=PostgresCheckpointStore(saver), db=async_sessionmaker)
└── yield → shutdown: await pool.close()
```

`build_checkpoint_store()` deixa de construir e passa a **devolver o singleton** do `AppState`. As
assinaturas de `start_*_session` recebem o store pronto em vez de um `db_path`.

**`PostgresCheckpointStore` implementa o port existente sem mudá-lo:** `open(db_path)` ignora o
`db_path` e devolve o saver compartilhado — literalmente o que o docstring do port já previa
(`ports/checkpoint_store.py:22-27`). O `thread_id` (que já é o `session_name`,
`run_session.py:60`) passa a ser a única chave de escopo. Nenhuma mudança em `domain`/`application`
por causa do checkpoint.

**Atenção em `resume_session`:** o docstring de `dependencies.py:333` diz que o builder "reusa a MESMA
conexão sqlite do peek". Com um saver compartilhado essa reutilização deixa de ser sobre conexão e
passa a ser sobre `thread_id` — o comentário fica mentiroso e precisa ser reescrito junto.

**Não usar `pipe`/pipeline mode** com `AsyncConnectionPool`: há incompatibilidade conhecida
(langgraph#3193). Construir o saver só com o pool.

### Schema das tabelas de checkpoint (parcialmente resolvido, 2026-07-19)

**Confirmado:** o `langgraph-checkpoint-postgres` **Python não tem opção de schema**. A versão
JavaScript aceita `{ schema: "custom_schema" }` (default `"public"`), e existe um pedido de feature
aberto pedindo paridade para o Python — ou seja, a ausência é conhecida, não um detalhe que deixei de
achar. O `setup()` cria 4 tabelas com DDL **não-qualificado**, logo elas caem no `search_path` corrente.

**Consequência:** o único lever é `options=-csearch_path=ai_squad` nos `kwargs` do pool psycopg3
(mecanismo libpq padrão, repassado pelo psycopg).

**✅ VERIFICADO EMPIRICAMENTE (2026-07-19)** contra Postgres 16 real (database descartável no container
`aira-postgres`), com `langgraph-checkpoint-postgres 3.1.0` + `psycopg 3.3.4`. Roteiro: criar o schema,
abrir `AsyncConnectionPool` com `options=-csearch_path=ai_squad`, `AsyncPostgresSaver(pool)`,
`await saver.setup()`, inspecionar `pg_tables`. Resultado:

```
ai_squad.checkpoints          ai_squad.checkpoint_blobs
ai_squad.checkpoint_writes    ai_squad.checkpoint_migrations
```

**As 4 tabelas nascem em `ai_squad`; nenhuma em `public`.** O `search_path` funciona. O fallback de
aceitar tabelas em `public` fica descartado — não é mais necessário.

Dois detalhes operacionais apurados na mesma verificação, que a T3 deve respeitar:
1. **O `setup()` não cria o schema** — só as tabelas. O `CREATE SCHEMA` tem de vir antes (Alembic, T2).
2. **`AsyncConnectionPool` tem `min_size=4` por default**, e `max_size < min_size` levanta
   `ValueError: max_size must be greater or equal than min_size`. Definir os dois explicitamente.

## 3. Modelo de dados (schema `ai_squad`)

> **Revisão 2026-07-19, durante a execução da T1.** A versão anterior deste design dizia schema
> `squad` e mandava copiar a convenção do `personas-quali`. **Estava errado nos dois pontos.**
> Este serviço **já teve Postgres**: era um CRUD Squad/Agent com SQLAlchemy+Alembic, removido pelo
> commit `7f4d846e` ("migrar motor de orquestração LangGraph"). A convenção deste serviço, já
> provisionada e ainda viva na infra local, é:
>
> - schema **`ai_squad`** (não `squad`), com setting `db_schema`
> - databases `aira_ai_squad` e `aira_ai_squad_test`, criados por
>   `docker/postgres/init/01-create-databases.sh:11-12` e **existentes** no container `aira-postgres`
> - env de teste `AI_SQUAD_TEST_DB` — já era o nome usado
> - `Settings` com `DATABASE_URL` validado, `async_database_url`/`sync_database_url`
>
> **O scaffold Alembic está recuperável do histórico**, escrito para este serviço:
> `git show 7f4d846e^:apps/api-ai-squad/alembic/env.py` (+ `alembic.ini`, `script.py.mako`,
> `versions/0001_initial_schema.py`). Reusar em vez de reescrever a partir do quali.

Convenção: `__table_args__ = {"schema": "ai_squad"}`, `CREATE SCHEMA IF NOT EXISTS ai_squad` +
`version_table_schema="ai_squad"` no `env.py` — cada serviço com seu próprio `alembic_version`.

### ⚠ Resíduo do app morto (hazard de migration)

O database local `aira_ai_squad` **ainda tem** o schema `ai_squad` com as tabelas `squads`, `agents`
(ambas vazias, 0 linhas) e — o problema — `alembic_version` contendo **`0001_initial`**, revisão de
uma cadeia que **não existe mais no repo**.

Uma cadeia Alembic nova com `version_table_schema="ai_squad"` vai encontrar essa linha e falhar com
"Can't locate revision identified by '0001_initial'". É a mesma classe de bug já registrada no
`STATE.md` para o `api-personas` (revision duplicado → crash loop de deploy).

Tratamento (T2): limpar o resíduo explicitamente no setup local (`DROP SCHEMA ai_squad CASCADE` no
`aira_ai_squad` e no `aira_ai_squad_test`) e **documentar no README**, porque qualquer máquina que
tenha rodado o app antigo tem a mesma pedra. Não reaproveitar o id `0001_initial` na cadeia nova —
começar com id próprio e não-colidente.

```
ai_squad.sessions
  id           text PK           -- = thread_id = session_name (dispatch-{slug}-{ts})
  title        text NOT NULL     -- desafio truncado / nome de exibição
  challenge    text NOT NULL     -- o desafio íntegro
  team_slug    text NULL         -- nulo até a triagem escolher
  status       text NOT NULL     -- running | awaiting_input | done | error
  tenant_id    uuid NOT NULL
  user_sub     text NOT NULL
  created_at   timestamptz NOT NULL default now()
  updated_at   timestamptz NOT NULL
  INDEX (tenant_id, user_sub, created_at DESC)   -- serve exatamente o GET /squad/sessions

ai_squad.session_artifacts
  id            bigserial PK
  session_id    text NOT NULL REFERENCES ai_squad.sessions(id) ON DELETE CASCADE
  position      int NOT NULL      -- ordem de fase (do prefixo NN- do stem)
  filename_stem text NOT NULL     -- preserva o nome que o domínio decidiu
  title         text NOT NULL     -- legível, derivado do stem
  content       text NOT NULL     -- o markdown — o que falta hoje
  created_at    timestamptz NOT NULL default now()
  UNIQUE (session_id, filename_stem)
```

**`tenant_id` é `uuid`** porque o gateway manda o tenant de dev all-zeros quando o claim falta
(`auth.helpers.ts:146`, `DEFAULT_DEV_TENANT_ID`). **`user_sub` é `text`**, não FK: é o `sub` do
Keycloak, e resolver para `public.users.id` exigiria o `UserDirectory` do quali — trabalho que esta
spec não precisa (a listagem escopa por `sub`, não junta com `users`).

**Ganchos para o futuro, sem implementar:** a `UNIQUE (session_id, filename_stem)` é o que uma coluna
`version` futura teria de relaxar (DR-3). Deixar registrado para não surpreender depois.

## 4. Mudança de contrato do `ArtifactRepository`

Este é o único port que **muda**, porque a assinatura fala filesystem ("Só recebe/devolve `Path`",
`ports/artifact_repository.py:7`):

```python
# antes
async def create_session_dir(self, sessions_root: Path, name: str) -> Path
async def write_phase_artifact(self, session_dir: Path, filename_stem: str, text: str) -> Path

# depois — sem Path, sem diretório
async def open_session(self, session_id: str) -> None
async def write_phase_artifact(self, session_id: str, filename_stem: str, text: str) -> None
```

Chamadores a acompanhar: `application/consolidate.py:73-77` (escrita) e `run_session.py:53-56`
(`create_session_dir` + `session_dir`). O `SessionState.session_dir` (`domain/session/state.py`)
ainda é usado pelos **visuais** (`filesystem_visual_template_source.py:28-36`), que ficam em disco por
DR-7 — logo `session_dir` **permanece**, e o `FilesystemArtifactRepository` não é apagado: só deixa de
ser o dono dos `.md`. Cuidado para não remover o `create_session_dir` inteiro achando que ficou órfão.

## 5. Contrato HTTP

```
GET /squad/sessions                          → SQSP-07
  escopo: x-tenant-id + x-user-sub, ORDER BY created_at DESC
  200 {"sessions": [{id, title, team, status, createdAt}]}

GET /squad/sessions/{id}/deliverable         → SQSP-08 (rota existente, resposta ampliada)
  404 se inexistente OU de outro dono (SQSP-09 — 404, não 403: não vaza existência)
  200 Roteiro{session_id, steps:[Etapa{id, description, title, content}]}
```

`Etapa` (`adapters/http/schemas.py:21-29`) ganha `title` e `content`. Campos **aditivos** — o
`AiSquadRunCanvas` atual (`CanvasView.tsx:1298-1310`) continua funcionando enquanto o web não muda,
o que permite fatiar backend e front em tarefas separadas sem quebrar o meio do caminho.

## 6. Identidade

Novo `adapters/http/auth.py`, espelhando `personas-quali/adapters/http/auth.py`: dependência FastAPI
que lê `x-tenant-id` e `x-user-sub` dos headers e devolve um valor de contexto. **Sem** `UserDirectory`
e **sem** cache — não há junção com `public.users` nesta spec.

Aplicada em: `analyze` (cria a sessão com dono), `plan`/`resume` (verificam dono), `deliverable` e a
listagem nova. O gateway já garante que os headers não são forjáveis
(`plugins/tenant-context.ts:16-25` apaga os de entrada antes de derivar do JWT).

**Comportamento sem header** (chamada direta ao serviço, fora do gateway — o caso de dev local):
recusar com 401. Alternativa descartada: cair num usuário anônimo, que reabriria o vazamento entre
usuários que SQSP-09 fecha.

## 7. Web

| Onde | Mudança | Req |
|---|---|---|
| `lib/ai-squad-engine.ts` | `listSquadSessions()`; `SquadDeliverable.steps[]` ganha `title`/`content` | SQSP-11/12 |
| `library/LibrarySessions.tsx:62-69` | gate passa a considerar `AI_SQUAD_ENABLED` (hoje só `CREW_ENGINE_ENABLED` — bug); `MockDeliveriesGallery` deixa de ser o caminho do modo real | SQSP-11 |
| `CanvasView.tsx:1298-1310` | renderiza o markdown do artefato, não a lista de nomes | SQSP-12 |
| `components/CanvasHeader.tsx:43-47,190-222` | remove `MOCK_VERSIONS` + dropdown + `toast.info` | SQSP-13 |

**Renderizador de markdown:** verificar o que o `apps/web` já usa antes de adicionar dependência
(o `readout-markdown.ts` da própria feature sugere que já há tratamento de markdown). Não introduzir
biblioteca nova sem checar — passo 1 da cadeia de verificação.

**`strictNullChecks` não existe neste app** (DR-8): `content` opcional na resposta **não** será
apontado pelo `tsc`. Toda tarefa de web aqui precisa de teste de render real com `content` ausente.

## 8. Testes

Convenção do quali (`personas-quali/tests/integration/conftest.py:40-49`), com os nomes que **já eram
deste serviço**:

- Env `AI_SQUAD_TEST_DB` (nome pré-existente, não inventado), apontando para `aira_ai_squad_test` no
  container `aira-postgres` da raiz — **não** subir Postgres próprio na 55432 como eu havia proposto:
  o serviço não tem compose próprio, e isso foi decisão registrada na spec `api-ai-squad`.
- `pytest.skip` se ausente.
- **Guarda anti-RDS obrigatória:** falhar se a URL contiver `rds.amazonaws.com`. Sem isso, um teste
  destrutivo acha o RDS de dev pelo `.env` (`DROP SCHEMA` está no fixture).
- Fixture `prepared_db`: `DROP SCHEMA IF EXISTS ai_squad CASCADE` + `CREATE SCHEMA` + `create_all` —
  o que, de quebra, resolve o resíduo `alembic_version='0001_initial'` no banco de teste.
- Postgres de teste = container `aira-postgres` da raiz na **5432**, database `aira_ai_squad_test`.
- `scripts/test.mjs:5` hoje roda **só `tests/unit`** — as integrações novas não entram no gate default.
  Decidir em Tasks se o script passa a rodá-las ou se ficam num alvo separado.

Unit (sem banco): projeção de `Etapa`, derivação de `title` a partir do stem, guarda de propriedade.

## 9. Riscos herdados que o design não resolve

- **Provisionamento (R2):** `DATABASE_URL` não existe em secret nenhum do `api-ai-squad`. Precisa da
  chave em `dev/aira/app` + schema `ai_squad` no RDS. E **dev roda a imagem antiga do `api-squad`** —
  nada disso existe lá até rebuild da branch.
- **UAT (R5):** listagem e entregável são testáveis com sessão semeada no banco, sem LLM. A **execução
  ponta-a-ponta** continua exigindo Azure via VPN.
- **Corte seco (R3):** a sessão em disco existente não é migrada.
