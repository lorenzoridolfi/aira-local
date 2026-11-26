# Design — Corpus do `crew_data/` em runtime vindo do banco

**Spec:** `spec.md` · **Decisões:** `context.md` (D-1 a D-7)

---

## 1. Arquitetura

```mermaid
flowchart LR
  subgraph rotas["src/routes/ — event loop"]
    S["sessions.py<br/>async create_session"]
    Q["squads.py<br/>async (hoje def)"]
  end

  subgraph motor["src/engine/ — thread daemon do worker"]
    R["runner.py"]
    L["loader.py<br/>(fachada SÍNCRONA)"]
    D["deliverable.py"]
  end

  SC["src/store_corpus.py<br/>NOVO — async, SQLAlchemy"]
  DB[("schema crew<br/>14 tabelas crew_*")]
  B["db.db_call<br/>ponte sync→async"]

  S -->|await| SC
  Q -->|await| SC
  R --> L
  D --> L
  L -->|db_call| B
  B --> SC
  SC --> DB

  style SC fill:#1f6feb,color:#fff
  style B fill:#9a6700,color:#fff
```

**Regra que dita o desenho:** o pool asyncpg é preso ao event loop do app. Quem já está
no loop chama `store_corpus` direto com `await`; quem está em thread passa por
`db.db_call`. Nunca o contrário — `db_call` chamado de dentro do loop pendura o serviço
(`ASYNC-02`).

Por isso a fronteira não é "loader vs. store": é **em que contexto o chamador roda**.

| Chamador | Contexto | Caminho |
|---|---|---|
| `runner.py:235-244`, `:423`, `:367` | thread daemon | `loader.*` (sync) → `db_call` → `store_corpus.*` |
| `deliverable.build` | thread daemon | `loader.load_visual_bundle` (sync) → `db_call` |
| `routes/sessions.py:226` | event loop (`async def`) | `await store_corpus.load_squad(...)` — **não** passa pelo loader |
| `routes/squads.py:11,19` | threadpool (`def`) | vira `async def` → `await store_corpus.*` |

Converter as duas rotas de `squads.py` para `async def` resolve `ASYNC-03` por
construção, em vez de por disciplina: elimina o terceiro contexto.

---

## 2. Componentes

### 2.1 `src/store_corpus.py` (novo) — `CORE-01..06`

Camada de leitura async. Devolve **entidades de domínio do motor** (`engine.models`:
`Recipe`, `Agent`, `Squad`), não dicts — a tradução ORM→domínio acontece aqui, uma vez.

> Diferença deliberada de `store_catalog.py`, que devolve dicts em camelCase porque o
> consumidor dele é o front. Aqui o consumidor é o motor.

```python
async def load_recipe(slug: str) -> Recipe          # crew_recipes + roles + phases
async def load_agent(slug: str) -> Agent            # crew_agents
async def load_squad(slug: str) -> Squad            # crew_squad_manifests + members
async def load_dossier(slug: str) -> str            # crew_dossiers + slices
async def load_rubric(slug: str) -> str | None      # crew_methods.body
async def list_squads() -> list[dict]               # crew_squad_manifests
async def load_visual_bundle(template_path: str) -> VisualBundle | None
```

Toda leitura sob `db.read` (que já aplica `asyncio.shield` — protege o pool contra
cancelamento de SSE abortado, precedente do serviço).

**Consultas com JOIN, não N+1.** `load_squad` traz manifesto + membros numa query.
`load_recipe` traz receita + roles + phases numa query com `selectinload`. Ordenação
sempre explícita por `ordinal` — a ordem dos membros e das fases é semântica
(`crew_squad_manifest_members` tem `ordinal` na PK justamente porque `panelist` se
repete ×3).

### 2.2 `src/engine/loader.py` — fachada síncrona reimplementada

Mesmas assinaturas de hoje (`load_recipe(slug) -> Recipe` etc.), corpo trocado por
`db.db_call(store_corpus.X(slug))`. O diff em `runner.py` fica **zero**.

`_split_frontmatter`, `_first_heading` e a leitura de arquivo **saem** — a normalização
já aconteceu na ingestão. `_cap_dossier` **fica**: o corte por `config.DOSSIER_*` é
política do motor, não do corpus (`CORE-04`).

Ganha uma função: `load_visual_bundle(template_path)`, para `deliverable.py`.

### 2.3 `src/engine/deliverable.py` — `TPL-01..05`

Some: `_skill_path`, `_load_context_example`, `_jinja_envs`, `_jinja_env`,
`os.path.exists(template_path)`, `import os` (se não houver outro uso).

Entra:

```python
@dataclass
class VisualBundle:
    html: str                 # o template de entrada
    context_schema: dict      # ex-.context.json
    partials: dict[str, str]  # todos os artefatos category='partial'
```

`load_visual_bundle` faz **uma** query: o artefato do `path` pedido + todos os de
`category='partial'`. Os partials são 2 e compartilhados por todos os readouts — trazer
os dois sempre é mais barato que descobrir quais o template referencia.

**A armadilha das duas grafias (D-6).** O template importa por nome cru
(`{% import "_readout.html" %}`) mas a PK é o caminho completo
(`library/visual-artifacts/_readout.html`). O `DictLoader` é chaveado **pelas duas**:

```python
mapping = {}
for path, html in artefatos.items():
    mapping[path] = html                      # library/visual-artifacts/x.html
    mapping[os.path.basename(path)] = html    # x.html
env = Environment(loader=DictLoader(mapping), undefined=ChainableUndefined, autoescape=False)
html = env.get_template(os.path.basename(rel)).render(**context)
```

A chamada de entrada continua usando `basename`, exatamente como hoje
(`deliverable.py:601`) — o comportamento do template de entrada não muda.

> Colisão de basename entre categorias é possível em tese (dois `x.html` em pastas
> diferentes). No corpus real todos os artefatos vivem numa pasta só, então a PK já é
> única por basename. Vale um `assert` no bundle: basename duplicado levanta, em vez de
> uma das versões vencer em silêncio.

**Template ausente** (`TPL-04`): `load_visual_bundle` devolve `None`, e `build` mantém o
`warning` + `return None` de hoje. É a **única exceção ao fail-loud de D-1**, e é
proposital: um readout ausente não deve matar uma sessão que já gastou 24 chamadas de
LLM. A FK `fk_crew_recipes_readout_template` já torna o estado improvável.

### 2.4 Modelo de erro — `FAIL-01..05`

Em `store_corpus.py`:

```python
class CorpusNotFound(LookupError):
    """Slug não existe na tabela. Mensagem nomeia entidade e slug."""
    def __init__(self, entidade: str, slug: str): ...
```

Falha de banco (indisponível, timeout) **não** é convertida — propaga como está e cai
onde já cai hoje: `_run_session` marca `status=error` (`FAIL-04`), e a mensagem ao
cliente passa pelo sanitizador existente (`SEC-03`).

**Adaptação nas rotas (`FAIL-02`) — o ponto que vira 500 se esquecido:**

| Arquivo | Hoje | Vira |
|---|---|---|
| `routes/sessions.py:227` | `except FileNotFoundError` | `except CorpusNotFound` |
| `routes/squads.py:22` | `except FileNotFoundError` | `except CorpusNotFound` |

`CorpusNotFound` herda de `LookupError`, não de `OSError`: se um `except
FileNotFoundError` ficar para trás, o teste falha com 500 — barulhento, não silencioso.

### 2.5 Segurança — `SEC-01..03`

`store_corpus` devolve `engine.models.Agent`, que **não tem** os campos `model`,
`source_path` nem `content_hash`. O truncamento acontece na tradução ORM→domínio, num
lugar só — não em cada rota.

`list_squads` continua devolvendo exatamente `{slug, name, recipe, description}`.
`persona` fica em `Agent` (o motor precisa dela para o spawn) mas `Agent` nunca é
serializado por rota alguma — o teste de `SEC-02` varre as respostas, não o modelo.

---

## 3. Paridade: onde o banco **não** reproduz o arquivo

Verificado campo a campo contra o parser. Três divergências reais.

### 3.1 ⚠ Dossiê: o frontmatter hoje entra no prompt — no banco, não

`loader.load_dossier` faz `f.read().strip()` **sem separar frontmatter**
(`loader.py:148`). O texto injetado no spawn do agente hoje começa assim:

```
### comportamento-pme.md
---
dossier: setor-financeiro
slice: comportamento-pme
sources: [Pesquisa qualitativa com clientes PME — …]
---

# Setor Financeiro — Comportamento do Cliente PME
```

O parser guarda `body` **já sem** o frontmatter (`crew_dossier_slices.body`), com
`sources` numa coluna própria. Reconstruir byte a byte exigiria remontar YAML —
frágil e sem valor.

**Decisão:** aceitar a divergência e **declará-la**. O `sources` volta ao texto como
linha legível (é conteúdo de grounding, o resto é metadado de ingestão):

```
### comportamento-pme.md
_Fontes: Pesquisa qualitativa com clientes PME — …_

# Setor Financeiro — Comportamento do Cliente PME
```

**Consequência que precisa estar no radar:** o texto muda de tamanho, então o corte por
`DOSSIER_FILE_MAX_CHARS`/`DOSSIER_MAX_CHARS` cai em outro caractere. Isso **contraria o
critério `CORE-04`** como escrito ("mesmos limites" continua valendo; "mesmo caractere
de corte", que está em Edge Cases, não). **Emenda necessária na spec** — registrada em
§6.

### 3.2 Cabeçalho `### {filename}` e a ordem do INDEX

`load_dossier` ordena com `sorted()` e depois puxa `INDEX.md` para a frente
(`loader.py:142-143`), usando o **nome do arquivo** no cabeçalho `### `.

No banco isso está partido em duas fontes: `crew_dossiers.index_body` (o INDEX) e
`crew_dossier_slices` (o resto, com `ordinal` = posição no `sorted()` **excluindo** o
INDEX). Reconstrução:

```
### INDEX.md          ← crew_dossiers.index_body
### {filename}        ← slices ORDER BY ordinal
```

`filename` está na coluna — o cabeçalho sai idêntico. Ordem preservada por construção.

> Herdamos aqui o **finding #4 do code-review**: `_mudou` compara só `content_hash`, e
> `ordinal` deriva da listagem do diretório. Inserir um slice novo no meio de um dossiê
> deixa `ordinal` obsoleto no banco sem nenhuma entrada no plano. Com o motor lendo do
> banco, isso deixa de ser detalhe de ingestão e passa a **corromper a ordem do prompt**.
> Não é bug desta spec, mas esta spec o torna consequente. Registrar como blocker.

### 3.3 Nome do agente e defaults — sem divergência (verificado)

| Campo | `loader.load_agent` | `parser.parse_agent` | Igual? |
|---|---|---|---|
| `name` | `_first_heading(body) or meta["name"] or slug` | `first_heading(body) or meta["name"] or slug` | ✅ |
| `persona` | `body.strip()` | `body.strip()` | ✅ |
| `archetype` | `meta.get("archetype", "expert")` | `meta.get("archetype")`, NOT NULL + CHECK | ✅ ¹ |
| `description` | `meta.get("description", "")` | `str(meta.get("description") or "")` | ✅ |

¹ O default `"expert"` do loader nunca dispara: os 22 agentes do corpus declaram
`archetype`, e a CHECK da tabela impede ingerir sem ele. Some sem efeito.

Receita e manifesto: os campos batem 1:1 (`phase_id`/`role_id` já são `Text` no banco
*porque* o loader estringifica — decisão registrada na spec anterior).

---

## 4. Testes — `CORE-09`, D-5

### 4.1 A prova de que o arquivo não é mais lido

O ponto mais fácil de errar: `crew_data/` continua no disco (D-4), então "o entregável
saiu certo" **não prova nada**. A prova precisa ser de ausência de leitura:

```python
def test_sessao_completa_nao_abre_nenhum_arquivo_do_corpus(monkeypatch, corpus_no_banco):
    aberturas = []
    real_open = builtins.open
    def espiao(file, *a, **kw):
        p = os.fspath(file)
        if "crew_data" in p or "data/squads" in p:
            aberturas.append(p)
        return real_open(file, *a, **kw)
    monkeypatch.setattr(builtins, "open", espiao)
    monkeypatch.setattr(os, "listdir", espiao_listdir)   # load_dossier/list_squads usam listdir
    ...roda innovation-crew-v3 com provider dublê...
    assert aberturas == []
```

`os.listdir` precisa ser instrumentado junto: `load_dossier` (`:142`) e `list_squads`
(`:161`) varrem diretório sem `open`.

> Ver `feedback_criterio_aceite_amostra_de_um`: rodar isso com **um** squad prova pouco.
> A varredura roda para os 6 manifestos de `data/squads/`.

### 4.2 Paridade (`CORE-07`, `TPL-05`)

Teste de duas fontes, enquanto ambas existem: monta pelo disco (via `src/corpus/parser`,
que continua sendo o leitor de arquivo legítimo) e pelo banco, e compara. Cobre os 6
manifestos e os 7 readouts. É descartável depois — mas é o único momento em que as duas
fontes coexistem para serem comparadas.

### 4.3 Reorganização da suíte (D-5)

| Arquivo | Destino |
|---|---|
| `tests/test_loader.py` | → `tests/test_pg_loader.py`, marcador `pg`, fixture que ingere o corpus |
| `tests/test_deliverable.py` | template do banco; fixture de bundle |
| `tests/test_corpus_*.py` | **inalterados** — testam o parser/ingestor, cuja fonte continua sendo arquivo |
| `tests/test_nao_vaza_llm.py` | + varredura de `/squad/squads` e `/squad/squads/{slug}` (`SEC-02`) |

**⚠ Recalibração do gate.** O serviço tem 22 falhas ambientais pré-existentes e o gate
do projeto é "**mesmos IDs**, não mesma contagem". Esta spec **muda a lista de IDs de
propósito** (D-5 move testes para exigirem Postgres). O baseline precisa ser capturado
**antes** da primeira task e re-registrado depois, com o delta explicado — senão o gate
vira carimbo.

---

## 5. Ordem de implementação

```
T1  store_corpus.py: recipe + agent (CORE-01,02) ────┐
T2  store_corpus.py: squad + list_squads (CORE-03,05)├─ [P] independentes
T3  store_corpus.py: dossier + rubric (CORE-04,06)  ─┘
T4  CorpusNotFound + adaptação das 2 rotas (FAIL-01,02,03)   ← depende T1-T3
T5  loader.py reimplementado sobre db_call (ASYNC-01)        ← depende T1-T3
T6  routes/squads.py → async def (ASYNC-02,03)               ← depende T2,T4
T7  db_call: guarda contra chamada do loop (ASYNC-04)        ← independente
T8  visual bundle + DictLoader no deliverable (TPL-01..05)   ← depende T1
T9  testes de paridade (CORE-07) + prova de não-leitura (CORE-09)  ← depende T5,T8
T10 SEC-01..03 + limpeza CLEAN-01,02
```

T1-T3 são paralelizáveis. **Atenção ao precedente `feedback_parallel_agents_git_stash`:**
todas as três tocam o mesmo arquivo novo — se forem para sub-agentes em paralelo, revisar
o `git diff` completo antes de commitar.

---

## 6. Emendas que esta fase impõe à spec

| ID | Mudança | Motivo |
|---|---|---|
| `CORE-04` | O caso de borda "o corte cai no mesmo caractere de hoje" **deixa de valer** para dossiês | §3.1 — o texto muda (frontmatter sai, `Fontes:` entra) |
| — | Novo critério: o texto do dossiê montado do banco SHALL seguir o formato de §3.1, pinado por teste | Substitui a paridade byte a byte por um formato declarado |

---

## 7. Blockers e riscos que saem daqui

| # | Item | Severidade |
|---|---|---|
| B-1 | `ingest_crew_data.py:282` — DELETEs antes dos UPDATEs violam `RESTRICT` ao renomear um artefato referenciado | **Alta** — D-1 torna a ingestão pré-requisito de deploy |
| B-2 | `ingest_crew_data.py:294` — FK composta sem `ON UPDATE CASCADE`: trocar a `recipe:` de um squad nunca ingere | **Alta** — mesma razão |
| B-3 | `ingest_crew_data.py:223` — `_mudou` só compara `content_hash`; `ordinal` de slice fica obsoleto (§3.2) | **Média** — com o motor no banco, corrompe a ordem do prompt |
| R-1 | Recalibração do baseline de 22 falhas (§4.3) | Média — gate vira carimbo se não for feito |
| R-2 | Sessão passa a não rodar se o corpus não estiver ingerido naquele ambiente | Média — consequência aceita de D-1; precisa de runbook |

B-1 a B-3 vêm da revisão do `feat/crew-corpus-entidades` (já mergeado) e **não são
introduzidos por esta spec** — mas ela os torna consequentes.

---

## 8. O que este design **não** decide

- Se `src/corpus/parser.py` deveria ser a fonte do teste de paridade ou se o loader de
  arquivo antigo deveria ser preservado num módulo de teste. Optei pelo parser (já
  existe, já é testado, e é o que de fato produz o que está no banco).
- Formato exato da linha `_Fontes: …_` de §3.1 — é decisão de prompt. Fica pinada por
  teste na T3, ajustável sem mexer na arquitetura.
