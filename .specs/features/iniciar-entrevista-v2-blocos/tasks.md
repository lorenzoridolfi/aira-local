# Iniciar Entrevista v2 (perguntas estruturadas + SSE) — Tasks

**Spec**: `.specs/features/iniciar-entrevista-v2-blocos/spec.md`
**Design**: `.specs/features/iniciar-entrevista-v2-blocos/design.md`
**Status**: ✅ Done — 6/6 tasks (branch `feature/iniciar-entrevista-v2-sse`)
**Baseline de testes**: 158 passed / 22 skipped → **192 passed / 22 skipped** (+34 novos, zero regressão)

> **Decisão travada (zero-toque v1)**: para garantir o goal "v1 inalterado", o generator do v2
> **duplica** o bloco de persistência (salvar upload + `criar_entrevista`, ~10 linhas) em vez de
> extrair um helper compartilhado de `iniciar_entrevista` (v1). O helper compartilhado fica como
> melhoria **opcional** futura (não bloqueia esta entrega).

---

## Execution Plan

### Phase 1: Fundações (Paralelo — arquivos independentes)

T1 (`schemas.py`) e T2 (`utils/roteiro.py`) tocam arquivos distintos, com test files distintos — sem interferência.

```
T1 [P] ──┐
          ├──→ Phase 2
T2 [P] ──┘
```

### Phase 2: Serviço — extração síncrona (Sequencial)

T3 adiciona `extrair_perguntas_v2` em `services/entrevista.py`; usa o schema (T1) e os helpers (T2).

```
T1, T2 ──→ T3 ──→ Phase 3
```

### Phase 3: Serviço — generator SSE (Sequencial, mesmo arquivo)

T4 adiciona `iniciar_entrevista_v2_stream` em `services/entrevista.py`. Logicamente independe de T3
(usa `_processar_uma_persona` existente), mas é **mesmo arquivo** → sequenciado após T3.

```
T3 ──→ T4 ──→ Phase 4
```

### Phase 4: Rota (Sequencial)

T5 adiciona o handler `POST /entrevistas/v2/iniciar`; depende da extração (T3) e do generator (T4).

```
T4 ──→ T5 ──→ Phase 5
```

### Phase 5: Integração + regressão (Sequencial)

T6 valida ponta a ponta (consumo do stream SSE via TestClient) e a não-regressão do v1.

```
T5 ──→ T6
```

---

## Task Breakdown

### T1: Schemas de roteiro estruturado em `schemas.py` [P]

**What**: Adicionar `BlocoRoteiroInput` e `RoteiroEstruturadoInput` (espelham `BlocoPerguntas`/`PerguntasInput` do script), com `field_validator` que faz strip e exige bloco não-vazio.
**Where**: `schemas.py` (adicionar) + `tests/test_roteiro_estruturado_schema.py` (novo)
**Depends on**: None
**Reuses**: Padrão Pydantic já em `schemas.py` (`BaseModel`, `Field`); formato do script `generate_interview_responses_v2.py:122-130`
**Requirement**: P1.1, P1.8

**Implementation** (ver design.md §1):
```python
from pydantic import BaseModel, Field, field_validator  # field_validator é novo no import
class BlocoRoteiroInput(BaseModel):
    titulo_bloco: str = Field(..., min_length=1)
    perguntas: List[str] = Field(..., min_length=1)
    @field_validator("perguntas")
    @classmethod
    def _strip_e_exigir_nao_vazio(cls, v): ...
class RoteiroEstruturadoInput(BaseModel):
    blocos: List[BlocoRoteiroInput] = Field(..., min_length=1)
```

**Done when**:
- [ ] `RoteiroEstruturadoInput`/`BlocoRoteiroInput` existem em `schemas.py`
- [ ] `field_validator("perguntas")` faz strip e **levanta `ValueError`** se a lista ficar vazia
- [ ] `from pydantic import ... field_validator` adicionado (sem quebrar imports existentes)
- [ ] Testes em `tests/test_roteiro_estruturado_schema.py`:
  - `test_valido_ok` — `{blocos:[{titulo_bloco:"R", perguntas:["a","b"]}]}` valida
  - `test_perguntas_em_branco_descartadas` — `["", " ", "real"]` → `perguntas==["real"]`
  - `test_bloco_perguntas_vazias_erro` — `perguntas:[]` → `ValidationError`
  - `test_bloco_so_em_branco_erro` — `["", "  "]` → `ValidationError`
  - `test_sem_titulo_bloco_erro` — falta `titulo_bloco` → `ValidationError`
  - `test_blocos_vazio_erro` — `{blocos:[]}` → `ValidationError`
- [ ] Gate verde; test count ≥ 186 (180 + 6)

**Tests**: unit (Pydantic puro, sem DB/LLM)
**Gate**: quick → `source venv/bin/activate && python -m pytest tests/test_roteiro_estruturado_schema.py -v`
**Commit**: `feat(schemas): add RoteiroEstruturadoInput for structured interview scripts`

---

### T2: Helpers de roteiro estruturado em `utils/roteiro.py` [P]

**What**: Adicionar `parece_roteiro_estruturado(obj)` (detecção: dict com `blocos` lista) e `perguntas_de_roteiro_estruturado(roteiro)` (normaliza para `[{bloco, pergunta}]` preservando ordem).
**Where**: `utils/roteiro.py` (adicionar) + `tests/test_roteiro_helpers.py` (novo)
**Depends on**: None
**Reuses**: Representação interna `[{bloco, pergunta}]` já produzida por `parse_roteiro`
**Requirement**: P1.2, P2.1, P2.2

**Implementation** (ver design.md §2):
```python
def parece_roteiro_estruturado(obj) -> bool:
    return isinstance(obj, dict) and isinstance(obj.get("blocos"), list)
def perguntas_de_roteiro_estruturado(roteiro) -> list[dict]:
    return [{"bloco": b.titulo_bloco, "pergunta": p} for b in roteiro.blocos for p in b.perguntas]
```

**Done when**:
- [ ] Ambas as funções existem em `utils/roteiro.py`
- [ ] `parece_roteiro_estruturado`: `True` p/ `{"blocos":[...]}`; `False` p/ lista `[...]`, dict sem `blocos`, `None`, str
- [ ] `perguntas_de_roteiro_estruturado` preserva ordem e mapeia `titulo_bloco`→`bloco`
- [ ] Testes em `tests/test_roteiro_helpers.py`:
  - `test_parece_estruturado_true/false` (dict com blocos; lista legada; dict sem blocos; None)
  - `test_normaliza_preserva_ordem` — 2 blocos → flat ordenado, `bloco` correto
  - `test_normaliza_titulo_duplicado` — dois blocos com mesmo `titulo_bloco` → ambos preservados
- [ ] Gate verde; test count ≥ 191 (186 + 5)

**Tests**: unit (puro, sem DB/LLM). Usa um `RoteiroEstruturadoInput` real (de T1) ou um stub `SimpleNamespace`.
**Gate**: quick → `source venv/bin/activate && python -m pytest tests/test_roteiro_helpers.py -v`
**Commit**: `feat(roteiro): add structured-script detection and normalization helpers`

---

### T3: `extrair_perguntas_v2` em `services/entrevista.py`

**What**: Função síncrona que tenta JSON estruturado → valida (`RoteiroEstruturadoInput`) → normaliza; senão cai no `parse_roteiro` legado. **422 estrito** quando "parece estruturado" e falha o schema.
**Where**: `services/entrevista.py` (adicionar) + `tests/test_entrevista_iniciar_v2.py` (novo)
**Depends on**: T1 (schema), T2 (helpers)
**Reuses**: `roteiro.parse_roteiro`; extração de texto do v1 (`extract_pdf_text`, decode JSON/texto — `iniciar_entrevista:203-212`); `HTTPException` (já importado)
**Requirement**: P1.1, P1.8, P2.1, P2.2, P2.3

**Implementation** (ver design.md §3a):
```python
def extrair_perguntas_v2(content: bytes, filename: str) -> list[dict]:
    obj = _tentar_json(content, filename)          # json.loads se .json OU conteúdo inicia com '{'
    if roteiro.parece_roteiro_estruturado(obj):
        try:
            validado = RoteiroEstruturadoInput.model_validate(obj)
        except ValidationError as e:
            raise HTTPException(status_code=422, detail=_fmt_erros_validacao(e))
        return roteiro.perguntas_de_roteiro_estruturado(validado)
    texto = _extrair_texto(content, filename)      # mesma lógica de extração do v1
    return roteiro.parse_roteiro(texto)
```
> Adicionar `from pydantic import ValidationError` e `from schemas import RoteiroEstruturadoInput`.
> `_extrair_texto`: extrair o bloco de decode/PDF de `iniciar_entrevista` para um helper privado
> reusado **apenas** pela v2 (NÃO alterar a função v1).

**Done when**:
- [ ] `extrair_perguntas_v2(content, filename)` existe e retorna `list[{bloco, pergunta}]`
- [ ] JSON `{blocos:[...]}` válido → caminho estruturado (ordem/bloco preservados)
- [ ] JSON `{blocos:[...]}` inválido (ex.: sem `titulo_bloco`, bloco vazio) → `HTTPException(422)` (sem fallback)
- [ ] JSON legado lista `[...]`, PDF, TXT → `parse_roteiro`
- [ ] `iniciar_entrevista` (v1) **não** foi modificada (só extração de `_extrair_texto`, sem mudar comportamento) — coberto por T6
- [ ] Testes (unit, em `tests/test_entrevista_iniciar_v2.py`, classe `TestExtrairPerguntasV2`):
  - estruturado ok; bloco vazio→422; sem titulo→422; lista legada→parse_roteiro; txt→parse_roteiro; perguntas em branco descartadas
- [ ] Gate verde; test count ≥ 197 (191 + 6)

**Tests**: unit (sem DB/LLM — só extração/validação)
**Gate**: quick → `source venv/bin/activate && python -m pytest tests/test_entrevista_iniciar_v2.py -v`
**Commit**: `feat(entrevista): add extrair_perguntas_v2 (structured + legacy fallback, strict 422)`

---

### T4: `iniciar_entrevista_v2_stream` (generator SSE) em `services/entrevista.py`

**What**: Generator que persiste a entrevista, processa as personas em `ThreadPoolExecutor` reusando `_processar_uma_persona`, e emite eventos SSE `iniciada`/`progress`/`done`/`error`.
**Where**: `services/entrevista.py` (adicionar) + `tests/test_entrevista_iniciar_v2.py` (adicionar classe)
**Depends on**: T3 (mesmo arquivo — sequência; logicamente usa só código existente)
**Reuses**: `_processar_uma_persona`, `_max_workers`, `criar_entrevista`, `get_personas_para_entrevista`, `atualizar_entrevista_status`, `make_camada`, `is_reasoning_model`, `ThreadPoolExecutor/as_completed` (**todos já importados**); padrão `sse()` de `sintetizar_entrevista_stream:351-356`; bloco de upload de `iniciar_entrevista:223-232` (**duplicado**, zero-toque v1)
**Requirement**: P1.3, P1.4, P1.5, P1.6, P1.7

**Implementation** (ver design.md §3b): assinatura
`iniciar_entrevista_v2_stream(perguntas, nome, persona_ids_str, user_id, *, provider, content, filename)`.
Emite: `iniciada {entrevista_id, perguntas_encontradas, blocos, total_personas}` → `progress` por persona (`current/total/pct/ok`) → `done {total, processadas}`; `error` se não houver personas.

**Done when**:
- [ ] Generator existe e faz `yield` no formato `data: {json}\n\n` (helper `sse()` local, igual ao `sintetizar`)
- [ ] Persiste upload (com `safe_name` anti path-traversal) + `criar_entrevista` (bloco duplicado do v1; v1 intacto)
- [ ] Emite `iniciada` com `entrevista_id`, `perguntas_encontradas=len(perguntas)`, `blocos` (ordem preservada via `dict.fromkeys`), `total_personas`
- [ ] Usa `ThreadPoolExecutor(max_workers=_max_workers())` + `as_completed`, chamando `_processar_uma_persona` **sem alterá-la**
- [ ] Emite `progress` por persona concluída e `done` com `processadas=ok_count`
- [ ] `atualizar_entrevista_status` chamado: `processando` no início, `concluido`/`processadas` no fim
- [ ] Personas vazias → emite `error` e encerra
- [ ] Testes (unit, classe `TestIniciarEntrevistaV2Stream`, mock `_processar_uma_persona` + monkeypatch `db`):
  - `test_stream_emite_iniciada_progress_done` (sequência e contagem de eventos)
  - `test_stream_persiste_e_status_concluido` (`criar_entrevista` chamado; status final `concluido`/`processadas`)
  - `test_stream_falha_parcial` (2 ok, 1 falha → `processadas=2`, `done`)
  - `test_stream_sem_personas_error` (evento `error`)
  - `test_stream_blocos_ordem_preservada`
- [ ] Gate verde; test count ≥ 202 (197 + 5)

**Tests**: unit (mock `_processar_uma_persona` e `db`; sem LLM real)
**Gate**: quick → `source venv/bin/activate && python -m pytest tests/test_entrevista_iniciar_v2.py -v`
**Commit**: `feat(entrevista): add iniciar_entrevista_v2_stream (SSE per-persona progress)`

---

### T5: Handler `POST /entrevistas/v2/iniciar` em `routes/entrevistas.py`

**What**: Novo endpoint multipart que valida/extrai **síncrono** (pode levantar 422) e retorna `StreamingResponse` com o generator de T4.
**Where**: `routes/entrevistas.py` (adicionar handler)
**Depends on**: T3 (`extrair_perguntas_v2`), T4 (`iniciar_entrevista_v2_stream`)
**Reuses**: `StreamingResponse` (já importado), `Depends(get_llm_provider)`, `Depends(get_current_user_id)`, headers SSE de `sintetizar_entrevista:61-64`
**Requirement**: P1.4, P1.8, P2.3

**Implementation** (ver design.md §4): handler `async def iniciar_entrevista_v2(...)` →
`content = await arquivo.read()` → `perguntas = extrair_perguntas_v2(content, filename)` (422 aqui) →
`if not perguntas: raise HTTPException(422, ...)` → `return StreamingResponse(iniciar_entrevista_v2_stream(...), media_type="text/event-stream", headers={...})`.

**Done when**:
- [ ] Rota `@router.post("/entrevistas/v2/iniciar")` declarada
- [ ] Validação/extração ocorre **no handler** (422 vira HTTP 422 real, antes do stream)
- [ ] Retorna `StreamingResponse` com `media_type="text/event-stream"` e headers `Cache-Control: no-cache` + `X-Accel-Buffering: no`
- [ ] Passa `content` e `filename` ao generator (bytes já lidos)
- [ ] Nenhuma rota existente alterada
- [ ] Smoke test (em `tests/test_entrevista_iniciar_v2.py`): rota registrada; `POST` com `{blocos:[...]}` retorna 200 e `content-type: text/event-stream`
- [ ] Gate verde; test count ≥ 203 (202 + 1)

**Tests**: integration leve (TestClient; `_processar_uma_persona` mockada)
**Gate**: quick → `source venv/bin/activate && python -m pytest tests/test_entrevista_iniciar_v2.py -v`
**Commit**: `feat(routes): add POST /entrevistas/v2/iniciar (structured + SSE)`

---

### T6: Integração SSE ponta a ponta + regressão v1

**What**: Testes de integração via `TestClient` que consomem o stream SSE e validam o fluxo completo; smoke de não-regressão do v1.
**Where**: `tests/test_entrevista_iniciar_v2.py` (adicionar classe `TestV2Integracao`)
**Depends on**: T5
**Reuses**: fixtures `api_client`, `isolated_db`, `user_id` (`conftest.py`); padrão de mock LLM/`_processar_uma_persona`
**Requirement**: P1.4–P1.7, P2.1, P2.2, P2.4, edge cases

**Testes a adicionar**:
- `test_v2_estruturado_sse_ok` — `.json {blocos:[...]}`: consome stream, valida eventos `iniciada`(`perguntas_encontradas`/`blocos`)→`progress`×N→`done`
- `test_v2_pdf_legado_sse` — TXT/PDF heurístico → `parse_roteiro` + resposta SSE (mesmo formato)
- `test_v2_json_lista_legado` — `.json` lista legada → fallback regex
- `test_v2_bloco_vazio_422` — bloco sem perguntas → **HTTP 422** (sem stream)
- `test_v2_json_parcial_422` — falta `titulo_bloco` → **HTTP 422** estrito
- `test_v2_persiste_consultavel` — após o stream, `GET /entrevistas/{id}/resultados` retorna as respostas
- `test_v1_inalterado` — `POST /entrevistas/iniciar` (v1) ainda retorna JSON `{entrevista_id, perguntas_encontradas, blocos}` e dispara background (mock) — sem regressão

**Done when**:
- [ ] Os 7 testes acima existem e passam
- [ ] Stream consumido linha a linha (`data:`) e eventos parseados como JSON
- [ ] `test_v1_inalterado` confirma contrato JSON do v1 intacto
- [ ] Suíte completa sem regressão
- [ ] Gate verde; test count ≥ 210 (203 + 7)

**Tests**: integration (TestClient + SSE), unit-mock para LLM
**Gate**: full → `source venv/bin/activate && python -m pytest -v`
**Commit**: `test(entrevista): add v2 SSE integration tests + v1 regression`

---

## Parallel Execution Map

```
Phase 1 (Parallel — arquivos + test files distintos):
  T1 [P]: schemas.py + test_roteiro_estruturado_schema.py ──┐
  T2 [P]: utils/roteiro.py + test_roteiro_helpers.py ───────┤
                                                            ↓
Phase 2 (Sequential — services/entrevista.py):
                                   T3: extrair_perguntas_v2
                                                            ↓
Phase 3 (Sequential — mesmo arquivo):
                                   T4: iniciar_entrevista_v2_stream
                                                            ↓
Phase 4 (Sequential):
                                   T5: routes/entrevistas.py (handler SSE)
                                                            ↓
Phase 5 (Sequential):
                                   T6: tests integração SSE + regressão v1
```

---

## Task Granularity Check

| Task | Scope | Status |
|---|---|---|
| T1: schemas estruturados | 2 modelos + 1 validator + 6 testes | ✅ Granular |
| T2: helpers roteiro | 2 funções puras + 5 testes | ✅ Granular |
| T3: `extrair_perguntas_v2` | 1 função + helper `_extrair_texto` + 6 testes | ✅ Granular |
| T4: generator SSE | 1 generator + 5 testes | ✅ Granular |
| T5: handler de rota | 1 endpoint + smoke | ✅ Granular |
| T6: integração + regressão | 7 testes em 1 arquivo | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | Partida paralela | ✅ |
| T2 | None | Partida paralela | ✅ |
| T3 | T1, T2 | Recebe seta de T1+T2 | ✅ |
| T4 | T3 (mesmo arquivo) | Recebe seta de T3 | ✅ |
| T5 | T3, T4 | Recebe seta de T4 | ✅ |
| T6 | T5 | Recebe seta de T5 | ✅ |
| T1, T2 | — | `[P]`, sem seta entre si | ✅ |

---

## Test Co-location Validation

| Task | Camada criada/modificada | Matrix exige | Task diz | Status |
|---|---|---|---|---|
| T1 | `schemas.py` | unit | unit | ✅ |
| T2 | `utils/roteiro.py` | unit | unit | ✅ |
| T3 | `services/` | unit (mock deps) | unit | ✅ |
| T4 | `services/` | unit (mock deps) | unit | ✅ |
| T5 | `routes/` | integration (TestClient) | integration leve | ✅ |
| T6 | `tests/` | integration | integration + regressão | ✅ |

---

## Requirement Traceability

| Req (spec) | Descrição | Task(s) |
|---|---|---|
| P1.1 | Validar payload estruturado | T1, T3 |
| P1.2 | Preservar `titulo_bloco`→`bloco` e ordem | T2, T3 |
| P1.3 | Reusar `_processar_uma_persona` + persistência | T4 |
| P1.4 | Resposta SSE (`text/event-stream`) | T4, T5 |
| P1.5 | Evento `iniciada` (entrevista_id/perguntas/blocos) | T4 |
| P1.6 | Eventos `progress` por persona | T4 |
| P1.7 | Evento `done` (total/processadas) | T4 |
| P1.8 | 422 estrito antes do stream | T1, T3, T5 |
| P2.1 | Fallback legado (PDF/TXT) responde SSE | T2, T3, T6 |
| P2.2 | JSON estruturado usa caminho estruturado | T2, T3, T6 |
| P2.3 | Nenhuma pergunta → 422 | T3, T5 |
| P2.4 | v1 inalterado (zero regressão) | T6 (verificação); decisão zero-toque em T3/T4 |

**Coverage**: 12/12 requirements mapeados ✅

---

## Notas de execução

- **Sub-agentes**: T1 e T2 podem rodar em paralelo (um sub-agente cada). T3→T6 são sequenciais (mesmo arquivo de serviço / dependência direta).
- **Commits atômicos**: um commit por task (mensagens acima). Branch a partir de `develop` (não commitar em `develop` direto).
- **Gate final**: `python -m pytest -v` verde com ≥ 210 testes (180 baseline + 30 novos) e **zero regressão**.
- **Pendência de produto (não bloqueia)**: helper compartilhado v1↔v2 para o bloco de persistência — adiar; hoje duplicado por segurança.
