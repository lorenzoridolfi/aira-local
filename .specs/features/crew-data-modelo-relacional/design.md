# Modelo relacional do corpus `crew_data` — Design

**Spec**: `.specs/features/crew-data-modelo-relacional/spec.md`
**Status**: Draft
**Serviço alvo**: `apps/api-ai-squad`

> **Descoberta que muda o plano:** o serviço **já tem** um pacote de corpus tipado e
> testado — `src/corpus/{entities,parser,graph}.py` (1.337 linhas) — que faz exatamente
> o parse dos arquivos de `crew_data/`, e um ingestor (`scripts/ingest_crew_data.py`)
> que os grava no schema `crew`. Este design **não reescreve nada disso**: reusa o
> parser inteiro e constrói por cima dele a camada de versionamento e o schema
> `ai_crew`. O que muda de verdade é a persistência, não a leitura.

---

## Architecture Overview

Três camadas, com a mesma fronteira que o pacote `corpus` já respeita: **o parser não
conhece SQLAlchemy**; só o ingestor junta o corpus ao banco.

```mermaid
graph TD
    subgraph disco["crew_data/ (fonte da verdade)"]
        A1[library/agents/*.md]
        A2[library/knowledge/**]
        A3[library/visual-artifacts/*.html]
        A4[engine/session-recipes/*.md]
        A5[squads/*.yaml]
        A6[squads-inprogress/*.yaml]
    end

    subgraph reuso["REUSO — src/corpus/ (intocado)"]
        P[parser.py<br/>parse_agent · parse_method · parse_dossier<br/>parse_recipe · parse_manifest · parse_visual_artifacts]
        E[entities.py<br/>14 modelos pydantic, extra=forbid]
        G[graph.py<br/>CorpusGraph — valida referências]
    end

    subgraph novo["NOVO — src/ai_crew/"]
        L[loader.py<br/>lê os DOIS squads_dir + gera templates órfãos]
        AB[absorb.py<br/>RecipeDoc + ManifestDoc → SquadDoc D2]
        V[versioning.py<br/>content_hash → draft/publish]
        VA[validators.py<br/>INV-01..INV-12]
        M[models.py<br/>AiCrewBase — 2ª MetaData]
    end

    subgraph banco["airadb"]
        S1[(schema ai_crew<br/>21 tabelas)]
        S2[(schema crew<br/>25 tabelas — intocado)]
    end

    A1 & A2 & A3 & A4 --> P
    A5 & A6 --> L
    P --> E --> G
    L --> P
    G --> AB --> V --> VA --> I[scripts/ingest_ai_crew.py]
    M --> I
    I --> S1
    S2 -.->|sem relação| S1
```

**Fluxo de uma ingestão:**

1. `loader.load_ai_crew()` varre o corpus com o parser existente, e além disso lê
   `squads/` **e** `squads-inprogress/`, marcando `origin` em cada manifesto.
2. `absorb.absorb()` funde `RecipeDoc + RecipeRoleDoc[] + RecipePhaseDoc[]` dentro de
   cada `SquadDoc`, e gera um `SquadDoc` `origin='recipe-template'` para cada receita
   sem manifesto (D2/CDR-12).
3. `CorpusGraph` valida as referências **antes** de qualquer escrita.
4. `versioning.plan()` compara `content_hash` de cada documento com a versão corrente
   no banco e decide: nada, `v1 published` (carga inicial) ou `vN+1 draft`.
5. `validators.check()` roda INV-01..INV-12 sobre o plano.
6. `ingest_ai_crew.py` aplica em **uma** transação.

---

## Code Reuse Analysis

### Componentes existentes a aproveitar

| Componente | Local | Como usar |
| --- | --- | --- |
| Parser do corpus | `src/corpus/parser.py` (721 ln) | **Importar como está.** `parse_agent`, `parse_method`, `parse_dossier`, `parse_recipe`, `parse_manifest`, `parse_visual_artifacts`, `parse_table`, `content_hash`, `split_frontmatter` cobrem 100% do parse que a spec pede |
| Entidades pydantic | `src/corpus/entities.py` (324 ln) | **Importar e estender.** Os 14 `*Doc` já têm `source_path` + `content_hash` nas raízes, `extra="forbid"` e os `Literal` de `archetype`/`kind`/`ArtifactCategory` que a spec exige em `CHECK` |
| Validação de referências | `src/corpus/graph.py` → `CorpusGraph` (`graph.py:91`) | **Importar como está.** Já cobre "referência aponta arquivo inexistente" (P1-AC8/CDR-15) |
| Padrão de schema fail-loud | `src/models.py:52-58` | **Copiar o padrão** para `AI_CREW_DB_SCHEMA` — sem default, `RuntimeError` nomeando o risco |
| Base declarativa por schema | `src/models.py:69-71` (`MetaData(schema=SCHEMA)`) | **Aplicar o mesmo padrão** numa segunda `DeclarativeBase` |
| Ambiente Alembic multi-schema | `alembic/env.py` | Já tem `include_schemas=True` e cria o schema antes de migrar — estender para os **dois** schemas |
| Diff/plano/aplicação | `scripts/ingest_crew_data.py` → `diff()`, `planejar()`, `aplicar()`, `corpus_hash()` | **Padrão a seguir, código a NÃO reusar** — a semântica é de espelho (apaga o que sumiu) e aqui é de versão (nada some). Ver TD-4 |
| Auditoria de ingestão | `crew_ingest_runs` + `auditar()` | Replicar a ideia como `ai_crew.ingest_run` |
| Fixtures de teste | `conftest.py` (`_TEST_ENV`, marker `pg`) | Adicionar `AI_CREW_DB_SCHEMA` ao `_TEST_ENV`; reusar o fixture de banco descartável |

### Pontos de integração

| Sistema | Método de integração |
| --- | --- |
| Schema `crew` (25 tabelas) | **Nenhum.** `ai_crew` é independente; nenhuma FK cruza schemas. Ver Riscos |
| Motor de sessão (`engine/loader.py`, `runner.py`, `deliverable.py`) | **Nenhum.** Mesma fronteira que o pacote `corpus` declara: `ai_crew` não entra no caminho de execução |
| `CREW_CORPUS_SOURCE` (banco × arquivos) | **Fora de escopo.** A flag despacha entre `crew` e o filesystem; `ai_crew` não é destino dela nesta feature |
| Alembic | Mesma história linear, mesma cabeça. Ver TD-3 |
| Secret Manager | `AI_CREW_DB_SCHEMA` entra no secret compartilhado, como toda env do serviço |

---

## Components

### 1. `ai_crew/models.py` — as 21 tabelas

- **Purpose**: declarar o schema `ai_crew` como ORM, isolado do `ORMBase` do serviço.
- **Location**: `apps/api-ai-squad/src/ai_crew/models.py`
- **Interfaces**:
  - `AI_CREW_SCHEMA: str` — de `AI_CREW_DB_SCHEMA`, fail-loud (padrão de `models.py:52`)
  - `class AiCrewBase(DeclarativeBase)` com `metadata = MetaData(schema=AI_CREW_SCHEMA)`
  - 6 identidades, 6 versões, 2 filhas, 7 associações — o DDL da spec, traduzido
- **Dependencies**: SQLAlchemy 2.x, env `AI_CREW_DB_SCHEMA`
- **Reuses**: o padrão inteiro de `src/models.py` (fail-loud + `MetaData(schema=…)`)

**Mixin que evita repetir 6×** o cabeçalho de versão:

```python
class _VersionMixin:
    id           = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    version      = mapped_column(Integer, nullable=False)
    status       = mapped_column(Text, nullable=False)   # 'draft' | 'published'
    content_hash = mapped_column(Text, nullable=False)
    created_at   = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    published_at = mapped_column(DateTime(timezone=True))
```

Cada versão concreta acrescenta a FK para a identidade, o `UNIQUE (<ent>_id, version)`,
o `UNIQUE (id, <ent>_id)` (alvo da FK composta do ponteiro) e o `CHECK` de coerência
`published`/`published_at`.

---

### 2. `ai_crew/loader.py` — as duas gavetas de squad

- **Purpose**: montar o `CorpusGraph` lendo `squads/` **e** `squads-inprogress/`.
- **Location**: `src/ai_crew/loader.py`
- **Interfaces**:
  - `load_ai_crew(skill_dir: str, squads_dirs: list[tuple[str, str]]) -> AiCrewBundle`
    — cada tupla é `(caminho, origin)`
- **Dependencies**: `corpus.parser`, `corpus.graph`
- **Reuses**: chama `parse_manifest` por arquivo, exatamente como `load_corpus` faz

**Por que não estender `load_corpus`:** ela recebe **um** `squads_dir`
(`parser.py:621`), é usada pelo ingestor do `crew` e por ~8 testes. Mudar a assinatura
arrastaria os dois. O loader novo replica o laço de manifestos (12 linhas) e delega
todo o resto ao `load_corpus`.

---

### 3. `ai_crew/absorb.py` — D2, a receita dentro do squad

- **Purpose**: fundir receita + manifesto num `SquadDoc`, e criar os templates órfãos.
- **Location**: `src/ai_crew/absorb.py`
- **Interfaces**:
  - `absorb(bundle: AiCrewBundle) -> list[SquadDoc]` — 12 squads (7 + 5 templates)
  - `SquadDoc(_CorpusModel)` — `ManifestDoc` + `backbone`, `readout_template`,
    `origin`, `recipe_origin`, `roles[]`, `phases[]`
- **Dependencies**: `corpus.entities`
- **Reuses**: `RecipeDoc`/`RecipeRoleDoc`/`RecipePhaseDoc` e `ManifestDoc`/`ManifestMemberDoc` como estão

**Divergência (CDR-11):** ao absorver, guarda `recipe_origin`; se dois squads da mesma
receita produzirem payloads diferentes, `absorb` levanta nomeando os campos — a receita
deixou de ser fonte única, e a divergência é o único sinal restante.

---

### 4. `ai_crew/versioning.py` — o coração de D5

- **Purpose**: decidir, por documento, entre *nada*, *publicar v1* e *criar rascunho vN+1*.
- **Location**: `src/ai_crew/versioning.py`
- **Interfaces**:
  - `plan(docs, estado_atual) -> VersionPlan` — listas `criar_publicada`, `criar_rascunho`, `inalterado`
  - `publish(conn, entidade: str, slug: str) -> None` — transição única `draft`→`published` + repontar o ponteiro
- **Dependencies**: `corpus.parser.content_hash`
- **Reuses**: o `content_hash` que o parser já calcula e grava em toda entidade-raiz

**A tabela de decisão** (uma linha por documento):

| Estado no banco | `content_hash` | Ação |
| --- | --- | --- |
| identidade não existe | — | cria identidade + `v1`; `status` conforme a tabela de D5 |
| tem publicada corrente | igual | **nada** (INV-12) |
| tem publicada corrente | diferente | cria `vN+1` `draft` |
| tem rascunho | igual ao rascunho | **nada** |
| tem rascunho | diferente | **atualiza o rascunho no lugar** (INV-08 proíbe um segundo) |
| identidade existe, arquivo sumiu | — | **nada** — preserva (premissa 7 da spec) |

---

### 5. `ai_crew/validators.py` — INV-01..INV-12

- **Purpose**: as invariantes que `CHECK`/FK não alcançam.
- **Location**: `src/ai_crew/validators.py`
- **Interfaces**: `check(plano, conn) -> list[Violation]`, uma função por invariante
- **Dependencies**: nenhuma além de SQLAlchemy Core
- **Reuses**: o formato de erro de `CorpusError` (sempre nomeia a origem)

| Invariante | Onde vive | Por quê |
| --- | --- | --- |
| INV-05 | **FK composta** `squad_expert → squad_role` | o papel existe no elenco daquela versão |
| INV-08 | **índice único parcial** `WHERE status='draft'` | um rascunho por identidade |
| INV-01..04, 06, 07 | validador | contagem, ou `kind` de outra tabela |
| INV-09 | validador | a FK garante a identidade, não o `status` |
| INV-10 | validador + `GRANT` | publicada é imutável |
| INV-11 | validador | publish gate — o alvo precisa estar publicado |
| INV-12 | `versioning.plan` | comparação com o estado anterior |

---

### 6. `scripts/ingest_ai_crew.py` — o CLI

- **Purpose**: rodar loader → absorb → plan → validate → aplicar, em uma transação.
- **Location**: `apps/api-ai-squad/scripts/ingest_ai_crew.py`
- **Interfaces**: `--dry-run`, `--skill-dir`, `--squads-dir`, `--inprogress-dir`
- **Dependencies**: engine **síncrona** (psycopg2), como `ingest_crew_data.py` — é CLI sem event loop
- **Reuses**: `build_engine()`, o formato de `relatorio()` e a ideia de `corpus_hash()`

---

### 7. Migration Alembic

- **Purpose**: criar o schema `ai_crew` e as 21 tabelas.
- **Location**: `alembic/versions/<rev>_ai_crew_schema.py`
- **Interfaces**: `upgrade()` / `downgrade()` (`DROP SCHEMA ai_crew CASCADE`)
- **Dependencies**: `alembic/env.py` alterado (TD-3)
- **Reuses**: o estilo de `d4e5f6a7b8c9_crew_corpus_tables.py` (419 ln), a migration irmã

---

## Data Models

Sketch de duas tabelas; as outras 19 seguem o mesmo par. O DDL canônico é o da spec.

```python
class Expert(AiCrewBase):
    __tablename__ = "expert"
    id   = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    slug = mapped_column(Text, nullable=False, unique=True)
    published_version_id = mapped_column(BigInteger)          # FK composta abaixo
    created_at = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    __table_args__ = (
        ForeignKeyConstraint(
            ["published_version_id", "id"],
            [f"{AI_CREW_SCHEMA}.expert_version.id", f"{AI_CREW_SCHEMA}.expert_version.expert_id"],
            ondelete="RESTRICT", use_alter=True, name="expert_published_fk",
        ),
    )

class ExpertVersion(AiCrewBase, _VersionMixin):
    __tablename__ = "expert_version"
    expert_id    = mapped_column(ForeignKey(f"{AI_CREW_SCHEMA}.expert.id", ondelete="CASCADE"), nullable=False)
    display_name = mapped_column(Text, nullable=False)
    archetype    = mapped_column(Text, nullable=False)
    description  = mapped_column(Text)
    model        = mapped_column(Text)
    tensions     = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    __table_args__ = (
        UniqueConstraint("expert_id", "version"),
        UniqueConstraint("id", "expert_id"),
        CheckConstraint("(status = 'published') = (published_at IS NOT NULL)"),
        CheckConstraint("status IN ('draft','published')"),
        CheckConstraint("archetype IN ('expert','thinking-lens','stakeholder','evaluator','synthesizer')"),
        Index("expert_one_draft", "expert_id", unique=True, postgresql_where=text("status = 'draft'")),
    )
```

`use_alter=True` é obrigatório: identidade e versão se referenciam mutuamente, e sem ele
o SQLAlchemy não consegue ordenar o `CREATE TABLE`.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| `AI_CREW_DB_SCHEMA` ausente | `RuntimeError` no import de `ai_crew/models.py` | Serviço e migration não sobem — nunca cria tabela no schema errado |
| Corpus vazio / `skill_dir` errado | `CorpusError` do `load_corpus` | Ingestão recusada. Aqui é menos grave que no `crew` (nada é apagado), mas ingerir vazio criaria 144 rascunhos falsos |
| Campo novo no corpus | `ValidationError` do pydantic (`extra="forbid"`) | Falha alta nomeando arquivo e campo — o comportamento que `entities.py` já garante |
| Referência quebrada (método/dossiê/artefato inexistente) | `CorpusGraph` levanta antes de escrever | Nada é gravado; a entidade-alvo **não** é criada por inferência (CDR-15) |
| Divergência entre squads da mesma receita | `absorb` levanta nomeando os campos | Ingestão para; CDR-11 |
| Segundo rascunho na mesma identidade | `IntegrityError` do índice parcial | Rollback da transação inteira |
| Papel fora do elenco | `IntegrityError` da FK composta | Rollback |
| Publicar com alvo em rascunho | `Violation` do INV-11, nomeando a identidade pendente | Publicação recusada; o rascunho fica |
| Mesmo `(agente, slice)` em duas linhas de dossiê | Erro explícito no ingestor | Ver TD-6 — hoje impossível, e falhar é melhor que sobrescrever `purpose` em silêncio |
| Mesmo agente duas vezes num manifesto | Erro explícito no loader | Ver TD-7 |

---

## Tech Decisions

| # | Decisão | Escolha | Racional |
| --- | --- | --- | --- |
| TD-1 | Como alojar o 2º schema | **Segunda `DeclarativeBase`** (`AiCrewBase`), não `__table_args__={"schema":…}` nas tabelas | `ORMBase.metadata` está preso a `MetaData(schema=CREW_DB_SCHEMA)` (`models.py:71`). Uma 2ª metadata mantém os dois catálogos separados e deixa o Alembic mirar `[ORMBase.metadata, AiCrewBase.metadata]` |
| TD-2 | Nome da env do schema | `AI_CREW_DB_SCHEMA`, **obrigatória, sem default** | Precedente literal de `models.py:52`: o secret é COMPARTILHADO entre apps, e uma chave sem prefixo vazaria de outro serviço. Sem default porque criar tabela no schema errado é silencioso e destrutivo |
| TD-3 | Alembic: história única ou branch | **Única**, com `env.py` criando os dois schemas e um `include_object` que só aceita `{crew, ai_crew}` | Duas cabeças exigiriam `alembic upgrade heads` em todo lugar (entrypoint, CI, `migrate.mjs`). O `include_object` é necessário porque `include_schemas=True` já está ligado e o autogenerate enxergaria o `ai_squad` do legado como "tabela a remover" |
| TD-4 | Semântica da ingestão | **Versão, não espelho** | `ingest_crew_data.py` apaga o que sumiu da fonte — correto lá, proibido aqui: `published` é imutável (INV-10) e a premissa 7 preserva a identidade. Por isso o código de `diff/aplicar` é **padrão a imitar, não módulo a importar** |
| TD-5 | Fronteira do parser | `src/corpus/` fica **intocado** | O pacote declara "NADA aqui importa SQLAlchemy". Quebrar isso arrastaria ~20 testes de corpus e o ingestor do `crew` |
| TD-6 | `purpose` do dossiê | Desnormalizado da **linha** para cada **slice** dela | A tabela `## Seus dossiês` tem **45 linhas** que produzem **9** pares `(agente, dossiê)` e **53** pares `(agente, slice)`, hoje todos distintos. `AgentDossierBinding` usa `(agent, ordinal)` justamente porque 4 agentes repetem o mesmo dossiê em linhas diferentes. Se um slice aparecer em duas linhas do mesmo agente, a PK colidiria — o ingestor **falha alto** em vez de sobrescrever |
| TD-7 | PK de `squad_expert` | `(squad_version_id, expert_id)` | Verificado nos 7 manifestos: nenhum agente aparece duas vezes no mesmo squad. `ManifestMemberDoc` usa `(manifest, ordinal)` porque o **papel** repete (`panelist` ×6) — o **agente**, não. Validador falha alto se o corpus mudar |
| TD-8 | Publicação | Ato **explícito**, fora do ingestor (`versioning.publish`) | O ingestor só cria `v1` publicada na carga inicial (P5-AC1) e rascunhos daí em diante. Publicar automaticamente tornaria toda edição de arquivo um deploy de conteúdo |
| TD-9 | Templates de receita órfã | Gerados **em memória** a partir do `RecipeDoc` | Criar 5 `.yaml` no disco mudaria o corpus, que é fonte de outro motor. CDR-12 é um fato do banco, não do filesystem |
| TD-10 | Engine do CLI | **Síncrona (psycopg2)** | Mesmo precedente de `ingest_crew_data.py` e `alembic/env.py`: a ponte `db_call` do `db.py` exige o `APP_LOOP` do ASGI vivo |

---

## Riscos

| Risco | Evidência | Mitigação |
| --- | --- | --- |
| **Duas representações do mesmo corpus** no `airadb` (`crew` com 25 tabelas e `ai_crew` com 21) podem divergir | Medido no RDS de dev em 2026-08-31 | Fora do escopo da spec (premissa 4), mas o design mantém `ai_crew` **fora** do caminho de execução — nenhum consumidor lê os dois. Decidir substituição/coexistência antes do deploy em homolog |
| Autogenerate do Alembic propondo `DROP` das tabelas do `ai_squad` legado | `env.py` já usa `include_schemas=True` com uma metadata só | `include_object` restrito a `{crew, ai_crew}` — TD-3. Testar com `alembic revision --autogenerate` num banco descartável e conferir que o diff sai vazio |
| FK circular identidade ↔ versão travando o `CREATE TABLE` | Padrão conhecido do SQLAlchemy | `use_alter=True` nas 6 FKs de ponteiro; a migration emite os `ALTER TABLE` depois |
| `search_path` confundindo `ai_crew` com `crew`/`ai_squad` | Os três nomes são próximos (D4) | Qualificar sempre o schema; nenhuma consulta do design depende de `search_path` |
| Contagens da spec envelhecerem | Os comentários de `entities.py` já dizem "22 agentes", "rubric(1)" — hoje são 23 e 2 | Os números viram **teste**, não comentário: um teste de carga assertando 23/43/1/26/39/12 e 144 versões quebra quando o corpus muda, e a quebra é a notificação |

---

## Estratégia de teste

Baseline medido agora, no worktree limpo (`.venv/bin/pytest -q`):

```
2 failed, 1343 passed, 241 skipped em 48,75s
```

As 2 falhas são `tests/v2/test_config_ancoras.py` (âncoras de diretório) — **pré-existentes
e sem relação com corpus**. O gate default é, na prática, verde para esta feature.
⚠️ `TESTING.md:21` ainda registra "771 passed, medido 2026-08-04" — está desatualizado.

| Camada | Arquivo novo | Marker | O que prova |
| --- | --- | --- | --- |
| Loader + absorção | `tests/test_ai_crew_absorb.py` | — | 12 squads, `origin` correto, 38 roles, 62 phases, divergência detectada |
| Versionamento (puro) | `tests/test_ai_crew_versioning.py` | — | a tabela de decisão de `plan()`, célula a célula |
| Invariantes (puro) | `tests/test_ai_crew_validators.py` | — | INV-01..04, 06, 07, 09, 11, 12 reprovam a linha proibida |
| Metadata sem banco | `tests/test_ai_crew_models.py` | — | 21 tabelas, todas em `ai_crew`, PKs e FKs conforme o DDL |
| Schema real | `tests/test_pg_ai_crew_schema.py` | `pg` | migration sobe e desce; INV-05 e INV-08 dão `IntegrityError` |
| Carga completa | `tests/test_pg_ai_crew_ingest.py` | `pg` | 144 versões, 134/10 published/draft, as 7 arestas em 31/105/53/9/31/6/7; rodar 2× não versiona |
| Consulta inversa | `tests/test_pg_ai_crew_inversa.py` | `pg` | `method → experts` reproduz `SKILLS-MAP.md` sem tê-lo lido |

Os `-m pg` seguem o ritual já documentado em `TESTING.md:53` (banco descartável, o
conftest **recusa** host RDS).

---

## O que este design NÃO resolve

- **Quem consome `ai_crew`.** Não há rota, nem leitura pelo motor. A feature entrega o
  modelo e a ingestão; expor é outra feature.
- **Publicação pela UI.** `versioning.publish` é função de biblioteca; quem a chama
  (CLI, rota, permissão) está fora de escopo — premissa 8 da spec.
- **Migração do `crew` para `ai_crew`.** Nada é copiado de um para o outro.
- **Snapshot de execução.** A aresta versionada é fiel na lista, não no conteúdo do
  alvo — premissa 6 da spec.
