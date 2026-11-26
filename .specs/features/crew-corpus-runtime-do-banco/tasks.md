# Tasks — Corpus do `crew_data/` em runtime vindo do banco

**Spec:** `spec.md` · **Design:** `design.md` · **Decisões:** `context.md`
**App:** `apps/api-ai-squad` · **Branch sugerida:** `feat/crew-corpus-runtime-db`

---

## Gate — leia antes da T1

O serviço tem **22 falhas ambientais pré-existentes** (o corpus do skill
`docs/_Testes_V1.7_*` não existe nesta máquina). O gate do projeto é **"mesmos IDs de
falha"**, comparado por diff — nunca por contagem.

**Esta spec muda a lista de IDs de propósito** (D-5). Por isso:

```bash
# T0 — OBRIGATÓRIO antes de tocar em código
cd apps/api-ai-squad
pytest -q 2>&1 | grep -E "^(FAILED|ERROR)" | sort > /tmp/baseline-antes.txt
wc -l /tmp/baseline-antes.txt     # esperado: 22
```

Ao fechar cada task: `diff /tmp/baseline-antes.txt <(pytest -q … | …)`. O único delta
aceito é o previsto por D-5 (testes de loader saindo do gate default para o marcador
`pg`), e ele deve ser **nomeado** no fechamento da task que o causa (T9).

⚠ **Cuidado conhecido do serviço:** `git stash` não leva arquivos untracked (um teste
novo sobrevive ao stash e polui o baseline), e o `cwd` do Bash persiste entre comandos.

⚠ **Nunca dois agentes rodando `-m pg` em paralelo** — compartilham o mesmo banco.

⚠ **Perda de cobertura a decidir com o time:** `pg` está marcado *"fora do gate
default"* (`pytest.ini:10`). Mover `test_loader.py` para `pg` (D-5) tira o loader do
gate padrão. Ou o CI passa a rodar `-m pg` para este serviço, ou a cobertura do motor
some do gate. **Não é decisão de implementação** — levantar antes da T9.

---

## Tarefas

### T1 [P] — `store_corpus`: receita e agente

**What**: Criar `src/store_corpus.py` com `load_recipe(slug)` e `load_agent(slug)` async,
devolvendo `engine.models.Recipe` / `engine.models.Agent`.
**Where**: `src/store_corpus.py` (novo)
**Depends on**: —
**Reuses**: `db.read` (shield), padrão de `store_catalog.py`, `models.CrewRecipeORM` / `CrewRecipeRoleORM` / `CrewRecipePhaseORM` / `CrewAgentORM`
**Done when**:
- `load_recipe` traz receita + roles + phases em **uma** query, ordenados por `ordinal`
- Campos JSON (`participants`, `tasks`, `rounds`) desserializados; `artifact`/`variant`/`gate` mapeados 1:1
- `readout_template` preenchido a partir de `crew_recipes.readout_template`
- `load_agent` devolve `Agent(slug, name, archetype, description, persona)` — **sem** `model`, `source_path`, `content_hash` (`SEC-02`)
- Slug ausente levanta `CorpusNotFound` (a classe pode nascer aqui; T4 a integra às rotas)
**Tests**: `tests/test_pg_store_corpus.py::test_recipe_*`, `::test_agent_*` — marcador `pg`
**Gate**: `pytest -m pg -q tests/test_pg_store_corpus.py` verde + diff de baseline limpo
**Requisitos**: `CORE-01`, `CORE-02`, `SEC-02`

---

### T2 [P] — `store_corpus`: manifesto de time e catálogo

**What**: `load_squad(slug)` e `list_squads()` async.
**Where**: `src/store_corpus.py`
**Depends on**: —
**Reuses**: `models.CrewSquadManifestORM`, `CrewSquadManifestMemberORM`, `engine.models.Squad`/`SquadMemberBinding`/`QualityGate`
**Done when**:
- Membros vêm ordenados por `ordinal` — a ordem é semântica (`panelist` ×3 no mesmo manifesto)
- `quality_gate` remontado de `quality_gate_enabled` + `quality_gate_rubric`; `posture` de JSON
- `list_squads()` devolve exatamente `{slug, name, recipe, description}` — nada mais (`SEC-01`)
- Tabela vazia → `[]` **com `logger.warning` nomeando a tabela** (`FAIL-03`)
**Tests**: `tests/test_pg_store_corpus.py::test_squad_*` — inclui um caso que prova a ordem preservada com papel repetido, e um que prova o warning em tabela vazia (`caplog`)
**Gate**: idem T1
**Requisitos**: `CORE-03`, `CORE-05`, `FAIL-03`, `SEC-01`

---

### T3 [P] — `store_corpus`: dossiê e rubrica

**What**: `load_dossier(slug) -> str` e `load_rubric(slug) -> str | None`.
**Where**: `src/store_corpus.py`
**Depends on**: —
**Reuses**: `models.CrewDossierORM`, `CrewDossierSliceORM`, `CrewMethodORM`, `loader._cap_dossier`
**Done when**:
- Montagem no formato de `design.md` §3.1: `### INDEX.md` + `index_body`, depois as slices `ORDER BY ordinal` com cabeçalho `### {filename}` e a linha `_Fontes: …_` quando `sources` não é vazio
- Caps `config.DOSSIER_FILE_MAX_CHARS` / `DOSSIER_MAX_CHARS` aplicados como hoje
- Dossiê ausente **levanta** `CorpusNotFound` — fim do fail-soft `return ""` (`FAIL-05`)
- `load_rubric` devolve `crew_methods.body`; slug `None` → `None` (comportamento de hoje)
**Tests**: teste que **pina o formato** do texto montado (é a substituição declarada da paridade byte a byte); teste do fim do fail-soft
**Gate**: idem T1
**Requisitos**: `CORE-04`, `CORE-06`, `FAIL-05`
**Nota**: `design.md` §3.2 — `crew_dossier_slices.ordinal` pode estar obsoleto no banco por causa do blocker B-3 do ingestor. Esta task **assume** o `ordinal` correto; se o teste de ordem falhar contra o RDS dev, é B-3 se manifestando, não bug da T3.

---

### T4 — `CorpusNotFound` e as duas rotas que devolvem 404

**What**: Consolidar a exceção e adaptar os dois `except FileNotFoundError`.
**Where**: `src/store_corpus.py`, `src/routes/sessions.py:227`, `src/routes/squads.py:22`
**Depends on**: T1, T2, T3
**Reuses**: sanitizador de erro existente (`SEC-03`)
**Done when**:
- `CorpusNotFound(LookupError)` com mensagem que nomeia entidade + slug (`FAIL-01`)
- **Não** herda de `OSError` — um `except FileNotFoundError` esquecido vira 500 barulhento, não fallback silencioso
- `POST /squad/sessions` com squad inexistente → **404**, corpo `"time '{slug}' não encontrado"` (idêntico a hoje)
- `GET /squad/squads/{slug}` inexistente → **404**
- Nenhuma mensagem ao cliente contém provider, modelo, endpoint, nome de tabela ou SQL (`SEC-03`)
**Tests**: um teste por rota — **as duas entradas**, nunca uma só; + teste de mensagem sanitizada
**Gate**: `pytest -q tests/test_api_flow.py tests/test_nao_vaza_llm.py` + baseline
**Requisitos**: `FAIL-01`, `FAIL-02`, `SEC-03`

---

### T5 — `engine/loader.py` reimplementado sobre `db_call`

**What**: Trocar o corpo das 6 funções por `db.db_call(store_corpus.X(...))`, mantendo as assinaturas.
**Where**: `src/engine/loader.py`, `src/engine/runner.py:367-377`
**Depends on**: T1, T2, T3
**Reuses**: `db.db_call`
**Done when**:
- `load_recipe`/`load_agent`/`load_squad`/`load_dossier`/`list_squads` funcionam da thread do worker
- `runner._load_rubric` passa a chamar `loader.load_rubric` (sai o `open()` de `runner.py:372`)
- `_split_frontmatter`, `_first_heading`, `import os`, `import yaml` removidos se ficarem sem uso
- `_cap_dossier` **permanece** — é política do motor, não do corpus
- **Diff em `runner.py:235-244` e `:423` = zero** (é o critério que prova que a fachada foi preservada)
**Tests**: `tests/test_pg_loader.py` (T9 faz a migração completa); aqui basta o caminho da thread
**Gate**: `pytest -q` + baseline
**Requisitos**: `CORE-01..06`, `ASYNC-01`

---

### T6 — `routes/squads.py` vira `async`

**What**: Converter as duas rotas para `async def` e chamar `store_corpus` direto; `routes/sessions.py:226` idem.
**Where**: `src/routes/squads.py`, `src/routes/sessions.py:226`
**Depends on**: T2, T4
**Done when**:
- `GET /squad/squads` e `GET /squad/squads/{slug}` são `async def` e usam `await store_corpus.*` — **nunca** `db_call` (`ASYNC-02`)
- `create_session` usa `await store_corpus.load_squad(...)`
- Payloads inalterados: `{slug, name, recipe, description}` e `{slug, name, recipe, phases[]}` (`SEC-01`)
**Tests**: teste que exercita as rotas com timeout curto — deadlock falha por timeout, não pendura a suíte
**Gate**: `pytest -q tests/test_api_flow.py tests/test_routes_*.py` + baseline
**Requisitos**: `ASYNC-02`, `ASYNC-03`, `SEC-01`

---

### T7 [P] — Guarda de `db_call` contra chamada de dentro do loop

**What**: `db_call` levanta imediatamente se já estiver no event loop do app.
**Where**: `src/db.py:189-198`
**Depends on**: —
**Done when**:
- `asyncio.get_running_loop()` bem-sucedido dentro de `db_call` → `RuntimeError` com mensagem que explica o erro de programação
- Mensagem cita o caminho correto (`await store_corpus.*` a partir de contexto async)
**Tests**: teste que chama `db_call` de dentro de uma corrotina e espera `RuntimeError` — **não** timeout
**Gate**: `pytest -q tests/test_db*.py` + baseline
**Requisitos**: `ASYNC-04`
**Nota**: independente da feature. Vale sozinho — a ausência da guarda transforma erro de programação em serviço pendurado.

---

### T8 — Entregável: bundle visual do banco + `DictLoader`

**What**: `load_visual_bundle` + troca do `FileSystemLoader`.
**Where**: `src/store_corpus.py`, `src/engine/loader.py`, `src/engine/deliverable.py`
**Depends on**: T1
**Reuses**: `models.CrewVisualArtifactORM`, `ChainableUndefined`
**Done when**:
- Uma query traz o artefato do `path` + todos os `category='partial'`
- `DictLoader` chaveado por **caminho completo E basename** (`design.md` §2.3) — sem isso `{% import "_readout.html" %}` não resolve
- Basename duplicado no bundle **levanta**, em vez de uma versão vencer em silêncio
- `context_schema` (JSON) substitui a leitura de `{template}.context.json`
- Template ausente → `warning` + `return None` (comportamento de hoje preservado; única exceção a D-1, e é proposital)
- `_skill_path`, `_load_context_example`, `_jinja_envs`, `_jinja_env` removidos
**Tests**: `tests/test_deliverable.py` adaptado + teste de paridade byte a byte do HTML para os **7** readouts
**Gate**: `pytest -q tests/test_deliverable.py` + baseline
**Requisitos**: `TPL-01..05`

---

### T9 — Provas: não-leitura de arquivo, paridade e migração da suíte

**What**: Os testes que provam a feature, e a reorganização da suíte (D-5).
**Where**: `tests/test_pg_corpus_runtime.py` (novo), `tests/test_loader.py` → `tests/test_pg_loader.py`, `tests/test_nao_vaza_llm.py`
**Depends on**: T5, T8
**Done when**:
- **Prova de ausência de leitura** (`CORE-09`): instrumenta `builtins.open` **e** `os.listdir` (`load_dossier` e `list_squads` varrem diretório sem `open`) e roda uma sessão completa com provider dublê. Assert: zero acessos a `crew_data/` e `data/squads/`
- A prova roda para os **6** manifestos de `data/squads/` — não um só
- **Paridade** (`CORE-07`): monta pelo `src/corpus/parser` (leitor de arquivo legítimo) e pelo banco, compara campo a campo `Squad`/`Recipe`/`Agent[]`
- `test_loader.py` → `test_pg_loader.py` com marcador `pg` e fixture de ingestão
- `test_corpus_*.py` **intactos** — testam o parser/ingestor, cuja fonte continua sendo arquivo
- `test_nao_vaza_llm.py` varre `/squad/squads` e `/squad/squads/{slug}` contra `model`/`persona`/`source_path`/`content_hash` (`SEC-02`)
- **Delta do baseline nomeado explicitamente** no fechamento da task, e a questão da cobertura `pg` fora do gate default (ver topo) levantada com o time
**Gate**: `pytest -q` (diff de baseline com delta explicado) **e** `pytest -m pg -q` verde
**Requisitos**: `CORE-07`, `CORE-09`, `SEC-02`

---

### T10 — Limpeza: o motor esquece o layout de arquivos

**What**: Remover as últimas referências a `CREW_SKILL_DIR`/`SQUADS_DIR` fora do ingestor.
**Where**: `src/engine/`, `src/routes/`, `src/main.py:46`
**Depends on**: T5, T6, T8
**Done when**:
- `grep -rn "CREW_SKILL_DIR\|SQUADS_DIR" src/engine src/routes` → vazio
- Consumidores restantes: só `src/corpus/` e `scripts/ingest_crew_data.py`
- `config.CREW_SKILL_DIR` e `config.SQUADS_DIR` **permanecem obrigatórias** (D-4) — âncoras do ingestor e da suíte de corpus
- O log de boot `main.py:46` (`skill_dir=…`) passa a informar a fonte real (banco), senão vira log mentiroso
**Tests**: um teste de grep é aceitável aqui — o critério é textual
**Gate**: `pytest -q` + baseline
**Requisitos**: `CLEAN-01`, `CLEAN-02`

---

## Grafo de dependências

```
T0 (baseline) ──▶ T1 [P] ─┬─▶ T4 ─▶ T6 ─┐
                  T2 [P] ─┤              ├─▶ T10
                  T3 [P] ─┴─▶ T5 ────────┤
                            T8 ──────────┤
                  T7 [P] (independente)  │
                            T9 ◀─────────┘ (depende de T5, T8)
```

T1, T2, T3 e T7 são paralelizáveis. **T1-T3 escrevem no mesmo arquivo novo**
(`store_corpus.py`): se forem para sub-agentes em paralelo, revisar o `git diff`
**completo** antes de commitar — precedente registrado de perda de trabalho nesse padrão.

---

## Rastreabilidade

| Requisito | Task | Status |
|---|---|---|
| CORE-01, CORE-02 | T1, T5 | ✅ Done |
| CORE-03, CORE-05 | T2, T5 | ✅ Done |
| CORE-04, CORE-06 | T3, T5 | ✅ Done |
| CORE-07 | T9 | ✅ Done |
| CORE-08 | T1 (coberto pelo mapeamento de `gate` nas fases) + T9 | ✅ Done |
| CORE-09 | T9 | ✅ Done |
| FAIL-01, FAIL-02 | T4 | ✅ Done |
| FAIL-03 | T2 | ✅ Done |
| FAIL-04 | T4 (propagação; `_run_session` já marca `status=error`) | ✅ Done |
| FAIL-05 | T3 | ✅ Done |
| TPL-01..05 | T8 | ✅ Done |
| SEC-01 | T2, T6 | ✅ Done |
| SEC-02 | T1, T9 | ✅ Done |
| SEC-03 | T4 | ✅ Done |
| ASYNC-01 | T5 | ✅ Done |
| ASYNC-02, ASYNC-03 | T6 | ✅ Done |
| ASYNC-04 | T7 | ✅ Done |
| CLEAN-01, CLEAN-02 | T10 | ✅ Done |

**Coverage:** 28 requisitos, 28 mapeados, 0 órfãos.

---

## Blockers registrados (não bloqueiam T1-T10; bloqueiam a operação)

| # | Item | Onde |
|---|---|---|
| B-1 | DELETEs antes dos UPDATEs violam `RESTRICT` ao renomear artefato referenciado | `scripts/ingest_crew_data.py:282` |
| B-2 | FK composta sem `ON UPDATE CASCADE`: trocar a `recipe:` de um squad nunca ingere | `scripts/ingest_crew_data.py:294` |
| B-3 | `_mudou` só compara `content_hash`; `ordinal` de slice fica obsoleto → **ordem do prompt corrompida** | `scripts/ingest_crew_data.py:223` |

Vêm da revisão do `feat/crew-corpus-entidades` (já mergeado). Com D-1, a ingestão vira
pré-requisito de deploy — o que torna B-1 e B-2 impeditivos de operação, e B-3 uma
corrupção silenciosa do que o agente lê. Recomendo tratá-los **antes** do deploy desta
feature, em spec própria (são bugs do ingestor, não desta mudança).


---

## Resultado da execução (2026-07-26)

**Gate default:** 22 falhas, **mesmos IDs** do baseline. 0 novas, 0 sumiram.
**Gate `pg`:** 7 falhas, **mesmos IDs** do baseline (capturado em worktree no HEAD).
0 novas, 0 sumiram. 135 passam (eram 75 — os +60 são os testes desta spec).

O delta de IDs previsto por D-5 ficou em **zero** porque `test_loader.py` foi *renomeado*
para `test_pg_loader.py`: seus 9 IDs saíram do gate default e entraram no gate `pg`, e
ambos os baselines foram comparados separadamente. A recalibração prevista no risco R-1
não foi necessária.

### Dois achados que a execução revelou (nenhum era previsível pelo mapeamento)

**A-1 — `_readout-base.css` nunca foi ingerido. Bloqueava 100% dos entregáveis.**
`parse_visual_artifacts` filtrava `.html`, e o `_readout-base.css` é template do Jinja
(os 7 readouts fazem `{% include %}` dele dentro do `<style>`), não asset. Em disco o
`FileSystemLoader` o achava por vizinhança; no banco ele simplesmente não existia, então
todo readout falharia com `TemplateNotFound` e cairia no fallback markdown — sem erro
visível, porque `build_deliverable` degrada em silêncio. Corrigido em
`src/corpus/parser.py` (`.html` + `.css`); contagem de artefatos 39 → 40, partials 1 → 2.

✅ **Reingestão no RDS dev feita em 2026-07-26 17:13** (`scripts/ingest_crew_data.py`,
perfil `aws_aira_plataform`). Plano era exatamente **1 INSERT** (`_readout-base.css`) e
0 updates / 0 deletes — por isso nenhum dos blockers do ingestor (B-1 DELETE-antes-de-
UPDATE, B-2 FK sem `ON UPDATE CASCADE`, B-3 `ordinal` obsoleto) se aplicava: todos
dependem de update ou delete no plano.

Verificado contra o RDS dev depois: 40 artefatos, 2 partials, CSS de 7097 bytes,
`crew_ingest_runs` com `status=ok` e `corpus_hash` novo (`93a68ab4…`). E a prova que
importa: os **4 readouts** de fato referenciados pelos 6 manifestos vivos renderizam do
bundle do banco, com o CSS inline, zero falhas.

O teste que existia para pegar exatamente isso (`test_nenhum_arquivo_do_corpus_e_
descartado_em_silencio`) não pegou: ele espelhava o filtro `.html` do parser, então
mediu a si mesmo e ficou verde com o corpus incompleto. Corrigido junto.

**A-2 — o Alembic desabilita os loggers do app, e isso invalida testes de log.**
`alembic.ini` tem seção de logging, então `command.upgrade` chama
`logging.config.fileConfig`, que marca `disabled=True` em todo logger já existente e
nunca desfaz. Depois de `prepared_db` (ou de `test_pg_corpus_schema`, que roda migration
no corpo do teste), `logger.warning(...)` de qualquer módulo do app não chega a handler
nenhum. Um teste que afirme "isto avisa" falha por motivo nenhum; um que afirme "isto
NÃO loga o segredo X" **passa sempre**. Curado por fixture autouse em `conftest.py`.

### Desvios do plano

| Desvio | Motivo |
|---|---|
| O loader de arquivo foi **preservado** em `tests/corpus_files.py`, não descartado | O design (§8) previa usar `src/corpus/parser` como fonte de paridade. Na prática, os testes do MOTOR (`test_runner_stub`, `test_trace_*`, os 3 por receita) precisavam de um corpus e não estão testando a origem dele — sem isso, cada um exigiria Postgres. O parser produz `*Doc`, não modelo de domínio; converter seria código novo que poderia divergir. |
| `store_corpus.load_dossier` virou `load_dossier_parts` (devolve lista) | O cap por parte (`DOSSIER_FILE_MAX_CHARS`) é política do motor. Devolver o texto pronto tiraria do `engine/loader` a capacidade de aplicá-lo por parte. |
| `test_api_flow` e `test_create_idempotency` passaram a usar `corpus_ingerido` | A existência de um time virou fato de banco: com schema vazio, `POST /sessions` responde 404 e os módulos inteiros quebravam. |
| `test_load_squad_quality_gate` não foi portado | Escrevia um `qg.yaml` em `tmp_path` e apontava `SQUADS_DIR` para lá. Com o corpus no banco não existe "manifesto avulso"; a leitura de `quality_gate` com rubrica é coberta contra o manifesto real. |
| `db_call` também fecha a corrotina no caminho `APP_LOOP is None` | Aparecido ao testar a guarda nova: a guarda antiga deixava `coroutine was never awaited` no gc, um segundo aviso longe da causa. |
