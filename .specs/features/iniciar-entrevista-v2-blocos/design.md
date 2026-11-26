# Design — Iniciar Entrevista v2 (perguntas estruturadas por bloco, resposta SSE)

> Baseado em [`spec.md`](./spec.md). Decisões resolvidas:
> **(1) Transporte** = multipart com detecção de conteúdo · **(2) Path** = `POST /api/entrevistas/v2/iniciar`
> · **(3) Validação** = 422 estrito (antes de abrir o stream) · **(4) Resposta** = **SSE** (`text/event-stream`).

## Abordagem

Adicionar um **segundo endpoint** que difere do v1 em **dois pontos**, mantendo o resto do pipeline:

1. **Extração de perguntas**: antes de cair no `parse_roteiro` (regex), tenta interpretar o conteúdo
   como **roteiro estruturado** (`{blocos:[{titulo_bloco, perguntas:[str]}]}`). Ambos os caminhos
   normalizam para a mesma representação interna `list[{"bloco","pergunta"}]`.
2. **Resposta SSE**: em vez de `criar_entrevista` + `threading.Thread(_processar_entrevista_job)` +
   retorno JSON (modelo do v1), o v2 retorna um `StreamingResponse` cujo **generator** cria a
   entrevista e **processa as personas streamando** o progresso (`progress`/`done`/`error`),
   seguindo o padrão de `sintetizar_entrevista_stream` (`services/entrevista.py:351`).

**Validação síncrona antes do stream**: a extração/validação roda no **handler** (não no generator),
para que erros (422) sejam **HTTP 422 reais** — uma vez aberto o `text/event-stream`, o status já é 200.

Princípios: **zero alteração no caminho v1** e **reuso de `_processar_uma_persona` sem mudança**
(o generator apenas o chama e emite um evento por persona concluída).

## Contrato do endpoint

`POST /api/entrevistas/v2/iniciar` — **multipart/form-data** (mesmos campos do v1):

| Campo | Tipo | Origem |
|---|---|---|
| `arquivo` | `UploadFile` (PDF/TXT/JSON) | `File(...)` |
| `nome` | `str` (default "Pesquisa sem nome") | `Form` |
| `persona_ids` | `str` (CSV, "" = todas) | `Form` |
| `provider` | `LLMProvider` | `Depends(get_llm_provider)` |
| `user_id` | `str` | `Depends(get_current_user_id)` |

**Resposta:** `StreamingResponse`, `media_type="text/event-stream"`, headers
`{"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}` (idênticos ao `sintetizar`).

**Eventos SSE** (formato `data: {json}\n\n`, via helper `sse()` igual ao `sintetizar_entrevista_stream`):

| Evento | Quando | Payload |
|---|---|---|
| `iniciada` | logo após `criar_entrevista` | `{type:"iniciada", entrevista_id, perguntas_encontradas, blocos:[...], total_personas}` |
| `progress` | a cada persona concluída | `{type:"progress", persona_id, persona_nome, ok:bool, current, total, pct}` |
| `done` | ao fim | `{type:"done", total, processadas}` |
| `error` | erro pré-processamento (ex.: sem personas) | `{type:"error", detail}` |

> **422** (payload estruturado inválido / bloco vazio / nenhuma pergunta) é **HTTP 422** levantado no
> handler **antes** de retornar o `StreamingResponse` — não é um evento `error`.

## Componentes e mudanças de arquivo

### 1. `schemas.py` — novos schemas de entrada estruturada

Espelham `BlocoPerguntas`/`PerguntasInput` do script (`generate_interview_responses_v2.py:122-130`):

```python
from typing import List
from pydantic import BaseModel, Field, field_validator

class BlocoRoteiroInput(BaseModel):
    titulo_bloco: str = Field(..., min_length=1)
    perguntas: List[str] = Field(..., min_length=1)

    @field_validator("perguntas")
    @classmethod
    def _strip_e_exigir_nao_vazio(cls, v: List[str]) -> List[str]:
        limpos = [p.strip() for p in v if p and p.strip()]
        if not limpos:
            raise ValueError("bloco sem perguntas válidas")
        return limpos

class RoteiroEstruturadoInput(BaseModel):
    blocos: List[BlocoRoteiroInput] = Field(..., min_length=1)
```

> Decisão (3): o `field_validator` **rejeita** bloco sem pergunta válida (→ 422 no handler).
> Perguntas em branco dentro de bloco não-vazio são descartadas (edge case da spec).

### 2. `utils/roteiro.py` — extração estruturada + detecção

```python
def perguntas_de_roteiro_estruturado(roteiro) -> list[dict]:
    """Normaliza para [{bloco, pergunta}], preservando ordem."""
    return [{"bloco": b.titulo_bloco, "pergunta": p} for b in roteiro.blocos for p in b.perguntas]

def parece_roteiro_estruturado(obj) -> bool:
    """True se o JSON decodificado é dict com chave 'blocos' (lista)."""
    return isinstance(obj, dict) and isinstance(obj.get("blocos"), list)
```

> O formato **legado JSON** atual é uma **lista** (`[...]`) → NÃO casa com `parece_roteiro_estruturado`
> → continua indo para o `parse_roteiro`. Sem conflito.

### 3. `services/entrevista.py` — extração + generator SSE

**3a. Extração (síncrona, levanta 422):**

```python
def extrair_perguntas_v2(content: bytes, filename: str) -> list[dict]:
    obj = _tentar_json(content, filename)          # json.loads se .json OU conteúdo começa com '{'
    if roteiro.parece_roteiro_estruturado(obj):
        try:
            validado = RoteiroEstruturadoInput.model_validate(obj)
        except ValidationError as e:
            raise HTTPException(422, detail=_fmt_erros(e))   # estrito: não cai no fallback
        return roteiro.perguntas_de_roteiro_estruturado(validado)
    texto = _extrair_texto(content, filename)      # mesma lógica de extração de texto do v1
    return roteiro.parse_roteiro(texto)
```

**3b. Generator SSE** — cria a entrevista e processa streamando (reusa `_processar_uma_persona`,
espelha o paralelismo do v1 `_processar_entrevista_job:138` + o formato SSE do `sintetizar_entrevista_stream:351`):

```python
def iniciar_entrevista_v2_stream(perguntas, nome, persona_ids_str, user_id, *, provider):
    import json as _json
    def sse(d): return f"data: {_json.dumps(d, ensure_ascii=False)}\n\n"

    # persiste upload+entrevista (mesma lógica do v1)
    selected_ids = [p.strip() for p in persona_ids_str.split(",") if p.strip()] or None
    entrevista_id = str(uuid.uuid4())
    db.criar_entrevista(entrevista_id, nome, file_path, now, json.dumps(perguntas, ...), user_id=user_id)

    rows = db.get_personas_para_entrevista(user_id, selected_ids)
    if not rows:
        yield sse({"type": "error", "detail": "Nenhuma persona encontrada"}); return

    blocos = list(dict.fromkeys(p["bloco"] for p in perguntas))   # ordem preservada
    yield sse({"type": "iniciada", "entrevista_id": entrevista_id,
               "perguntas_encontradas": len(perguntas), "blocos": blocos, "total_personas": len(rows)})

    db.atualizar_entrevista_status(entrevista_id, status="processando", total_personas=len(rows))
    client, model = provider.client, provider.model
    is_reasoning = is_reasoning_model(model)
    camada_cache = make_camada(provider)
    ok = 0; total = len(rows)
    with ThreadPoolExecutor(max_workers=_max_workers()) as ex:
        futures = {ex.submit(_processar_uma_persona, row, entrevista_id, perguntas,
                             is_reasoning, client, model, camada_cache): row for row in rows}
        for i, fut in enumerate(as_completed(futures), 1):
            res = fut.result()
            if res.get("ok"): ok += 1
            row = futures[fut]
            yield sse({"type": "progress", "persona_id": row.get("id"), "persona_nome": row.get("nome"),
                       "ok": bool(res.get("ok")), "current": i, "total": total,
                       "pct": round(i/total*100) if total else 0})
    db.atualizar_entrevista_status(entrevista_id, status="concluido", processadas=ok)
    yield sse({"type": "done", "total": total, "processadas": ok})
```

> **Reuso exato:** `_processar_uma_persona`, `criar_entrevista`, `atualizar_entrevista_status`,
> `get_personas_para_entrevista`, `_max_workers`, `make_camada` — todos já existentes e inalterados.
> A persistência de upload (`DADOS_DIR/uploads`, `safe_name`) é a mesma do v1:202-228.

**Refatoração opcional (recomendada):** extrair de `iniciar_entrevista` (v1) o trecho
"salvar upload + `criar_entrevista`" para um helper `_criar_entrevista_persistida(...)` reusado pelos
dois fluxos. Se o usuário exigir **zero toque no v1**, duplica-se o trecho no generator (~8 linhas).

### 4. `routes/entrevistas.py` — novo handler (valida → stream)

```python
@router.post("/entrevistas/v2/iniciar")
async def iniciar_entrevista_v2(
    arquivo: UploadFile = File(...),
    nome: str = Form("Pesquisa sem nome"),
    persona_ids: str = Form(""),
    provider: LLMProvider = Depends(get_llm_provider),
    user_id: str = Depends(get_current_user_id),
):
    content = await arquivo.read()
    # validação/extração SÍNCRONA → pode levantar HTTPException 422 (status real, não SSE)
    perguntas = entrevista_service.extrair_perguntas_v2(content, arquivo.filename or "")
    if not perguntas:
        raise HTTPException(422, "Nenhuma pergunta encontrada no roteiro.")
    return StreamingResponse(
        entrevista_service.iniciar_entrevista_v2_stream(
            perguntas, nome, persona_ids, user_id, provider=provider,
            content=content, filename=arquivo.filename or "",
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```

> Path estático `v2/iniciar` não colide com `/entrevistas/{entrevista_id}/...` (FastAPI prioriza
> rotas estáticas); validar por teste mesmo assim.

## Fluxo

```
POST /api/entrevistas/v2/iniciar (multipart)
   │ routes/entrevistas.py  iniciar_entrevista_v2 (novo)
   ├─ content = await arquivo.read()
   ├─ extrair_perguntas_v2(content, filename)            [SÍNCRONO]
   │     ├─ parece_roteiro_estruturado?
   │     │      ├─ SIM → model_validate → ok? perguntas : HTTPException 422   ◀── 422 real
   │     │      └─ NÃO → _extrair_texto + parse_roteiro
   │     └─ vazio → HTTPException 422
   └─ return StreamingResponse( iniciar_entrevista_v2_stream(...) )  [text/event-stream]
            │
            ├─ criar_entrevista (+ upload salvo)
            ├─ get_personas_para_entrevista → rows  (vazio → event error)
            ├─ yield "iniciada" {entrevista_id, perguntas_encontradas, blocos, total_personas}
            ├─ ThreadPoolExecutor(_max_workers) → _processar_uma_persona por persona
            │     └─ as_completed → yield "progress" {persona, ok, current, total, pct}
            └─ atualizar_entrevista_status(concluido) → yield "done" {total, processadas}
```

## Plano de testes (`tests/test_entrevista_iniciar_v2.py`)

pytest + FastAPI TestClient (fixtures `api_client`, `isolated_db`, `user_id`). `_processar_uma_persona`
e o LLM mockados (MagicMock/monkeypatch) para isolar criação + streaming. SSE consumido via
`client.post(..., )` lendo `response.text`/iterando linhas `data:`; parse dos eventos JSON.

| Teste | Verifica | Req |
|---|---|---|
| `test_v2_estruturado_sse_ok` | `.json {blocos:[...]}` → 200 `text/event-stream`; eventos `iniciada`→`progress`×N→`done`; `perguntas_encontradas`/`blocos` corretos no `iniciada`, ordem preservada | P1.1,P1.2,P1.4–P1.7 |
| `test_v2_persiste_e_processa` | `criar_entrevista` chamado com roteiro normalizado; `_processar_uma_persona` chamado por persona; status final `concluido`/`processadas` | P1.3 |
| `test_v2_bloco_sem_perguntas_422` | `{blocos:[{titulo_bloco:"X", perguntas:[]}]}` → **HTTP 422** (sem stream) | P1.8, edge |
| `test_v2_json_parcial_sem_titulo_422` | `{blocos:[{perguntas:["q"]}]}` → **HTTP 422** estrito, sem fallback | decisão 3, P1.8 |
| `test_v2_pdf_legado_sse` | TXT/PDF heurístico → `parse_roteiro` + resposta **SSE** (mesmo formato) | P2.1 |
| `test_v2_json_lista_legado` | `.json` legado (lista) → fallback regex | P2.2 |
| `test_v2_perguntas_em_branco_descartadas` | bloco `["", "  ", "real?"]` → `perguntas_encontradas=1` | edge |
| `test_v2_sem_personas_event_error` | usuário sem personas → evento `error` no stream | edge |
| `test_v1_inalterado` | smoke do v1 (background + JSON) sem regressão | P2.4 |

**Gate:** `source venv/bin/activate && python -m pytest tests/test_entrevista_iniciar_v2.py -v` verde
+ `tests/test_entrevista_parallel.py` sem regressão.

## Traceability

| Req (spec) | Componente |
|---|---|
| P1.1 | `RoteiroEstruturadoInput` + `model_validate` em `extrair_perguntas_v2` |
| P1.2 | `perguntas_de_roteiro_estruturado` (preserva `titulo_bloco`→`bloco` e ordem) |
| P1.3 | generator reusa `_processar_uma_persona` + `criar_entrevista` + `atualizar_entrevista_status` |
| P1.4–P1.7 | handler → `StreamingResponse`; generator emite `iniciada`/`progress`/`done` |
| P1.8 | `extrair_perguntas_v2` síncrono no handler → `HTTPException 422` antes do stream |
| P2.1, P2.2 | branch de fallback `parse_roteiro`; `parece_roteiro_estruturado`; ambos respondem SSE |
| P2.4 | nenhuma alteração no handler/serviço v1 (ou só extração de helper, coberta por teste) |

## Riscos / atenção

- **JSON em `.txt`**: um TXT começando com `{...blocos...}` é tratado como estruturado. Aceitável; documentar.
- **422 vs stream**: a validação **tem** de ocorrer no handler (síncrona). Se migrar a extração para
  dentro do generator, o erro viraria evento `error` com HTTP 200 — **evitar**.
- **Persistência de upload no generator**: o `content`/`filename` precisam ser passados ao generator
  (o handler já leu os bytes); manter a sanitização `safe_name` do v1 (anti path-traversal).
- **Helper compartilhado vs duplicação** no v1: tocar no v1 tem risco mínimo, coberto por `test_v1_inalterado`.
- **Ordem de rotas**: validar em teste que `v2/iniciar` não colide com rotas paramétricas de entrevista.
