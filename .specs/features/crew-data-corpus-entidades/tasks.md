# crew-data-corpus-entidades — Tasks

**Design**: `.specs/features/crew-data-corpus-entidades/design.md`
**Status**: Done — T1 a T11 concluídas em 2026-07-26, branch `feat/crew-corpus-entidades`
**Escopo**: P1 (MVP) — CORPUS-01 a 10, 13, 15 a 19. P3 (rotas, drift) fora deste plano.

---

## Execution Plan

### Fase 1 — Fundação (paralelo)

Arquivos distintos, sem dependência entre si.

```
T1 [P]  src/corpus/entities.py
T2 [P]  src/corpus/parser.py (primitivas)
```

### Fase 2 — Parse e ORM (uma trilha sequencial + uma paralela)

`T3 → T4 → T5 → T6` compartilham `src/corpus/*` e correm em série.
`T7` toca só `src/models.py` e corre em paralelo à trilha.

```
        ┌─────────────────────────────────────────┐
T1 ─────┼──→ T3 ──→ T4 ──→ T5 ──→ T6              │
T2 ─────┘                                          │
                                                   │
T1 ──────────→ T7 [P] ─────────────────────────────┘
```

### Fase 3 — Schema

```
T7 ──→ T8
```

### Fase 4 — Ingestão (sequencial — testes `-m pg`)

```
T6 ─┐
    ├──→ T9 ──→ T10
T8 ─┘
```

### Fase 5 — Documentação

```
T10 ──→ T11
```

---

## Task Breakdown

### ✅ T1: Entidades Pydantic do corpus [P]

**What**: Os 14 modelos Pydantic que representam o corpus, com `extra="forbid"` em todos, mais a exceção `CorpusError`.
**Where**: `src/corpus/entities.py` (novo), `src/corpus/__init__.py` (novo)
**Depends on**: None
**Reuses**: convenções de `src/engine/models.py` (docstring por campo declarando a origem no documento)
**Requirement**: CORPUS-01, CORPUS-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] 14 modelos definidos: `VisualArtifactDoc`, `AgentDoc`, `AgentTension`, `AgentMethodBinding`, `AgentDossierBinding`, `MethodDoc`, `DossierDoc`, `DossierSliceDoc`, `RecipeDoc`, `RecipeRoleDoc`, `RecipePhaseDoc`, `ManifestDoc`, `ManifestMemberDoc`, `IngestRun`
- [x] `model_config = ConfigDict(extra="forbid")` em **todos** os 14
- [x] `RecipePhaseDoc` tem o campo `slots` (o que o `RecipePhase` do motor não tem)
- [x] `RecipePhaseDoc.participants` normaliza `str` → `list[str]` via validator
- [x] `RecipeRoleDoc.min_count`/`max_count` são `int | None` (nunca `0` como default)
- [x] `MethodDoc.visual_artifact_path` é `str | None` — `"none"` vira `None` no validator
- [x] `AgentDoc` documenta que `model` e `persona` são campos sensíveis (nunca serializados a cliente)
- [x] `CorpusError` definida, carregando `origin` (arquivo) e `field`
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: baseline 278 passed + novos testes de T1 passam; diff de IDs de falha contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_entities.py
# esperado: campo extra levanta ValidationError; participants:"all" → ["all"]; visual-artifact "none" → None
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): entidades pydantic do corpus crew_data`

---

### ✅ T2: Primitivas de parse [P]

**What**: As funções de baixo nível do parser: separação de frontmatter fail-loud, extração de tabela markdown de prosa, primeiro heading e hash de conteúdo.
**Where**: `src/corpus/parser.py` (novo)
**Depends on**: None
**Reuses**: lógica de `_split_frontmatter` (`src/engine/loader.py:31`) e `_first_heading` (`:41`) — **portadas e endurecidas**, não importadas (a versão do motor é fail-soft por design)
**Requirement**: CORPUS-02

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `split_frontmatter(text, *, origin)` levanta `CorpusError` quando não há `---` ou o YAML é inválido (o `loader.py` devolve `{}` e segue — divergência deliberada)
- [x] `parse_table(body, heading, *, columns, origin)` recorta a seção entre `## {heading}` e o próximo `## `, descarta cabeçalho e separador, e devolve `list[dict]`
- [x] `parse_table` extrai o slug da primeira célula entre crases; célula sem crase levanta `CorpusError`
- [x] `parse_table` devolve `[]` quando a seção existe mas não tem linha de dado (5 agentes stakeholder)
- [x] `parse_table` levanta quando a seção **não existe** e o chamador a exigiu
- [x] `first_heading(body)` devolve o `# Título` ou `""`
- [x] `content_hash(path)` devolve SHA-256 hex
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_parser_primitives.py
# esperado: markdown sem frontmatter → CorpusError nomeando o arquivo
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): primitivas de parse do corpus (frontmatter fail-loud + tabela de prosa)`

---

### ✅ T3: Parse de agentes, métodos e dossiês

**What**: `parse_agent`, `parse_method`, `parse_dossier` — inclui as duas tabelas de prosa do agente (`## Seus instrumentos`, `## Seus dossiês`) e o mapeamento `visual-artifact: none` → `None`.
**Where**: `src/corpus/parser.py` (modificar)
**Depends on**: T1, T2
**Reuses**: `parse_table` e `split_frontmatter` de T2
**Requirement**: CORPUS-03, CORPUS-19

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `parse_agent` produz `AgentDoc` + `list[AgentMethodBinding]` + `list[AgentDossierBinding]` + `list[AgentTension]`
- [x] Agente com `methods: false` produz lista de instrumentos vazia **sem erro** (5 stakeholders)
- [x] `AgentDossierBinding` preserva **linhas repetidas do mesmo dossiê** com `ordinal` (4 agentes; 11 linhas / 6 pares) — não deduplica
- [x] Nome do agente vem do `# Título`, com fallback para `name:` do frontmatter
- [x] `parse_method` mapeia `visual-artifact: none` → `None` (11 dos 42)
- [x] `parse_dossier` exige `INDEX.md` na pasta (sem ele, `CorpusError`) e ordena as slices com `INDEX` fora
- [x] Tensão de um agente consigo mesmo levanta `CorpusError`
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_parse_library.py
# esperado: analista-de-mercado → 7 instrumentos e 2 linhas de dossiê (mesmo slug, ordinais 0 e 1)
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): parse de agentes, métodos e dossiês do corpus`

---

### ✅ T4: Parse de receitas, manifestos e artefatos visuais

**What**: `parse_recipe` (papéis + fases), `parse_manifest` (membros + quality_gate) e `parse_visual_artifact` (HTML + `.context.json` + categoria).
**Where**: `src/corpus/parser.py` (modificar)
**Depends on**: T3
**Reuses**: `split_frontmatter` de T2; formato de `yaml.safe_load` já usado em `loader.load_squad`
**Requirement**: CORPUS-03, CORPUS-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `parse_recipe` produz `RecipeDoc` + 34 papéis + 53 fases no corpus atual
- [x] Fase preserva `slots` (1 ocorrência em `ideation-workshop`) — o campo que o motor descarta hoje
- [x] `participants: all` (string) vira `["all"]`
- [x] `phase_id` é string, como o `loader.py` já faz (`str(p["id"])`)
- [x] `parse_manifest` produz `ManifestDoc` + membros com `ordinal`; papel repetido (`panelist` ×3) não colide
- [x] Manifesto YAML inválido levanta `CorpusError` — divergindo do `loader.list_squads`, que engole com `except Exception: continue`
- [x] `parse_visual_artifact` classifica em `method` / `readout` / `partial`; os 7 readouts carregam o `.context.json` irmão
- [x] `.context.json` sem `.html` irmão (ou vice-versa) levanta `CorpusError`
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_parse_engine.py
# esperado: ideation-workshop fase 2 tem slots preservado; crisis-committee tem 3 membros com role "panelist"
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): parse de receitas, manifestos e artefatos visuais`

---

### ✅ T5: Grafo do corpus com validação referencial

**What**: `CorpusGraph` (agregado das 14 coleções) e `validate()` que reporta **todas** as violações de referência de uma vez.
**Where**: `src/corpus/graph.py` (novo)
**Depends on**: T3, T4
**Reuses**: as entidades de T1
**Requirement**: CORPUS-04, CORPUS-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `validate()` cobre as 10 relações: agente→método, agente→dossiê, agente↔agente, membro→agente, membro→papel-da-receita, manifesto→receita, manifesto→synthesizer, manifesto→rubrica, método→artefato-visual, receita→readout
- [x] Participante/tarefa de fase fora de `roles[]` só é aceito na allowlist `all`, `orchestrator`, `orchestrator_auto`
- [x] `validate()` acumula **todas** as violações e levanta uma `CorpusError` com a lista, não a primeira
- [x] Cada violação nomeia arquivo de origem, campo e slug
- [x] `methods/INDEX.md` é usado como oráculo: divergência entre o `visual-artifact`/`modes` do card e a linha do índice é violação (CORPUS-13)
- [x] `counts()` devolve o dicionário por família
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_graph.py
# esperado: corpus real valida limpo; mutar 1 slug de agente em manifesto → CorpusError nomeando arquivo+campo
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): grafo do corpus com validação referencial fail-loud`

---

### ✅ T6: `load_corpus()` e prova das contagens

**What**: A função de entrada que varre `CREW_SKILL_DIR` + `SQUADS_DIR` e devolve um `CorpusGraph` validado, com o teste que fixa as contagens do corpus real.
**Where**: `src/corpus/parser.py` (modificar — `load_corpus`)
**Depends on**: T5
**Reuses**: `config.CREW_SKILL_DIR` e `config.SQUADS_DIR` (mesmas âncoras do motor — não inventar caminho)
**Requirement**: CORPUS-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `load_corpus(skill_dir, squads_dir)` devolve `CorpusGraph` já validado
- [x] Diretório ausente ou corpus vazio levanta `CorpusError` (guarda contra `CREW_SKILL_DIR` errado apagar o banco depois)
- [x] Teste fixa as raízes: **22** agentes, **9** receitas, **42** métodos, **1** dossiê, **7** slices, **39** artefatos visuais, **6** manifestos
- [x] Teste fixa as arestas: **100** agente→método, **11** agente→dossiê, **39** tensões, **34** papéis, **53** fases, **24** membros
- [x] Nenhum arquivo do corpus é descartado em silêncio (o teste compara com a contagem de arquivos em disco)
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_load.py
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): load_corpus com contagens do crew_data fixadas em teste`

---

### ✅ T7: Classes ORM das 14 tabelas [P]

**What**: As 14 classes `Crew*ORM` no fim de `src/models.py`, com PK, FK, UNIQUE e CHECK declarados na metadata, mais a nota de convenção no docstring do módulo.
**Where**: `src/models.py` (modificar)
**Depends on**: T1
**Reuses**: `ORMBase` e `SCHEMA` do próprio módulo; convenções de tipo já documentadas no docstring
**Requirement**: CORPUS-06, CORPUS-15, CORPUS-17

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] 14 classes ORM criadas, todas herdando `ORMBase` (schema vem de `CREW_DB_SCHEMA`)
- [x] PKs conforme o design — incluindo `(agent_slug, ordinal)` em `crew_agent_dossiers` e `(manifest_slug, ordinal)` em `crew_squad_manifest_members`
- [x] Todas as FKs do design declaradas com `ondelete=` explícito (CASCADE / RESTRICT)
- [x] `UNIQUE(slug, recipe_slug)` em `crew_squad_manifests` (alvo da FK composta)
- [x] FK composta `(recipe_slug, role)` → `crew_recipe_roles` declarada via `ForeignKeyConstraint`
- [x] CHECKs: arquétipo, categoria de artefato visual, tensão não-reflexiva
- [x] Constraints nomeadas no padrão `pk_`/`fk_`/`uq_`/`ck_`; índices em `ix_{schema}_{tabela}_{coluna}`
- [x] Docstring do módulo ganha a nota: **este bloco tem FK reais; as 10 tabelas anteriores não**
- [x] Teste verifica pela metadata (sem banco): 14 tabelas, PK em todas, e a lista de FKs com o `ondelete` esperado
- [x] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [x] Test count: diff de IDs contra o baseline de 22 == vazio

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_corpus_models.py
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): ORM das 14 tabelas crew_* com PK e FK reais`

---

### ✅ T8: Migration das 14 tabelas

**What**: A revisão Alembic `d4e5f6a7b8c9` que cria as 14 tabelas **vazias** com todas as constraints, e o `downgrade` que as derruba em ordem topológica inversa.
**Where**: `alembic/versions/d4e5f6a7b8c9_crew_corpus_tables.py` (novo)
**Depends on**: T7
**Reuses**: cabeçalho e helper `_ix` de `alembic/versions/b2c3d4e5f6a7_catalog_tables_and_seed.py`
**Requirement**: CORPUS-07, CORPUS-15, CORPUS-16, CORPUS-18, CORPUS-19

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `down_revision = "c3d4e5f6a7b8"` (a `head` atual) e `revision = "d4e5f6a7b8c9"` — id verificado como livre em `alembic/versions/` deste app em 2026-07-26
- [x] `_SCHEMA` do env com `RuntimeError` se vazio, como nas migrations anteriores
- [x] 14 `create_table` em ordem topológica, todas com `schema=_SCHEMA`
- [x] Tabelas criadas **vazias** — sem seed (D4)
- [x] `downgrade` derruba as 14 na ordem inversa, sem `DROP` bloqueado por FK
- [x] `upgrade` não altera nenhuma das 10 tabelas existentes, e **nenhuma FK nova aponta para elas**
- [x] Teste `-m pg`: `information_schema.table_constraints` mostra PK nas 14 e a lista completa de FKs com o `delete_rule` esperado
- [x] Teste `-m pg`: `INSERT` de membro com papel inexistente na receita é **recusado pelo banco**
- [x] Teste `-m pg`: `DELETE` de método referenciado é recusado por RESTRICT; `DELETE` de receita remove papéis e fases por CASCADE
- [x] Teste `-m pg`: `upgrade head` → `downgrade -1` → `upgrade head` roda limpo
- [x] Gate check passa: `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/bin/pytest -m pg -q`

**Verify**:
```bash
cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://…/aira_ai_squad_test .venv/bin/pytest -m pg -q tests/test_pg_corpus_schema.py
```

**Tests**: integration (`-m pg`) · **Gate**: full
**Commit**: `feat(api-ai-squad): migration das tabelas crew_* do corpus com PK/FK`

⚠ **Não paralelizável**: `prepared_db` faz `DROP SCHEMA crew CASCADE`. Dois agentes com `-m pg` simultâneos se destroem.

---

### ✅ T9: Plano de mudanças do ingestor (`--dry-run`)

**What**: O núcleo de diff do ingestor: lê o corpus, lê o estado do banco e calcula o plano (`inseridos` / `atualizados` / `inalterados` / `removidos`) por família, sem escrever nada.
**Where**: `scripts/ingest_crew_data.py` (novo)
**Depends on**: T6, T8
**Reuses**: `corpus.load_corpus` (T6); `settings.sync_database_url` (engine síncrona, como o `alembic/env.py`)
**Requirement**: CORPUS-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] CLI aceita `--dry-run`, `--skill-dir`, `--squads-dir` (defaults de `config.CREW_SKILL_DIR` / `config.SQUADS_DIR`)
- [x] Diff por `content_hash`: linha inalterada não entra em `atualizados`
- [x] Entidade em disco e ausente no banco → `inseridos`; no banco e ausente em disco → `removidos`
- [x] `--dry-run` imprime o relatório e **não emite nenhum INSERT/UPDATE/DELETE**
- [x] Validação de T5 roda **antes** de qualquer acesso de escrita ao banco
- [x] Corpus vazio/diretório ausente aborta antes de tocar o banco
- [x] Teste `-m pg`: contra banco vazio, `--dry-run` reporta os totais de T6 como `inseridos` e o banco continua vazio
- [x] Gate check passa: `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/bin/pytest -m pg -q`

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/python scripts/ingest_crew_data.py --dry-run
# esperado: 22/9/42/1/7/39/6 raízes + 100/11/39/34/53/24 arestas em "inseridos"; 0 escritas
```

**Tests**: integration (`-m pg`) · **Gate**: full
**Commit**: `feat(api-ai-squad): ingestor do corpus — plano de mudanças e --dry-run`

⚠ **Não paralelizável** (teste `-m pg`).

---

### ✅ T10: Aplicação do plano, transação e auditoria

**What**: A escrita do ingestor: aplica o plano em ordem topológica dentro de **uma** transação, grava a linha de auditoria em `crew_ingest_runs` e prova idempotência.
**Where**: `scripts/ingest_crew_data.py` (modificar)
**Depends on**: T9
**Reuses**: o plano de T9; ordem topológica documentada no design
**Requirement**: CORPUS-09, CORPUS-10, CORPUS-18

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] Inserção segue a ordem topológica do design; remoção e `DROP` na ordem inversa
- [x] Sem `SET CONSTRAINTS DEFERRED` — erro de ordem deve aparecer, não ser mascarado
- [x] Tudo numa transação: qualquer falha faz rollback e o banco fica **exatamente** como estava
- [x] `crew_ingest_runs` recebe uma linha por execução (início, fim, diretórios, totais, status, erro)
- [x] Execução com falha grava `status="error"` — a auditoria não pode registrar só os sucessos
- [x] Teste `-m pg`: 1ª execução popula tudo; 2ª execução reporta **0 inseridos, 0 atualizados, 0 removidos**
- [x] Teste `-m pg`: alterar 1 arquivo do corpus atualiza **só** a linha correspondente
- [x] Teste `-m pg`: remover 1 arquivo do corpus remove a linha e contabiliza em `removidos`
- [x] Teste `-m pg`: consulta com `JOIN` responde "métodos do `pesquisador-de-design` com artefato visual"
- [x] Gate check passa: `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/bin/pytest -m pg -q`

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/python scripts/ingest_crew_data.py && \
  .venv/bin/python scripts/ingest_crew_data.py
# esperado na 2ª: todas as famílias com 0 inseridos / 0 atualizados / 0 removidos
```

**Tests**: integration (`-m pg`) · **Gate**: full
**Commit**: `feat(api-ai-squad): ingestão idempotente do corpus com transação única e auditoria`

⚠ **Não paralelizável** (teste `-m pg`).

---

### ✅ T11: Registrar o api-ai-squad na TESTING.md

**What**: Acrescentar à matriz de cobertura, ao Parallelism Assessment e aos Gate Checks as linhas do `api-ai-squad` — hoje o app não aparece em nenhuma das três tabelas.
**Where**: `.specs/codebase/TESTING.md` (modificar)
**Depends on**: T10
**Reuses**: a matriz derivada em `design.md` → "Cobertura de testes"
**Requirement**: — (dívida de documentação descoberta no design)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] Linha do `api-ai-squad` na tabela de Frameworks, com o baseline de 22 falhas ambientais anotado
- [x] Camadas `src/corpus/*`, `src/models.py`, migration+ingestão e rotas na Test Coverage Matrix
- [x] Parallelism Assessment registra que `-m pg` **não** é paralelo-seguro (`prepared_db` faz `DROP SCHEMA`)
- [x] Gate Checks documenta as duas variáveis vazias obrigatórias (`AWS_SECRET_ARN=` / `AWS_SECRET_NAME=`) e por quê
- [x] Nenhuma linha de outro app alterada

**Verify**: `git diff .specs/codebase/TESTING.md` mostra só adições referentes ao `api-ai-squad`.

**Tests**: none · **Gate**: none (documentação)
**Commit**: `docs(specs): registra api-ai-squad na matriz de testes`

---

## Parallel Execution Map

```
Fase 1 (paralelo):
  ├── T1 [P]  entities.py
  └── T2 [P]  parser.py (primitivas)

Fase 2 (trilha sequencial + 1 paralela):
  T1, T2 → T3 → T4 → T5 → T6     (todos em src/corpus/ — arquivo compartilhado)
  T1 ─────→ T7 [P]                (só src/models.py)

Fase 3:
  T7 → T8                          (-m pg — nunca paralelo)

Fase 4:
  T6, T8 → T9 → T10                (-m pg — nunca paralelo)

Fase 5:
  T10 → T11                        (documentação)
```

**Por que T3–T6 não são `[P]`**: todos modificam `src/corpus/parser.py` ou dependem do seu
estado. Sub-agentes paralelos no mesmo arquivo se sobrescrevem.

**Por que T8–T10 não são `[P]`**: os testes `-m pg` usam `prepared_db`, que faz
`DROP SCHEMA crew CASCADE` num banco compartilhado. O gargalo é o teste, não o código.

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 arquivo, 1 conceito (entidades) | ✅ Granular |
| T2 | 4 funções primitivas, 1 arquivo, coesas | ✅ Granular |
| T3 | 3 parsers da mesma família (library) | ✅ Granular |
| T4 | 3 parsers da mesma família (engine + manifests) | ✅ Granular |
| T5 | 1 arquivo, 1 conceito (grafo + validação) | ✅ Granular |
| T6 | 1 função + prova de contagens | ✅ Granular |
| T7 | 1 arquivo (append), 1 conceito (ORM) | ✅ Granular |
| T8 | 1 migration | ✅ Granular |
| T9 | 1 arquivo, fase de leitura/diff | ✅ Granular |
| T10 | mesmo arquivo, fase de escrita | ✅ Granular |
| T11 | 1 documento | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends on (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | raiz da Fase 1 | ✅ Match |
| T2 | None | raiz da Fase 1 | ✅ Match |
| T3 | T1, T2 | `T1, T2 → T3` | ✅ Match |
| T4 | T3 | `T3 → T4` | ✅ Match |
| T5 | T3, T4 | `T4 → T5` (T3 transitivo via T4) | ✅ Match |
| T6 | T5 | `T5 → T6` | ✅ Match |
| T7 | T1 | `T1 → T7 [P]` | ✅ Match |
| T8 | T7 | `T7 → T8` | ✅ Match |
| T9 | T6, T8 | `T6, T8 → T9` | ✅ Match |
| T10 | T9 | `T9 → T10` | ✅ Match |
| T11 | T10 | `T10 → T11` | ✅ Match |

Tarefas `[P]` (T1, T2, T7) não dependem umas das outras e tocam arquivos distintos
(`entities.py`, `parser.py`, `models.py`). ✅

---

## Test Co-location Validation

Matriz de referência: `design.md` → "Cobertura de testes" (extensão da TESTING.md, que hoje
**não cobre o api-ai-squad**).

| Task | Camada criada/modificada | Matriz exige | Task declara | Status |
|---|---|---|---|---|
| T1 | `src/corpus/entities.py` | unit | unit | ✅ OK |
| T2 | `src/corpus/parser.py` | unit | unit | ✅ OK |
| T3 | `src/corpus/parser.py` | unit | unit | ✅ OK |
| T4 | `src/corpus/parser.py` | unit | unit | ✅ OK |
| T5 | `src/corpus/graph.py` | unit | unit | ✅ OK |
| T6 | `src/corpus/parser.py` | unit | unit | ✅ OK |
| T7 | `src/models.py` (ORM) | unit (metadata, sem banco) | unit | ✅ OK |
| T8 | migration | integration (`-m pg`) | integration | ✅ OK |
| T9 | `scripts/ingest_crew_data.py` | integration (`-m pg`) | integration | ✅ OK |
| T10 | `scripts/ingest_crew_data.py` | integration (`-m pg`) | integration | ✅ OK |
| T11 | documentação | none | none | ✅ OK |

Nenhuma task produz código não verificado. As constraints criadas em T8 são provadas **na
própria T8** (`information_schema` + tentativas de violação), não deferidas.

---

## Fora deste plano

| Requisito | História | Por quê ficou de fora |
|---|---|---|
| CORPUS-11, CORPUS-12 | P3 — rotas `GET /squad/corpus/*` | Bloqueado por decisão de exposição: `/squad/*` está aberto na internet sem auth |
| CORPUS-14 | P3b — teste de drift banco × filesystem | Depende de a ingestão estar em uso; vale como feature seguinte junto do cutover do motor |

---

## Pré-execução: ferramentas por task

Nenhuma task precisa de MCP ou Skill — é Python, SQLAlchemy e Alembic dentro de um app já
mapeado. Se preferir, `codenavi` pode ser usada nas tasks de parse (T3, T4) para localizar
padrões no corpus, mas não é necessária: o mapeamento fonte→entidade já está fechado na spec.

**Confirme antes de eu iniciar T1** se quer alguma ferramenta específica em alguma task.
