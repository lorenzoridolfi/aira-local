# Modelo relacional do corpus `crew_data` — Tasks

**Design**: `.specs/features/crew-data-modelo-relacional/design.md`
**Spec**: `.specs/features/crew-data-modelo-relacional/spec.md`
**Status**: T0–T15 ✅ · **carga do RDS de dev ✅ aplicada e verificada em 2026-09-01** (145 identidades / 145 versões — 135 `published`, 10 `draft`) · falta 🔴 **T16** (bloqueio URGENTE) e 🔴 **T17** (homolog/prod — sem acesso)
**Serviço**: `apps/api-ai-squad`
**Branch**: `feat/ai-crew-corpus-versionado`

---

## Gate checks desta feature

| Nível | Comando | Baseline |
| --- | --- | --- |
| **quick** | `cd apps/api-ai-squad && .venv/bin/pytest -q` | **2 failed, 1343 passed, 241 skipped** (medido 2026-08-31). As 2 são `tests/v2/test_config_ancoras.py` — pré-existentes |
| **full (pg)** | `cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/bin/pytest -m pg -q` | **59 failed, 182 passed, 1345 deselected** (medido 2026-08-31, 2 rodadas idênticas). IDs em `scratchpad/baseline_pg.txt` |

⚠️ As duas envs **vazias** são obrigatórias: o secret vence a `AI_SQUAD_TEST_DB` e a suíte
apontaria para o RDS de dev, onde o fixture faz `DROP SCHEMA … CASCADE`.

⚠️ `-m pg` **não é parallel-safe** (`TESTING.md` — banco compartilhado, `prepared_db` derruba
o schema). Nenhuma task com `Tests: integration` leva `[P]`, e **nunca** rodar dois `-m pg`
simultâneos.

---

## Execution Plan

### Fase 0: Baseline (sequencial, bloqueante)

```
T0
```

### Fase 1: Fundação (paralela — arquivos distintos)

```
T0 ──┬──→ T1 [P]  (ai_crew/models.py — base)
     └──→ T2 [P]  (ai_crew/entities.py — SquadDoc)
```

### Fase 2: Tabelas + leitura do corpus (paralela)

```
T1 ──→ T3 [P]   (12 tabelas identidade+versão)
T2 ──┬→ T4 [P]  (loader.py)
     └→ T5 [P]  (absorb.py)
```

### Fase 3: Associações + regras (paralela)

```
T3 ──→ T6 [P]   (9 tabelas filhas+associações)
T2 ──→ T7 [P]   (versioning.plan)
```

### Fase 4: Infra de banco (sequencial — mesmo alvo)

```
T6 ──→ T8 ──→ T9 ──→ T10
       conftest  env.py  migration
```

### Fase 5: Validadores e ingestão (sequencial)

```
T6, T10 ──→ T11 (validators) ──→ T12 (ingestor + carga real)
T4, T5, T7 ──────────────────────↗
```

### Fase 6: Publicação e aceite (sequencial)

```
T12 ──→ T13 (publish) ──→ T14 (consulta inversa) ──→ T15 (docs)
```

### Fase 7: Bloqueio de deploy (fora do código)

```
T16 (env no Secret Manager)
```

---

## Decisões de execução (confirmadas com o usuário)

| Ponto | Decisão |
| --- | --- |
| Baseline do `-m pg` (T0) | **Eu subo o container** (`docker compose up -d`), crio `aira_ai_squad_test` e meço. T0 deixa de ser bloqueio externo |
| Skill nas tasks de código | **`coding-guidelines`** — as 9 tasks marcadas já a trazem |
| `codenavi` | **Não** — o design já mapeou o reuso (`src/corpus/`, `ingest_crew_data.py`); investigar de novo custaria contexto sem ganho |
| Sub-agentes nas tasks `[P]` | **Não** — execução direta. As marcações `[P]` seguem valendo como mapa de dependência e como o que **pode** ser feito fora de ordem, não como fan-out de agentes |

---

## Task Breakdown

### T0: Medir o baseline do `-m pg` ✅ FEITO

**Resultado (2026-08-31):** `59 failed, 182 passed` — bate exatamente com a memória do
projeto (as 59 são pré-existentes, corpus de julho cravado em contador). O número "7" de
2026-07-26 era o desatualizado. Duas rodadas deram o mesmo conjunto de IDs.

| Arquivo | Falhas |
| --- | --- |
| `tests/test_pg_corpus_paridade.py` | 25 |
| `tests/test_api_flow.py` | 13 |
| `tests/test_pg_loader.py` | 9 |
| `tests/test_pg_corpus_ingest.py` | 6 |
| `tests/test_pg_store_corpus.py` | 3 |
| `tests/test_create_idempotency.py` | 3 |

Container `aira-postgres` no ar; `aira_ai_squad_test` já existia (o init de bancos do
volume o cria).

**Definição original (cumprida):**

### T0 — o que era pedido

**What**: subir o Postgres descartável e registrar o resultado atual de `-m pg` neste arquivo.
**Where**: `.specs/features/crew-data-modelo-relacional/tasks.md` (tabela de gate)
**Depends on**: None
**Reuses**: ritual de `TESTING.md:53`
**Requirement**: pré-condição de CDR-01..CDR-30

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Container `aira-postgres` no ar (`nc -z localhost 5432` responde — medido **INATIVO** em 2026-08-31)
- [ ] Banco `aira_ai_squad_test` existe
- [ ] Comando `full (pg)` rodado e a linha final colada na tabela de gate acima
- [ ] Se houver falhas, os **IDs** ficam listados aqui — são o baseline, não regressão

**Tests**: none (é medição)
**Gate**: none

**Verify**: `.venv/bin/pytest -m pg -q 2>&1 | tail -3`

> ⚠️ **Por que é bloqueante:** minha memória do projeto tem dois números contraditórios para
> este gate (7 falhas em 2026-07-26, 59 em outra anotação) e **nenhum foi re-medido**. Sem o
> baseline, qualquer `FAILED` das tasks `-m pg` é indistinguível de regressão.

---

### T1: Base ORM do schema `ai_crew` [P]

**What**: `AiCrewBase` com metadata própria, guarda fail-loud da env e o `_VersionMixin`.
**Where**: `apps/api-ai-squad/src/ai_crew/__init__.py`, `src/ai_crew/models.py` (novo)
**Depends on**: T0
**Reuses**: `src/models.py:52-58` (guarda fail-loud) e `models.py:69-71` (`MetaData(schema=…)`)
**Requirement**: CDR-16

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `AI_CREW_DB_SCHEMA` lida de `os.environ`, sem default, `RuntimeError` nomeando o risco
- [ ] `class AiCrewBase(DeclarativeBase)` com `metadata = MetaData(schema=AI_CREW_SCHEMA)`
- [ ] `_VersionMixin` com `id`, `version`, `status`, `content_hash`, `created_at`, `published_at`
- [ ] Docstring do `__init__.py` declara a fronteira: **nada aqui importa `engine/`**
- [ ] `tests/test_ai_crew_models.py`: env ausente levanta; metadata aponta `ai_crew`
- [ ] Gate quick passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: 1343 + 2 novos passam; as 2 falhas do baseline seguem as mesmas

**Tests**: unit (matriz: `api-ai-squad src/models.py` → "Unit — metadata, sem banco")
**Gate**: quick
**Commit**: `feat(ai_crew): base ORM do schema ai_crew com guarda fail-loud`

---

### T2: `SquadDoc` e `AiCrewBundle` [P]

**What**: as entidades pydantic que faltam — squad com receita absorvida e o pacote do loader.
**Where**: `src/ai_crew/entities.py` (novo)
**Depends on**: T0
**Reuses**: `src/corpus/entities.py` — `ManifestDoc`, `RecipeDoc`, `RecipeRoleDoc`, `RecipePhaseDoc`, `_CorpusModel` (`extra="forbid"`)
**Requirement**: CDR-11, CDR-13, CDR-19

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `SquadDoc` = campos de `ManifestDoc` + `backbone`, `readout_template`, `origin`, `recipe_origin`, `roles[]`, `phases[]`
- [ ] `origin: Literal["squads","squads-inprogress","recipe-template"]`
- [ ] `AiCrewBundle` agrega o `CorpusGraph` + os `SquadDoc`
- [ ] `extra="forbid"` herdado — campo novo no corpus quebra o parse
- [ ] `tests/test_ai_crew_entities.py`: campo desconhecido levanta; `origin` fora do Literal levanta
- [ ] Gate quick passa
- [ ] Test count: baseline + 4 novos

**Tests**: unit (matriz: `api-ai-squad src/corpus/*` → Unit)
**Gate**: quick
**Commit**: `feat(ai_crew): SquadDoc com a receita absorvida`

---

### T3: 12 tabelas — identidades e versões [P]

**What**: as 6 identidades e as 6 versões, com PK, `UNIQUE`, `CHECK` e o índice parcial de rascunho.
**Where**: `src/ai_crew/models.py` (modifica)
**Depends on**: T1
**Reuses**: `_VersionMixin` (T1); estilo de `src/models.py`
**Requirement**: CDR-01, CDR-02, CDR-03, CDR-04, CDR-17, CDR-21, CDR-22, CDR-23, CDR-24

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] 6 identidades com `id` Identity, `UNIQUE(slug)` (ou `UNIQUE(dossier_id, filename)` no slice) e `published_version_id`
- [ ] 6 versões com `UNIQUE(<ent>_id, version)`, `UNIQUE(id, <ent>_id)` e `CHECK ((status='published') = (published_at IS NOT NULL))`
- [ ] `CHECK (status IN ('draft','published'))` nas 6
- [ ] 6 índices únicos parciais `WHERE status='draft'` (INV-08)
- [ ] 6 FKs compostas `(published_version_id, id) → (id, <ent>_id)` com `use_alter=True`
- [ ] `tests/test_ai_crew_models.py` estendido: 12 tabelas, todas com `schema == 'ai_crew'`; PKs e constraints conferidas por reflexão da metadata
- [ ] Gate quick passa
- [ ] Test count: baseline + 12 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): identidades e versões das 6 entidades`

---

### T4: `loader.py` — as duas gavetas de squad [P]

**What**: `load_ai_crew()` que lê `squads/` **e** `squads-inprogress/`, marcando `origin`.
**Where**: `src/ai_crew/loader.py` (novo)
**Depends on**: T2
**Reuses**: `corpus.parser.load_corpus` e `parse_manifest`; `corpus.graph.CorpusGraph`
**Requirement**: CDR-05, CDR-15

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `load_ai_crew(skill_dir, squads_dirs: list[tuple[str,str]]) -> AiCrewBundle`
- [ ] `src/corpus/` **não é modificado** (TD-5) — verificar com `git diff --stat src/corpus/`
- [ ] Manifesto duplicado entre as duas pastas levanta nomeando os dois caminhos
- [ ] Mesmo agente duas vezes no mesmo manifesto levanta (TD-7)
- [ ] `tests/test_ai_crew_loader.py`: 7 manifestos, `origin` 2/5; agente repetido levanta
- [ ] Gate quick passa
- [ ] Test count: baseline + 5 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): loader das duas gavetas de manifesto`

---

### T5: `absorb.py` — a receita dentro do squad [P]

**What**: fundir receita no squad e gerar os 5 templates órfãos.
**Where**: `src/ai_crew/absorb.py` (novo)
**Depends on**: T2
**Reuses**: `RecipeDoc`/`RecipeRoleDoc`/`RecipePhaseDoc` de `corpus.entities`
**Requirement**: CDR-11, CDR-12, CDR-13, CDR-19

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `absorb(bundle) -> list[SquadDoc]` devolve **12** (7 manifestos + 5 templates)
- [ ] `recipe_origin='crisis-committee'` em **4** squads
- [ ] Templates com `origin='recipe-template'` e elenco vazio, gerados **em memória** (TD-9) — `git status` do `crew_data/` limpo
- [ ] Payload divergente entre squads da mesma receita levanta nomeando os campos (CDR-11)
- [ ] `tests/test_ai_crew_absorb.py`: 12 squads, 38 `roles`, 62 `phases`, os 4 de `crisis-committee`, divergência detectada
- [ ] Gate quick passa
- [ ] Test count: baseline + 6 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): absorção da receita no manifesto`

---

### T6: 9 tabelas — filhas e associações [P]

**What**: `squad_role`, `squad_phase` e as 7 associações N×N, com PK composta e FKs.
**Where**: `src/ai_crew/models.py` (modifica)
**Depends on**: T3
**Reuses**: `AiCrewBase` (T1)
**Requirement**: CDR-06, CDR-07, CDR-08, CDR-09, CDR-10, CDR-18, CDR-20, CDR-30

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] 7 associações com PK composta das duas FKs
- [ ] Lado declarante aponta `_version`; lado referenciado aponta a identidade (CDR-30)
- [ ] FK composta `squad_expert (squad_version_id, role_id) → squad_role` (INV-05/CDR-20)
- [ ] `ON DELETE`: `CASCADE` em composição e no dono da aresta; `RESTRICT` no catálogo
- [ ] Os 11 índices de consulta inversa declarados
- [ ] `tests/test_ai_crew_models.py` estendido: 21 tabelas no total; toda FK de associação confere lado (version × identidade)
- [ ] Gate quick passa
- [ ] Test count: baseline + 10 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): associações N×N e filhas de squad_version`

---

### T7: `versioning.plan()` — a tabela de decisão [P]

**What**: decidir por documento entre *nada*, *v1 published* e *vN+1 draft*.
**Where**: `src/ai_crew/versioning.py` (novo)
**Depends on**: T2
**Reuses**: `corpus.parser.content_hash`
**Requirement**: CDR-21, CDR-22, CDR-28

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `plan(docs, estado_atual) -> VersionPlan` com `criar_publicada`, `criar_rascunho`, `atualizar_rascunho`, `inalterado`
- [ ] As **6 linhas** da tabela de decisão do design cobertas, incluindo "arquivo sumiu → nada" (premissa 7)
- [ ] `plan()` é **puro**: não abre conexão, recebe o estado como argumento
- [ ] `tests/test_ai_crew_versioning.py`: uma asserção por linha da tabela de decisão
- [ ] Gate quick passa
- [ ] Test count: baseline + 6 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): plano de versão por content_hash`

---

### T8: `conftest.py` — env e fixture do schema novo

**What**: registrar `AI_CREW_DB_SCHEMA` no `_TEST_ENV` e derrubar `ai_crew` no fixture de banco.
**Where**: `apps/api-ai-squad/conftest.py` (modifica)
**Depends on**: T6
**Reuses**: `_TEST_ENV` (`conftest.py:42-79`), fixture `prepared_db`, guarda `guard_not_rds`
**Requirement**: pré-condição de CDR-16 nos testes `-m pg`

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `"AI_CREW_DB_SCHEMA": "ai_crew"` no `_TEST_ENV`
- [ ] `prepared_db` faz `DROP SCHEMA ai_crew CASCADE` **além** do `crew`
- [ ] `guard_not_rds` continua recusando host RDS — teste que prova isso segue passando
- [ ] Gate quick passa (a suíte inteira importa o conftest; regressão aqui derruba tudo)
- [ ] Test count: baseline exato, sem teste novo e sem teste perdido

**Tests**: none (matriz não cobre conftest; a prova é a suíte inteira seguir no baseline)
**Gate**: quick
**Commit**: `chore(ai_crew): conftest reconhece o schema ai_crew`

---

### T9: `alembic/env.py` — duas metadatas

**What**: mirar as duas metadatas, criar os dois schemas e filtrar o autogenerate.
**Where**: `apps/api-ai-squad/alembic/env.py` (modifica)
**Depends on**: T8
**Reuses**: o `env.py` atual (já tem `include_schemas=True` e `CREATE SCHEMA IF NOT EXISTS`)
**Requirement**: CDR-16 (TD-3)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `target_metadata = [ORMBase.metadata, AiCrewBase.metadata]`
- [ ] `CREATE SCHEMA IF NOT EXISTS` para `crew` **e** `ai_crew` antes do `configure`
- [ ] `include_object` aceita só `{crew, ai_crew}` — o `ai_squad` do legado nunca entra no diff
- [ ] `version_table_schema` segue no schema do serviço (uma cabeça só)
- [ ] Docstring explica por que a lista e por que o filtro
- [ ] Gate quick passa

**Tests**: none (matriz cobre migrations via `-m pg`, provado em T10)
**Gate**: quick
**Commit**: `chore(ai_crew): alembic mira as duas metadatas`

---

### T10: Migration do schema `ai_crew`

**What**: a migration que cria o schema e as 21 tabelas.
**Where**: `alembic/versions/<rev>_ai_crew_schema.py` (novo)
**Depends on**: T9
**Reuses**: estilo de `alembic/versions/d4e5f6a7b8c9_crew_corpus_tables.py`
**Requirement**: CDR-16, CDR-17, CDR-18, CDR-20, CDR-24

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `upgrade()` cria schema + 21 tabelas + 11 índices + 6 índices parciais + 6 FKs por `ALTER TABLE`
- [ ] `downgrade()` faz `DROP SCHEMA ai_crew CASCADE`
- [ ] `alembic revision --autogenerate` num banco já migrado sai **vazio** (prova o TD-3)
- [ ] `tests/test_pg_ai_crew_schema.py`: upgrade→downgrade→upgrade; INV-05 e INV-08 dão `IntegrityError`
- [ ] Gate full passa: comando `-m pg` da tabela de gate
- [ ] Test count: baseline do T0 + 6 novos; **nenhum** ID do baseline vira `FAILED` novo

**Tests**: integration (matriz: `api-ai-squad migrations + ingestão` → `-m pg`)
**Gate**: full
**Commit**: `feat(ai_crew): migration do schema ai_crew`

---

### T11: `validators.py` — INV-01..04, 06, 07, 09, 11

**What**: as invariantes que `CHECK` e FK não alcançam.
**Where**: `src/ai_crew/validators.py` (novo)
**Depends on**: T6, T10
**Reuses**: formato de erro de `corpus.entities.CorpusError` (sempre nomeia a origem)
**Requirement**: CDR-14, CDR-25, CDR-27

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] Uma função por invariante, devolvendo `list[Violation]` com origem nomeada
- [ ] INV-01, 02, 03, 04, 06, 07 (spec P4) e INV-09, INV-11 (spec P5)
- [ ] INV-05, INV-08, INV-10 **não** aparecem aqui — são constraint/imutabilidade (documentar no módulo)
- [ ] `tests/test_ai_crew_validators.py`: cada invariante reprova a linha proibida e aprova o corpus real
- [ ] Gate quick passa
- [ ] Test count: baseline + 8 novos

**Tests**: unit
**Gate**: quick
**Commit**: `feat(ai_crew): validadores das invariantes fora do alcance de constraint`

---

### T12: `ingest_ai_crew.py` — o ingestor e a carga real

**What**: o CLI que aplica loader → absorb → plan → validate numa transação, com os testes de carga.
**Where**: `scripts/ingest_ai_crew.py` (novo), `tests/test_pg_ai_crew_ingest.py` (novo)
**Depends on**: T4, T5, T7, T10, T11
**Reuses**: `build_engine()` e o formato de `relatorio()` de `scripts/ingest_crew_data.py` — **padrão, não import** (TD-4)
**Requirement**: CDR-01..CDR-13, CDR-19, CDR-21, CDR-22, CDR-26, CDR-28, CDR-29, CDR-30

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] Flags `--dry-run`, `--skill-dir`, `--squads-dir`, `--inprogress-dir`
- [ ] Engine **síncrona** (psycopg2), como `ingest_crew_data.py` (TD-10)
- [ ] Nada é apagado: arquivo ausente preserva identidade e versões (TD-4)
- [ ] Tudo numa transação — falha de validador faz rollback total
- [ ] Teste de carga assere **exatamente**: 12/23/43/1/26/39 identidades, **144** versões (134 `published` / 10 `draft`), 38 `squad_role`, 62 `squad_phase`
- [ ] Teste de arestas assere **31 / 105 / 53 / 9 / 31 / 6 / 7**
- [ ] Teste de idempotência: rodar 2× mantém 144 versões (INV-12)
- [ ] Teste de alteração: mudar 1 byte de um card cria `version=2` `draft` sem tocar a `version=1`
- [ ] Gate full passa
- [ ] Test count: baseline do T0 + 6 do T10 + 10 novos

**Tests**: integration
**Gate**: full
**Commit**: `feat(ai_crew): ingestor do corpus com versionamento`

---

### T13: `versioning.publish()` e o publish gate

**What**: a transição `draft`→`published` atômica, com repontar do ponteiro.
**Where**: `src/ai_crew/versioning.py` (modifica), `tests/test_pg_ai_crew_publish.py` (novo)
**Depends on**: T12
**Reuses**: `validators.inv_11` (T11)
**Requirement**: CDR-25, CDR-26, CDR-27, CDR-29

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `publish(conn, entidade, slug)` numa transação: `status`, `published_at` e o ponteiro
- [ ] Publicada anterior permanece na tabela, intocada (P5-AC5)
- [ ] `UPDATE`/`DELETE` em versão `published` é recusado (INV-10)
- [ ] Publicar com alvo em rascunho é recusado nomeando a identidade pendente (INV-11)
- [ ] Ponteiro para versão de outra identidade dá `IntegrityError` da FK composta (P5-AC9)
- [ ] Gate full passa
- [ ] Test count: acumulado do T12 + 6 novos

**Tests**: integration
**Gate**: full
**Commit**: `feat(ai_crew): publicação atômica com publish gate`

---

### T14: Teste de aceite — a consulta inversa

**What**: provar que `method → experts` reproduz o `SKILLS-MAP.md` sem tê-lo lido.
**Where**: `tests/test_pg_ai_crew_inversa.py` (novo)
**Depends on**: T12
**Reuses**: `crew_data/library/knowledge/SKILLS-MAP.md` como **oráculo do teste**, nunca como entrada da ingestão
**Requirement**: Success Criteria da spec

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O teste parseia o `SKILLS-MAP.md` **só para comparar**
- [ ] `method → experts` bate linha a linha para os 43 métodos
- [ ] `abstraction-laddering` devolve conjunto vazio (a órfã declarada)
- [ ] `swot-analysis` devolve os 6 agentes
- [ ] Uma asserção explícita de que a ingestão não abre esse arquivo
- [ ] Gate full passa
- [ ] Test count: acumulado do T13 + 4 novos

**Tests**: integration
**Gate**: full
**Commit**: `test(ai_crew): consulta inversa reproduz o SKILLS-MAP`

---

### T15: Atualizar `TESTING.md`

**What**: registrar as linhas de `ai_crew` na matriz e corrigir o baseline desatualizado.
**Where**: `.specs/codebase/TESTING.md` (modifica)
**Depends on**: T14
**Reuses**: —
**Requirement**: manutenção do doc de brownfield

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Linhas novas na Test Coverage Matrix: `src/ai_crew/*` → Unit; `ai_crew` migration+ingestão → `-m pg`
- [ ] `TESTING.md:21` corrigido — hoje diz "771 passed, medido 2026-08-04"; o real é **2 failed / 1343 passed / 241 skipped** (2026-08-31), mais os testes desta feature
- [ ] Baseline do `-m pg` medido em T0 registrado

**Tests**: none (documentação)
**Gate**: none
**Commit**: `docs(testing): matriz e baseline do ai_crew`

---

### T16: `AI_CREW_DB_SCHEMA` no Secret Manager 🔴 BLOQUEIA **TODA** MIGRATION

> **Estado em 2026-09-01: ministack ✅ · dev/homolog/prod ⏳**
>
> **Local (ministack) resolvido.** A chave entrou no seed do secret
> (`scripts/dev/provision-aws.mjs → crewEngineSecrets`) e no `.env.example` — o docstring
> do seed exige que os dois andem juntos. `pnpm infra:bootstrap` rodado: o secret
> `local/aira/app` tem 128 chaves e `AI_CREW_DB_SCHEMA=ai_crew` entre elas.
>
> Provado, não suposto — o probe que antes falhava agora passa lendo a env **do secret**,
> sem nada no shell:
>
> ```
> AI_CREW_DB_SCHEMA veio do secret: ai_crew
> grafo montado: 7 revisões, head = 8b1e4c9a2d70
> ai_crew.models importou; schema = ai_crew (21 tabelas)
> ```
>
> ⚠ **Uma quebra de convenção, deliberada:** é a única chave do bloco sem o prefixo
> `CREW_`. `AI_CREW_` já é prefixo distintivo (é o nome do pacote) e
> `CREW_AI_CREW_DB_SCHEMA` seria absurdo. O risco que o prefixo evita não se aplica aqui:
> o perigo era `DB_SCHEMA` casar por nome com o campo `db_schema` do pydantic de outro
> app — `AI_CREW_DB_SCHEMA` não casa com campo nenhum.
>
> **Falta dev, homolog e produção** — ver abaixo.

> **Secrets remotos: PARADO — precisa de execução humana.**
>
> Confirmado por dry-run: o secret `dev/aira/app` tem **133 chaves** e `AI_CREW_DB_SCHEMA`
> **não é uma delas**. A escrita foi **bloqueada pelo classifier do auto mode** — não é
> falta de permissão na AWS, é a guarda do agente contra escrever em segredo compartilhado.
> Não contornei.
>
> O script está versionado e é idempotente (não faz nada se a chave já existir):
>
> ```bash
> apps/api-personas-sinteticas-quali/.venv/bin/python \
>     apps/api-ai-squad/scripts/add_ai_crew_schema_ao_secret.py          # dry-run
> apps/api-personas-sinteticas-quali/.venv/bin/python \
>     apps/api-ai-squad/scripts/add_ai_crew_schema_ao_secret.py --apply  # grava
> ```
>
> Rollback: o Secret Manager guarda a versão anterior no stage `AWSPREVIOUS`; promovê-la
> de volta para `AWSCURRENT` desfaz.
>
> Homolog e produção precisam da mesma chave **e** da checagem de colisão de schema —
> só o `airadb` de dev foi inspecionado (premissa 5 da spec).

> 🔴 **A severidade subiu em 2026-08-31, depois de aplicar a migration no RDS de dev.**
> Não bloqueia mais só esta feature: **`alembic upgrade head` do serviço não sobe mais
> sem esta env**, para migration nenhuma. Medido, não deduzido:
>
> ```
> RESULTADO: FALHOU -> RuntimeError: AI_CREW_DB_SCHEMA não definida...
> ```
>
> **Causa:** o `alembic/env.py` importa `ai_crew.models` no topo (precisa da 2ª metadata),
> e o módulo é fail-loud. O Alembic também importa TODOS os arquivos de `versions/` para
> montar o grafo de revisões — então nem "a migration não vai rodar" salva: o import
> acontece antes. O probe acima rodou com o banco JÁ em head, ou seja, um no-op puro,
> e ainda assim falhou.
>
> **Quem quebra:** o job de deploy que roda `alembic upgrade head` (o `entrypoint.sh`
> NÃO roda migration — é passo separado, confirmado). Enquanto a chave não entrar no
> secret, esse passo falha em dev, homolog e produção.
>
> **Por que não "resolver" com um default:** seria reverter a decisão fail-loud do
> serviço inteiro (`CREW_DB_SCHEMA` faz igual, `models.py:52`), e a razão dela é que
> criar tabela no schema errado é silencioso e destrutivo. A correção é a chave no
> secret, não um default no código.

**What**: incluir a env no secret compartilhado de cada ambiente.
**Where**: AWS Secret Manager — `dev/aira/app` e equivalentes de homolog/prod
**Depends on**: T10
**Reuses**: precedente de `CREW_DB_SCHEMA`
**Requirement**: CDR-16

**Tools**: MCP: NONE · Skill: `dev-request` (e-mail formal para infra, se a permissão faltar)

**Done when**:

- [ ] `AI_CREW_DB_SCHEMA=ai_crew` presente no secret de dev
- [ ] Serviço sobe (sem a env, `import ai_crew.models` levanta e o container não sobe)
- [ ] Homolog e prod conferidos: `ai_crew` não colide com schema local de lá (premissa 5 da spec)

**Tests**: none (ops)
**Gate**: none

> ⚠️ **Não é código e não é meu para fazer sozinho.** A role SSO pode não ter permissão de
> escrita no secret; se não tiver, o entregável é a solicitação formal, não a alteração.
> **Nenhum deploy funciona sem esta task** — a guarda fail-loud do T1 é deliberada.

---

### T17: Carga do corpus em homolog e produção 🔴 PARADO — sem acesso

**What**: replicar em homolog e produção o que a carga de dev fez em 2026-09-01.
**Where**: operação (secret + migration + ingestão), não código — exceto o item **(4)**, que é código.
**Depends on**: T16 (a chave no secret dos dois ambientes)
**Requirement**: a carga em si é a mesma do T12; aqui só muda o alvo

**Estado de dev, para servir de referência (medido, não presumido):**

```
plano 1ª rodada: {'criar_identidade': 145}
aplicado:        145 identidades · expert_method 105 · expert_dossier_slice 53 ·
                 expert_dossier 9 · method_visual_artifact 31 · squad_role 38 ·
                 squad_phase 62 · squad_expert 31 · squad_method 6 · squad_visual_artifact 12
plano 2ª rodada: {'inalterado': 145}  ·  aplicado: {}   ← idempotência provada (INV-12)
status:          135 published (23 expert / 43 method / 1 dossier / 26 slice /
                 40 visual / 2 squad) + 10 draft (5 squads-inprogress + 5 recipe-template)
validators.check: []  ·  alembic head do schema `crew`: 8b1e4c9a2d70
```

#### Os 4 bloqueios, em ordem

**(1) Sem acesso à AWS de homolog/prod.** Medido em 2026-09-01: a role SSO
`AWSReservedSSO_AIRA-DEV` chega **só** à conta `546494700342`/`us-east-1`, e o
`list-secrets` de lá devolve **5 secrets, todos de dev** — não existe `homolog/aira/app`
nem `prod/aira/app` nessa conta. O perfil `286776650372_Acesso_DEVS` existe no
`~/.aws/credentials` mas o token está **expirado** (`InvalidClientTokenId`). Ou seja: nem
o nome do secret, nem o host do RDS, nem o schema de lá são conhecíveis daqui.
**Desbloqueio:** credencial válida para a conta desses ambientes, ou executor com acesso.

**(2) `AI_CREW_DB_SCHEMA` no secret dos dois ambientes** (é o T16 estendido). O script
`scripts/add_ai_crew_schema_ao_secret.py` serve, trocando a constante `ARN` — ele é
read-modify-write, aditivo e idempotente, e não imprime conteúdo do secret. Rollback: o
stage `AWSPREVIOUS` volta a `AWSCURRENT`.
⚠ **Antes de gravar, conferir colisão de schema**: só o `airadb` de dev foi inspecionado
(premissa 5 da spec). Se em homolog/prod já existir um schema `ai_crew`, a migration o
adota — e criar tabela em schema errado é silencioso e destrutivo.

**(3) A migration ainda não rodou lá.** `alembic upgrade head` precisa levar o schema até
`8b1e4c9a2d70` (as 21 tabelas + os 12 triggers de imutabilidade). E ele **não sobe sem a
chave do item (2)** — o `alembic/env.py` importa `ai_crew.models`, que é fail-loud, e o
Alembic importa todos os arquivos de `versions/` para montar o grafo. Ordem obrigatória:
(2) → (3) → (4).

**(4) 🔴 O ingestor NÃO está na imagem.** `.dockerignore:42` exclui `scripts/` inteiro
("tooling de dev local"), então `scripts/ingest_ai_crew.py` **não existe no container** de
homolog/prod. O que **está** na imagem: `crew_data/` (163 arquivos versionados, 3,3 MB,
não ignorado) e `src/ai_crew/` inteiro — loader, absorb, versioning, validators. Falta só
o CLI. Em dev isso não apareceu porque a carga rodou da máquina do dev, com a `DATABASE_URL`
que o secret entrega. Duas saídas, e a escolha é do usuário:

| Saída | Como | Custo |
| --- | --- | --- |
| **a. Rodar de fora** | operador com VPN e acesso ao RDS do ambiente roda o script do checkout | nenhuma mudança de código; repete o modelo de dev; depende de acesso humano ao banco do ambiente |
| **b. Levar o CLI para a imagem** | `!scripts/ingest_ai_crew.py` no `.dockerignore` (ou mover o CLI para `src/ai_crew/cli.py`) e rodar como job de deploy, ao lado do `alembic upgrade head` | vira passo repetível de deploy; exige MR e decidir se a ingestão é automática a cada deploy ou manual |

**Done when**:

- [ ] Colisão de schema conferida nos bancos de homolog e prod (item 2)
- [ ] `AI_CREW_DB_SCHEMA=ai_crew` presente nos dois secrets
- [ ] `alembic upgrade head` chega a `8b1e4c9a2d70` nos dois
- [ ] Decisão registrada entre **(4a)** e **(4b)**
- [ ] Ingestão aplicada, com os mesmos números de dev acima — **e a 2ª rodada em `{'inalterado': 145}`**
- [ ] `validators.check(conn, 'ai_crew')` devolve `[]` nos dois

**Tests**: none (ops) — a prova é a reexecução idempotente, não uma suíte
**Gate**: none (a saída **4b** vira código e aí leva o gate quick)

---

## Defeitos achados na execução (não estavam previstos)

| # | Defeito | Como apareceu | Correção |
| --- | --- | --- | --- |
| **BUG-01** | **As 6 FKs compostas de ponteiro NÃO existiam no banco.** `use_alter=True` faz o compilador de DDL do SQLAlchemy omitir a constraint do `CREATE TABLE`, esperando um `ALTER` que o autogenerate renderizou *dentro* do `create_table` e nunca executou. Resultado: 26 FKs criadas, estas 6 ausentes, **zero erro** | `test_o_ponteiro_recusa_versao_de_outra_identidade` deu `DID NOT RAISE`; `pg_constraint` confirmou 0 de 6 | 6 `op.create_foreign_key` explícitos no fim do `upgrade()` |
| **BUG-02** | `uses_methods`/`uses_dossiers`/`uses_datasets` com `default=False` **e** `NOT NULL`: `default=` é aplicado pelo ORM, e o ingestor escreve por Core — todo `INSERT` fora de instância mapeada estourava | `NotNullViolation` no primeiro `INSERT` cru do teste de INV-08 | `server_default="false"` |
| **BUG-03** | O `downgrade()` do autogenerate não desce: o ciclo identidade↔versão não tem ordem de `DROP TABLE` válida | Análise ao corrigir BUG-01 | `downgrade()` virou um `DROP SCHEMA CASCADE` |
| **BUG-04** | **Ordem de import no `alembic/env.py`.** `config` é quem injeta o secret em `os.environ`; `ai_crew.models` lê env NO IMPORT e falha alto. O ordenador alfabético põe `ai_crew` ANTES de `config`, então o guard disparava mesmo com a chave presente no secret. `models` (do `crew`) sobrevivia só por sorte: `config` < `models` | Com a chave JÁ no secret de dev, o probe seguiu falhando com `RuntimeError: AI_CREW_DB_SCHEMA não definida` | Bloco `# isort: off` com `config` primeiro e o motivo escrito ao lado |

O risco "FK circular travando o `CREATE TABLE`" estava previsto no design, mas o modo de
falhar real era **pior**: não travou nada, apenas não criou. Um `CREATE TABLE` que falha
avisa; uma constraint silenciosamente ausente só aparece quando um dado inválido entra.

### Correção de rumo — INV-10 virou trigger, não validador

O design colocava "publicada é imutável" em **validador**. Ao implementar T13 ficou claro
que não funciona: validador **percebe** o `UPDATE` depois de feito, e a linha já foi
reescrita quando alguém roda a checagem. Uma invariante que só se descobre violada
*a posteriori* é convenção, não invariante.

Virou trigger (`8b1e4c9a2d70`), em 6 tabelas de versão. Ele olha o valor **antigo**, então
a própria publicação (`draft` → `published`) passa, e editar ou descartar rascunho também.
Custo: uma migration a mais. Ganho: o banco recusa, em vez de relatar.

---

## SPEC_DEVIATION — o que a execução corrigiu

Descobertos ao ler `corpus/entities.py` para T2. A spec foi escrita a partir dos
arquivos YAML; o `RecipePhaseDoc`/`RecipeRoleDoc` existentes são a leitura já
testada dos mesmos arquivos, com `extra="forbid"`. Onde divergiram, **o modelo
existente venceu** e o DDL da spec foi corrigido.

| # | Spec dizia | Corpus/código diz | Ação |
| --- | --- | --- | --- |
| **DESVIO-01** | `squad_phase.phase_id INT` | `RecipePhaseDoc.phase_id: str` — `engine/loader.py` faz `str(p["id"])` | DDL da spec → `TEXT` |
| **DESVIO-02** | `squad_phase` com `budget INT`, `units INT` | **não existem**: `RecipePhaseDoc` tem `extra="forbid"` e parseia as 62 fases sem esses campos. Eram env do motor (`CREW_SPAWN_WORD_CAP`), não campo de fase | Colunas removidas do DDL |
| **DESVIO-03** | `squad_phase` sem `tasks`, `rounds`, `slots`, `variant` | os quatro existem em `RecipePhaseDoc`; `slots` é justamente o campo que o motor descarta em silêncio e que o corpus preserva de propósito | Colunas acrescentadas (`tasks`/`slots` como `JSONB`) |
| **DESVIO-05** | 39 `visual_artifact` (o `.css` seria ignorado) | **40**: `parse_visual_artifacts` trata `_readout-base.css` como `category='partial'`, junto com `_readout.html` | Contagens de carga: 40 artefatos, **145** identidades e versões (era 144) |
| **DESVIO-06** | `squad_visual_artifact` = 7 (um por manifesto) | **12**: com a absorção, os 5 templates de receita órfã também têm `readout-template` | Contagem corrigida para 12 |
| **DESVIO-04** | `squad_role` sem cardinalidade nem ordem | `RecipeRoleDoc` tem `min_count`/`max_count` (3 dos 34 papéis) e `ordinal` | Colunas acrescentadas |

Nenhum desvio muda contagem de linha: seguem 38 `squad_role` e 62 `squad_phase`.

**Impacto**: T6 (tabelas) e T10 (migration) implementam o DDL **corrigido**.

---

## Parallel Execution Map

```
Fase 0 (sequencial, bloqueante):
  T0

Fase 1 (paralela):
  T0 completa, então:
    ├── T1 [P]  models.py — base
    └── T2 [P]  entities.py

Fase 2 (paralela):
  T1 completa → T3 [P]
  T2 completa → T4 [P], T5 [P]

Fase 3 (paralela):
  T3 completa → T6 [P]
  T2 completa → T7 [P]

Fase 4 (SEQUENCIAL — mesmo alvo de banco, `-m pg` não é parallel-safe):
  T6 → T8 → T9 → T10

Fase 5 (sequencial):
  T4, T5, T7, T10, T6, T11 → T12

Fase 6 (sequencial):
  T12 → T13 → T14 → T15

Fase 7 (independente, ops):
  T16 (depende só de T10)
```

**Restrição de paralelismo aplicada:** T10, T12, T13 e T14 têm `Tests: integration`.
`TESTING.md` marca `api-ai-squad -m pg` como **Parallel-Safe: Não** (o fixture derruba o
schema). Nenhuma delas leva `[P]`, mesmo quando o código não dependeria.

T3 e T6 tocam o **mesmo arquivo** (`src/ai_crew/models.py`) e por isso estão em fases
diferentes — dentro da fase, cada uma é a única a mexer nele.

---

## Check 1 — Task Granularity

| Task | Escopo | Status |
| --- | --- | --- |
| T0 | 1 medição | ✅ |
| T1 | 1 arquivo, 3 símbolos coesos | ✅ |
| T2 | 1 arquivo, 2 modelos | ✅ |
| T3 | 12 tabelas, 1 arquivo, 1 padrão repetido | ⚠️ OK — são 6 pares idênticos; separar viraria 6 tasks-gêmeas sem ganho |
| T4 | 1 função pública | ✅ |
| T5 | 1 função pública | ✅ |
| T6 | 9 tabelas, 1 arquivo, 1 conceito (arestas) | ⚠️ OK — coeso |
| T7 | 1 função pura | ✅ |
| T8 | 1 arquivo, 2 pontos | ✅ |
| T9 | 1 arquivo | ✅ |
| T10 | 1 migration | ✅ |
| T11 | 8 funções irmãs, 1 arquivo | ⚠️ OK — mesmo contrato |
| T12 | 1 CLI + seus testes de integração | ✅ (co-locação exigida) |
| T13 | 1 função + testes | ✅ |
| T14 | 1 arquivo de teste | ✅ |
| T15 | 1 doc | ✅ |
| T16 | 1 env por ambiente | ✅ |

---

## Check 2 — Diagram × Definition Cross-Check

| Task | `Depends on` (corpo) | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T0 | None | raiz | ✅ |
| T1 | T0 | `T0 → T1` | ✅ |
| T2 | T0 | `T0 → T2` | ✅ |
| T3 | T1 | `T1 → T3` | ✅ |
| T4 | T2 | `T2 → T4` | ✅ |
| T5 | T2 | `T2 → T5` | ✅ |
| T6 | T3 | `T3 → T6` | ✅ |
| T7 | T2 | `T2 → T7` | ✅ |
| T8 | T6 | `T6 → T8` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T9 | `T9 → T10` | ✅ |
| T11 | T6, T10 | `T6, T10 → T11` | ✅ |
| T12 | T4, T5, T7, T10, T11 | `T4, T5, T7, T10, T11 → T12` | ✅ |
| T13 | T12 | `T12 → T13` | ✅ |
| T14 | T12 | `T12 → T14` (via T13 no encadeamento sequencial) | ✅ |
| T15 | T14 | `T14 → T15` | ✅ |
| T16 | T10 | `T10 → T16`, fase 7 independente | ✅ |

Nenhum par `[P]` da mesma fase depende do outro: T1×T2 (ambas de T0), T4×T5 (ambas de T2),
T3 sozinha, T6×T7 (de T3 e T2, sem relação entre si). ✅

---

## Check 3 — Test Co-location Validation

| Task | Camada criada/modificada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T0 | — (medição) | — | none | ✅ |
| T1 | `src/ai_crew/models.py` → linha `src/models.py` (metadata, sem banco) | unit | unit | ✅ |
| T2 | `src/ai_crew/entities.py` → linha `src/corpus/*` | unit | unit | ✅ |
| T3 | `src/ai_crew/models.py` | unit | unit | ✅ |
| T4 | `src/ai_crew/loader.py` → `src/corpus/*` | unit | unit | ✅ |
| T5 | `src/ai_crew/absorb.py` → `src/corpus/*` | unit | unit | ✅ |
| T6 | `src/ai_crew/models.py` | unit | unit | ✅ |
| T7 | `src/ai_crew/versioning.py` → `src/corpus/*` | unit | unit | ✅ |
| T8 | `conftest.py` | — (fora da matriz) | none | ✅ |
| T9 | `alembic/env.py` | migrations → `-m pg` | none | ⚠️ **justificado**: `env.py` sozinho não cria objeto; o `-m pg` que o prova é o do T10, a task **seguinte e imediata**, que não existiria sem ele. Merge-forward aplicado |
| T10 | migration | integration (`-m pg`) | integration | ✅ |
| T11 | `src/ai_crew/validators.py` | unit | unit | ✅ |
| T12 | `scripts/ingest_ai_crew.py` → migrations + ingestão | integration | integration | ✅ |
| T13 | `src/ai_crew/versioning.py` (publish, toca banco) | integration | integration | ✅ |
| T14 | só teste | integration | integration | ✅ |
| T15 | doc | — | none | ✅ |
| T16 | ops | — | none | ✅ |

---

## Rastreabilidade — os 30 requisitos

| Requisito | Task |
| --- | --- |
| CDR-01, 02, 03, 04 | T3, T12 |
| CDR-05 | T4, T12 |
| CDR-06, 07, 08, 09, 10 | T6, T12 |
| CDR-11, 12, 13 | T2, T5, T12 |
| CDR-14 | T11 |
| CDR-15 | T4 (via `CorpusGraph`) |
| CDR-16 | T1, T9, T10, **T16** |
| CDR-17 | T3, T6, T10 |
| CDR-18 | T6, T10 |
| CDR-19 | T2, T5, T12 |
| CDR-20 | T6, T10 |
| CDR-21, 22 | T3, T7, T12 |
| CDR-23 | T3 |
| CDR-24 | T3, T10 |
| CDR-25, 27 | T11, T13 |
| CDR-26, 29 | T13 |
| CDR-28 | T7, T12 |
| CDR-30 | T6, T12 |

**Cobertura: 30 de 30 mapeados.** ✅

---

## Riscos de execução

| Risco | Task afetada | Sinal de parada |
| --- | --- | --- |
| Baseline do `-m pg` desconhecido | T0 bloqueia T10+ | Se T0 achar dezenas de falhas, decidir com o usuário antes de seguir |
| Postgres local **inativo** (medido 2026-08-31) | T0 | `nc -z localhost 5432` falha → subir o container antes |
| Autogenerate propondo `DROP` no `ai_squad` | T9 | `alembic revision --autogenerate` sai não-vazio |
| FK circular travando o `CREATE TABLE` | T3, T10 | `CircularDependencyError` do SQLAlchemy → conferir `use_alter=True` |
| `git status` do `crew_data/` sujo | T5 | Templates devem ser gerados em memória (TD-9) |
| `src/corpus/` modificado | T4, T5 | `git diff --stat src/corpus/` não-vazio quebra o TD-5 |
