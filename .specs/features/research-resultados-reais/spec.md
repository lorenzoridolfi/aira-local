# /research com resultados reais — sintetizar no `done` + GET /resultados (reformatado)

**Status:** ✅ Implementada (2026-06-19) — 4/4 tasks na branch `feature/iniciar-pesquisa-frontend-v2`.
**Tamanho:** Large (backend api-personas + frontend web; orquestração de 2º SSE)
**Origem:** Pedido do usuário — "Quando o processo iniciado estiver concluído (type=done), o front-end deve
requisitar os resultados via `GET /entrevistas/{entrevista_id}/resultados`. Antes, analisar como a
`/research` é montada para que a resposta traga **somente** o que a página usa."

> Ativa a **P3 deferida** de [`iniciar-pesquisa-frontend-v2`](../iniciar-pesquisa-frontend-v2/spec.md)
> (ResearchView consumir dados reais por `entrevista_id`). Mesma branch `feature/iniciar-pesquisa-frontend-v2`.

## Decisões (confirmadas com o usuário)

- **D1 — Reformatar o backend `/resultados`** para devolver exatamente a forma que a `/research` consome
  (agregada por persona + síntese), dropando o que a página não usa (respostas cruas paginadas, paginação).
- **D2 — Incluir o disparo do `/sintetizar`**: ao receber o `done` da entrevista, o front dispara
  `POST /entrevistas/{id}/sintetizar` (SSE), consome até o `done` dele, e só então a `/research` carrega
  `GET /resultados` (já com a síntese populada).

## Análise — o que a `/research` realmente usa de `EntrevistaResultado`

(Auditoria campo a campo; base para o contrato de `/resultados`.)

| Campo | Usado por | No backend? |
|---|---|---|
| `nome`, `stats.{personas,blocos,perguntas,respostas}` | export/cover, SinteseGeralCard | ✅ |
| `personas[]` → `persona_id, nome, info.{genero,idade,ocupacao}, respostas[].{bloco,pergunta,resposta}` | RespostasView, lookups de citação/avatar | ✅ (agregação) |
| `sintese_perguntas[]` `{bloco,pergunta,sintese}` | SinteseBlocos / BlocoRespostasPanel | ✅ (após `/sintetizar`) |
| `blocos[]` `{titulo,subtitulo,texto,citacoes[]}` | SinteseBlocos (accordion) | ⚠️ parcial: backend dá `blocos:[str]` + `sintese:{bloco:texto}`; **citacoes/subtitulo não existem** |
| `sintese_geral` (resposta_objetivo/highlights/citações/números) | SinteseGeralCard (guardado) | ❌ não existe (mock-only) |
| `sintese` (Record) ; `personas[].info.cidade` | — | **não usados** pela página |

**Fora de `data` (continuam mock):** a **lista de personas** da sidebar/abas (`INITIAL_USERS`) e o dashboard
"Dados da amostra" (`MOCK_PERSONA_GROUPS`). O `RespostasView` casa a persona selecionada (mock) com
`data.personas` por **primeiro nome** (fallback por índice).

## Goals

- [ ] Reformatar `GET /entrevistas/{id}/resultados` → `{ nome, stats, blocos, sintese, sintese_perguntas, personas }`
      (agregado por persona), reusando a agregação existente; dropar `respostas` cruas/`page`/`per_page`.
- [ ] Frontend: ao `done` da entrevista, disparar `POST /sintetizar` (SSE) e consumir até o `done`; depois navegar.
- [ ] ResearchView: ao montar com `review.entrevistaId`, buscar `GET /resultados`, mapear para `EntrevistaResultado`
      e renderizar; tratar loading/erro; **fallback mock** quando não há `entrevistaId` (dev/jornadas existentes).
- [ ] Mapear backend→`EntrevistaResultado`: `blocos:[str]`+`sintese`→`SinteseBloco[]` (texto=síntese do bloco,
      citacoes=[]), `sintese_geral=undefined`, `personas` passthrough com defaults de `info`.
- [ ] Zero regressão no v1, no fluxo de iniciar (v2) e nas jornadas mock.

## Out of Scope

| Item | Motivo |
|---|---|
| Ligar a **lista de personas** (sidebar/abas) e o **dashboard "Dados da amostra"** a dados reais | Hoje 100% mock; refactor próprio. Esta entrega só alimenta `data` (síntese + respostas por persona). Limitação: match fuzzy por nome pode desalinhar se nomes mock ≠ reais |
| `sintese_geral` (highlights/números/citações) | Não existe no backend; `SinteseGeralCard` segue guardado e não renderiza com dados reais |
| `citacoes`/`subtitulo` em blocos | Não existem no backend; ficam vazios |
| Endpoint `/resultados-por-persona` | Mantido intacto (não removido nesta entrega) |
| Paginação/scroll infinito de respostas | A página não pagina; `/resultados` deixa de paginar |

---

## User Stories

### P1: Backend `/resultados` reformatado (agregado) ⭐ MVP

**User Story**: Como o frontend da `/research`, quero que `GET /resultados` retorne já a forma agregada por
persona com a síntese, para renderizar a tela com uma única chamada e sem campos inúteis.

**Acceptance Criteria**:
1. WHEN `GET /personas/entrevistas/{id}/resultados` é chamado por um usuário dono da entrevista THEN o backend SHALL retornar `{ nome, stats:{personas,blocos,perguntas,respostas}, blocos:[str], sintese:{bloco:texto}, sintese_perguntas:[{bloco,pergunta,sintese}], personas:[{persona_id,nome,info:{genero,idade,ocupacao,...},respostas:[{bloco,pergunta,resposta}]}] }`.
2. WHEN a entrevista não existe/não pertence ao user THEN SHALL retornar **HTTP 404** (igual ao atual).
3. WHEN o endpoint é reformatado THEN SHALL **não** retornar mais `respostas` cruas paginadas, `page`, `per_page`; a rota SHALL deixar de exigir `bloco/page/per_page`.
4. WHEN ainda não houve `/sintetizar` THEN `sintese` SHALL ser `{}` e `sintese_perguntas` SHALL ser `[]` (degrade — sem erro).

**Independent Test**: criar entrevista com respostas (fixture), GET `/resultados` → assert shape agregado (personas com respostas, sem `respostas`/`page`). Após `/sintetizar`, `sintese`/`sintese_perguntas` populados.

---

### P2: Disparo do `/sintetizar` no `done` (frontend)

**User Story**: Como usuário, ao terminar o processamento da entrevista, quero que a síntese seja gerada
automaticamente antes de eu ver os resultados, para a tela já vir com a análise.

**Acceptance Criteria**:
1. WHEN o stream da entrevista emite `done` THEN o front SHALL disparar `POST /personas/entrevistas/{id}/sintetizar` e consumir o SSE até o `done` dele, **antes** de navegar para `/quali/research`.
2. WHEN o `/sintetizar` emite `progress` THEN o front SHALL refletir o avanço (`updateProcessing`) mantendo a tela de loading (fase de síntese).
3. WHEN o `/sintetizar` emite `error` (ou falha de rede) THEN o front SHALL ainda assim encerrar o loading e navegar (resultados existem; síntese fica vazia) — com toast informativo.
4. WHEN o usuário desconecta/desmonta no meio THEN o `AbortController` SHALL cancelar o stream sem vazar.

**Independent Test**: mock dos services → entrevista `done` aciona `sintetizar`; `progress` move a barra; `done` navega. `error` no sintetizar → navega mesmo assim + toast.

---

### P3: ResearchView carrega `/resultados` reais

**User Story**: Como usuário, quero ver na `/research` os resultados reais da minha entrevista (respostas por
persona + síntese), não dados mock.

**Acceptance Criteria**:
1. WHEN a `/research` monta com `review.entrevistaId` definido THEN SHALL buscar `GET /resultados`, mapear para `EntrevistaResultado` e exibir; durante a busca SHALL mostrar loading (skeleton); em erro SHALL mostrar mensagem com ação de tentar novamente.
2. WHEN **não** há `review.entrevistaId` THEN SHALL manter o **fallback mock** atual (jornadas/dev), sem quebrar.
3. WHEN o mapeamento ocorre THEN `blocos[]` SHALL ser derivado de `blocos:[str]` + `sintese` (`texto`=síntese do bloco, `citacoes`=[]), `sintese_geral` SHALL ser `undefined`, e `personas` SHALL preencher `info` com defaults quando nulos.
4. WHEN os dados reais chegam THEN as abas **Síntese** (blocos+perguntas) e **Respostas individuais** (por persona) SHALL refletir os dados reais; o `SinteseGeralCard` permanece oculto (sem `sintese_geral`).

**Independent Test**: com `entrevistaId` mockado e service stub → ResearchView renderiza blocos/sintese_perguntas/personas reais; sem `entrevistaId` → mock; erro → estado de erro.

---

## Edge Cases

- WHEN a síntese falha mas as respostas existem THEN a página exibe respostas/blocos com `texto` vazio (sem síntese), sem quebrar.
- WHEN `personas` real tem nomes diferentes dos mocks da sidebar THEN o `RespostasView` cai no fallback por índice (limitação documentada — lista de personas é mock, fora de escopo).
- WHEN `entrevistaId` aponta para entrevista sem respostas THEN `/resultados` retorna `personas:[]`/`stats` zerados; a página mostra estado vazio coerente.
- **Custo de LLM**: `/sintetizar` chama o LLM por bloco e por pergunta a cada disparo (idempotente, regenera). É disparado **uma vez** por `done` (no hook), não a cada montagem da ResearchView.

---

## Requirement Traceability

| ID | Story | Fase | Status |
|----|-------|------|--------|
| RES-01 | P1: reshape `resultados_entrevista` (service) p/ agregado | Design | Pending |
| RES-02 | P1: rota `/resultados` sem `bloco/page/per_page`; 404 mantido | Design | Pending |
| RES-03 | P2: service front `sintetizarEntrevista(id)` (SSE) | Design | Pending |
| RES-04 | P2: hook dispara sintetizar no `done`, progress, depois navega | Design | Pending |
| RES-05 | P3: service front `fetchResultados(id)` + mapper→EntrevistaResultado | Design | Pending |
| RES-06 | P3: ResearchView usa hook de dados (loading/erro/mock-fallback) | Design | Pending |

**ID format:** `RES-NN`. **Coverage:** 6 total, 0 mapeados a tasks.

## Success Criteria

- [ ] `GET /resultados` retorna a forma agregada (sem respostas cruas); 404 preservado; `pytest` verde.
- [ ] No `done`, o front dispara `/sintetizar`, reflete progresso e navega; erro no sintetizar não trava.
- [ ] `/research` exibe síntese (blocos+perguntas) e respostas por persona reais quando há `entrevistaId`; mock como fallback.
- [ ] Gates: backend `pytest`; web `vitest`+`typecheck` verdes.

## Referências `arquivo:linha`

- Service a reformatar: `services/entrevista.py:341-380` (`resultados_entrevista`); agregação reusável: `:383-426` (`resultados_por_persona`)
- Rota `/resultados`: `routes/entrevistas.py:58-66`; `/sintetizar`: `:77-87` (SSE: `progress`/`done {sinteses,sinteses_perguntas}`/`error`)
- ResearchView (mock → real): `apps/web/src/features/research/ResearchView.tsx:31-35,105-106,316-329`
- Tipos: `apps/web/src/features/users/types.ts` (`EntrevistaResultado`, `SinteseBloco`, `EntrevistaPersona`, `PersonaInfo`)
- Service entrevistas (sem fetch de resultados): `apps/web/src/features/research/services/entrevistas-api.ts`
- Hook do `done`: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts`
- Padrão SSE (front): `apps/web/src/features/research/services/entrevistas-v2-sse.ts`
</content>
