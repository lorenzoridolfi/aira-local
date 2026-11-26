# crew-data-corpus-entidades — Design

**Spec**: `.specs/features/crew-data-corpus-entidades/spec.md`
**Context**: `.specs/features/crew-data-corpus-entidades/context.md` (D1–D5 são decisões travadas)
**Status**: Draft

---

## Architecture Overview

Três camadas novas, nenhuma delas no caminho crítico de execução de sessão (D1):

```mermaid
graph TD
    FS["crew_data/ + data/squads/<br/>(filesystem — fonte da verdade)"]
    P["src/corpus/parser.py<br/>frontmatter + tabelas de prosa"]
    E["src/corpus/entities.py<br/>14 modelos Pydantic"]
    G["src/corpus/graph.py<br/>CorpusGraph + validação referencial"]
    I["scripts/ingest_crew_data.py<br/>CLI, upsert por content_hash"]
    M["src/models.py<br/>14 ORM crew_*"]
    DB[("schema crew<br/>PK + FK reais")]
    SC["src/store_corpus.py<br/>leitura (P3)"]
    R["src/routes/corpus.py<br/>GET /squad/corpus/* (P3)"]

    ENG["src/engine/loader.py<br/>deliverable.py · runner.py"]

    FS --> P --> E --> G --> I --> DB
    M -.define.-> DB
    DB --> SC --> R
    FS -.->|INALTERADO — D1| ENG

    style ENG stroke-dasharray: 5 5
    style R stroke-dasharray: 5 5
    style SC stroke-dasharray: 5 5
```

**A regra que organiza tudo:** o parser produz entidades, o grafo valida referências, o
ingestor persiste. Nenhuma das três conhece a seguinte — o parser não importa SQLAlchemy, o
grafo não importa `db`, e o ingestor é o único que junta os dois mundos.

---

## Code Reuse Analysis

### Componentes existentes a aproveitar

| Componente | Local | Como usar |
|---|---|---|
| `_split_frontmatter(text)` | `src/engine/loader.py:31` | **Portar, não importar** — a versão atual devolve `{}` em silêncio quando não há frontmatter; a nova precisa levantar (CORPUS-02). Copiar a lógica de `split("---", 2)` e endurecer. |
| `_first_heading(body)` | `src/engine/loader.py:41` | Reusar a lógica: nome do agente vem do `# Título`, com fallback para `name:` do frontmatter. |
| Convenções de `ORMBase`/`SCHEMA` | `src/models.py:44` | As 14 classes novas herdam do mesmo `ORMBase` — metadata já carrega `schema=SCHEMA` e a validação fail-loud de `CREW_DB_SCHEMA`. |
| Padrão de migration | `alembic/versions/b2c3d4e5f6a7_*.py` | Mesmo cabeçalho: `_SCHEMA` do env com `RuntimeError` se vazio, helper `_ix(table, col)`, `op.create_table(..., schema=_SCHEMA)`. |
| Store funcional com closure | `src/store_catalog.py` | P3 segue o padrão `async def _op(s): ...` + `await db.read(_op)`; sem classe Repository. |
| `db.read` / `db.write` | `src/db.py:97,107` | `asyncio.shield` já embutido (blindagem contra cancelamento de SSE). |
| Fixture `prepared_db` | `conftest.py:114` | Testes `-m pg` recriam o schema `crew` do zero (`DROP SCHEMA` + `alembic upgrade head`) — a migration nova entra de graça. |
| `guard_not_rds` | `conftest.py:100` | Protege o RDS de dev do `DROP SCHEMA`; nada a fazer além de manter o marcador `-m pg`. |
| `_guard` das rotas | `src/routes/_guard.py` | P3: 503 quando não há persistência, sem degradar em silêncio. |
| `tests/test_nao_vaza_llm.py` | `tests/` | Modelo do teste que prova que `model` não sai na serialização (CORPUS-11). |
| `tests/test_catalog_parity.py` | `tests/` | Modelo do teste de paridade fonte × banco (CORPUS-14). |

### Pontos de integração

| Sistema | Como conecta |
|---|---|
| Schema `crew` (10 tabelas) | Convivência apenas. **Nenhuma FK nova aponta para elas**; a ponte conceitual `squads.engine_slug` → `crew_squad_manifests.slug` fica **não declarada** (declarar exigiria mexer numa tabela existente e travaria o seed do front). |
| Alembic | Nova revisão `d4e5f6a7b8c9`, `down_revision="c3d4e5f6a7b8"` (a atual `head`). |
| `config.CREW_SKILL_DIR` / `config.SQUADS_DIR` | O ingestor lê **as mesmas** âncoras que o motor — não inventa caminho próprio. |
| Motor (`engine/`) | **Zero alteração** (D1). Verificável por `git diff --stat`. |

### Concerns aplicáveis

`.specs/codebase/CONCERNS.md` não lista o `api-ai-squad` (serviço recente). Os riscos reais
estão na spec, com um adicional descoberto aqui: o `loader.py` tem três comportamentos
fail-soft (`_split_frontmatter` devolvendo `{}`, `load_dossier` devolvendo `""`,
`list_squads` com `except Exception: continue`). O parser novo **diverge deliberadamente**
deles — e por isso não deve ser construído reaproveitando as funções por import, ou herdaria
a leniência.

---

## Componentes

### 1. `src/corpus/entities.py`

- **Propósito**: os 14 tipos do corpus como modelos Pydantic — a "entidade" que a feature pede.
- **Dependências**: `pydantic` (já em `requirements.txt`, usado por `engine/models.py`).
- **Reusa**: convenções de `src/engine/models.py` (docstring por campo explicando a origem).
- **Configuração comum**: `model_config = ConfigDict(extra="forbid")` em **todos** — é o que
  implementa CORPUS-02 ("campo desconhecido falha") e teria pego o `slots` perdido.

### 2. `src/corpus/parser.py`

- **Propósito**: filesystem → entidades, por família.
- **Interfaces**:
  - `split_frontmatter(text, *, origin) -> tuple[dict, str]` — levanta `CorpusError` se ausente/inválido
  - `parse_agent(path) -> AgentDoc` · `parse_recipe` · `parse_method` · `parse_dossier` · `parse_visual_artifact` · `parse_manifest`
  - `parse_table(section, *, columns, origin) -> list[dict]` — tabelas markdown de prosa
  - `load_corpus(skill_dir, squads_dir) -> CorpusGraph`
- **Dependências**: `pyyaml` (já usado por `loader.py`), `hashlib`.
- **Reusa**: lógica de `_split_frontmatter` e `_first_heading` do `loader.py` (portadas e endurecidas).

**Parsing das tabelas de prosa** — a parte não óbvia. Formato verificado:

```
## Seus instrumentos
| Método | Para que serve | Modos |
| --- | --- | --- |
| `market-sizing` | Estimar tamanho de oportunidade… | inquiry, convergence |
```

Regras: recortar a seção entre `## <título>` e o próximo `## `; ignorar as duas primeiras
linhas (cabeçalho e separador); primeira célula sempre `` `slug` `` entre crases; `modes` e
`arquivo(s)` viram lista por split em vírgula.

### 3. `src/corpus/graph.py`

- **Propósito**: agregado com todas as entidades + validação referencial cruzada.
- **Interfaces**:
  - `CorpusGraph` — dataclass com as 14 coleções
  - `validate() -> None` — levanta `CorpusError` com **todas** as violações, não a primeira
  - `counts() -> dict[str, int]` — alimenta o relatório do ingestor
- **Reusa**: nada; é lógica nova.

**Allowlist de participantes/tarefas** (CORPUS-04): `all`, `orchestrator`, `orchestrator_auto`.
Qualquer outro valor fora de `roles[]` é violação.

### 4. `src/models.py` (modificado — append)

- **Propósito**: as 14 classes ORM `Crew*ORM`.
- **Onde**: fim do arquivo, seção nova `# ── Corpus (crew-data-corpus-entidades) ──`.
- **Reusa**: `ORMBase`, `SCHEMA`, convenções de tipo já documentadas no docstring do módulo.
- **Nota obrigatória**: acrescentar ao docstring do módulo que este bloco tem **FK reais**,
  ao contrário do resto — senão quem ler `models.py` assume a convenção antiga (risco na spec).

### 5. `alembic/versions/d4e5f6a7b8c9_crew_corpus_tables.py`

- **Propósito**: criar as 14 tabelas **vazias**, com PK/FK/UNIQUE/CHECK nomeados.
- **Reusa**: cabeçalho e helper `_ix` de `b2c3d4e5f6a7`.
- **Sem seed** (D4) — diferença deliberada da migration anterior.

### 6. `scripts/ingest_crew_data.py`

- **Propósito**: CLI de ingestão idempotente.
- **Interface**: `python scripts/ingest_crew_data.py [--dry-run] [--skill-dir PATH] [--squads-dir PATH]`
- **Dependências**: `corpus.parser`, `models`, `db` (engine síncrona — é um CLI, não o ASGI).
- **Reusa**: `config.CREW_SKILL_DIR` / `config.SQUADS_DIR` como default dos flags.

**Por que engine síncrona:** o ingestor é um processo de linha de comando; `db.py` existe
para o event loop do ASGI e sua ponte `db_call` só faz sentido com o `APP_LOOP` vivo. O
Alembic já usa `settings.sync_database_url` (psycopg2) pelo mesmo motivo — o ingestor segue
esse precedente, não o do `store.py`.

### 7. `src/store_corpus.py` + `src/routes/corpus.py` (P3 — não nesta onda)

Espelham `store_catalog.py` / `routes/catalog.py`. Fora do escopo das tasks abaixo.

---

## Data Models

### Tipos e convenções

| Conceito | Tipo | Nota |
|---|---|---|
| slug / path / texto | `Text` | inclusive o markdown e o HTML íntegros |
| flag booleana | `Integer` 0/1 | convenção do serviço (`degraded`, `hitl`…) |
| lista que **não** é referência | `Text` (JSON) | `sources`, `modes`, `participants`, `tasks`, `rounds`, `slots`, `posture` |
| lista que **é** referência | tabela de junção | `tensions`, instrumentos, dossiês, membros |
| `content_hash` | `Text` | SHA-256 hex do arquivo de origem |

### Tabelas-raiz

**`crew_visual_artifacts`** — PK `path`
`path` · `filename` · `category` (`method`\|`readout`\|`partial`) · `html` · `context_schema` (JSON, só readout) · `source_path` · `content_hash`
`CHECK ck_crew_visual_artifacts_category` restringe os 3 valores.

**`crew_agents`** — PK `slug`
`slug` · `name` · `archetype` · `description` · `model` ⚠ · `uses_methods` · `uses_dossiers` · `uses_datasets` · `default_knowledge` (JSON) · `persona` · `source_path` · `content_hash`
⚠ `model` e `persona` **nunca** são serializados em resposta HTTP (CORPUS-11).
`CHECK ck_crew_agents_archetype` nos 5 arquétipos observados.

**`crew_methods`** — PK `slug`
`slug` · `name` · `kind` · `description` · `sources` (JSON) · `visual_artifact_path` → FK · `modes` (JSON) · `body` · `source_path` · `content_hash`

**`crew_dossiers`** — PK `slug`
`slug` · `name` · `description` · `sources` (JSON) · `index_body` · `source_path` · `content_hash`

**`crew_recipes`** — PK `slug`
`slug` · `name` · `backbone` · `readout_template` → FK · `body` · `source_path` · `content_hash`

**`crew_squad_manifests`** — PK `slug`, **UNIQUE `(slug, recipe_slug)`**
`slug` · `name` · `recipe_slug` → FK · `description` · `language` · `orchestrator_title` · `synthesizer_agent` → FK · `quality_gate_enabled` · `quality_gate_rubric` → FK · `context` · `posture` (JSON) · `source_path` · `content_hash`
O `UNIQUE` é redundante logicamente (slug já é PK) e **necessário fisicamente**: é o alvo da
FK composta vinda dos membros.

**`crew_ingest_runs`** — PK `id` (autoincrement)
`started` · `finished` · `source_dir` · `squads_dir` · `status` · `error` · `totals` (JSON) · `corpus_hash`

### Tabelas-filhas

**`crew_agent_tensions`** — PK `(agent_slug, tension_slug)` · `ordinal`
FKs: ambas → `crew_agents` CASCADE. `CHECK ck_crew_agent_tensions_no_self` (`agent_slug <> tension_slug`).

**`crew_agent_methods`** — PK `(agent_slug, method_slug)` · `purpose` · `modes` (JSON) · `ordinal`
FKs: `agent_slug` CASCADE · `method_slug` RESTRICT.

**`crew_agent_dossiers`** — PK `(agent_slug, ordinal)` · `dossier_slug` · `files` (JSON) · `purpose`
FKs: `agent_slug` CASCADE · `dossier_slug` RESTRICT.
**`ordinal` na PK, não `dossier_slug`**: 4 agentes repetem o mesmo dossiê em linhas com
agrupamentos de arquivo e propósitos distintos (11 linhas / 6 pares).

**`crew_dossier_slices`** — PK `(dossier_slug, slice)` · `filename` · `sources` (JSON) · `body` · `ordinal` · `content_hash`
FK `dossier_slug` CASCADE.

**`crew_recipe_roles`** — PK `(recipe_slug, role_id)` · `archetype` · `hint` · `min_count` · `max_count` · `ordinal`
FK `recipe_slug` CASCADE. `min_count`/`max_count` **nullable** — só 3 dos 34 papéis os declaram; 0 significaria "zero participantes".

**`crew_recipe_phases`** — PK `(recipe_slug, phase_id)` · `name` · `primitive` · `participants` (JSON) · `tasks` (JSON) · `rounds` (JSON) · `slots` (JSON) · `artifact` · `variant` · `gate` · `hitl` · `ordinal`
FK `recipe_slug` CASCADE. `phase_id` é `Text` — no YAML é inteiro, e o `loader` já
estringifica (`str(p["id"])`); manter `Text` preserva a semântica atual.

**`crew_squad_manifest_members`** — PK `(manifest_slug, ordinal)` · `recipe_slug` · `role` · `agent_slug` · `dossier_slug`
FKs:
- `(manifest_slug, recipe_slug)` → `crew_squad_manifests(slug, recipe_slug)` **CASCADE**
- `(recipe_slug, role)` → `crew_recipe_roles(recipe_slug, role_id)` **RESTRICT**
- `agent_slug` → `crew_agents` RESTRICT
- `dossier_slug` → `crew_dossiers` RESTRICT (nullable — 1 dos 24 membros declara)

A primeira FK carrega o vínculo com o manifesto **e** garante que `recipe_slug` no membro é o
mesmo do manifesto. Não há FK simples para `manifest_slug` — seria redundante.

### Nomenclatura de constraints

| Objeto | Padrão | Exemplo |
|---|---|---|
| Índice | `ix_{schema}_{tabela}_{coluna}` | `ix_crew_crew_agent_methods_method_slug` |
| PK | `pk_{tabela}` | `pk_crew_agents` |
| FK | `fk_{tabela}_{coluna(s)}` | `fk_crew_squad_manifest_members_recipe_slug_role` |
| UNIQUE | `uq_{tabela}_{coluna(s)}` | `uq_crew_squad_manifests_slug_recipe_slug` |
| CHECK | `ck_{tabela}_{regra}` | `ck_crew_agents_archetype` |

O prefixo `{schema}` fica **só nos índices** — índice é objeto de schema e o banco é
compartilhado com o `ai_squad` do legacy (motivo original da convenção). Constraint é
escopada à tabela, então o prefixo só faria ruído.

### Índices explícitos (lado "filho" das FKs)

PK cobre o que estiver mais à esquerda; o resto precisa de índice próprio para o `RESTRICT`
não virar seq scan:

`crew_agent_methods.method_slug` · `crew_agent_dossiers.dossier_slug` ·
`crew_agent_tensions.tension_slug` · `crew_methods.visual_artifact_path` ·
`crew_recipes.readout_template` · `crew_squad_manifests.recipe_slug` ·
`crew_squad_manifests.synthesizer_agent` · `crew_squad_manifests.quality_gate_rubric` ·
`crew_squad_manifest_members.agent_slug` · `crew_squad_manifest_members.dossier_slug` ·
`crew_squad_manifest_members(recipe_slug, role)`

### Ordem topológica (CORPUS-18)

```
INSERT:  crew_visual_artifacts
      →  crew_agents · crew_dossiers
      →  crew_methods (FK → visual_artifacts)
      →  crew_recipes (FK → visual_artifacts)
      →  crew_recipe_roles · crew_recipe_phases · crew_dossier_slices
      →  crew_agent_tensions · crew_agent_methods · crew_agent_dossiers
      →  crew_squad_manifests (FK → recipes, agents, methods)
      →  crew_squad_manifest_members (FK → manifests, recipe_roles, agents, dossiers)

DELETE / DROP TABLE: exatamente o inverso.
```

Sem `DEFERRABLE INITIALLY DEFERRED`: adiar a checagem esconderia erro de ordem, que é
justamente o que a FK deve expor.

---

## Estratégia de erros

| Cenário | Tratamento | O que o operador vê |
|---|---|---|
| Frontmatter ausente/inválido | `CorpusError` no parse | `crew_data/library/agents/x.md: frontmatter ausente` |
| Campo desconhecido no frontmatter | `ValidationError` (`extra="forbid"`) | Pydantic nomeia arquivo + campo |
| Referência quebrada | `CorpusError` agregando **todas** as violações | Lista completa, não a primeira |
| Corpus vazio / diretório ausente | `CorpusError` **antes** de qualquer SQL | Ingestão aborta; banco intacto |
| Violação de FK no `INSERT` | `IntegrityError` → rollback da transação | Nome da constraint na mensagem |
| `RESTRICT` no `DELETE` | `IntegrityError` → rollback | Prova que a FK trabalhou |
| `CREW_DB_SCHEMA` ausente | `RuntimeError` no import de `models` | Comportamento atual, preservado |
| Banco fora (P3) | 503 via `_guard` | Nunca degradar em silêncio |

---

## Decisões técnicas (só as não óbvias)

| Decisão | Escolha | Racional |
|---|---|---|
| Local do parser | pacote novo `src/corpus/` | `engine/` é o caminho crítico (D1 proíbe tocar); misturar convidaria a regressão |
| Reuso de `_split_frontmatter` | **Portar, não importar** | A versão do `loader` é fail-soft por design; importá-la herdaria a leniência que CORPUS-02 proíbe |
| Engine do ingestor | síncrona (psycopg2) | CLI sem event loop; segue o precedente do `alembic/env.py`, não o do `store.py` |
| PK de artefato visual | `path` (não `filename`) | É literalmente a string guardada em `visual-artifact:` e `readout-template:` — a FK casa sem transformação |
| `visual-artifact: none` | `NULL` | String literal violaria a FK (11 dos 42 métodos) |
| `phase_id` | `Text` | O YAML traz inteiro, mas `loader.py` já estringifica; `Text` preserva a semântica |
| `min`/`max` de papel | nullable | 31 dos 34 papéis não declaram; `0` mentiria |
| Junção vs. JSON | referência → tabela; o resto → JSON | Regra única que explica por que `tensions` virou tabela e `modes` não |
| Detecção de mudança | `content_hash` por arquivo | Comparar campo a campo em 39 HTMLs e 100 arestas seria caro e frágil |
| Seed na migration | **não** (D4) | Corpus muda com frequência; snapshot congelado exigiria migration por mudança |
| FK para `squads.engine_slug` | não declarar | Exigiria alterar tabela existente e travaria o seed do front (spec: "10 tabelas sem alteração") |
| Simetria de tensões | não é constraint | As 39 arestas são simétricas hoje, mas isso não é regra declarada do corpus |

---

## Cobertura de testes — extensão da TESTING.md

`.specs/codebase/TESTING.md` **não cobre o `api-ai-squad`** (a matriz lista só `api-personas`
e `rag-pipeline-aws` no lado Python). A matriz abaixo é derivada da configuração real do app
(`pytest.ini`, `conftest.py`) e deve ser incorporada à TESTING.md.

| Camada | Tipo | Localização | Comando |
|---|---|---|---|
| `src/corpus/*` (parser, entidades, grafo) | Unit (pytest) | `tests/test_corpus_*.py` | `.venv/bin/pytest -q` |
| `src/models.py` (ORM) | Unit — metadata, sem banco | `tests/test_corpus_models.py` | `.venv/bin/pytest -q` |
| Migration + ingestão | Integration (`-m pg`) | `tests/test_pg_corpus_*.py` | `.venv/bin/pytest -m pg` |
| `src/routes/corpus.py` (P3) | Unit (TestClient) | `tests/test_routes_corpus.py` | `.venv/bin/pytest -q` |

**Parallelism Assessment**

| Tipo | Parallel-safe? | Isolamento | Evidência |
|---|---|---|---|
| corpus unit | **Sim** | sem I/O de banco; lê o `crew_data` do repo em modo leitura | `pytest.ini` sem plugin de paralelismo; testes sem fixture de banco |
| `-m pg` | **Não** | `prepared_db` faz `DROP SCHEMA crew CASCADE` num banco compartilhado | `conftest.py:114` |

Dois agentes rodando `-m pg` ao mesmo tempo derrubam o schema um do outro. Nenhuma task com
teste `-m pg` pode receber `[P]`.

**Gate Checks**

| Nível | Comando | Critério |
|---|---|---|
| Quick | `cd apps/api-ai-squad && .venv/bin/pytest -q` | diff de IDs contra o baseline de 22 falhas == vazio |
| Full (pg) | `cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://…/aira_ai_squad_test .venv/bin/pytest -m pg -q` | 0 falhas |

⚠ `AWS_SECRET_ARN=` / `AWS_SECRET_NAME=` **vazios** são obrigatórios: o secret vence a
`AI_SQUAD_TEST_DB` na resolução da URL, e sem isso a suíte aponta para o RDS de dev — onde o
`prepared_db` faria `DROP SCHEMA`. O `guard_not_rds` falha em vez de destruir, mas o gate só
roda de verdade com as duas vazias.

**Baseline**: 22 falhas pré-existentes, todas ambientais (`docs/_Testes_V1.7_*` ausente).
Lista completa na spec.
