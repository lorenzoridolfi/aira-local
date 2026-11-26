# Spec — Sessões do AI Squad em Postgres (listagem, conteúdo do entregável, checkpoint durável)

**Escopo:** Large (banco novo num serviço que não tem banco: schema Postgres + Alembic + 3 adapters,
2 endpoints novos, mudança de contrato de 1 port, identidade por header, 3 pontos do web)
**Status:** ✅ **EXECUTADA** (T1–T14, 2026-07-19) — código verificado por gate automatizado;
UAT com LLM real **não** rodou (R5). Ver "Critérios de aceite" para o que foi e o que não foi provado.
**Data:** 2026-07-19
**Branch:** `feat/api-ai-squad`
**Fonte da verdade:** leitura direta do código (`apps/api-ai-squad/src`, `apps/api-gateway/src`,
`apps/web/src`, `apps/api-personas-sinteticas-quali`). Nenhum documento foi usado como base.
**Antecessora:** `ai-squad-triagem-dados-reais` (camadas A+B — leitura de catálogo). Esta é a camada C
de **sessões**. O CRUD de catálogo (`ai-squad-catalogo-persistencia`) e o chat de follow-up
(`ai-squad-chat-followup`) são specs irmãs e **independentes** desta.

---

## Contexto (fatos do código, não suposições)

### O que existe hoje

Uma sessão do motor é uma **pasta no disco local do container**:

```
<CREW_SESSIONS>/<session_id>/
├── artifacts/NN-slug.md     # filesystem_artifact_repository.py:25-30
├── visuals/<stem>.html      # filesystem_visual_template_source.py:28-36
└── checkpoint.db            # SQLite do LangGraph — run_session.py:36-37
```

`CREW_SESSIONS` default `"sessions"` (`config.py:27`), exposto como `sessions_root`
(`config.py:41-44`) e injetado no `AppState` (`main.py:92`, `deps.py:28`). O `.env.example:2-3` e o
`entrypoint.sh:3-4` afirmam **explicitamente** "Sem envs de Postgres: a persistência do motor é
filesystem + SQLite". Esta spec inverte essa afirmação — os dois arquivos precisam mudar junto.

### Os três problemas, que são o mesmo problema

**P1 — Não há listagem.** Nenhum `iterdir` sobre `sessions_root` no repo inteiro (os únicos
`glob`/`iterdir` são do corpus, `filesystem_content_source.py:39,75,87,141,148,159`, e o
`glob("*.md")` do deliverable). Também não há **metadado por sessão**: nenhum `meta.json`, nenhum
nome amigável, data, status ou autor. O timestamp existe só embutido no nome da pasta
(`domain/dispatch/naming.py:15-16` → `dispatch-{slug}-{ts}`).

**P2 — O entregável não devolve conteúdo.** `routes/deliverable.py:24-27` faz `glob("*.md")` e monta
`Etapa(id=path.stem, description=path.stem, status="done")` — **o corpo do markdown nunca é aberto**,
e o `Roteiro`/`Etapa` (`schemas.py:21-36`) não tem campo para ele. O docstring assume isso
(`deliverable.py:5-7`). Efeito na tela: `AiSquadRunCanvas` (`CanvasView.tsx:1298-1310`) renderiza
uma lista de **nomes de arquivo** com um ícone, e nada mais. O usuário roda o squad e não lê o
resultado. Os visuais (`visuals/*.html`) não são expostos por rota nenhuma.

**P3 — Nada disso sobrevive ao container.** Fargate não tem disco durável. E há um agravante que não
estava no enunciado: o checkpoint do LangGraph é **um SQLite por sessão**
(`sqlite_checkpoint_store.py:97`, `run_session.py:36-37`), logo o `POST /squad/sessions/{id}/resume`
(`work.py:65`) — a resposta ao gate HITL — **já quebra hoje** se a request cair num container
diferente do que rodou o `plan`. Isso não é dívida futura: é um bug latente em qualquer deploy com
mais de uma task.

P1 e P2 são baratos em si (um `iterdir`, uma leitura de arquivo). **P3 é o que os torna verdade em
produção**, e é a única decisão de arquitetura desta spec.

### O que já está pronto e favorece a mudança

1. **O port de checkpoint foi desenhado para essa troca.** `ports/checkpoint_store.py:22-27`: o
   `db_path` é uma dica **opaca**, e o docstring diz literalmente que "um adapter sem arquivo, como
   Postgres, a ignora e usa o `thread_id`". A intenção está registrada em 3 lugares
   (`ports/checkpoint_store.py:7`, `dependencies.py:199`, `sqlite_checkpoint_store.py:5`: "trocar
   para `PostgresSaver` na Fase 3").
2. **A identidade já chega no serviço.** O gateway higieniza os headers de entrada
   (`plugins/tenant-context.ts:16-25`) e injeta os derivados do JWT
   (`plugins/tenant-context.ts:33-46`, `plugins/auth.helpers.ts:137-158`): `x-tenant-id` (sempre),
   `x-user-sub`, `x-user-email`, `x-app-roles`, `x-user-name`. O proxy `/squad`
   (`api-gateway/src/app.ts:214-227`) não precisa de nenhuma alteração — o hook é global e roda antes.
   **Não existe `x-user-id`**: a identidade é `x-user-sub` (sub do Keycloak) + `x-user-email`.
3. **Há um padrão de Postgres async pronto para copiar** no `api-personas-sinteticas-quali`: SQLAlchemy
   2.0 async + asyncpg (app) + psycopg2 (Alembic) (`pyproject.toml:11-15`), `DATABASE_URL` vindo do
   AWS Secret Manager com precedência `init > secret > env > .env` (`config.py:243-261`), schema
   dedicado por `__table_args__` (`models.py:35+`), `alembic upgrade head` no entrypoint
   (`entrypoint.sh:3`), UoW sobre `async_sessionmaker` (`unit_of_work.py:18-46`).
4. **O `api-ai-squad` já lê o AWS Secret Manager** para credenciais de LLM
   (`adapters/config/aws_secret_source.py:36-90`), com a mesma precedência. Adicionar `DATABASE_URL`
   reusa a máquina existente — não é fonte de config nova.

### O atrito real (não é bloqueio, mas custa código)

Diferente do `CheckpointStore`, o port `ArtifactRepository` **está acoplado a filesystem na própria
assinatura**: o docstring diz "Só recebe/devolve `Path` (stdlib)" (`ports/artifact_repository.py:7`) e
os métodos são `create_session_dir(sessions_root, name) -> Path` e
`write_phase_artifact(session_dir, filename_stem, text) -> Path`. Persistir artefato em Postgres
exige **mudar o contrato do port** e seus chamadores (`application/consolidate.py:73-77`), não só
escrever um adapter novo.

### Mocks no alvo

| Símbolo | Onde | Consumidor | Destino nesta spec |
|---|---|---|---|
| `MOCK_DELIVERIES` | `mocks/aira-squad-mock-data.ts:223`, barrel `mocks/index.ts:61` | `library/LibrarySessions.tsx:31,74` | substituído por sessões reais |
| `MOCK_VERSIONS` | inline em `components/CanvasHeader.tsx:43-47` | `CanvasHeader.tsx:206-222` | **removido** (decisão do usuário) |
| `MOCK_SQUADS` | `mocks/aira-squad-mock-data.ts:193`, barrel `:59` | nenhum em runtime; só testes/comentário | ver SQSP-14 (opcional) |
| `streamMockText` / `EXPERT_WORK_MS` | `workspaces/mock-chat-responses.ts:95` / `CanvasView.tsx:75` | `CanvasView.tsx:323,411,414` + `ChatView`/`HomeView` | **fora de escopo** — ver DR-4 |

Detalhe que muda o desenho: `LibrarySessions.tsx:62-69` bifurca por **`CREW_ENGINE_ENABLED`**, não
por `AI_SQUAD_ENABLED`. Hoje, com só o motor real ligado, a aba de sessões continua mostrando as
entregas mock — o gate está na flag errada.

---

## Decisões do usuário (discuss, 2026-07-19)

1. **Recorte:** fatiar em 3 specs. Esta cobre sessões (itens 2, 3, 4 do enunciado). Catálogo (item 1)
   e chat (item 6) viram specs próprias.
2. **Store:** **Postgres**. Motivo: é o único que resolve metadado consultável (listagem), conteúdo,
   versionamento futuro **e** o checkpoint do LangGraph de uma vez — e é a intenção já escrita no
   código. EFS foi descartado (resolve durabilidade, não dá query nem versionamento); S3 foi
   descartado (não resolve o checkpoint SQLite, que é o bug latente do P3).
3. **Versionamento (item 4):** **remover** o seletor do `CanvasHeader`. É UI fabricada que só chama
   `toast.info("em breve")` (`CanvasHeader.tsx:209`). Volta quando houver versionamento real.

---

## Requisitos

### Persistência (backend)

- **SQSP-01** — O `api-ai-squad` passa a ter conexão Postgres async: `DATABASE_URL` na config, schema
  dedicado `ai_squad`, SQLAlchemy 2.0 + asyncpg no app e psycopg2 no Alembic, espelhando
  `api-personas-sinteticas-quali`. `DATABASE_URL` vem do AWS Secret Manager pela máquina de
  precedência que **já existe** no serviço (`init > secret > env > .env`).
- **SQSP-02** — Existe uma migration Alembic inicial que cria `CREATE SCHEMA IF NOT EXISTS ai_squad`, a
  tabela de sessões e a de artefatos, com `version_table_schema="squad"` (cada serviço tem seu
  próprio `alembic_version`).
- **SQSP-03** — Uma sessão passa a ter **metadado persistido**: id, título/desafio, slug do time,
  status (`running` / `awaiting_input` / `done` / `error`), `created_at`, `updated_at`,
  `tenant_id` e `user_sub`. Hoje nada disso existe em lugar nenhum.
- **SQSP-04** — Os artefatos de fase passam a ser persistidos em Postgres **com o texto**, não só o
  caminho. O port `ArtifactRepository` muda de contrato (deixa de falar em `Path`/diretório) e
  `application/consolidate.py` acompanha.
- **SQSP-05** — O checkpoint do LangGraph passa a usar um `PostgresCheckpointStore` implementando o
  port existente, ignorando o `db_path` e usando o `thread_id` — exatamente como o docstring do port
  prevê. Efeito: `resume` deixa de depender de cair no mesmo container.
- **SQSP-06** — O `entrypoint.sh` roda `alembic upgrade head` antes do uvicorn, e `.env.example` deixa
  de afirmar "sem Postgres".

### Contrato HTTP

- **SQSP-07** — `GET /squad/sessions` lista as sessões **do usuário autenticado** (escopo por
  `x-tenant-id` + `x-user-sub`), ordenadas por data desc, com id, título, time, status e data.
- **SQSP-08** — `GET /squad/sessions/{id}/deliverable` passa a devolver o **conteúdo** de cada
  artefato, não só o `path.stem`. `Etapa` ganha campo de conteúdo (markdown) e um título legível
  distinto do id. A rota mantém 404 para sessão inexistente.
- **SQSP-09** — As rotas de sessão respeitam propriedade: uma sessão de outro usuário/tenant responde
  404 (não 403 — não vaza existência).
- **SQSP-10** — O `api-ai-squad` passa a ler `x-tenant-id` / `x-user-sub` das requests, com o padrão
  de referência do `api-personas-sinteticas-quali` (`adapters/http/auth.py`). Rotas de escrita de
  sessão (`analyze`, `plan`, `resume`) gravam o dono.

### Web

- **SQSP-11** — A aba de sessões da biblioteca deixa de renderizar `MOCK_DELIVERIES` e passa a listar
  sessões reais via `GET /squad/sessions`. O gate de `LibrarySessions.tsx:62-69` passa a considerar
  `AI_SQUAD_ENABLED` (hoje só olha `CREW_ENGINE_ENABLED` — bug de gate).
- **SQSP-12** — O canvas do modo real renderiza o **conteúdo** do entregável (markdown), não a lista
  de nomes de arquivo de `CanvasView.tsx:1298-1310`.
- **SQSP-13** — O seletor de versões sai do `CanvasHeader` (`:43-47` e `:190-222`), junto com o
  `toast.info("em breve")`.
- **SQSP-14** *(opcional, decisão pendente)* — Remover `MOCK_SQUADS` e seu export no barrel. Está
  órfão em runtime, mas a `SQTR-19` da spec anterior diz que ele permanece no arquivo; os testes que o
  importam (`CanvasView.test.tsx`, `LibraryView.test.tsx`, `HomeView.test.tsx`) precisariam de
  fixture própria. Fica fora do caminho crítico.

---

## Fora de escopo (declarado)

- **DR-1 — CRUD do catálogo (item 1).** Spec própria `ai-squad-catalogo-persistencia`. Decisão de
  store **diferente** desta (corpus git vs. banco) e sem sobreposição de código.
- **DR-2 — Chat de follow-up (item 6).** Spec própria `ai-squad-chat-followup`. O contrato existe no
  protótipo (`POST /api/sessions/{id}/chat`, `squad-engine.ts:427`) e o `api-ai-squad` não implementa.
  Independente do store.
- **DR-3 — Versionamento real de artefato (item 4).** Só o seletor fake sai. Implementar exigiria que
  `write_phase_artifact` parasse de sobrescrever (hoje `write_text` no mesmo caminho,
  `filesystem_artifact_repository.py:27`). O schema de SQSP-04 **não deve impedir** isso depois.
- **DR-4 — `streamMockText` / `EXPERT_WORK_MS` (item 7).** Mantidos. Eles servem o caminho mock do
  `CanvasView`, que ainda é o fallback quando `VITE_AI_SQUAD=0`, e `streamMockText` também é usado por
  `ChatView.tsx:26,104` e `HomeView.tsx:36,171` — fora desta feature. Removê-los agora quebraria o
  modo default. Sai quando a flag virar permanente.
- **DR-5 — Personas sintéticas (item 5).** Outro serviço (`api-personas`). `MOCK_PERSONA_GROUPS` tem 6
  consumidores fora da aira-squad.
- **DR-6 — `api-gateway` (item 8).** Nada a fazer: `/squad` é proxy identidade
  (`app.ts:214-227`) e a identidade já é injetada por hook global. **Nota lateral, não desta spec:**
  `dist/config/constants.js:13` tem `SQUAD: 30_000` contra `SQUAD: 120_000` no `src` — o `dist/` está
  desatualizado.
- **DR-7 — Visuais (`visuals/*.html`).** Nenhuma rota os expõe hoje. Persistir só os `.md` nesta spec;
  os HTML continuam onde estão.
- **DR-8 — `strictNullChecks` no `apps/web`.** Spec própria. Consequência **operacional aqui**:
  `tsc --noEmit` não verifica nulo neste app, então toda tarefa de web desta spec precisa de teste
  real, não de "o tsc aponta" (ver `project_web_sem_strict_null_checks`).

---

## Riscos e incertezas

- **R1 (alto) — `PostgresSaver` exige um terceiro driver. VERIFICADO 2026-07-19.**
  `langgraph-checkpoint-postgres` não existe em lugar nenhum do repo, e o `AsyncPostgresSaver` é
  **acoplado a psycopg v3** — instala `psycopg` por padrão e exige conexões com `autocommit=True` e
  `row_factory=dict_row`. O monorepo padronizou **asyncpg (app) + psycopg2 (Alembic)**. Consequências,
  todas a resolver no Design:
  1. O serviço passa a ter **três drivers**. O checkpoint terá **pool próprio**, separado do
     `async_sessionmaker` da aplicação — não dá para compartilhar conexão.
  2. As tabelas de checkpoint **não são geridas pelo Alembic**: o `AsyncPostgresSaver.setup()` cria e
     migra as próprias tabelas, e precisa ser chamado explicitamente na primeira vez. Isso conflita
     com o modelo "entrypoint roda `alembic upgrade head`" (SQSP-06) e precisa de um ponto de
     inicialização definido (boot idempotente vs. passo de deploy).
  3. **Licença:** psycopg v3 é LGPL, enquanto asyncpg é Apache 2.0. Vale um aval antes de adicionar a
     dependência — é o tipo de coisa que trava em revisão jurídica depois de pronto.
  **RESOLVIDO pelo usuário (2026-07-19): implementar com psycopg v3.** Os três drivers e a LGPL são
  aceitos; o desenho do pool e do `setup()` está em `design.md` §2. Permanece **uma** incerteza
  técnica não confirmada em documentação: em que schema o `setup()` cria as tabelas de checkpoint
  (ver `design.md` §2 e a tarefa T3).
- **R2 (alto) — Provisionamento.** O `api-ai-squad` não tem `DATABASE_URL` em secret nenhum hoje.
  Rodar em dev exige adicionar a chave em `dev/aira/app` e o schema `ai_squad` no RDS. Combina com um
  bloqueio já conhecido: **dev roda a imagem antiga do `api-squad`**, então nada desta spec existe lá
  até rebuild da branch (ver `project_api_ai_squad_dev_deploy_gap`).
- **R3 (médio) — Sessões existentes.** As sessões em disco (há uma:
  `sessions/dispatch-somos-uma-rede-varejista-com-80-20260719-081337/`, com `artifacts/` vazio) **não
  serão migradas**. Corte seco: o histórico começa do zero.
- **R4 (médio) — Ownership retroativo.** SQSP-09 escopa por usuário, mas as sessões nascidas antes de
  SQSP-10 não têm dono. Como R3 já corta o histórico, o risco é só da janela de desenvolvimento.
- **R5 (médio) — UAT continua bloqueada.** Rodar uma sessão ponta-a-ponta exige LLM Azure via VPN — o
  mesmo bloqueio que deixou 4 critérios da spec anterior sem verificar. A **listagem** e o
  **entregável** podem ser testados com sessão semeada direto no banco, sem LLM; a **execução** não.
- **R6 (baixo) — Teste com banco.** Seguir a convenção do quali: env `<SERVICO>_TEST_DB` + guarda que
  **falha** se a URL contiver `rds.amazonaws.com` (`tests/integration/conftest.py:45-49`). Sem essa
  guarda, um teste destrutivo acha o RDS de dev pelo `.env`.

---

## Critérios de aceite

**Resultado da execução (2026-07-19).** Gates: `api-ai-squad` **161 passed** (`pnpm test` — unit +
integração sem banco) e **13 passed** (`pnpm test:pg`, exige `AI_SQUAD_TEST_DB`), `alembic check`
limpo; `apps/web` **631 passed / 8 falhas pré-existentes** (não são regressão desta feature).

| # | Critério | Situação |
|---|---|---|
| 1 | `alembic upgrade head` cria o schema `ai_squad` e as tabelas; `/health/ready` 200 | ✅ migração verificada contra Postgres real (do zero, idempotente, e sobre o banco com o resíduo `0001_initial`). ⚠ o `/health/ready` **não** foi exercitado com boot completo: ele exige o corpus `CREW_CONTENT` + LLM Azure (VPN) |
| 2 | `GET /squad/sessions` devolve a sessão com título, time, status e data | ✅ coberto por integração com Postgres real (sessão semeada) e por unit com fake que aplica escopo/ordenação de verdade. Não verificado com sessão nascida de execução real |
| 3 | `deliverable` devolve o **texto**; o canvas exibe esse texto | ✅ backend em integração com Postgres real; front com teste de render (markdown vira markup de verdade). Não verificado em navegador |
| 4 | Sessão de um `x-user-sub` responde **404** para outro | ✅ **agora sim, nas 4 rotas** (2026-07-20). Na primeira execução o critério foi escrito e testado só contra `deliverable`; `plan`, `resume` e `select-squad` chamavam `require_owner` (que só AUTENTICA) e nunca comparavam a identidade com a da linha — ver a correção pós-execução abaixo. Corpo idêntico ao 404 de "não existe" em ambas as rotas de leitura e de execução |
| 5 | Biblioteca lista sessões reais com `VITE_AI_SQUAD=1`, sem `CREW_ENGINE_ENABLED` | ✅ testado (inclui 503 → card de erro, e o teste de que 503 **não** vira empty state). Não verificado em navegador |
| 6 | O seletor de versões não existe mais no `CanvasHeader` | ✅ removido; gate web verde |
| 7 | Reinicio o processo e a sessão continua listável, com o entregável íntegro | ✅ **parcial** — a durabilidade está provada (os dados estão em Postgres e o critério 8 lê de outro processo); o ciclo literal "derruba o uvicorn e sobe de novo" não foi executado, pelo mesmo bloqueio de boot do critério 1 |
| 8 | `plan` num processo e `resume` em **outro** contra o mesmo banco | ✅ **PROVADO** — `tests/integration/test_pg_checkpoint_cross_process.py` roda os dois lados como `subprocess`, sem nenhum objeto Python em comum, só a tabela `ai_squad.checkpoints`. **Limite declarado:** a topologia é reduzida ao par `budget_gate → hitl_gate` porque os nós de fase chamam o LLM Azure (R5); a propriedade sob teste (checkpoint escrito num processo, retomado em outro, com `TeamManifest` voltando como CLASSE) está integralmente exercitada, com `PostgresCheckpointStore`, `build_serde()`, `drive()` e `load_state` reais |

### 🔧 Correção pós-execução — SQSP-09 valia em 1 de 4 rotas (2026-07-20)

Uma verificação em duas passadas da spec já fechada encontrou o furo. `require_owner`
(`adapters/http/auth.py`) **autentica** e nada mais; quem autoriza é a rota. Só
`deliverable.py` comparava o dono. Em `work.py` (`plan`, `resume`) e `squad.py`
(`select-squad`) o `owner` era usado apenas para montar o `SessionTracker`, e
`session_repository._update` faz `where(id == session_id)` sem `tenant_id`/`user_sub`.

**Impacto real, não teórico:** o `id` é adivinhável (`dispatch-{slug}-{timestamp}`) e o
checkpoint é escopado só pelo `thread_id`, então um `POST /squad/sessions/{id-alheio}/resume`
recompilava o grafo de outro tenant e o **streamava de volta a quem chamou** — além de
escrever `status`/`team_slug` na linha do outro. O gate ficava verde porque nenhuma das
três rotas tinha teste HTTP; o único teste de propriedade cobria a rota que já estava certa.

**Correção:** `adapters/http/session_access.py` (novo) com `ensure_session_owner`, aplicado
nas três rotas **antes do primeiro `yield`** — depois dele a resposta já é 200 e a recusa
viraria `event: error` num SSE, status errado para falha de autorização. `must_exist=True`
no `resume` (retomar pressupõe um `plan`); `False` no `plan`/`select-squad`, onde "não
existe" é começo legítimo e só "é de outro" é recusa. Sem repositório a checagem é
dispensada — sem banco não há linha de sessão, logo não há dono de quem vazar.

**Testes:** `tests/unit/test_session_ownership_routes.py` (8 casos) — 404 nas três rotas,
corpo idêntico entre ausente e alheio, `content-type` JSON (prova que a recusa antecede o
stream), nenhuma escrita na linha alheia, a contraprova de que a sessão própria atravessa
a checagem, e 401 antes de 404 quando falta identidade. Verificados por mutação: com a
guarda desligada, 4 deles ficam vermelhos. Gate: **267 passed / 93 deselected**.

**Dívida deixada em aberto:** a defesa em profundidade no repositório
(`tenant_id`/`user_sub` no `WHERE` do `_update`) **não** foi feita — exigiria mudar a
assinatura do port `SessionRepository`, que hoje documenta explicitamente "quem escopa é a
rota". A borda está fechada; um chamador futuro que esqueça a checagem não teria rede.

**Não verificado (R5 — LLM Azure exige VPN):** nenhuma sessão foi executada ponta-a-ponta com agentes
reais. Tudo que depende do LLM (fases de agente produzindo artefatos, status `done` ao fim de um run
real, entregável gerado por execução em vez de semeado) segue sem prova. **A UAT não rodou.**

**Não verificado (R2/deploy):** nada disto existe em dev — `DATABASE_URL` não está em secret nenhum e
a task roda a imagem antiga do `api-squad`. Ver os bloqueios operacionais em `tasks.md`.
