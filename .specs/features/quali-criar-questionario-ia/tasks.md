# Tasks — Criar questionário via agente de IA

**Feature:** `quali-criar-questionario-ia`
**Status:** Aguardando aprovação para Execute

Convenção: `[P]` = paralelizável. Cada task tem Done when + Tests + Gate.

---

## Backend (FastAPI `apps/api-personas-sinteticas-quali`)

### T1 — Schema de entrada `GerarQuestionarioPayload`
- **What:** Adicionar `GerarQuestionarioPayload` em `schemas.py` (objetivo obrigatório;
  grupo_id/grupo_nome/contexto opcionais). Reusar `RoteiroEstruturadoInput` como saída.
- **Where:** `schemas.py`
- **Depends on:** —
- **Reuses:** `RoteiroEstruturadoInput`, `BlocoRoteiroInput` (já existentes).
- **Done when:** schema valida `{"objetivo": "x"}` e rejeita `{"objetivo": ""}`.
- **Tests:** unit do schema (válido/ inválido). Runner: pytest.
- **Gate:** `pytest tests/ -k questionario_schema` verde.
- **Covers:** QUEST-03

### T2 — Service `gerar_questionario`
- **What:** Criar `services/questionario.py` com `gerar_questionario(objetivo, grupo_nome,
  contexto, *, provider)` que monta system+user prompt e chama
  `CamadaPsicografica._llm_structured(messages, RoteiroEstruturadoInput)`.
- **Where:** `services/questionario.py` (novo)
- **Depends on:** T1
- **Reuses:** `services/camada_helper.make_camada`, `CamadaPsicografica._llm_structured`,
  `infra/llm_client.LLMProvider`.
- **Done when:** com provider/camada mockado retornando um roteiro, a função devolve
  `RoteiroEstruturadoInput` com os blocos esperados; propaga exceção em refusal/erro.
- **Tests:** unit mockando `_llm_structured` (sucesso + exceção). Runner: pytest.
- **Gate:** `pytest tests/ -k questionario_service` verde.
- **Covers:** QUEST-02, QUEST-08

### T3 — Rota `POST /questionarios/gerar`
- **What:** Criar `routes/questionarios.py` com `POST /questionarios/gerar`
  (`response_model=RoteiroEstruturadoInput`), `Depends(get_llm_provider)` +
  `Depends(get_current_user_id)`; erro → `HTTPException(502)`.
- **Where:** `routes/questionarios.py` (novo)
- **Depends on:** T2
- **Reuses:** `auth_dependency.get_current_user_id`, `infra.llm_client.get_llm_provider`.
- **Done when:** rota responde 200 com roteiro (service mockado) e 502 quando o service
  levanta exceção.
- **Tests:** integração da rota via `TestClient` (sucesso + erro), header `x-user-sub` mock.
- **Gate:** `pytest tests/ -k questionario_route` verde.
- **Covers:** QUEST-01, QUEST-03, QUEST-08

### T4 — Registrar router em `main.py`
- **What:** Importar e `app.include_router(questionarios.router, dependencies=_auth)` **antes**
  de `personas.router`.
- **Where:** `main.py`
- **Depends on:** T3
- **Reuses:** padrão `_auth = [Depends(get_current_user)]`.
- **Done when:** `GET /openapi.json` lista `POST /questionarios/gerar`; rota não é sombreada
  por `/{persona_id}`.
- **Tests:** smoke via `TestClient` no openapi/rota.
- **Gate:** app sobe; `pytest tests/` (suite afetada) verde.
- **Covers:** QUEST-01

---

## Frontend (`apps/web`)

### T5 [P] — Cliente `questionario-api.ts`
- **What:** Criar `src/features/quali-research/services/questionario-api.ts` com
  `questionarioApi.gerar(token, payload)` via `apiFetch` para
  `/personas/questionarios/gerar`. Tipos `GerarQuestionarioPayload`, `RoteiroEstruturado`.
- **Where:** `src/features/quali-research/services/questionario-api.ts` (novo)
- **Depends on:** — (paralelo ao backend; contrato fixado no design)
- **Reuses:** `lib/api.apiFetch`, padrão de `personas-api.ts`.
- **Done when:** type-check do `web` passa; assinatura bate com o contrato do design.
- **Tests:** (opcional) unit do shape; coberto pelo type-check.
- **Gate:** `pnpm --filter web type-check` verde.
- **Covers:** QUEST-01

### T6 — Hook `use-criar-questionario.ts`
- **What:** Criar `src/features/quali-research/hooks/use-criar-questionario.ts` com
  `useMutation`. `mutationFn` recebe `objectives[]`, faz `Promise.all` das chamadas (1 por
  grupo) e retorna `QuestionnaireBlock[]` já mapeado (`titulo_bloco→label`, `perguntas→
  questions`, `scope=groupId`, `id` gerado). `errorMessage` para toast.
- **Where:** `src/features/quali-research/hooks/use-criar-questionario.ts` (novo)
- **Depends on:** T5
- **Reuses:** `hooks/use-mutation`, `providers/AuthProvider.useAuth`, tipo `QuestionnaireBlock`.
- **Done when:** chamar `mutate(objectives)` resolve em `QuestionnaireBlock[]`; erro dispara
  toast e retorna `undefined`; `isPending` reflete o estado.
- **Tests:** unit do hook (mock `questionarioApi.gerar`): mapeamento + erro. Runner: vitest +
  @testing-library/react.
- **Gate:** `pnpm --filter web test -- use-criar-questionario` verde.
- **Covers:** QUEST-04, QUEST-06, QUEST-07

### T7 — Wiring no `QualiResearchView.handleRun`
- **What:** Substituir a simulação/seed mock por: chamar `useCriarQuestionario`, popular
  `review.questionnaireBlocks` com o resultado, setar `objetivos`/`contextFileNames`/`phase`,
  e `startProcessing(() => navigate("/quali/forms"))`. Não navegar em caso de erro.
- **Where:** `src/features/quali-research/QualiResearchView.tsx`
- **Depends on:** T6
- **Reuses:** `useReview`, `startProcessing`, navegação atual.
- **Done when:** sucesso → `/quali/forms` mostra blocos da API; erro → permanece no step com
  objetivos preservados; `useEnsureGroupQuestionnaire` não re-semeia (scope já presente).
- **Tests:** unit/integração do componente (mock do hook): sucesso navega + popula; erro não
  navega. Runner: vitest.
- **Gate:** `pnpm --filter web test -- QualiResearchView` verde.
- **Covers:** QUEST-04, QUEST-05, QUEST-07

### T8 — Estado de loading no botão (`ObjectivesStep`)
- **What:** Propagar `isPending` para o botão "Criar questionário" (desktop + mobile):
  `isLoading` + `disabled` (combinado com `allFilled` e `isProcessing`), evitando duplo clique.
- **Where:** `src/features/quali-research/steps/ObjectivesStep.tsx` (+ props em
  `QualiResearchView`)
- **Depends on:** T7
- **Reuses:** prop `isProcessing`/`onRun` já existentes; `Button` do `@aira/ui`.
- **Done when:** durante a geração o botão fica em loading e desabilitado; recupera ao
  concluir/erro.
- **Tests:** unit do `ObjectivesStep` (estado do botão). Runner: vitest.
- **Gate:** `pnpm --filter web test -- ObjectivesStep` + `type-check` verdes.
- **Covers:** QUEST-06

---

## Verificação final (E2E manual / UAT)

### T9 — UAT do fluxo completo
- **What:** Subir api-personas + gateway + web localmente; em `/quali/setup` selecionar grupo,
  preencher objetivo, clicar "Criar questionário", validar blocos reais em `/quali/forms`.
- **Depends on:** T4, T8
- **Done when:** Success Criteria do spec atendidos; Network mostra `POST
  /personas/questionarios/gerar` 200 com `blocos`; erro forçado mostra toast e não navega.
- **Gate:** checklist de AC P1+P2 marcado.
- **Covers:** QUEST-01..08

---

## Mapa de cobertura

| Requirement | Tasks |
| ----------- | ----- |
| QUEST-01 | T3, T4, T5, T9 |
| QUEST-02 | T2, T9 |
| QUEST-03 | T1, T3, T9 |
| QUEST-04 | T6, T7, T9 |
| QUEST-05 | T7, T9 |
| QUEST-06 | T6, T8, T9 |
| QUEST-07 | T6, T7, T9 |
| QUEST-08 | T2, T3, T9 |

**Cobertura:** 8/8 requisitos mapeados ✅

## Status de execução (2026-06-15)

| Task | Status | Gate |
| ---- | ------ | ---- |
| T1 schema `GerarQuestionarioPayload` | ✅ Done | pytest verde |
| T2 service `gerar_questionario` | ✅ Done | pytest verde |
| T3 rota `POST /questionarios/gerar` | ✅ Done | pytest verde |
| T4 registro em `main.py` | ✅ Done | openapi lista a rota |
| T5 cliente `questionario-api.ts` | ✅ Done | typecheck verde |
| T6 hook `use-criar-questionario` | ✅ Done | vitest verde |
| T7 wiring `handleRun` | ✅ Done | vitest verde |
| T8 loading no botão `ObjectivesStep` | ✅ Done | vitest verde |
| T9 UAT manual | ⏳ Pendente | requer subir api-personas+gateway+web |

**Gates executados:**
- Backend: `./venv/bin/pytest tests/ -k questionario` → **12 passed**.
- Frontend: `pnpm --filter web typecheck` → ok; `pnpm --filter web exec vitest run
  src/features/quali-research` → **6 passed** (3 arquivos).
- Suíte completa do web: 263 passed / 2 failed — as 2 falhas (`useCanUseFeature.test.tsx`,
  `use-internal-members.test.ts`) são **pré-existentes no develop** (confirmado via stash em
  HEAD limpo) e **não** tocam quali-research.

**Nota:** o teste pré-existente `QualiResearchView.test.tsx` já estava quebrado no develop
(merge `quali-setup-personas-api` passou personas para a API sem mockar `useAuth`/grupos no
teste). Foi corrigido aqui: mock de `useAuth` + `usePersonaGrupos`.

## Ordem de execução sugerida

1. **Backend:** T1 → T2 → T3 → T4 (sequencial, mesmo serviço).
2. **Frontend (paralelo ao backend após contrato):** T5 → T6 → T7 → T8.
3. **Integração:** T9 (UAT) por último.

> Dependência cruzada: T5 só precisa do **contrato** (já fixado no design), então o frontend
> pode andar em paralelo ao backend. T9 exige ambos prontos.
</content>
