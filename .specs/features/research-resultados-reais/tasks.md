# /research com resultados reais — Tasks

**Spec**: `.specs/features/research-resultados-reais/spec.md`
**Design**: `.specs/features/research-resultados-reais/design.md`
**Status**: ✅ Done — 4/4 tasks (T1 backend · T2/T3/T4 frontend)
**Testes**: backend +6 (`test_entrevista_resultados.py`); frontend +21 (sintetizar SSE 3, mapper 4, hook iniciar 6, data hook 4, +existentes). typecheck do projeto limpo; suíte research+forms 94 verdes.
**Desvio**: render-test da `ResearchView` **pulado** (sem harness; muitos providers) — lógica coberta pelo data hook + typecheck. Falha alheia conhecida no backend: `test_config` (boto3/ministack).
**Branch**: `feature/iniciar-pesquisa-frontend-v2`
**Gates**: Backend → `cd apps/api-personas-sinteticas-quali && source venv/bin/activate && python -m pytest -v` · Frontend → `cd apps/web && pnpm test <files> && pnpm typecheck`

---

## Mapa de dependências

```
T1 (backend reshape /resultados) ─ independente
T2 (front services: sintetizar SSE + fetchResultados + mapper) ─ independente
        ├──► T3 (hook dispara sintetizar no done)
        └──► T4 (ResearchView + data hook)
```

T1 (backend) e T2 (front services) em paralelo. T3 e T4 dependem de T2; podem rodar em paralelo entre si.

---

## T1 — Backend: reformatar `GET /resultados` (agregado)

**What**: `resultados_entrevista` passa a retornar a forma agregada por persona (sem respostas cruas/paginação); rota sem `bloco/page/per_page`.
**Where**: `services/entrevista.py`, `routes/entrevistas.py`, `tests/` (testes de resultados)
**Depends on**: None
**Reuses**: aggregação de `resultados_por_persona`, `db.get_respostas_entrevista_por_persona`, `db.get_sinteses_*`, `_persona_info_from_dados`
**Requirement**: RES-01, RES-02

**Done when**:
- [ ] Helper `_agregar_resultados(entrevista_id, user_id)` criado; `resultados_entrevista` retorna `{nome, stats, blocos, sintese, sintese_perguntas, personas}` (sem `respostas`/`page`/`per_page`/`status`)
- [ ] `resultados_por_persona` reusa o helper **sem** mudar seu contrato (mantém `status`/`criado_em`)
- [ ] Rota `/resultados` sem query params; assinatura `(entrevista_id, user_id=Depends(...))`; 404 preservado
- [ ] Testes de `resultados_entrevista` atualizados p/ o novo shape: agregação por persona; `sintese`/`sintese_perguntas` vazios antes de sintetizar e populados depois; 404. Remover asserts de `respostas`/`page`
- [ ] Gate verde (suíte de entrevista; sem regressão no v1/iniciar/sintetizar)

**Gate**: `... python -m pytest tests/test_entrevista_resultados*.py tests/test_entrevista_iniciar_v2.py -v` (ou suíte completa)
**Commit**: `refactor(entrevista): reshape GET /resultados to aggregated-by-persona shape`

---

## T2 — Frontend: services de sintetizar (SSE), fetch e mapper

**What**: `sintetizarEntrevista(id)` (SSE), `fetchResultados(id)` (GET) e `mapResultados(api)→EntrevistaResultado`.
**Where**: `features/research/services/entrevistas-sintetizar-sse.ts` (novo) + `.test.ts`; `features/research/services/entrevistas-api.ts` (editar) + teste do mapper
**Depends on**: None
**Reuses**: parser SSE de `entrevistas-v2-sse.ts`; `apiFetch`/`tenantHeaders`; `ApiError`; tipos `EntrevistaResultado`/`SinteseBloco`/`PersonaInfo`
**Requirement**: RES-03, RES-05

**Done when**:
- [ ] `sintetizarEntrevista(id, {token,signal})` → async generator de `SintetizarEvent` (`progress`/`done`/`error`); POST **sem body**; `!res.ok` → `ApiError`
- [ ] `fetchResultados(id, token, customerId?)` → `ResultadosApi` (GET `/personas/entrevistas/{id}/resultados`)
- [ ] `mapResultados(api)`: `blocos:[str]`+`sintese`→`SinteseBloco[]` (`texto`=sintese[bloco], `citacoes:[]`, `subtitulo:""`); `sintese_geral=undefined`; `personas.info` com defaults; `sintese_perguntas` passthrough
- [ ] Testes: SSE (progress/done; 422→ApiError; POST sem body); mapper (blocos/defaults/sintese_geral undefined/personas)
- [ ] Gate verde (os arquivos + typecheck)

**Gate**: `cd apps/web && pnpm test src/features/research/services/entrevistas-sintetizar-sse.test.ts src/features/research/services/entrevistas-api*.test.ts && pnpm typecheck`
**Commit**: `feat(research): add sintetizar SSE client, results fetch and mapper`

---

## T3 — Frontend: hook dispara `/sintetizar` no `done`

**What**: No `done` da entrevista, consumir `sintetizarEntrevista` (refletindo progresso) antes de navegar; falha de síntese não bloqueia.
**Where**: `features/forms/hooks/use-iniciar-pesquisa.ts` (editar) + `use-iniciar-pesquisa.test.tsx`
**Depends on**: T2
**Reuses**: `sintetizarEntrevista`; `updateProcessing`/`endProcessing`; `toast`; `AbortController` já existente
**Requirement**: RES-04

**Done when**:
- [ ] `entrevistaId` capturado em `iniciada` (var local) além do `setEntrevistaId`
- [ ] No `done`: consome `sintetizarEntrevista(entrevistaId, {token, signal})` — `progress`→`updateProcessing`; try/catch **interno** (erro → toast, segue); depois `endProcessing()` + `navigate`
- [ ] `error` no stream da entrevista mantém comportamento atual (toast, sem navegar)
- [ ] Abort no unmount cobre os dois streams (mesmo `controller`)
- [ ] Testes ajustados: `done` → chama `sintetizarEntrevista` e navega; `error` no sintetizar → navega mesmo assim + toast; happy path do corpo JSON preservado
- [ ] Gate verde

**Gate**: `cd apps/web && pnpm test src/features/forms/hooks/use-iniciar-pesquisa.test.tsx && pnpm typecheck`
**Commit**: `feat(forms): trigger /sintetizar on interview done before navigating`

---

## T4 — Frontend: ResearchView carrega `/resultados` reais

**What**: Data hook `useEntrevistaResultados(entrevistaId, mockFallback)` + ResearchView com loading/erro e fallback mock.
**Where**: `features/research/hooks/use-entrevista-resultados.ts` (novo) + `.test.tsx`; `features/research/ResearchView.tsx` (editar)
**Depends on**: T2
**Reuses**: `fetchResultados`/`mapResultados`; `useAuth`; padrão de loading/skeleton (`@aira/ui` Skeleton); mock `RESULTADOS_POR_CLUSTER`
**Requirement**: RES-06

**Done when**:
- [ ] `useEntrevistaResultados(id, mockFallback)`: sem id → `{data: mockFallback, loading:false}`; com id → fetch+map → `{data, loading, error, refetch}`; cancela em cleanup
- [ ] ResearchView usa o hook; `data = realData ?? mockFallback`; `loading` → skeleton; `error` → card com `refetch`
- [ ] Sem `entrevistaId` → mock atual (jornadas/dev) preservado; demais consumidores (activeUsers/dashboard) inalterados
- [ ] Abas Síntese (blocos+perguntas) e Respostas individuais refletem dados reais quando há id; `SinteseGeralCard` segue oculto
- [ ] Testes: hook (sem id→mock; com id→fetch+map; erro→estado); ResearchView smoke (loading/erro/mock)
- [ ] Gate verde (typecheck + testes)

**Gate**: `cd apps/web && pnpm test src/features/research/hooks/use-entrevista-resultados.test.tsx src/features/research/ResearchView.test.tsx && pnpm typecheck`
**Commit**: `feat(research): load real entrevista results in ResearchView by entrevistaId`

---

## Requirement Traceability

| Req | Descrição | Task |
|---|---|---|
| RES-01 | reshape `resultados_entrevista` agregado | T1 |
| RES-02 | rota `/resultados` sem query params; 404 | T1 |
| RES-03 | service `sintetizarEntrevista` (SSE) | T2 |
| RES-04 | hook dispara sintetizar no done | T3 |
| RES-05 | `fetchResultados` + `mapResultados` | T2 |
| RES-06 | ResearchView + data hook (loading/erro/mock) | T4 |

**Coverage**: 6/6 mapeados ✅

## Notas de execução

- **node 24** (web) · **venv py3.13** (backend). Postgres local + (testes backend exigem DB).
- **Tracks**: T1 (backend) ∥ T2 (front services); depois T3 ∥ T4.
- **Commits atômicos**: um por task. Mesma branch.
- **Deploy lockstep**: reshape de `/resultados` é breaking; backend+frontend juntos (único consumidor é o front).
- **Lint web** indisponível no ambiente (ver notas anteriores) — gate via `pnpm test`+`typecheck`.
- Ao concluir, marcar a P3 de `iniciar-pesquisa-frontend-v2` como **implementada por esta feature**.
</content>
