# Tasks — Sessões do AI Squad em Postgres

**Spec:** `spec.md` · **Design:** `design.md`
**Status:** ✅ **EXECUTADA** — T1–T14 completas (2026-07-19) **+ T15 corretiva (2026-07-20)**
**Branch:** `feat/api-ai-squad`

### T15 — SQSP-09 nas rotas de execução (correção pós-execução)

Verificação em duas passadas achou o furo que o gate verde escondia: `require_owner` só
**autentica**, e apenas `deliverable.py` comparava o dono. `plan`, `resume` e
`select-squad` seguiam sobre sessão alheia — o `resume` chegava a **streamar o grafo de
outro tenant**, porque o checkpoint é escopado só pelo `thread_id` e o `id` é adivinhável.
Nenhuma das três tinha teste HTTP; o único teste de propriedade cobria a rota correta.

Fix: `adapters/http/session_access.py` (`ensure_session_owner`) chamado **antes do primeiro
`yield`** nas três rotas, com `must_exist=True` só no `resume`.
`tests/unit/test_session_ownership_routes.py` (8 casos, verificados por mutação: 4 ficam
vermelhos com a guarda desligada). Gate **267 passed / 93 deselected**.
**Em aberto:** escopo de dono no `WHERE` do `_update` (defesa em profundidade) — exigiria
mudar o port `SessionRepository`; ver spec.md.

## Progresso

| Tarefa | Status | Nota |
|---|---|---|
| T1 — deps + `DATABASE_URL` | ✅ Complete (+ correção) | 82 passed (baseline real era 68, não 59). Schema `ai_squad` restaurado do histórico. Não restaurou `pool_size`/`max_overflow`/`pool_recycle`/`echo_sql` — **T5 deve recuperá-los de `7f4d846e^`**. |
| T2 — Alembic + migration | ✅ Complete | Scaffold recuperado de `7f4d846e^`; `env.py` adaptado p/ `settings.db_schema`. Rev `b7e2c41f8a30` (id próprio, não o colidente). **Hazard reproduzido antes de limpar** — o `Can't locate revision identified by '0001_initial'` foi confirmado na prática, não aceito de fé; limpeza documentada no README. `upgrade head` 2× idempotente, validado nos dois databases. **`alembic check` pegou 2 bugs nos models**: (a) `postgresql_ops={"created_at":"DESC"}` é *operator class*, não direção — o índice saía sem `DESC`, corrigido p/ `sa.text("created_at DESC")`; (b) `index=True` gera nome com prefixo de schema, divergindo da migration — trocado por `Index(...)` explícito. Importa além da T2: T4/T5 vão autogerar em cima desta metadata e o drift contaminaria. |
| T3 — checkpoint Postgres | ✅ Complete | Schema resolvido empiricamente antes de começar (ver §2 do design). Pool psycopg3 nasce em `PostgresCheckpointStore.create()`, fechado no `try/finally` do lifespan; se o `setup()` falhar o pool é fechado antes de propagar. Fim do pool-por-request: os três `start_*_session` recebem o store pronto; `work.py` pega do `AppState` e dá **503 se ausente** em vez de criar em silêncio. `SqliteCheckpointStore` preservado p/ CLI. **Achado crítico:** o serde msgpack com a allowlist de tipos de domínio estava embutido no adapter SQLite — extraído p/ `checkpoint_serde.py` e compartilhado, senão um checkpoint escrito por um checkpointer não seria legível pelo outro, que é **exatamente o cenário do critério de aceite 8**. |
| T12 — remover seletor de versões | ✅ Complete | Só `CanvasHeader.tsx`. Imports `History`/`toast` removidos; `DropdownMenu*` mantidos (Baixar/Compartilhar). Nenhum teste cobria o seletor. Gate web: 607 passed / **8 failed pré-existentes** (quali-research, synthetic-users, QualiCard, use-iniciar-pesquisa, use-internal-members, useCanUseFeature) — nenhuma em aira-squad. |
| T5 — repo de sessões | ✅ Complete | 103 passed. **Correção de ordem aplicada:** o plano dizia que T4 e T5 eram irmãs sob T2, mas o `PostgresArtifactRepository` da T4 precisa do `database.py` da T5 — serializado. **Achado no SSE:** `sse_drive`/`sse_resume` **engolem** a exceção do motor e a devolvem como `event: error` no fio, então o `except` da rota nunca a vê; o status é derivado lendo o nome de cada frame. O status **parte de `error`**, de modo que um fio que termine sem evento terminal também vira `error` — a sessão nunca fica presa em `running` (é o bug "fim de stream ≠ sucesso" já registrado nesta plataforma). Sem `finally` de propósito: durante `aclose` o `await` viraria `RuntimeError`. Falha de escrita no banco é logada e nunca derruba o stream. Ponte p/ T6: `optional_owner` devolve `None` e a sessão **não é persistida** sem dono — nada de usuário anônimo. |
| T4 — contrato `ArtifactRepository` | ✅ Complete | 120 passed, `alembic check` limpo. Port sem `Path`; chave passa a ser `session_id`, que já é a MESMA em todo o serviço (`thread_id` do checkpoint, `id` de `sessions`, nome da pasta). **A armadilha do `session_dir` foi resolvida por separação, não por remoção:** port novo `SessionWorkspace` só com `create_session_dir`, e o `FilesystemArtifactRepository` implementa **os dois** contratos — "mudou de port, não de existência". Não bastava confiar no `mkdir` do `write_visual`: a pasta também hospeda o `checkpoint.db` do caminho sqlite, que exige o diretório pronto. Decisões que valem revisão: `session_id` no `consolidate` vem de `state.session_dir.name` e **não** de campo novo no `SessionState` (que é estado *checkpointado* — campo novo mudaria formato já persistido); `ConsolidationResult.path` → `filename_stem` (não há caminho quando o artefato vira linha); `open_session` é no-op no Postgres de propósito (criar a linha ali geraria sessão órfã sem dono, o que SQSP-09 proíbe — a FK garante a ordem); stem `readout` (único sem prefixo `NN-`) recebe `position=999` p/ não empatar com `00-briefing` em 0. Upsert verificado contra Postgres real com markdown íntegro. |
| T6 — identidade por header | ✅ Complete | 113 passed. `optional_owner` → `require_owner` (nunca `None`, 401). Ramo "sem dono" removido do tracker junto com 3 `assert ... is not None` que eram muleta do tipo opcional. **`x-tenant-id` inválido → 401, não 422**, com raciocínio correto: o header não é entrada do cliente (o gateway apaga o forjado e injeta o do JWT), então tenant ilegível = request não veio de gateway confiável = falha de *identidade*; 422 sinalizaria ao cliente que ele deve corrigir um header que não controla. **Canonizou o UUID** (`str(UUID(raw))`) — duas grafias do mesmo tenant escopariam listagens diferentes no `GET /squad/sessions` da T7. Dos 15 testes da T5, 13 intactos; os 2 removidos cobriam só o ramo morto e o que provavam migrou para a bateria de 401 (a garantia "nunca um dono anônimo" saiu do tracker e foi para a borda, onde vale). |
| T7 — `GET /squad/sessions` | ✅ Complete | `SessionSummary` é tipo à parte do `SessionRecord` — a listagem ordena/exibe por `created_at` e **não** arrasta o `challenge` íntegro de N sessões. **Sem repositório → 503, não `{"sessions": []}`**: lista vazia diria "você não tem sessões" quando a verdade é "não dá para saber", e o usuário concluiria que perdeu o trabalho. O fake dos testes **aplica escopo e ordenação de verdade** — um fake que ignorasse o `WHERE` faria o teste de SQSP-09 passar por acidente. `EXPLAIN` com 20k linhas: o índice serve o filtro, mas o planner escolhe bitmap+quicksort (que descarta a ordem); com `enable_bitmapscan=off` o `Sort` **desaparece**, provando que o índice entrega `created_at DESC` — ou seja, o `DESC` que a T2 corrigiu faz trabalho real. **Ressalva registrada pelo próprio agente:** o ponto de virada não foi verificado e 200 linhas/usuário é volume de brinquedo. |
| T8 — `deliverable` com conteúdo | ✅ Complete | 149 passed (Fase 3 fechada). **Fallback de disco REMOVIDO, sem banco → 503.** Raciocínio: o disco não guarda dono nenhum, então servir por ele devolveria o entregável de qualquer sessão a qualquer usuário autenticado — o vazamento que SQSP-09 fecha, reaberto justo no cenário que passa despercebido, já que **`DATABASE_URL` não existe em secret nenhum hoje (R2)** e um deploy sem a chave cairia calado no caminho inseguro. Sessões só em disco → 404, coerente com o corte seco de R3. **Achado — ordem, não só conteúdo:** o `sorted(glob)` antigo ordenava por nome e punha `readout` (o fecho da sessão) **antes** de `03-convergence-map`; regra extraída p/ `artifact_naming.py` porque os dois adapters precisam da mesma, senão a mesma sessão apareceria em ordem diferente conforme o destino. `position` não é única (todo stem sem `NN-` cai em 999) ⇒ desempate por `filename_stem` no `ORDER BY`. **Detalhe de segurança:** o 404 de "não existe" e o de "não é seu" têm **corpo idêntico** (teste dedicado) — `detail` diferente devolveria pelo corpo a existência que o status escondeu; e a recusa acontece antes de tocar o repositório de artefatos. `description` segue sendo o stem p/ o `CanvasView` não quebrar antes da T11. |
| T9 — cliente do engine | ✅ Complete | 614 passed + as 8 pré-existentes. `listSquadSessions` reusa o helper `getJson<T>` (Bearer, retry único em 401 com refresh single-flight, `SquadHttpError` com status real e `status: 0` p/ rede). Campo é **`team`, não `teamSlug`**. **Achado que vale para T10/T11:** o backend produz **dois** modos de ausência — campo omitido (`undefined`) **e** `null` explícito do Pydantic — e há teste asserindo que nenhum vira `""`. Sem `strictNullChecks`, o compilador não avisa de nenhum dos dois; documentado em comentário no tipo. |
| T10 — biblioteca lista sessões | ✅ Complete | 631 passed + as 8 pré-existentes. Gate corrigido: `AI_SQUAD_ENABLED` → sessões reais; senão `CREW_ENGINE_ENABLED`; senão mock. **`MOCK_DELIVERIES`/`MockDeliveriesGallery` MANTIDOS** — verificado antes de decidir: seguem sendo o caminho default com as flags desligadas, e `DeliverableCard` tem teste dedicado; remover quebraria o modo mock. Só deixaram de ser alcançáveis no modo real. **503 nunca vira lista vazia**: `sessions = null` + card de erro com "Tentar novamente", e há teste afirmando que o empty state **não** aparece no 503. Nulos tratados em runtime nos **dois** modos de ausência (`null` explícito e campo omitido). **Edição adjacente sinalizada:** o `MockDataNotice` da aba Atividades é suprimido sob `AI_SQUAD_ENABLED` — o aviso "as atividades ainda não vêm do serviço de squads" viraria mentira justo no modo em que elas vêm. **Escopo declarado:** os cards **não navegam** — reabrir sessão no canvas só existe hoje no caminho CREW e não há equivalente AI_SQUAD; card marcado `cursor-default` para não prometer clique. |
| T11 — canvas renderiza o entregável | ✅ Complete | Gate web: **631 passed / 8 failed pré-existentes** (as 6 de sempre; nenhuma em aira-squad). **Renderizador: nenhuma dependência nova.** O `readout-markdown.ts` da feature é *gerador* de markdown, não renderizador — a pista do design levava ao arquivo errado. O renderizador real do app é `ChatMarkdown` (`features/workspaces/components/ChatMarkdown.tsx`, `react-markdown` + `remark-gfm` já no `package.json`), e a própria `aira-squad` já o importa em **5** lugares (`ReasoningFeed`, `SquadSessionCanvas`, `SkillView`, `readout-blocks`, `SquadFilesView`) — reusar era o caminho já batido, não uma escolha nova. **Dois modos de ausência tratados com `typeof x === "string"`** (não `??`, que deixa passar `""` e não cobre não-string vindo de JSON): `stageContent` e `stageLabel`, mais `Array.isArray(deliverable?.steps)` porque `steps` também vem de JSON e o `.length` antigo estourava com `null`. Etapa sem markdown mostra "Esta etapa não gerou texto." em vez de bloco vazio. `AiSquadRunCanvas` exportado para o teste de render. 9 testes novos em `AiSquadRunCanvas.test.tsx` cobrindo: markdown virando markup de verdade (`h2` via `getByRole`, não texto cru), `content` `undefined`, `content` `null`, `content` só com espaços, sem `title` (cai no stem), sem `title`/`description`/`id`, lista vazia, `deliverable` `null` e `steps` não-array. |
| T13 — testes de integração com Postgres | ✅ Complete | Gate default intacto: **149 passed**; bateria nova `pnpm test:pg` **13 passed**; `alembic check` "No new upgrade operations detected". **Decisão: alvo SEPARADO** (`scripts/test-pg.mjs` + marcador `pg` no `pyproject`) — `pnpm test` é o gate do monorepo e roda em toda máquina/CI; exigir Docker dele por uma bateria que só quem mexe em persistência roda é caro demais. O script zera `AWS_SECRET_ARN`/`AWS_SECRET_NAME` (o secret VENCE o env) e a guarda anti-RDS é a segunda linha, não a primeira. **Guarda EXERCITADA de verdade:** com `AI_SQUAD_TEST_DB` apontando para um host `*.rds.amazonaws.com`, os 13 testes dão **13 errors** no setup do fixture, antes de qualquer conexão; sem a env, **13 skipped**. **Achado do critério 8 (o teste de dois processos):** o `_drive_loop` de produção faz `aclose()` no gerador ao ver o interrupt, e o `aclose` cancela as tasks de background em que o LangGraph roda o `aput` do checkpoint (`AsyncPregelLoop._checkpointer_put_after_previous`). Duas consequências medidas: (a) se o gate for o nó de ENTRADA, nenhum superstep é commitado e o checkpoint fica só com os canais default (sem `manifest`) — por isso o `GraphSpec` do worker é `budget_gate → hitl_gate`, o MESMO par que `build_session_spec` emite e que garante superstep concluído antes de todo gate em produção; (b) fechar o pool logo depois mata o `aput` com `PoolClosed` — em produção o pool vive no `AppState` e não fecha ao fim de um `plan`, mas o `close()` do shutdown tem a mesma janela (observação, não bug desta spec). Os dois lados rodam como `subprocess` de `checkpoint_worker.py` — nenhum objeto Python em comum, só a tabela `ai_squad.checkpoints`. **Limite declarado (R5):** a topologia é reduzida ao par de gates porque os nós de fase invocam o LLM Azure (VPN); a propriedade sob teste (checkpoint escrito num processo, retomado em outro, com `TeamManifest` voltando como CLASSE e não dict) está integralmente exercitada, incluindo `PostgresCheckpointStore`, `build_serde()`, `drive()` e `load_state` reais. **Rotas com `AsyncClient`+`ASGITransport`, não `TestClient`:** o `TestClient` roda a app num event loop próprio e a engine asyncpg dos fixtures nasce no do pytest-asyncio (`got Future attached to a different loop`). Nenhum código de produção alterado. |
| T14 — documentação e estado | ✅ Complete | Só docs/specs, nenhum código tocado. **README:** o gate default deixou de ser "só `tests/unit`" (o `scripts/test.mjs` da T13 passou a rodar `pytest tests -m "not pg"`, 161 passed) e o texto ainda afirmava o contrário; add seção "Três drivers, dois pools" (quem cria as tabelas de checkpoint e por que não é o Alembic) e o aviso do secret-vence-env fora da seção de teste, que é onde ele mordia. **`.specs/codebase/`:** STACK.md e INTEGRATIONS.md estavam datados de 2026-06-05 e **não citavam o `api-ai-squad` em linha nenhuma** — não havia afirmação "filesystem + SQLite" a corrigir, havia ausência; o serviço foi adicionado às duas (apps, persistência por serviço, provider Azure, mapa de integração). **spec.md:** critério 8 marcado como PROVADO com o limite de topologia declarado; 1 e 7 marcados como parciais (o boot completo exige corpus+VPN) e a UAT registrada como **não executada**. Dois pontos em aberto registrados no `STATE.md` como TODO próprios: a janela de perda de checkpoint no shutdown (achado da T13) e os bloqueios operacionais (secret, imagem antiga em dev, VPN). |

### ⚠ Armadilha de ambiente (descoberta na T2) — vale para T5, T13 e qualquer run local

A precedência é `init > AWS Secret > env > .env`, ou seja **o AWS Secret vence o env**. Exportar
`DATABASE_URL` sem zerar o ponteiro do secret não garante nada: o valor pode ser silenciosamente
sobrescrito pelo que estiver no secret, que em dev resolve para o **RDS**. Sempre rodar com
`AWS_SECRET_ARN= AWS_SECRET_NAME= DATABASE_URL=…`. É a mesma classe do hazard já registrado no
`STATE.md` para a reescrita da `personas-quali` (".env resolve DATABASE_URL p/ RDS dev via secret").
Na T13 a guarda anti-`rds.amazonaws.com` do conftest é a rede de proteção — e sem zerar o ARN ela
pode ser exercitada de verdade, o que é bom sinal de que ela precisa existir.

**Baseline de gate a usar daqui em diante:** `api-ai-squad` **82 passed**; `apps/web` 607 passed + 8 falhas
pré-existentes (não são regressão — não tentar consertá-las nesta feature).

### ⚠ Lição da T1 — `env_prefix` vs. `AwsSecretSource` (não desfazer sem ler)

A T1 precisou remover o `env_prefix="CREW_"` global do `Settings`, e o motivo é sutil o bastante para
alguém "consertar" de volta e reintroduzir o bug. O encadeamento:

1. Com `env_prefix`, `DATABASE_URL` viraria `CREW_DATABASE_URL` — errado, o secret usa o nome cru.
2. Escapar disso com `validation_alias` **quebra a precedência**: a fonte de env passa a emitir a
   chave `DATABASE_URL` e o `AwsSecretSource` emite `database_url` (ele lowercased as chaves do JSON).
   Chaves distintas **coexistem** no merge das fontes, e aí quem decide é a ordem do `AliasChoices`,
   não a ordem das fontes — **o env vence e o secret é silenciosamente ignorado**.
3. A saída correta: `database_url`/`db_schema` **sem `validation_alias` nenhum**. O nome do campo já é
   o nome da env (casado case-insensitive) e é a mesma chave que o secret entrega ⇒ chave única ⇒
   a ordem das fontes manda ⇒ secret > env, como a precedência exige.

**Correção aplicada por cima da T1 (2026-07-19):** a T1 tinha resolvido (1) e (2) ligando
`populate_by_name=True`, o que funcionava mas **alargava demais** — os campos de infra passavam a
aceitar também o nome nu (`CONTENT`, `SESSIONS`, `CONFIG`), genéricos demais para ficarem expostos ao
ambiente de um container, e uma perda de rigor em relação ao `env_prefix` anterior. Agora:
`populate_by_name=False` + campos de banco sem alias. Ambas as propriedades ficam válidas
(nome nu recusado **e** secret > env) e há teste para cada uma
(`test_infra_fields_reject_bare_env_names`, `test_database_url_comes_from_aws_secret`).
**Gate default:** `pnpm test` em `apps/api-ai-squad` (hoje só `tests/unit`, `scripts/test.mjs:5`) e
`pnpm test` em `apps/web`. Testes com banco rodam à parte (ver T13).

**Regra de verificação desta feature:** `apps/web` **não tem `strictNullChecks`** — `tsc --noEmit`
não aponta nulo. Nenhuma tarefa de web pode usar "o tsc verifica" como critério de pronto.

---

## Fase 1 — Fundação de banco (sequencial, nada roda sem ela)

### T1 — Dependências e `DATABASE_URL` na config
**O quê:** adicionar `sqlalchemy[asyncio]>=2.0`, `asyncpg>=0.29`, `psycopg2-binary>=2.9`,
`alembic>=1.13`, `langgraph-checkpoint-postgres`, `psycopg[binary]` (v3) ao `pyproject.toml`. Campo
`database_url` na config do serviço, alimentado pela máquina de secret **que já existe**
(`adapters/config/aws_secret_source.py:36-90`, precedência `init > secret > env > .env`), com
propriedades `async_database_url` (`postgresql+asyncpg://`) e `sync_database_url` (`postgresql://`).
**Onde:** `apps/api-ai-squad/pyproject.toml`, `src/config.py`, `.env.example`.
**Reusa:** padrão de `personas-quali/config.py:142, 186-199, 233-241, 264-269`.
**Pronto quando:** `.env.example` deixa de afirmar "Sem envs de Postgres" (`:2-3`); URL não-postgres é
rejeitada com erro claro; log de boot não imprime senha (`personas-quali/config.py:222-225`).
**Testes:** unit das propriedades de URL e da validação.

### T2 — Alembic + migration inicial
**O quê:** **recuperar** o scaffold `alembic/` do histórico (ele foi escrito para ESTE serviço e
removido pelo commit `7f4d846e`) e a migration inicial criando `CREATE SCHEMA IF NOT EXISTS ai_squad`
+ `ai_squad.sessions` + `ai_squad.session_artifacts` conforme design §3, com
`version_table_schema="ai_squad"` e `include_schemas=True`. Modelos SQLAlchemy com
`__table_args__ = {"schema": "ai_squad"}`.
**Onde:** `apps/api-ai-squad/alembic/`, `alembic.ini`, `src/adapters/persistence/models.py`,
`entrypoint.sh`, `Dockerfile`.
**Depende de:** T1.
**Reusa (nesta ordem de preferência):**
1. `git show 7f4d846e^:apps/api-ai-squad/alembic/env.py`, `…/alembic.ini`,
   `…/alembic/script.py.mako` — **já eram deste serviço, com schema `ai_squad`**. Recuperar, não
   reescrever.
2. Só o que faltar: `personas-quali/entrypoint.sh:3`, `Dockerfile:11-20`.
**⚠ Hazard obrigatório (design §3):** o database local `aira_ai_squad` ainda tem
`ai_squad.alembic_version = '0001_initial'`, revisão de uma cadeia que **não existe mais**. Uma cadeia
nova falha com "Can't locate revision identified by '0001_initial'" — mesma classe do bug de crash
loop já registrado no `STATE.md` para o `api-personas`. Tratamento: **não** reusar o id
`0001_initial`; limpar o resíduo no setup local (`DROP SCHEMA ai_squad CASCADE` nos dois databases) e
**documentar no README** — qualquer máquina que rodou o app antigo tem a mesma pedra.
**Pronto quando:** `alembic upgrade head` sobe do zero num Postgres limpo e é idempotente; roda
**também** num banco que tinha o resíduo (depois da limpeza documentada); o `entrypoint.sh` roda a
migração antes do uvicorn e o comentário `:2-3` deixa de negar banco; o `Dockerfile` copia `alembic/`.

### T3 — `PostgresCheckpointStore` + pool no lifespan
**O quê:** adapter implementando o port **sem alterá-lo** (`open(db_path)` ignora `db_path` e devolve
o saver compartilhado). `AsyncConnectionPool` psycopg3 (`autocommit=True`, `row_factory=dict_row`,
`prepare_threshold=0`, **sem** `pipe` — langgraph#3193) criado no `lifespan`, `await saver.setup()`
uma vez, guardado no `AppState`, fechado no shutdown. `build_checkpoint_store` deixa de construir e
passa a devolver o singleton; `start_team_session`/`start_resume_session`/`start_dispatch_session`
recebem o store em vez de `db_path`.
**Onde:** `src/adapters/persistence/postgres_checkpoint_store.py` (novo), `src/main.py:86-103`,
`src/adapters/http/deps.py:28`, `src/dependencies.py:197, 331, 345`.
**Depende de:** T1.
**✅ Schema resolvido (design §2) — não precisa mais investigar.** Verificado empiricamente contra
Postgres real: `options=-csearch_path=ai_squad` nos kwargs do pool faz as 4 tabelas
(`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations`) nascerem em
`ai_squad`, nenhuma em `public`. Dois detalhes apurados que o código deve respeitar:
- o `setup()` **não cria o schema**, só as tabelas — o `CREATE SCHEMA` vem do Alembic (T2), logo
  **T3 passa a depender de T2** na prática para rodar de ponta a ponta;
- `AsyncConnectionPool` tem `min_size=4` por default e `max_size < min_size` levanta `ValueError` —
  definir os dois explicitamente.
**Pronto quando:** nenhum pool é criado por request (era o risco de `dependencies.py:197`); o
`SqliteCheckpointStore` continua existindo para o caminho CLI/dev, mas o HTTP usa o de Postgres; o
comentário mentiroso de `dependencies.py:333` ("reusa a MESMA conexão sqlite do peek") é reescrito.
**Testes:** unit com fake de pool — `open()` devolve sempre a mesma instância e ignora o `db_path`.

---

## Fase 2 — Persistência de domínio (depende da Fase 1)

### T4 — Contrato do `ArtifactRepository` + adapter Postgres
**O quê:** trocar a assinatura do port (design §4): `open_session(session_id)` e
`write_phase_artifact(session_id, filename_stem, text)` — sem `Path`. Novo
`PostgresArtifactRepository` gravando em `ai_squad.session_artifacts` com `position` derivada do prefixo
`NN-` do stem.
**Onde:** `src/ports/artifact_repository.py`, `src/adapters/persistence/postgres_artifact_repository.py`
(novo), `src/application/consolidate.py:73-77`, `src/application/run_session.py:53-56`.
**Depende de:** T2.
**⚠ Armadilha:** `SessionState.session_dir` **continua necessário** — os visuais seguem em disco
(DR-7, `filesystem_visual_template_source.py:28-36`). Não apagar `create_session_dir` nem o
`FilesystemArtifactRepository` achando que ficaram órfãos; eles só deixam de ser donos dos `.md`.
**Pronto quando:** rodar uma fase grava linha em `session_artifacts` com o markdown íntegro; os
visuais continuam sendo escritos em disco.
**Testes:** unit do parse de `position` a partir do stem; integração da escrita (T13).

### T5 — Repositório de sessões + escrita nas rotas
**O quê:** `async_sessionmaker` global (`pool_pre_ping`, `pool_recycle`, `statement_timeout` via
`connect_args` do asyncpg) + repositório de `ai_squad.sessions`. `analyze` cria a sessão; `plan`/`resume`
atualizam `team_slug` e `status` (`running` / `awaiting_input` / `done` / `error`).
**Onde:** `src/adapters/persistence/database.py` (novo), `.../session_repository.py` (novo),
`src/adapters/http/routes/analyze.py:23`, `squad.py:23`, `work.py:24,65`.
**Depende de:** T2.
**Reusa:** `personas-quali/adapters/persistence/database.py:39-78` (constantes de pool e
`connect_args` traduzidos para asyncpg — libpq kwargs não funcionam ali).
**Pronto quando:** uma sessão executada aparece em `ai_squad.sessions` com status coerente ao fim do
stream, inclusive no caminho de erro.

### T6 — Identidade por header
**O quê:** dependência FastAPI que lê `x-tenant-id` + `x-user-sub` (design §6). **401 quando ausentes**
— não cair em usuário anônimo (reabriria o vazamento que SQSP-09 fecha). Sem `UserDirectory`, sem
cache: não há junção com `public.users` nesta spec.
**Onde:** `src/adapters/http/auth.py` (novo), aplicada nas rotas de sessão.
**Depende de:** T5.
**Reusa:** `personas-quali/adapters/http/auth.py:65,70,112`. Nota: **não existe `x-user-id`** — é
`x-user-sub` (sub do Keycloak).
**Pronto quando:** request sem headers → 401; com headers → sessão nasce com dono.
**Testes:** unit das três formas (ausente, presente, tenant dev all-zeros de `auth.helpers.ts:146`).

---

## Fase 3 — Contrato HTTP (depende da Fase 2)

### T7 — `GET /squad/sessions`
**O quê:** listagem escopada por `tenant_id` + `user_sub`, `ORDER BY created_at DESC`, servida pelo
índice de design §3.
**Onde:** `src/adapters/http/routes/sessions.py` (novo), registrado em `main.py:119-120`.
**Depende de:** T5, T6.
**Pronto quando:** sessão de outro `user_sub` não aparece na lista.

### T8 — `deliverable` com conteúdo
**O quê:** `Etapa` ganha `title` e `content` (**aditivos** — o web atual não quebra). A rota lê de
`ai_squad.session_artifacts` em vez do `glob("*.md")`, e passa a 404 também quando a sessão é de outro
dono (SQSP-09: 404, não 403 — não vaza existência).
**Onde:** `src/adapters/http/schemas.py:21-29`, `src/adapters/http/routes/deliverable.py:19-28`.
**Depende de:** T4, T6.
**Pronto quando:** a resposta traz o markdown; o docstring `:5-7` ("o corpo FINO … fica para depois")
deixa de valer e é reescrito.
**Testes:** hoje **não existe teste algum** cobrindo `deliverable.py` — criar.

---

## Fase 4 — Web (depende da Fase 3; T9–T12 em paralelo entre si)

### T9 [P] — Cliente do engine
**O quê:** `listSquadSessions()` para `GET /squad/sessions`; `SquadDeliverable.steps[]` ganha
`title`/`content` opcionais.
**Onde:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts` (`:112`, `:431`, `:479`).
**Depende de:** T7, T8.

### T10 [P] — Biblioteca lista sessões reais
**O quê:** o gate de `LibrarySessions.tsx:62-69` passa a considerar `AI_SQUAD_ENABLED` — **hoje olha
só `CREW_ENGINE_ENABLED`, que é o bug** que faz a aba mostrar entregas mock mesmo com o motor real
ligado. `MockDeliveriesGallery` deixa de ser o caminho do modo real; `MOCK_DELIVERIES` e seu import
(`:31,74`) saem desse caminho.
**Onde:** `apps/web/src/features/aira-squad/library/LibrarySessions.tsx`.
**Depende de:** T9.
**Pronto quando:** com `VITE_AI_SQUAD=1` a aba lista sessões do backend; estados de vazio e de erro
cobertos.

### T11 — Canvas renderiza o entregável
**O quê:** trocar a lista de nomes de arquivo (`CanvasView.tsx:1298-1310`) pelo markdown de `content`.
**Onde:** `apps/web/src/features/aira-squad/CanvasView.tsx:1254-1316`.
**Depende de:** T9.
**⚠ Antes de codar:** verificar qual renderizador de markdown o `apps/web` **já usa** (há
`lib/readout-markdown.ts` na própria feature). Não adicionar dependência sem checar — passo 1 da
cadeia de verificação.
**Pronto quando:** o texto aparece na tela. **Teste de render obrigatório com `content` ausente** — o
`tsc` não protege disso neste app.

### T12 [P] — Remover o seletor de versões
**O quê:** apagar `MOCK_VERSIONS` (`CanvasHeader.tsx:43-47`), o `DropdownMenu` de histórico
(`:190-222`) e o `toast.info("Carregar versões anteriores em breve.")` (`:209`).
**Onde:** `apps/web/src/features/aira-squad/components/CanvasHeader.tsx`.
**Depende de:** nada (independente do backend).
**Pronto quando:** o ícone `History` some dos três modos; testes do header seguem verdes.

---

## Fase 5 — Fechamento

### T13 — Testes de integração com Postgres
**O quê:** `tests/integration/conftest.py` com env `AI_SQUAD_TEST_DB` (**nome pré-existente deste
serviço**, ver `.specs/features/api-ai-squad/tasks.md:24`), `pytest.skip` se ausente e
**guarda que FALHA se a URL contiver `rds.amazonaws.com`** — o fixture faz `DROP SCHEMA`, e o `.env`
do serviço resolve para o RDS de dev. Fixture `prepared_db` (drop+create+`create_all`), que de quebra
limpa o resíduo `alembic_version='0001_initial'`. Banco de teste = `aira_ai_squad_test` no container
`aira-postgres` da raiz, porta **5432** — o serviço **não tem compose próprio** (decisão registrada).
**Onde:** `apps/api-ai-squad/tests/integration/`, `README.md`, `scripts/test.mjs`.
**Depende de:** T4, T5, T7, T8.
**Decisão a tomar aqui:** `scripts/test.mjs:5` roda **só `tests/unit`**. Ou o gate passa a rodar as
integrações (exigindo Docker de quem roda `pnpm test`), ou elas ficam num alvo separado. Recomendo
alvo separado, espelhando o marcador `pg` do quali (`personas-quali/pyproject.toml:48-51`).
**Cobre o critério 8:** teste que roda `plan` num processo e `resume` em **outro** contra o mesmo
banco. Sem isso, a troca de store não provou o que a motivou.

### T14 — Documentação e estado
**O quê:** atualizar `README.md` do serviço (agora tem banco), `.specs/codebase/STACK.md` e
`INTEGRATIONS.md`; registrar no `STATE.md` a decisão do psycopg3 (3 drivers no serviço, licença LGPL
aceita) e o resultado da verificação de schema da T3.
**Depende de:** todas.

---

## Fora destas tarefas (já declarado na spec)

`streamMockText`/`EXPERT_WORK_MS` (DR-4 — ainda servem o modo default), `MOCK_SQUADS` (SQSP-14,
opcional), CRUD de catálogo e chat de follow-up (specs irmãs), versionamento real (DR-3), visuais
(DR-7), `api-gateway` (DR-6).

## Bloqueios operacionais conhecidos (não são tarefas de código)

1. **`DATABASE_URL` não existe em secret nenhum** do `api-ai-squad` — precisa da chave em
   `dev/aira/app` e do schema `ai_squad` no RDS (R2).
2. **Dev roda a imagem antiga do `api-squad`** — nada disto existe em dev até rebuild da branch
   (`project_api_ai_squad_dev_deploy_gap`).
3. **UAT de execução exige Azure via VPN** (R5). Listagem e entregável são testáveis com sessão
   semeada no banco, sem LLM.
