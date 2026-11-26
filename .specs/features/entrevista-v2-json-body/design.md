# Design — Entrevista v2 contrato JSON

**Spec**: `.specs/features/entrevista-v2-json-body/spec.md`
**Escopo**: backend (`apps/api-personas-sinteticas-quali`) + frontend (`apps/web`). Branch: `feature/iniciar-pesquisa-frontend-v2` (evolui a entrega anterior).

## Visão geral

```
FRONT  QualiFormsView → useIniciarPesquisa
          body = { nome, questionario: blocksToRoteiro(blocks,scope), persona_ids: [...] }
          iniciarEntrevistaV2(body, {token,signal})  ──JSON POST──┐
                                                                  ▼
BACK   POST /entrevistas/v2/iniciar  (body: IniciarEntrevistaV2Body)   ← FastAPI valida → 422
          perguntas = perguntas_de_roteiro_estruturado(body.questionario)
          StreamingResponse( iniciar_entrevista_v2_stream(
              perguntas, body.nome, body.persona_ids, user_id, tenant_id,
              provider=..., questionario_json=dump(body.questionario)) )
          → SSE iniciada/progress/done/error  (inalterado)
```

A resposta SSE e o processamento por persona **não mudam** — só a **entrada** (multipart→JSON) e a
**origem do `file_path`** persistido (upload→questionário serializado).

---

## Backend

### B1. Schema do corpo — `schemas.py` (EVJ-01)

```python
class IniciarEntrevistaV2Body(BaseModel):
    nome: str = "Pesquisa sem nome"
    questionario: RoteiroEstruturadoInput          # reusa o schema existente (valida blocos/perguntas)
    persona_ids: List[str] = Field(default_factory=list)
```

> `RoteiroEstruturadoInput` já exige `blocos` não-vazio e perguntas válidas → FastAPI retorna **422**
> automático em corpo inválido, **antes** do handler (preserva o "422 antes do stream").

### B2. Handler — `routes/entrevistas.py` (EVJ-02)

```python
from utils import roteiro
from schemas import IniciarEntrevistaV2Body   # + remover File/Form/UploadFile do uso no v2 (v1 mantém)

@router.post("/entrevistas/v2/iniciar")
async def iniciar_entrevista_v2(
    body: IniciarEntrevistaV2Body,
    provider: LLMProvider = Depends(get_llm_provider),
    user_id: str = Depends(get_current_user_id),
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    perguntas = roteiro.perguntas_de_roteiro_estruturado(body.questionario)
    questionario_json = body.questionario.model_dump_json()   # persistir como arquivo .json
    return StreamingResponse(
        entrevista_service.iniciar_entrevista_v2_stream(
            perguntas, body.nome, body.persona_ids, user_id, tenant_id,
            provider=provider, questionario_json=questionario_json,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```

> `File`, `Form`, `UploadFile` continuam importados (o **v1** os usa). Sem leitura de `arquivo` no v2.

### B3. Stream — `services/entrevista.py` (EVJ-03, EVJ-04)

Mudança de assinatura e do bloco de persistência:

```python
def iniciar_entrevista_v2_stream(
    perguntas: list[dict],
    nome: str,
    persona_ids: list[str],          # era persona_ids_str: str  (CSV)
    user_id: str,
    tenant_id: str = None,
    *,
    provider: LLMProvider,
    questionario_json: str,          # era content: bytes, filename: str
):
    ...
    selected_ids = [p.strip() for p in (persona_ids or []) if p and p.strip()] or None

    upload_dir = os.path.join(config.DADOS_DIR, "uploads")
    os.makedirs(upload_dir, exist_ok=True)
    file_path = os.path.join(upload_dir, f"{uuid.uuid4()}_roteiro.json")
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(questionario_json)

    entrevista_id = str(uuid.uuid4())
    now = datetime.now().isoformat()
    db.criar_entrevista(entrevista_id, nome, file_path, now,
                        json.dumps(perguntas, ensure_ascii=False),
                        user_id=user_id, tenant_id=tenant_id)
    # ... resto IGUAL (iniciada/progress/done/error, ThreadPoolExecutor, _processar_uma_persona)
```

> O restante do generator (eventos, workers, `criar_entrevista` com `roteiro_json=json.dumps(perguntas)`)
> permanece **idêntico**. Só mudam: tipo de `persona_ids`, escrita do arquivo (texto JSON em vez de bytes
> de upload), e a remoção do `safe_name`/`re.sub` (nome de arquivo agora é fixo `_roteiro.json`).

### B4. Remoção do glue legado — `services/entrevista.py` (EVJ-05, EVJ-06)

- **Remover**: `extrair_perguntas_v2` (244-258), `_extrair_texto` (209-...), `_tentar_json` (226-...).
- **Remover imports** que ficarem órfãos (ex.: `extract_pdf_text` se só era usado por `_extrair_texto`
  e pelo v1 — **verificar**: o v1 `iniciar_entrevista` usa `extract_pdf_text` na linha 263, então **mantém**).
- **Manter**: `parse_roteiro` (v1, linha 276), `perguntas_de_roteiro_estruturado` e
  `parece_roteiro_estruturado` (utils — o último fica sem uso mas é util puro testado; manter p/ churn mínimo).
- **Remover testes**: classe `TestExtrairPerguntasV2` em `tests/test_entrevista_iniciar_v2.py` (linhas ~205-245).

### B5. Testes backend — `tests/test_entrevista_iniciar_v2.py`

- Atualizar `TestIniciarEntrevistaV2Stream`: chamar com `persona_ids=[...]` e `questionario_json=...`
  (não mais `content`/`filename`).
- Atualizar a integração (`TestV2Integracao`): `client.post(url, json={nome, questionario, persona_ids})`
  em vez de `files=...`/`data=...`. Casos: estruturado ok (SSE), `{blocos:[]}`→422, `persona_ids` vazio→todas.
- Remover casos do caminho legado (PDF/TXT/JSON-lista) — agora fora do v2.
- Manter `test_v1_inalterado`.

---

## Frontend

### F1. Service — `entrevistas-v2-sse.ts` (EVJ-07)

De FormData para JSON (fica quase igual ao `personas-sse.ts`):

```ts
export interface IniciarEntrevistaV2Request {
  nome: string;
  questionario: RoteiroEstruturado;     // { blocos: [{ titulo_bloco, perguntas }] }
  persona_ids: string[];
}

export async function* iniciarEntrevistaV2(
  body: IniciarEntrevistaV2Request,
  opts: IniciarEntrevistaV2Opts,
): AsyncGenerator<EntrevistaV2Event> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  const res = await fetch(`${API_BASE}/personas/entrevistas/v2/iniciar`, {
    method: "POST", headers, body: JSON.stringify(body), signal: opts.signal,
  });
  if (!res.ok) { /* ApiError (422...) — igual */ }
  // parser SSE — INALTERADO
}
```

`RoteiroEstruturado` vem de `@/features/quali-research/services/questionario-api`.

### F2. Mapper — `blocks-to-roteiro.ts` (EVJ-08)

- **Manter** `blocksToRoteiro(blocks, scope)` (gera `{blocos}` = `questionario`).
- **Remover** `roteiroToFile` (e seu teste).

### F3. Hook — `use-iniciar-pesquisa.ts` (EVJ-08, EVJ-09)

```ts
const body = {
  nome: args.nome,
  questionario: blocksToRoteiro(args.blocks, args.scope),
  persona_ids: args.personaIds,
};
beginProcessing("interviews");
for await (const ev of iniciarEntrevistaV2(body, { token: accessToken, signal: controller.signal })) {
  // iniciada/progress/done/error — INALTERADO (setEntrevistaId/updateProcessing/endProcessing/navigate/toast)
}
```

- Remover import e uso de `roteiroToFile`/`FormData`. Resto do hook (erros/abort/guard) **inalterado**.

### F4. Testes frontend

- `blocks-to-roteiro.test.ts`: remover o `describe("roteiroToFile")`.
- `entrevistas-v2-sse.test.ts`: chamar com objeto body; assert `Content-Type: application/json` + `body` JSON.stringify; manter os casos de parsing SSE/422.
- `use-iniciar-pesquisa.test.tsx`: o service é mockado — ajustar o argumento esperado (objeto body em vez de FormData); demais casos inalterados.
- `QualiFormsView.test.tsx`: **sem mudança** (continua chamando `iniciar({blocks,scope,nome,personaIds})`).

---

## Arquivos

| Arquivo | Ação | Req |
|---|---|---|
| `api-personas/schemas.py` | **editar** — `IniciarEntrevistaV2Body` | EVJ-01 |
| `api-personas/routes/entrevistas.py` | **editar** — handler v2 JSON | EVJ-02 |
| `api-personas/services/entrevista.py` | **editar** — stream (list+json) + remover glue legado | EVJ-03,04,05,06 |
| `api-personas/tests/test_entrevista_iniciar_v2.py` | **editar** — JSON + remover legado | EVJ-05 |
| `web/.../services/entrevistas-v2-sse.ts` | **editar** — JSON | EVJ-07 |
| `web/.../forms/lib/blocks-to-roteiro.ts` | **editar** — remover `roteiroToFile` | EVJ-08 |
| `web/.../forms/hooks/use-iniciar-pesquisa.ts` | **editar** — body JSON | EVJ-08,09 |
| `web/.../research/services/entrevistas-v2-sse.test.ts` | **editar** | EVJ-07 |
| `web/.../forms/lib/blocks-to-roteiro.test.ts` | **editar** | EVJ-08 |
| `web/.../forms/hooks/use-iniciar-pesquisa.test.tsx` | **editar** | EVJ-08 |

## Decisões de design

1. **Reusar `RoteiroEstruturadoInput`** como `questionario` → 422 automático do FastAPI, sem validação manual.
2. **Persistir questionário serializado** como `{uuid}_roteiro.json` → `file_path` válido, banco/downstream intactos.
3. **`persona_ids` como `list[str]`** no backend e no body do front (mais idiomático que CSV).
4. **Remover o glue legado do v2** (decisão "JSON-only"); `parse_roteiro` fica (v1).
5. **Evoluir a mesma branch** (`feature/iniciar-pesquisa-frontend-v2`) — entrega anterior não mergeada;
   o diff final p/ `develop` reflete o contrato JSON.

## Riscos

- **`db.criar_entrevista` espera `arquivo_path`** — mitigado escrevendo o `.json` gerado.
- **Mudança de contrato (breaking)** — único consumidor do v2 é o nosso frontend; deploy em lockstep.
- **Remoção de testes do caminho legado** — intencional; cobertos pela validação Pydantic + integração nova.
- **`extract_pdf_text`/imports órfãos** — conferir no Execute o que continua usado pelo v1 antes de remover qualquer import.
</content>
