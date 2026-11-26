# Tasks: "Dados da amostra" com dados reais

**Spec**: `.specs/features/research-dados-amostra-reais/spec.md`
**Design**: `.specs/features/research-dados-amostra-reais/design.md`
**Branch**: `feature/entrevista-v2-stream-resultado-final`

## Status Summary

| Task | Status | Reqs |
|------|--------|------|
| T-B1 | ✅ Done | AMO-07, AMO-08 |
| T-B2 | ✅ Done | AMO-01..05 |
| T-B3 | ✅ Done | AMO-06 + testes |
| T-F1 | ✅ Done | AMO-12 |
| T-F2 | ✅ Done | AMO-09..11 |

---

## T-B1: Enriquecer `_persona_info_from_dados` com `escolaridade`

**What**: Adicionar `"escolaridade"` ao dict retornado por `_persona_info_from_dados`.

**Where**: `apps/api-personas-sinteticas-quali/services/entrevista.py:180-198`

**Depends on**: —

**Reuses**: padrão idêntico em `db.py:128-129`
(`socio.get("escolaridade") or socio.get("nivel_educacional")`)

**Done when**:
- `_persona_info_from_dados` retorna `"escolaridade"` quando presente em `persona_dados.demografia.socioeconomico`
- Retorna `None` quando ausente (sem 500)
- Campos pré-existentes (`genero`, `idade`, `ocupacao`, `cidade`, `bairro`, `classe`) inalterados

**Tests**: pytest inline em `tests/test_entrevista_resultados.py` — fixture de persona com `escolaridade` → assertar campo no resultado de `_persona_info_from_dados`

**Gate**: Quick → `cd apps/api-personas-sinteticas-quali && pytest`

---

## T-B2: `_agregar_amostra` + incluir no resultado interno

**What**: Nova função `_agregar_amostra(respostas_rows)` que computa
`{total, attributes[]}` e ajuste de `_agregar_resultados` para expor `respostas_rows`.

**Where**: `apps/api-personas-sinteticas-quali/services/entrevista.py`
- Nova função após `_persona_info_from_dados`
- `_agregar_resultados` adiciona `"respostas_rows": respostas_rows` ao dict retornado

**Depends on**: T-B1 (usa `_persona_info_from_dados` internamente para verificar campos demográficos)

**Lógica de `_agregar_amostra`** (ver design.md §T-B2):
1. Dedup personas por `persona_id` (first-seen); parse `persona_dados`
2. Chips demográficos (gates): ids `"sexo"/"idade"/"escolaridade"` com `value=""`, `category:"demographic"`, `source:"schema"` — inclui se ao menos 1 persona tem o campo
3. Chips comportamentais/contextuais: mapeia `atributos_definidos.categorias` → `{attr_id: category}`; agrega distribuição de `atributos_comportamentais[].valor`; `value = "Tag1 (X%), Tag2 (Y%)"` por freq desc; `type:"list"`, `source:"ai"`
4. Degrade: `persona_dados` inválido → persona ignorada; ausência de `atributos_definidos` → só chips demográficos

**Done when**:
- Entrevista com 2+ personas com `atributos_comportamentais` → `amostra.attributes` contém chips comportamentais com pct somando 100% (por attr)
- Entrevista com `atributos_definidos.categorias[id="contextuais"]` → chips `category:"contextual"`
- Personas com `escolaridade` → chip `{id:"escolaridade",...}` presente
- Persona com `persona_dados=null` → ignorada, total correto, sem 500
- `_agregar_resultados` expõe `"respostas_rows"` no dict retornado

**Tests**: ver T-B3 (cobertos juntos)

**Gate**: Quick → `cd apps/api-personas-sinteticas-quali && pytest`

---

## T-B3: `resultados_entrevista` retorna `amostra` + pytest

**What**: Incluir `amostra` no retorno de `resultados_entrevista`; cobrir com pytest.

**Where**:
- `services/entrevista.py:403-415` — adicionar `"amostra": _agregar_amostra(agg["respostas_rows"])`
- `tests/test_entrevista_resultados.py` — novos asserts para `amostra`

**Depends on**: T-B1, T-B2

**Done when**:
- `resultados_entrevista` retorna `{"amostra": {"total": N, "attributes": [...]}, ...}`
- `GET /personas/entrevistas/{id}/resultados` retorna `amostra` (paridade stream ↔ REST — rota delega a `resultados_entrevista`, zero mudança na rota)
- `tests/test_entrevista_resultados.py`: assert `"amostra" in resultado`; assert `resultado["amostra"]["total"] >= 0`; assert chips demográficos presentes quando persona tem campo; shape de um chip validado
- Testes anteriores continuam verdes (sem regressão)

**Tests**: pytest em `tests/test_entrevista_resultados.py` — extender fixtures existentes

**Gate**: Quick → `cd apps/api-personas-sinteticas-quali && pytest`

---

## T-F1: Tipos `Amostra` + extensão `ResultadosApi`/`EntrevistaResultado` + mapper

**What**: Adicionar tipo `Amostra` e campo opcional `amostra?` aos tipos e ao mapper.

**Where**:
- `apps/web/src/features/users/types.ts` — novo `Amostra` (ou alias de `AttributeChip[]`); campo `amostra?` em `EntrevistaResultado`
- `apps/web/src/features/research/services/entrevistas-api.ts` — campo `amostra?: Amostra` em `ResultadosApi`; `amostra: api.amostra` em `mapResultados`
- `apps/web/src/features/research/services/entrevistas-gerar-sse.ts` — campo `amostra?` no tipo do evento `resultado`

**Depends on**: —

**Reuses**: `AttributeChip` de `features/review/types.ts` (idêntico ao `AmostraAttributeChip`)

**Done when**:
- `EntrevistaResultado.amostra?: { total: number; attributes: AttributeChip[] }` existente
- `ResultadosApi.amostra?` definido e mapeado em `mapResultados`
- `typecheck` verde (`pnpm typecheck` na raiz)
- Testes existentes do web (`pnpm test` em `apps/web`) continuam verdes

**Tests**: não há lógica nova — só tipos e passthrough; typecheck substitui teste unitário aqui

**Gate**: Quick → `cd apps/web && pnpm typecheck && pnpm test`

---

## T-F2: ResearchView deriva dashboard de dados reais

**What**: Substituir lookup de `MOCK_PERSONA_GROUPS` e `INITIAL_USERS` para o dashboard
por dados reais quando `entrevistaResultado.amostra` e `.personas` disponíveis.

**Where**: `apps/web/src/features/research/ResearchView.tsx`

**Depends on**: T-F1

**Done when**:
- Pesquisa real: `chipsByBlock` derivado de `entrevistaResultado.amostra.attributes` (filtrado por categoria)
- Pesquisa real: `dashboardUsers` derivado de `entrevistaResultado.personas.map(entrevistaPersonaToProfile)` com campos `sexo=info.genero`, `idade=info.idade`, `escolaridade=info.escolaridade`
- `ResearchDashboard` recebe `dashboardUsers` (real ou mock) em vez de `activeUsers`
- Sem `amostra` → fallback: `MOCK_PERSONA_GROUPS` lookup (jornadas/dev inalteradas)
- `typecheck` + `vitest` (`pnpm test`) verdes
- **Last task → Gate Build**: `pnpm test && pnpm typecheck && pnpm lint` (raiz)

**Tests**: vitest em `apps/web` — sem novo arquivo de teste necessário (componente sem lógica testável isoladamente via jsdom neste nível); typecheck + snapshot visual ao rodar dev

**Gate**: Build → `pnpm test && pnpm typecheck && pnpm lint`
