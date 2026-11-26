# Origem do corpus configurável por flag — Design

**Spec:** `.specs/features/crew-corpus-fonte-configuravel/spec.md`
**Context:** `.specs/features/crew-corpus-fonte-configuravel/context.md` (D-1 a D-5)
**Status:** Draft

---

## Architecture Overview

A fronteira que já existe no serviço **não é** "loader × store": é **em que contexto o
chamador roda**. O pool asyncpg é preso ao event loop do app, e o worker de sessão roda em
thread daemon — daí os dois pontos de entrada de hoje (`engine/loader.py` síncrono,
`store_corpus.py` assíncrono).

Este design **mantém essa fronteira** e acrescenta uma segunda dimensão, ortogonal: a
**origem**. O resultado é uma matriz 2×2 com dois despachantes e dois adaptadores.

|  | origem `db` | origem `files` |
|---|---|---|
| **thread daemon** (`runner`, `deliverable`) | `engine/loader` → `db.db_call(store_corpus.*)` | `engine/loader` → `corpus_files.*` **direto** |
| **event loop** (rotas, triagem) | `corpus_source` → `await store_corpus.*` | `corpus_source` → `await asyncio.to_thread(corpus_files.*)` |

A célula de baixo-esquerda é a única que atravessa o loop, e é assim hoje. A de
cima-direita é a razão de o despacho **não** poder viver dentro de `store_corpus`: no modo
`files`, mandar a thread daemon marshalar uma leitura de disco para o event loop seria uma
travessia inútil — e faria uma sessão em modo arquivo depender de o loop estar vivo.

```mermaid
graph TD
    subgraph thread["thread daemon (worker da sessão)"]
        R[engine/runner.py] --> L[engine/loader.py<br/>fachada SÍNCRONA]
        D[engine/deliverable.py] --> L
    end
    subgraph loop["event loop (ASGI)"]
        RS[routes/sessions.py] --> P[corpus_source.py<br/>porta ASSÍNCRONA]
        RQ[routes/squads.py] --> P
        TC[triage_catalog.py] --> P
    end
    L -->|CORPUS_SOURCE=db| DBC[db.db_call]
    DBC --> SC[store_corpus.py<br/>adaptador BANCO]
    L -->|CORPUS_SOURCE=files| CF[corpus_files.py<br/>adaptador ARQUIVO]
    P -->|db| SC
    P -->|files| TT[asyncio.to_thread] --> CF
    SC --> PG[(tabelas crew_*)]
    CF --> FS[crew_data/ + data/squads/]
    CT[corpus_contract.py<br/>CorpusNotFound · VisualBundle] -.tipos.-> SC
    CT -.tipos.-> CF
    CFG[config.CORPUS_SOURCE] -.lido por chamada.-> L
    CFG -.lido por chamada.-> P
```

> `mermaid-studio` não está instalado neste ambiente — o diagrama fica inline. Instalar a
> skill daria render em SVG/PNG e validação do grafo. (Aviso dado uma vez.)

---

## Code Reuse Analysis

### O que já existe e é aproveitado

| Componente | Local | Como usar |
|---|---|---|
| Leitor de arquivo completo (7 leituras + `bundle_from_files` + adaptador async) | `tests/corpus_files.py` (290 linhas) | **Move** para `src/corpus_files.py` (D-4). É o `engine/loader.py` pré-MR !233; a maior parte do trabalho é endurecer o fail-soft, não escrever leitura. |
| `parse_dossier(folder, *, root)` | `src/corpus/parser.py:314` | **Chama** para montar as partes do dossiê no modo arquivo. É o MESMO parser que a ingestão usa, então o texto sai idêntico ao do banco por construção — resolve o CSRC-11 sem replicar regra. Custo baixo: lê uma pasta, não o corpus inteiro. |
| `CorpusNotFound`, `VisualBundle` | `src/store_corpus.py:63,356` | **Move** para `src/corpus_contract.py`, com re-export em `store_corpus` (nenhum `import` existente quebra). O adaptador de arquivo não pode depender do módulo de banco. |
| `db.db_call` + suas duas guardas (loop não registrado / chamada de dentro do loop) | `src/db.py:189` | **Inalterado.** Continua sendo o caminho do modo `db` a partir da thread. |
| Máquina de erro agregado de boot (`_required_one_of`, `_config_errors`, `_raise_on_config_errors`) | `src/config.py:130,166` | **Usa como está** para `CREW_CORPUS_SOURCE` — a mensagem de valor inválido já nasce citando `db\|files`. |
| Fixtures `corpus_do_disco`, `corpus_rotas_do_disco`, `bundle_do_disco` | `conftest.py:196-257` | **Simplificam.** Hoje elas fazem `monkeypatch` de 7 funções para simular arquivo; com a flag, viram `monkeypatch.setattr(config, "CORPUS_SOURCE", "files")`. Os ~40 arquivos de teste que as consomem não mudam — e passam a exercitar o caminho REAL do modo arquivo. |
| `espiao_de_arquivos` (instrumenta `open`/`os.listdir`/`os.path.isdir`) | `tests/test_pg_corpus_runtime.py:39` | **Reusa** para o modo `db` (é o CORE-09 atual) e inspira o espelho do modo `files`. |

### Pontos de integração

| Sistema | Como conecta |
|---|---|
| Secret Manager (`dev/aira/app`) | Ganha a chave `CREW_CORPUS_SOURCE`. É a única fonte de env do serviço (regra do produto); a task definition não muda. |
| Imagem Docker | Nada muda no `Dockerfile`/`.dockerignore` — `crew_data/` e `data/squads/` já entram no `COPY . /app/`. O que muda é o **status**: passa de incidental a contrato verificado (CSRC-14). |
| Alembic / schema `crew` | Não toca. Nenhuma migration nesta feature. |
| Ingestor `scripts/ingest_crew_data.py` | Não toca. Continua sendo o caminho arquivo→banco, agora explicitamente "o que popula a origem `db`". |

---

## Components

### 1. `corpus_contract` (novo)

- **Purpose**: os tipos compartilhados pelas duas origens, sem que nenhuma dependa da outra.
- **Location**: `src/corpus_contract.py`
- **Interfaces**:
  - `class CorpusNotFound(LookupError)` — `(entidade: str, slug: str)`; herda de `LookupError` e **não** de `OSError`, de propósito (um `except FileNotFoundError` esquecido tem de virar 500 barulhento, não fallback silencioso).
  - `class VisualBundle` — `templates: dict[str, str]`, `context_schema: dict`, `entry: str`.
- **Dependencies**: nenhuma.
- **Reuses**: as duas classes saem de `store_corpus.py` sem alteração de comportamento;
  `store_corpus` re-exporta (`from corpus_contract import CorpusNotFound, VisualBundle`)
  para não quebrar os imports existentes em rotas e testes.

### 2. `corpus_files` (promovido de `tests/`)

- **Purpose**: adaptador **síncrono** que lê o corpus de `crew_data/` + `data/squads/`.
- **Location**: `src/corpus_files.py`
- **Interfaces** (mesmos nomes e assinaturas de `store_corpus`, sem `async`):
  - `load_recipe(slug) -> Recipe`
  - `load_agent(slug) -> Agent`
  - `load_squad(slug) -> Squad`
  - `list_squads() -> list[dict]` — chaves `slug`, `name`, `recipe`, `description`
  - `load_dossier_parts(slug) -> list[str]` — **novo nome** (hoje é `load_dossier`, que devolve texto já cortado)
  - `load_rubric(slug: str | None) -> str | None`
  - `load_visual_bundle(path) -> VisualBundle | None` — hoje `bundle_from_files`
- **Dependencies**: `config.CREW_SKILL_DIR`, `config.SQUADS_DIR`, `yaml`, `corpus.parser.parse_dossier`, `corpus_contract`.
- **Reuses**: `tests/corpus_files.py` inteiro.
- **Mudanças obrigatórias em relação ao código movido**:

  | # | Hoje | Alvo | Requisito |
  |---|---|---|---|
  | a | `load_dossier` devolve `str` já capado, `""` se a pasta some | `load_dossier_parts` devolve `list[str]` **sem corte** e levanta `CorpusNotFound("dossiê", slug)` | CSRC-10, CSRC-11 |
  | b | Dossiê lido com `f.read()` cru — frontmatter YAML vai para o prompt | Monta via `parse_dossier`: `### INDEX.md` + corpo; `### {filename}` + `_Fontes: …_` + corpo | CSRC-11 |
  | c | `list_squads` faz `except Exception: continue` | Manifesto inválido levanta, nomeando o arquivo | CSRC-10 |
  | d | `load_recipe`/`load_agent`/`load_squad`/`load_rubric` levantam `FileNotFoundError` | Levantam `CorpusNotFound(entidade, slug)` | CSRC-10 |
  | e | `bundle_from_files` aceita basename duplicado (último vence) | Mesma checagem do banco: basename ambíguo levanta `CorpusNotFound("artefato visual (basename ambíguo)", base)` | Edge case da spec |
  | f | `_cap_dossier` duplicado aqui e no loader | Some daqui — o cap é política do MOTOR e vive só em `engine/loader` | CSRC-11 |
  | g | `_async` + `load_*_async` (dublês para teste de rota) | Some — quem adapta para async agora é `corpus_source` | CSRC-02 |

### 3. `corpus_source` (novo) — a porta assíncrona

- **Purpose**: ponto único de decisão da origem para quem roda **no event loop**.
- **Location**: `src/corpus_source.py`
- **Interfaces**: as 7 funções, todas `async def`, assinaturas idênticas às de `store_corpus` (é o contrato que os consumidores já usam).
- **Dependencies**: `config`, `store_corpus`, `corpus_files`.
- **Comportamento**:
  ```python
  async def load_squad(slug: str) -> Squad:
      if config.CORPUS_SOURCE == "files":
          return await asyncio.to_thread(corpus_files.load_squad, slug)
      return await store_corpus.load_squad(slug)
  ```
  - `asyncio.to_thread` e não chamada direta: o event loop serve os streams SSE de todas
    as sessões. Ler ~6 YAMLs em `list_squads` dentro do loop pausa keepalive de todo mundo.
    O custo é um hop de thread por leitura, em rota que já faz I/O.
  - `config.CORPUS_SOURCE` é lido **por chamada**, não capturado no import: em produção o
    valor é imutável (config é módulo, importado uma vez), e por chamada os testes
    alternam a origem com um `monkeypatch` de uma linha. Custo: uma leitura de atributo.

### 4. `engine/loader` (alterado) — a fachada síncrona

- **Purpose**: mesma de hoje (corpus para a thread daemon), agora com despacho de origem.
- **Location**: `src/engine/loader.py`
- **Interfaces**: **inalteradas** — `load_recipe`, `load_agent`, `load_squad`, `load_dossier`, `load_rubric`, `load_visual_bundle`, `list_squads`. `runner.py` e `deliverable.py` não mudam uma linha (CSRC-05).
- **Comportamento**:
  ```python
  def load_squad(slug: str) -> Squad:
      if config.CORPUS_SOURCE == "files":
          return corpus_files.load_squad(slug)      # já estamos numa thread: sem loop
      return db.db_call(store_corpus.load_squad(slug))
  ```
  - `load_dossier` continua sendo o dono do cap (`_cap_dossier` por parte e no total):
    pede `load_dossier_parts` à origem ativa e aplica `config.DOSSIER_*`. É o que mantém a
    política de janela do modelo em um lugar só, valendo para as duas origens.

### 5. `config` (alterado)

- **Location**: `src/config.py`
- **Acrescenta**, junto ao bloco `CREW_SKILL_DIR`/`SQUADS_DIR` (linhas 465-473), **antes** do `_raise_on_config_errors()` final:
  ```python
  CORPUS_SOURCE = _required_one_of("CREW_CORPUS_SOURCE", ("db", "files"))
  if CORPUS_SOURCE == "files":
      for rotulo, caminho in (("CREW_SKILL_DIR", CREW_SKILL_DIR), ("SQUADS_DIR", SQUADS_DIR)):
          if not os.path.isdir(caminho):
              _config_errors.append(f"{rotulo}: com CREW_CORPUS_SOURCE=files, precisa ser um diretório existente ({caminho})")
  ```
- **Notas**:
  - `_required_one_of` já entrega os dois modos de falha da CSRC-06 (ausente / valor não
    reconhecido) agregados com as demais envs.
  - A mensagem **cita o caminho resolvido**, abrindo exceção consciente à regra "só nomes
    de chave": a regra existe porque parte das envs é credencial, e um caminho de pasta não
    é. Sem o caminho, um `CREW_SKILL_DIR` relativo errado vira caça ao tesouro.
  - ⚠ Env nova obrigatória **quebra a coleta inteira da suíte** até `conftest._TEST_ENV`
    ganhar a chave — `import config` acontece na linha 77 do conftest.

### 6. `main.lifespan` (alterado)

- O log de boot hoje afirma `"[Crew] corpus=banco (schema %s, tabelas crew_*)"` — uma linha
  que passa a mentir metade das vezes. Vira:
  - `db` → `corpus=banco (schema crew, tabelas crew_*)`
  - `files` → `corpus=arquivo (<CREW_SKILL_DIR resolvido>, manifestos em <SQUADS_DIR>)`
- Nada de origem em `/health` (CSRC-08): a rota é pública e alcançável direto pelo ALB.

### 7. Consumidores no event loop (alterados — troca de import)

| Arquivo | Hoje | Alvo |
|---|---|---|
| `routes/squads.py:9,18,26,27` | `import store_corpus` + `await store_corpus.*` | `import corpus_source` + `await corpus_source.*` |
| `routes/sessions.py:26,229` | idem | idem |
| `triage_catalog.py:18,45` | idem | idem |

`from store_corpus import CorpusNotFound` pode continuar (re-export) ou apontar para
`corpus_contract` — preferir `corpus_contract`, deixando o re-export só como rede de
segurança para código não migrado.

---

## Data Models

Nenhum modelo novo, nenhuma migration. Os modelos de domínio (`engine/models.py`:
`Recipe`, `RecipeRole`, `RecipePhase`, `Agent`, `Squad`, `SquadMemberBinding`,
`QualityGate`) são o **contrato** que as duas origens produzem — e é justamente por eles
não terem `model`, `source_path` nem `content_hash` que o identificador do provider de LLM
não alcança uma resposta HTTP (CSRC-12), venha o dado de onde vier.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário |
|---|---|---|
| `CREW_CORPUS_SOURCE` ausente/vazia | `ConfigError` agregada no boot, citando a chave | Task não sobe; log nomeia a env |
| `CREW_CORPUS_SOURCE` com valor inválido | `ConfigError` citando `db\|files` | Task não sobe; nunca cai em `db` calado |
| `files` + `CREW_SKILL_DIR`/`SQUADS_DIR` inexistente | `ConfigError` no boot, com o caminho resolvido | Falha no boot, não na primeira sessão |
| Slug inexistente (qualquer entidade, qualquer origem) | `CorpusNotFound(entidade, slug)` | Rota → 404 (`routes/squads.py`, `routes/sessions.py`); sessão → falha nomeando o slug |
| Dossiê ausente | `CorpusNotFound("dossiê", slug)` nas **duas** origens (era `""` em arquivo) | Sessão falha em vez de o agente perder a âncora factual em silêncio |
| Manifesto YAML inválido em `list_squads` (files) | Levanta nomeando o arquivo (era `continue`) | `GET /squad/squads` → 500 em vez de catálogo com um time a menos, sem rastro |
| Template de readout ausente | `None` nas duas origens — **única** exceção ao fail-loud | Entregável cai no fallback markdown; a sessão (dezenas de chamadas de LLM) não é perdida pela apresentação |
| Artefato visual com basename ambíguo | `CorpusNotFound("artefato visual (basename ambíguo)", base)` nas duas | Falha explícita em vez de partial errado no render |
| `db_call` chamado de dentro do loop | Guarda existente em `db.py` levanta antes do deadlock | Inalterado |
| Corpus não ingerido, origem `db` | `list_squads()` → `[]` **com warning**; `load_*` levanta | Inalterado (comportamento de hoje) |
| `data/squads/` vazio, origem `files` | `[]` com o **mesmo** warning | Paridade: "não há times" nunca é silêncio em nenhuma origem |

---

## Tech Decisions

| Decisão | Escolha | Razão |
|---|---|---|
| Onde vive o despacho | **Dois despachantes** (`corpus_source` async, `engine/loader` sync) | A dimensão que já governa o código é o contexto de execução. Um despachante só forçaria a thread a atravessar o event loop no modo `files` — travessia inútil que ainda faria a sessão em arquivo depender do loop vivo. |
| Alternativa rejeitada: despachar dentro de `store_corpus` | Rejeitada | Diff menor (rotas não mudariam), mas o módulo cujo docstring é "leitura do corpus em PostgreSQL" passaria a servir arquivo, e a implementação de banco teria de sair dele mesmo assim para não recursionar. Troca honestidade por 5 linhas de import. |
| Modo `files` no event loop | `asyncio.to_thread` | O loop serve os SSE de todas as sessões; leitura de disco síncrona nele pausa keepalive alheio. |
| Momento de leitura da flag | Por chamada (`config.CORPUS_SOURCE`) | Imutável em produção (módulo importado uma vez) e alternável por `monkeypatch` de uma linha nos testes — o que permite reescrever 3 fixtures do conftest e fazer ~40 arquivos de teste existentes exercitarem o caminho real do modo arquivo. |
| Dossiê no modo arquivo | Reusa `corpus.parser.parse_dossier` | Garante por construção o mesmo texto que a ingestão gravou no banco (CSRC-11), em vez de reimplementar a separação de frontmatter e o formato `_Fontes:_`. Lê uma pasta, não o corpus inteiro. |
| Restante do modo arquivo (receita/agente/manifesto/rubrica/visual) | Leitura própria do `corpus_files`, **não** `corpus.parser.load_corpus` | `load_corpus` parseia e valida o corpus INTEIRO (grafo, FKs lógicas) — carga desproporcional para `load_agent(slug)` numa rota. D-4 do usuário já escolheu promover o leitor existente. |
| Nome do módulo de arquivo | `src/corpus_files.py` (raiz de `src/`, ao lado de `store_corpus.py`) | Simetria com o adaptador irmão. Não entra em `src/corpus/`, que é o pacote do INGESTOR e não está no caminho de execução. |
| Tipos compartilhados | Módulo novo `corpus_contract.py` + re-export em `store_corpus` | Sem ele, o adaptador de arquivo importaria do adaptador de banco — dependência invertida que reapareceria no primeiro `except`. O re-export mantém todos os imports atuais válidos. |
| Anti-drift entre os adaptadores | Teste de contrato comparando os nomes e as assinaturas dos dois módulos | Duas implementações da mesma porta divergem em silêncio; o teste é o que sustenta a promessa de D-1 (modo arquivo utilizável em produção). |

---

## Test Strategy

Gate default (`.venv/bin/pytest -q`, sem banco) — **baseline: 22 falhas ambientais
pré-existentes, comparadas por ID**, nunca por contagem:

| Teste | Cobre | Como |
|---|---|---|
| `tests/test_corpus_contract.py` (novo) | CSRC-09 | `store_corpus` e `corpus_files` expõem os mesmos 7 nomes com as mesmas assinaturas (`inspect.signature`); `corpus_source` cobre os 7; `engine.loader` cobre os 7 (com `load_dossier` no lugar de `load_dossier_parts`, declarado). |
| `tests/test_corpus_source_dispatch.py` (novo) | CSRC-01, CSRC-02, CSRC-05 | Com `config.CORPUS_SOURCE="files"`, `corpus_source.*` e `engine.loader.*` chamam `corpus_files` e **não** `db.db_call` (espião em `db.db_call`); com `"db"`, o inverso. |
| `tests/test_corpus_files.py` (novo) | CSRC-10, CSRC-11, edge cases | Dossiê ausente levanta; manifesto inválido levanta nomeando o arquivo; basename ambíguo levanta; formato das partes do dossiê bate com o do banco (string pinada); `load_rubric(None)` → `None`. |
| `tests/test_config_corpus_source.py` (novo) | CSRC-06, CSRC-07 | Env ausente/inválida → `ConfigError` citando a chave e os valores; `files` + pasta inexistente → `ConfigError` com o caminho. Reimportando `config` em subprocesso/`importlib.reload` com env controlada. |
| Fixtures `corpus_do_disco`/`corpus_rotas_do_disco`/`bundle_do_disco` reescritas | CSRC-01 na prática | ~40 arquivos de teste do motor passam a rodar **pelo caminho real** do modo `files`, sem mudar uma linha neles. Regressão aqui é sinal forte. |

Gate `-m pg` (**baseline: 7 falhas pré-existentes, por ID**):

| Teste | Cobre | Como |
|---|---|---|
| `tests/test_pg_corpus_runtime.py` (existente, ajustado) | CSRC-04 | Passa a fixar `CORPUS_SOURCE="db"` explicitamente. O CORE-09 (espião de `open`/`os.listdir`/`os.path.isdir`) continua provando zero acesso a disco, agora como propriedade **do modo**, não do serviço. |
| espelho de modo `files` no mesmo arquivo (novo) | CSRC-03 | Espião em `db.read`: uma sessão em modo `files` faz **zero** leitura de corpus no banco (as escritas de sessão em `store.py` continuam e não contam). |
| `tests/test_pg_corpus_paridade.py` (novo) | CSRC-09, CSRC-10, CSRC-11, CSRC-12 | Para os **6 manifestos** do corpus (amostra de 1 não prova nada — cada um exercita uma combinação: com/sem dossiê, com/sem quality-gate, com/sem synthesizer, papel repetido): roda as 7 funções nas duas origens e compara campo a campo, inclusive os casos de erro. Usa `corpus_ingerido` (ingestão real pelo próprio script). |
| `tests/test_nao_vaza_llm.py` (existente) | CSRC-12, CSRC-08 | Deve rodar nas **duas** origens: o payload das rotas não pode ganhar campo por mudança de fonte. |

Fora do pytest (UAT, CSRC-13/14):

- `docker build` + `docker run` com `CREW_CORPUS_SOURCE=files` contra um banco **sem**
  corpus ingerido: `GET /squad/squads` responde e uma sessão completa produz entregável.
- O mesmo container com `=db` e o corpus ingerido: comportamento de hoje.

---

## Ordem de implantação (não é detalhe)

1. `CREW_CORPUS_SOURCE` entra no secret `dev/aira/app` (e no seed do LocalStack para o lab
   local) **com valor `db`** — o comportamento de hoje.
2. Cada dev acrescenta a chave ao `.env` local (o arquivo é gitignored; `.env.example`
   passa a documentá-la).
3. Só então a imagem que exige a env vai a deploy.

Inverter 1 e 3 derruba a task no boot com `ConfigError` — que é exatamente o
comportamento pedido (D-3), e por isso a ordem é requisito, não recomendação.

---

## Adendo (pós-merge com `squad-progresso-fase-e-prefetch`)

A matriz 2×2 continua descrevendo o desenho, mas **a coluna da thread mudou de granularidade**:
o motor não lê mais entidade por entidade. `engine/loader.load_run_bundle` monta um
`RunBundle` inteiro numa travessia, e é ali que o despacho entra.

|  | origem `db` | origem `files` |
|---|---|---|
| **thread daemon** (runner) | `load_run_bundle` → 1 × `db_call(db.read(_op))` com os 6 `fetch_*` | `load_run_bundle` → `corpus_files.run_bundle_from_files` (0 travessias) |
| **event loop** (rotas, triagem) | `corpus_source` → `await store_corpus.*` | `corpus_source` → `await asyncio.to_thread(corpus_files.*)` |

Três consequências que o design original não previa:

1. **A retomada não é corpus.** `done_artifacts`/`adjustments` são estado de sessão e
   continuam no banco nos dois modos — em modo arquivo, uma run nova faz 0 travessias e uma
   retomada faz 1.
2. **O construtor do bundle de arquivo é único.** Era um espelho manual em
   `tests/corpus_files.py`; virou `src/corpus_files.run_bundle_from_files`, chamado pelo
   loader. O cap do dossiê entra por parâmetro (`cap=cap_dossier`) em vez de copiado.
3. **A fachada não pode reexpor leitura avulsa.** `test_corpus_contract` passou a afirmar o
   inverso do que afirmava: se as 7 funções voltarem ao `engine/loader`, o caminho que o
   prefetch fechou reabre — e o único sintoma seria lentidão.
