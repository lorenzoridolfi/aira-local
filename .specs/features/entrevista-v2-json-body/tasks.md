# Entrevista v2 contrato JSON — Tasks

**Spec**: `.specs/features/entrevista-v2-json-body/spec.md`
**Design**: `.specs/features/entrevista-v2-json-body/design.md`
**Status**: ✅ Done — 4/4 tasks (T1,T2 backend · T3,T4 frontend)
**Testes**: backend `pytest` verde nos testes de entrevista (1 falha alheia: `test_config` boto3/ministack, pré-existente/ambiental). Frontend: 19 testes da feature verdes + typecheck do projeto limpo.
**Branch**: `feature/iniciar-pesquisa-frontend-v2` (evolui a entrega anterior)
**Gates**:
- Backend → `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest -v`
- Frontend → `cd apps/web && pnpm test <files> && pnpm typecheck` (lint do web indisponível no ambiente)

---

## Mapa de dependências

```
Track BACKEND (services/entrevista.py — sequencial):
  T1 (contrato JSON: schema+handler+stream) ──► T2 (remover glue legado + v1 regress.)

Track FRONTEND (apps/web — sequencial), independente do backend:
  T3 (service JSON + mapper) ──► T4 (hook body JSON)
```

Backend e frontend são apps distintos → os dois tracks podem rodar em paralelo (sub-agentes).
Dentro de cada track, sequencial (mesmos arquivos).

---

## T1 — Backend: contrato JSON (schema + handler + stream)

**What**: Endpoint v2 passa a aceitar corpo JSON `{nome, questionario, persona_ids}`; stream aceita
`persona_ids:list` e persiste o questionário serializado.
**Where**: `apps/api-personas-sinteticas-quali/schemas.py`, `routes/entrevistas.py`, `services/entrevista.py`,
`tests/test_entrevista_iniciar_v2.py`
**Depends on**: None
**Reuses**: `RoteiroEstruturadoInput` (schemas), `perguntas_de_roteiro_estruturado` (utils/roteiro),
`db.criar_entrevista`, todo o corpo do generator SSE (eventos/workers/`_processar_uma_persona`)
**Requirement**: EVJ-01, EVJ-02, EVJ-03, EVJ-04

**Done when**:
- [ ] `schemas.py`: `IniciarEntrevistaV2Body { nome:str=default, questionario:RoteiroEstruturadoInput, persona_ids:List[str]=[] }`
- [ ] `routes/entrevistas.py`: handler v2 recebe `body: IniciarEntrevistaV2Body` (sem `arquivo`/`Form`); normaliza via `perguntas_de_roteiro_estruturado`; passa `questionario_json` ao stream; mantém headers SSE
- [ ] `services/entrevista.py`: `iniciar_entrevista_v2_stream(perguntas, nome, persona_ids: list[str], user_id, tenant_id, *, provider, questionario_json: str)` — escreve `{uuid}_roteiro.json`, `selected_ids` a partir da lista; resto do generator inalterado
- [ ] Validação inválida (`{blocos:[]}`, bloco sem titulo/perguntas) → **HTTP 422** (FastAPI)
- [ ] `persona_ids` vazio → todas as personas; não-vazio → subconjunto
- [ ] Eventos `iniciada`/`progress`/`done`/`error` inalterados (mesmos campos)
- [ ] Testes atualizados: `TestIniciarEntrevistaV2Stream` (chama com `persona_ids=[...]`, `questionario_json=...`); integração `TestV2Integracao` com `client.post(url, json={...})` — casos: estruturado ok (SSE), `{blocos:[]}`→422, `persona_ids:[]`→todas
- [ ] Gate verde (arquivo v2)

**Tests**: unit + integration (TestClient). **Gate**: `... python -m pytest tests/test_entrevista_iniciar_v2.py -v`
**Commit**: `feat(entrevista): accept JSON body on v2/iniciar (nome, questionario, persona_ids)`

---

## T2 — Backend: remover glue legado do v2 + regressão v1

**What**: Remover o código de extração de arquivo/legado agora morto e seus testes; confirmar v1 intacto.
**Where**: `apps/api-personas-sinteticas-quali/services/entrevista.py`, `tests/test_entrevista_iniciar_v2.py`
**Depends on**: T1
**Reuses**: —
**Requirement**: EVJ-05, EVJ-06

**Done when**:
- [ ] Removidas `extrair_perguntas_v2`, `_extrair_texto`, `_tentar_json` de `services/entrevista.py`
- [ ] Conferido (grep) que nada mais as referencia; imports órfãos removidos **sem** tocar o que o v1 usa (`extract_pdf_text`, `parse_roteiro` permanecem)
- [ ] Removida a classe `TestExtrairPerguntasV2` de `tests/test_entrevista_iniciar_v2.py`
- [ ] `perguntas_de_roteiro_estruturado` e `parece_roteiro_estruturado` (utils) e seus testes permanecem
- [ ] `test_v1_inalterado` passa; suíte completa sem regressão
- [ ] Gate verde (full)

**Tests**: full suite. **Gate**: `... python -m pytest -v`
**Commit**: `refactor(entrevista): drop legacy file-extraction path from v2 (JSON-only)`

---

## T3 — Frontend: service JSON + mapper

**What**: `iniciarEntrevistaV2` envia JSON (`application/json`); remover `roteiroToFile`/FormData do mapper.
**Where**: `apps/web/src/features/research/services/entrevistas-v2-sse.ts` (+ `.test.ts`),
`apps/web/src/features/forms/lib/blocks-to-roteiro.ts` (+ `.test.ts`)
**Depends on**: None (independe do backend em runtime)
**Reuses**: parser SSE existente; `RoteiroEstruturado`; `ApiError`
**Requirement**: EVJ-07, EVJ-08 (mapper)

**Done when**:
- [ ] `entrevistas-v2-sse.ts`: `iniciarEntrevistaV2(body: IniciarEntrevistaV2Request, opts)` — `IniciarEntrevistaV2Request = { nome, questionario: RoteiroEstruturado, persona_ids: string[] }`; `Content-Type: application/json`; `body: JSON.stringify(body)`; parser SSE e `ApiError` inalterados
- [ ] `blocks-to-roteiro.ts`: `roteiroToFile` removido; `blocksToRoteiro` mantido
- [ ] Testes: `entrevistas-v2-sse.test.ts` chama com objeto, assert `Content-Type: application/json` + body JSON; casos SSE/422 mantidos. `blocks-to-roteiro.test.ts`: removido `describe("roteiroToFile")`
- [ ] Gate verde (typecheck + os 2 arquivos)

**Tests**: unit. **Gate**: `cd apps/web && pnpm test src/features/research/services/entrevistas-v2-sse.test.ts src/features/forms/lib/blocks-to-roteiro.test.ts && pnpm typecheck`
**Commit**: `feat(research): send JSON body to entrevistas v2/iniciar (drop multipart)`

---

## T4 — Frontend: hook monta corpo JSON

**What**: `use-iniciar-pesquisa` monta `{ nome, questionario, persona_ids }` e chama o service novo.
**Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts` (+ `.test.tsx`)
**Depends on**: T3
**Reuses**: `blocksToRoteiro`; controles de processing; demais lógica (erros/abort/guard) inalterada
**Requirement**: EVJ-08 (hook), EVJ-09

**Done when**:
- [ ] Hook monta `body = { nome, questionario: blocksToRoteiro(blocks, scope), persona_ids: personaIds }`
- [ ] Chama `iniciarEntrevistaV2(body, {token, signal})`; remove import/uso de `roteiroToFile` e `FormData`
- [ ] Fluxo SSE/captura `entrevista_id`/erros/navegação **inalterados**
- [ ] Teste do hook ajustado: argumento esperado é o objeto body (não FormData); demais casos (error/422/duplo-disparo) mantidos
- [ ] `QualiFormsView.tsx`/`.test.tsx` sem mudança
- [ ] Gate verde

**Tests**: unit/integration leve. **Gate**: `cd apps/web && pnpm test src/features/forms/hooks/use-iniciar-pesquisa.test.tsx && pnpm typecheck`
**Commit**: `feat(forms): build JSON request body in useIniciarPesquisa`

---

## Requirement Traceability

| Req | Descrição | Task |
|---|---|---|
| EVJ-01 | `IniciarEntrevistaV2Body` | T1 |
| EVJ-02 | handler JSON→SSE (422 Pydantic) | T1 |
| EVJ-03 | stream `persona_ids:list` + persiste questionário | T1 |
| EVJ-04 | normalização/eventos inalterados | T1 |
| EVJ-05 | remover glue legado + testes | T2 |
| EVJ-06 | manter `parse_roteiro`/utils; v1 intacto | T2 |
| EVJ-07 | service front JSON | T3 |
| EVJ-08 | mapper sem `roteiroToFile`; hook body | T3, T4 |
| EVJ-09 | erro/SSE/`entrevista_id` inalterados | T4 |

**Coverage**: 9/9 mapeados ✅

---

## Notas de execução

- **Tracks paralelos**: backend (T1→T2) e frontend (T3→T4) em apps distintos → um sub-agente por track.
- **node 24** (nvm) p/ web; **venv python 3.13** p/ backend (`source venv/bin/activate`).
- **Commits atômicos**: um por task. Mesma branch `feature/iniciar-pesquisa-frontend-v2`.
- **Deploy lockstep**: backend+frontend juntos (mudança de contrato; único consumidor é o front).
- **Atualizar specs**: ao concluir, marcar `iniciar-entrevista-v2-blocos` e `iniciar-pesquisa-frontend-v2`
  com nota de que o transporte migrou para JSON (esta feature).
</content>
