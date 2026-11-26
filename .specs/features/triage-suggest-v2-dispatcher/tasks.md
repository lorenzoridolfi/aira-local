# Triagem v2 — Tasks

**Spec**: `.specs/features/triage-suggest-v2-dispatcher/spec.md`
**Contexto/decisões**: `.specs/features/triage-suggest-v2-dispatcher/context.md`
**Design**: inline (feature de um endpoint; sem `design.md`)
**Status**: Done — T1–T7 implementadas, gate verde (mesmas 22 falhas pré-existentes),
commits `5bc7ce0e`..`4982d789`

---

## Decisões de estrutura (design inline)

Três módulos novos, nenhum arquivo existente reescrito. A v1 (`src/routes/triage.py`) **não é
tocada** — é assim que TRIAGE2-15 ("v1 byte-a-byte") deixa de depender de disciplina e passa a
depender do diff.

| Módulo novo | Responsabilidade | Por que separado |
| --- | --- | --- |
| `src/triage_catalog.py` | Retrato único hub × corpus | É a única parte que toca banco. Isolada, o resto testa sem I/O. |
| `src/triage_choice.py` | Prompt verbatim + schema da LLM + guardrail + projeção | Puro: sem FastAPI, sem banco, sem provider. É o **processo** replicado do legacy. |
| `src/routes/triage_v2.py` | A rota: orquestra os dois + erros HTTP | Espelha `routes/triage.py` sem herdar sua decisão. |

Arquivos existentes tocados: **só** `src/main.py` (uma linha de `include_router`) e
`tests/test_nao_vaza_llm.py` (estender a varredura).

**Nada de `store_catalog.py` / `store_corpus.py` / `models.py` / `alembic/`** — restrição dura
da spec (TRIAGE2-18). O cruzamento é composição em `triage_catalog.py` sobre as funções de
leitura que já existem.

**Campo `team`**: fica como a spec definiu — a resposta emite `{squadId, engineSlug, name}` e
**não** emite `team`. Se preferir paridade byte-a-byte com o legacy, é uma linha em T3; avise
antes do Execute.

---

## Execution Plan

```
Fase 1 (paralelo — arquivos distintos, sem dependência)
  ├── T1  src/triage_catalog.py      [P]
  └── T2  src/triage_choice.py       [P]   (prompt + schema)

Fase 2 (sequencial — mesmo arquivo de T2)
  T2 ──→ T3  src/triage_choice.py          (guardrail + projeção)

Fase 3 (sequencial — precisa dos dois lados prontos)
  T1, T3 ──→ T4  src/routes/triage_v2.py + main.py

Fase 4 (paralelo — arquivos de teste distintos)
  T4 ──┬→ T5  tests/test_nao_vaza_llm.py       [P]
       └→ T6  tests/test_triage_v2_regressao.py [P]

Fase 5 (opcional, P3)
  T4 ──→ T7  scripts/dev/compara_triagem.py
```

Execução **sequencial por padrão**. Se quiser as fases 1 e 4 rodando de fato em paralelo (um
sub-agente por task), peça — não vou disparar sub-agentes sem você pedir.

---

## Task Breakdown

### T1: Retrato único do catálogo (hub × corpus) [P] ✅

**What**: Função que lê os dois catálogos uma vez e devolve a lista de times elegíveis, já
cruzada, ordenada e deduplicada.
**Where**: `src/triage_catalog.py` (novo) · `tests/test_triage_catalog.py` (novo)
**Depends on**: None
**Reuses**: `store_catalog.list_squads` (`store_catalog.py:149`), `store_corpus.list_squads`
(`store_corpus.py:225`), `routes/_guard.guard`
**Requirement**: TRIAGE2-08, TRIAGE2-09, TRIAGE2-10, TRIAGE2-19, TRIAGE2-20

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `async def build_catalog(...)` chama cada `list_squads` **uma vez** e devolve
      `list[TriageTeam]` (dataclass ou dict com `squadId`, `engineSlug`, `name`, `mission`,
      `recipe`), na ordem devolvida pelo hub
- [x] Squad sem chave `engineSlug` (ou vazia) fica de fora — leitura por `.get()`
- [x] Squad cujo `engineSlug` não existe em `crew_squad_manifests` fica de fora **com**
      `log.warning` nomeando `squadId` e o slug órfão
- [x] `engineSlug` duplicado entre dois squads: mantém o **primeiro da lista**, descarta o
      segundo, `log.warning` com os dois `squadId` (⚠ `ordinal` **não** está no payload)
- [x] `name` `None` → cai no `name` do manifesto; `mission` `None` → cai no `description` do
      manifesto; ambos ausentes → `""`
- [x] `recipe` vem SEMPRE do manifesto do corpus
- [x] Interseção vazia devolve lista vazia (quem transforma em 502 é T4)
- [x] Nenhum import de `fastapi` neste módulo além do que `_guard` já encapsula
- [x] Gate: `cd apps/api-ai-squad && .venv/bin/pytest -q` com o **mesmo conjunto de IDs de
      falha** do baseline (22) — comparar por `diff`, não por contagem
- [x] Testes novos: ~8 (sem `engineSlug`, órfão, duplicado, nulos, ordem, recipe do corpus,
      interseção vazia, uma leitura por request)

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_triage_catalog.py
```
Dublês das duas listas (sem banco): um squad sem `engineSlug`, um órfão e um duplicado não
aparecem no resultado; os warnings aparecem no `caplog`.

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): retrato único do catálogo de triagem (hub × corpus)`

---

### T2: Prompt do Dispatcher verbatim + schema da LLM [P] ✅

**What**: O texto do prompt replicado do legacy e o `BaseModel` da saída estruturada.
**Where**: `src/triage_choice.py` (novo) · `tests/test_triage_choice.py` (novo)
**Depends on**: None
**Reuses**: `apps/api-ai-squad-legacy/src/domain/dispatch/triage.py::build_triage_prompt`
(fonte da paridade), `domain/dispatch/matches.py` (forma do schema)
**Requirement**: TRIAGE2-06, TRIAGE2-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `build_triage_prompt(intake, catalog)` devolve **exatamente** o texto do legacy,
      incluindo o guardrail em prosa ("nunca escolha um vencedor sozinho quando mais de um se
      encaixa") e o "devolva uma lista vazia"
- [x] Cada linha do catálogo tem a forma `- {engineSlug}: {mission} (receita: {recipe})`
- [x] `_TriageMatches` = `{"candidates": [{"team": str, "reason": str}]}`, com
      `default_factory=list` em `candidates` (lista vazia é resposta válida, não erro)
- [x] Teste de **paridade** compara com a string do legacy copiada como constante do teste —
      falha se alguém reescrever o prompt
- [x] Módulo sem import de `fastapi`, de banco ou de provider
- [x] Gate: mesmo conjunto de 22 IDs de falha
- [x] Testes novos: ~4 (paridade do texto, formato da linha, catálogo vazio, schema aceita
      `candidates` ausente)

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_triage_choice.py -k prompt
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): prompt do Dispatcher e schema da triagem v2`

---

### T3: Guardrail `resolve_choice` + projeção da decisão ✅

**What**: A regra dos três casos (1 / 2+ / 0) e a projeção para o JSON da resposta.
**Where**: `src/triage_choice.py` (modificar) · `tests/test_triage_choice.py` (modificar)
**Depends on**: T2
**Reuses**: `apps/api-ai-squad-legacy/src/domain/dispatch/choice.py` (regra + os dois textos
de `prompt`), `adapters/http/sse.py::project_outcome` (forma da projeção)
**Requirement**: TRIAGE2-01, TRIAGE2-02, TRIAGE2-03, TRIAGE2-04, TRIAGE2-05, TRIAGE2-13,
TRIAGE2-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `validar(matches, catalog)` descarta id fora do catálogo (com `log.warning`) e
      deduplica preservando a primeira ocorrência — roda **antes** do guardrail
- [x] `resolve(candidatos_validos, catalog)` → 1 candidato: `{"selected": {...}}` · 2+:
      `{"prompt", "options"}` com **todos** os candidatos · 0: `{"prompt", "options"}` com o
      catálogo inteiro na ordem do hub, `reason` = missão
- [x] Os dois textos de `prompt` são os do legacy, verbatim (teste de paridade)
- [x] Caso 2+ **nunca** emite `selected`; caso 1 **nunca** emite `options`
- [x] `squadId`/`engineSlug`/`name` vêm do retrato de T1; só `reason` é texto da LLM
- [x] `reason` vazio no caso ambíguo é preservado como `""` (não descarta o candidato)
- [x] Todos os ids alucinados → cai no caso 0 (catálogo inteiro), **não** em erro
- [x] Gate: mesmo conjunto de 22 IDs de falha
- [x] Testes novos: ~10 (1/2+/0, só-alucinados, duplicados, reason vazio, os dois prompts,
      ausência mútua de `selected`/`options`, ordem do catálogo inteiro)

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_triage_choice.py
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): guardrail de escolha de time da triagem v2`

---

### T4: A rota `POST /squad/triage/suggest/v2` ✅

**What**: O endpoint que liga catálogo → prompt → LLM → guardrail, com os erros HTTP
declarados, e o registro no `main.py`.
**Where**: `src/routes/triage_v2.py` (novo) · `src/main.py` (1 linha) ·
`tests/test_routes_triage_v2.py` (novo)
**Depends on**: T1, T3
**Reuses**: `routes/triage.py` (estrutura da rota, `run_in_threadpool`, o padrão de log do
modelo), `routes/_guard.guard`, `llm.provider.get_llm_provider`
**Requirement**: TRIAGE2-10, TRIAGE2-11, TRIAGE2-13, TRIAGE2-16

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `POST /triage/suggest/v2` registrado com `prefix=API_PREFIX` (`/squad`) — path externo
      `POST /squad/triage/suggest/v2`
- [x] Request é `{challenge: str}` e **não** aceita `limit` (campo extra é ignorado ou 422,
      conforme o `model_config` adotado — decidir e documentar na docstring)
- [x] `challenge` vazio/só-espaços → 422 (validator, como a v1)
- [x] Retrato vazio (T1) → **502** `"catálogo sem time executável"` **antes** de chamar a LLM
- [x] `provider.structured` via `run_in_threadpool` (SDK bloqueante no event loop do asyncpg
      e dos SSE em curso)
- [x] Falha da LLM → 502 `"não foi possível sugerir times agora"`; exceção **completa** só no
      `log.warning`, junto do `f"{config.LLM_PROVIDER}:{config.active_model()}"`
- [x] Banco fora → 503 via `_guard`
- [x] Log distingue "lista vazia" de "N ids descartados: [...]" (TRIAGE2-16)
- [x] `response_model` **sem** campo de provider/modelo; nada de repetir o
      `SuggestResponse(..., model=modelo)` da v1 (kwarg que hoje o pydantic ignora em silêncio)
- [x] Gate: mesmo conjunto de 22 IDs de falha
- [x] Testes novos: ~10 (os 3 shapes ponta a ponta, 422, 502 catálogo, 502 LLM, 503 banco,
      `limit` recusado/ignorado, LLM não é chamada com catálogo vazio, log do modelo)

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_routes_triage_v2.py
```
`TestClient` **sem lifespan**, com `store`/provider dublados — se algum caminho tocar o
Postgres, o teste falha por conexão, e é esse o sinal (mesmo padrão de
`tests/test_routes_triage.py`).

**Tests**: unit · **Gate**: quick
**Commit**: `feat(api-ai-squad): POST /squad/triage/suggest/v2 com o processo do Dispatcher`

---

### T5: Varredura de vazamento de LLM cobre a v2 [P] ✅

**What**: Estender o teste de não-vazamento para os três shapes e os dois 502 da v2.
**Where**: `tests/test_nao_vaza_llm.py` (modificar)
**Depends on**: T4
**Reuses**: os casos já existentes do arquivo
**Requirement**: TRIAGE2-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `selected`, `options` (2+), `options` (catálogo inteiro), 502 de LLM e 502 de catálogo
      são varridos por provider/modelo/endpoint/deployment
- [x] A varredura roda sobre o **corpo serializado**, não sobre o objeto do response_model
- [x] Gate: mesmo conjunto de 22 IDs de falha
- [x] Testes novos: ~5

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_nao_vaza_llm.py
```

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-ai-squad): não-vazamento de LLM na triagem v2`

---

### T6: Regressão da v1 e prova de zero mudança estrutural [P] ✅

**What**: Provar que a v1 e os dois GETs do catálogo respondem como antes, e que o diff não
toca schema.
**Where**: `tests/test_triage_v2_regressao.py` (novo)
**Depends on**: T4
**Reuses**: `tests/test_routes_triage.py` (dublês e fixtures)
**Requirement**: TRIAGE2-15, TRIAGE2-18

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] `POST /squad/triage/suggest` (v1) responde o mesmo shape `{suggestions: [...]}` com os
      mesmos dublês de antes
- [x] `GET /squad/catalog/squads` e `GET /squad/squads` respondem as mesmas chaves de antes
      (os outros consumidores de `list_squads`)
- [x] Verificação manual registrada no commit:
      `git diff --stat` **não** lista `src/models.py`, `alembic/`, e o diff de
      `store_catalog.py`/`store_corpus.py` é vazio
- [x] Gate: mesmo conjunto de 22 IDs de falha
- [x] Testes novos: ~4

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q tests/test_triage_v2_regressao.py
git diff --stat -- apps/api-ai-squad/src/models.py apps/api-ai-squad/alembic \
  apps/api-ai-squad/src/store_catalog.py apps/api-ai-squad/src/store_corpus.py
# saída esperada: vazia
```

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-ai-squad): regressão da triagem v1 e das rotas de catálogo`

---

### T7: Script de comparação v1 × v2 (P3, opcional) ✅

**What**: Script de dev que roda o mesmo desafio nas duas rotas e imprime as duas decisões.
**Where**: `scripts/dev/compara_triagem.py` (novo)
**Depends on**: T4
**Reuses**: convenções de `scripts/dev/*`
**Requirement**: TRIAGE2-17

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [x] Recebe o desafio por argumento e a base URL por env
- [x] Imprime a decisão de cada rota lado a lado
- [x] **Nenhuma credencial hardcoded** (ver o histórico de segredos em `scripts/dev/*.mjs`)
- [x] Gate: mesmo conjunto de 22 IDs de falha (script não tem teste)

**Tests**: none (script de dev; a matriz não cobre `scripts/`) · **Gate**: quick
**Commit**: `chore(api-ai-squad): script de comparação da triagem v1 × v2`

---

## Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 módulo, 1 função pública | ✅ Granular |
| T2 | 1 módulo, 1 função + 1 schema | ✅ Granular |
| T3 | mesmo módulo de T2, 2 funções coesas | ✅ OK (coeso, mesmo arquivo) |
| T4 | 1 endpoint (+1 linha de wiring) | ✅ Granular |
| T5 | 1 arquivo de teste | ✅ Granular |
| T6 | 1 arquivo de teste | ✅ Granular |
| T7 | 1 script | ✅ Granular |

---

## Check 2 — Diagrama × definição

| Task | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | None | raiz da Fase 1 | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T1, T3 | `T1, T3 → T4` | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T4 | `T4 → T6` | ✅ |
| T7 | T4 | `T4 → T7` | ✅ |

T1 e T2 são `[P]` e não dependem um do outro (arquivos distintos). T5 e T6 são `[P]` e tocam
arquivos de teste distintos. T3 **não** é `[P]`: mesmo arquivo de T2.

---

## Check 3 — Co-locação de testes (TESTING.md)

Matriz: `api-ai-squad rotas` → **Unit (TestClient)**, `tests/test_routes_*.py`,
`.venv/bin/pytest -q`. Módulos `src/*` do serviço → **Unit (pytest)**.
Parallelism: `api-ai-squad unit` → **Parallel-Safe: Sim**. Nenhuma task exige `-m pg`
(tudo roda com store e provider dublados).

| Task | Camada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | `src/triage_catalog.py` | unit | unit | ✅ |
| T2 | `src/triage_choice.py` | unit | unit | ✅ |
| T3 | `src/triage_choice.py` | unit | unit | ✅ |
| T4 | rota + `main.py` | unit (TestClient) | unit | ✅ |
| T5 | teste de rota | unit | unit | ✅ |
| T6 | teste de rota | unit | unit | ✅ |
| T7 | `scripts/dev/` | não coberto | none | ✅ |

Nenhuma task produz código não verificado: T1–T4 escrevem seus testes no mesmo passo.

---

## Gate — como ler (TESTING.md §api-ai-squad)

O serviço tem **22 falhas ambientais pré-existentes** no gate default (corpus externo
`docs/_Testes_V1.7_*` ausente nesta máquina). Verde = **mesmo conjunto de IDs**, não mesma
contagem:

```bash
cd apps/api-ai-squad
.venv/bin/pytest -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort > /tmp/agora.txt
diff /tmp/baseline.txt /tmp/agora.txt   # tem de sair vazio
```

Capturar o `baseline.txt` **antes de T1**, no HEAD limpo.

---

## Requirement Traceability

| ID | Task | Status |
| --- | --- | --- |
| TRIAGE2-01 · 02 · 03 · 04 · 05 | T3 | Pending |
| TRIAGE2-06 · 07 | T2 | Pending |
| TRIAGE2-08 · 09 · 19 · 20 | T1 | Pending |
| TRIAGE2-10 | T1 (detecta) + T4 (502) | Pending |
| TRIAGE2-11 · 16 | T4 | Pending |
| TRIAGE2-12 | T5 | Pending |
| TRIAGE2-13 · 14 | T3 (regra) + T4 (ponta a ponta) | Pending |
| TRIAGE2-15 · 18 | T6 | Pending |
| TRIAGE2-17 | T7 (P3, opcional) | Pending |

**Cobertura**: 20/20 requisitos mapeados · 0 órfãos.
