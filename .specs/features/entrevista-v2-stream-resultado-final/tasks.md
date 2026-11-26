# Tasks: endpoint SSE de geração de entrevista com resultado final consolidado

**Spec**: `./spec.md` · **Design**: `./design.md`
**Status**: Draft — aguardando aprovação antes do Execute

Convenções: `[P]` = paralelizável com tarefas do mesmo grupo. Gate = comando que
precisa passar para a tarefa ser considerada concluída. Runner backend: `pytest`
(requer `DATABASE_URL` PostgreSQL real). Frontend: `apps/web` (vitest/RTL).

---

## Grupo A — Backend: persistência da síntese geral

### T1 — Modelo `SinteseGeralEntrevista`
- **What**: criar tabela ORM para persistir a síntese geral (JSON, 1:1 com entrevista).
- **Where**: `apps/api-personas-sinteticas-quali/models.py`
- **Depends on**: —
- **Reuses**: padrão de `SinteseEntrevista` (`models.py:59`) — mesmo schema `personas`, `MediumText`.
- **Done when**: classe `SinteseGeralEntrevista` (`id`, `entrevista_id` indexado, `payload` MediumText, `criado_em`) definida; `__table_args__={"schema":"personas"}`.
- **Tests**: coberto indiretamente por T3/T11 (create_all monta a tabela).
- **Gate**: `python -c "import models; models.SinteseGeralEntrevista"` sem erro.

### T2 — Migração da nova tabela
- **What**: adicionar a tabela `personas.sinteses_gerais_entrevista` no mecanismo de migração de produção.
- **Where**: diretório de migrações do app (Alembic/script — **confirmar na execução**, ver Risco R2).
- **Depends on**: T1
- **Reuses**: migração existente que criou `sinteses_entrevista`/`sinteses_perguntas`.
- **Done when**: migração criada espelhando as tabelas de síntese; `migrate` aplica e `status` confirma (memória: migração "create-only" não basta).
- **Tests**: aplicar migração em banco de teste/dev e checar a tabela.
- **Gate**: ferramenta de migração roda limpa + tabela existe no schema `personas`.
- **Nota**: se o app não tiver mecanismo de migração versionado, **PARAR e confirmar** com o usuário antes de prosseguir (não improvisar DDL).

### T3 [P] — Funções DB `salvar_sintese_geral` / `get_sintese_geral`
- **What**: escrita (upsert 1 linha/entrevista) e leitura (JSON desserializado) da síntese geral.
- **Where**: `apps/api-personas-sinteticas-quali/db.py`
- **Depends on**: T1
- **Reuses**: `get_session` + padrão de `salvar_sintese_entrevista` (`db.py:731`) e `get_sinteses_entrevista` (`db.py:717`).
- **Done when**: `salvar_sintese_geral(entrevista_id, payload_json)` faz upsert; `get_sintese_geral(entrevista_id, user_id=None)` retorna `dict|None`.
- **Tests**: `tests/test_db_sintese_geral.py` — salvar→ler→re-salvar (upsert) com `isolated_db`.
- **Gate**: `pytest tests/test_db_sintese_geral.py`

---

## Grupo B — Backend: refatoração para reuso (sem regressão)

### T4 — Extrair `_iniciar_entrevista_v2_events` (yield dict)
- **What**: separar a lógica de geração em generator de **dicts**; manter `iniciar_entrevista_v2_stream` como wrapper `sse(d)`.
- **Where**: `apps/api-personas-sinteticas-quali/services/entrevista.py:243`
- **Depends on**: —
- **Reuses**: corpo atual (ThreadPoolExecutor, status, eventos iniciada/progress/done).
- **Done when**: `_iniciar_entrevista_v2_events(...)` retorna `Iterator[dict]`; `iniciar_entrevista_v2_stream` = `(sse(d) for d in _iniciar_entrevista_v2_events(...))`; comportamento idêntico.
- **Tests**: regressão — `tests/test_entrevista_iniciar_v2.py` continua passando sem alteração.
- **Gate**: `pytest tests/test_entrevista_iniciar_v2.py`

### T5 — Extrair `_sintetizar_entrevista_events` (yield dict)
- **What**: idem T4 para a síntese por bloco/pergunta.
- **Where**: `services/entrevista.py:425`
- **Depends on**: —
- **Reuses**: corpo atual de `sintetizar_entrevista_stream` (prescan, prompts, persistência).
- **Done when**: `_sintetizar_entrevista_events(entrevista_id, user_id, *, provider) -> Iterator[dict]`; wrapper string mantido; comportamento idêntico.
- **Tests**: regressão dos testes de `/sintetizar` (se existirem) continuam passando.
- **Gate**: `pytest tests/ -k sintetizar` (ou suíte cheia se não houver alvo específico).

---

## Grupo C — Backend: síntese geral (LLM)

### T6 — Helper `_llm_call_json` + schema `SinteseGeralOut`
- **What**: chamada LLM com saída estruturada JSON (+ fallback parse) e schema Pydantic da síntese geral.
- **Where**: `services/entrevista.py` (helper) + schema em `schemas.py` ou no próprio service.
- **Depends on**: —
- **Reuses**: padrão de `_llm_call` (`services/entrevista.py:413`) + estratégia structured/fallback de `metodologia_testes/generate_interview_responses_v2.py` (`_llm_call_structured`).
- **Done when**: `_llm_call_json(client, model, system, user, schema, max_tokens=1200)` retorna instância validada; usa `response_format={"type":"json_object"}` com fallback regex/`json.loads`; sem `temperature` (compat reasoning models). `SinteseGeralOut` conforme §Data Models do design.
- **Tests**: `tests/test_llm_call_json.py` — client mockado retornando JSON válido e JSON sujo (fallback).
- **Gate**: `pytest tests/test_llm_call_json.py`

### T7 — `_gerar_sintese_geral`
- **What**: montar prompt (objetivo + sínteses + personas reais), chamar `_llm_call_json`, validar `persona_id`, persistir.
- **Where**: `services/entrevista.py`
- **Depends on**: T3, T6
- **Reuses**: `db.get_sinteses_entrevista`, `db.get_sinteses_perguntas`, `db.get_respostas_entrevista_por_persona` (lista de personas), `db.salvar_sintese_geral`.
- **Done when**: `_gerar_sintese_geral(entrevista_id, user_id, objetivo, *, provider) -> dict`; descarta `citacao_destaque` se `persona_id` não pertence à entrevista; persiste e retorna o payload.
- **Tests**: `tests/test_sintese_geral.py` — LLM mockado; valida descarte de citação com id inexistente e persistência.
- **Gate**: `pytest tests/test_sintese_geral.py`

---

## Grupo D — Backend: orquestrador + rota + resultados

### T8 — `gerar_entrevista_stream` (orquestrador)
- **What**: orquestrar geração → síntese → síntese geral → resultado, re-etiquetando `fase` e tolerando falhas (FR-08).
- **Where**: `services/entrevista.py`
- **Depends on**: T4, T5, T7
- **Reuses**: `_iniciar_entrevista_v2_events`, `_sintetizar_entrevista_events`, `_gerar_sintese_geral`, `resultados_entrevista`.
- **Done when**: emite `iniciada` → `progress{fase:"geracao"}` → `progress{fase:"sintese"}` → `progress{fase:"sintese_geral"}` → `resultado`; captura `entrevista_id` do `iniciada`; descarta `done` internos; falha de síntese/síntese geral vira `error{fase}` e segue (best-effort, R1).
- **Tests**: coberto por T10 (teste de rota end-to-end do stream).
- **Gate**: `pytest tests/test_entrevista_gerar.py`

### T9 — Estender `resultados_entrevista`/`_agregar_resultados` com `sintese_geral`
- **What**: incluir `sintese_geral` no payload de resultados (cumpre AC-06).
- **Where**: `services/entrevista.py:340/385`
- **Depends on**: T3
- **Reuses**: `db.get_sintese_geral`.
- **Done when**: `resultados_entrevista` retorna `sintese_geral` (ou ausente se não houver); `GET /resultados` reflete.
- **Tests**: `tests/test_resultados_sintese_geral.py` — com e sem síntese geral persistida.
- **Gate**: `pytest tests/test_resultados_sintese_geral.py`

### T10 — Rota `POST /entrevistas/v2/gerar` + body `GerarEntrevistaBody`
- **What**: novo endpoint SSE espelhando `/v2/iniciar`, com body acrescido de `objetivo`.
- **Where**: `routes/entrevistas.py` + `schemas.py`
- **Depends on**: T8
- **Reuses**: deps (`get_llm_provider`/`get_current_user_id`/`get_resolved_tenant_id`), `roteiro.perguntas_de_roteiro_estruturado`, headers SSE, `StreamingResponse`.
- **Done when**: `GerarEntrevistaBody(IniciarEntrevistaV2Body)` com `objetivo: Optional[str]`; rota retorna `StreamingResponse(sse(d) for d in gerar_entrevista_stream(...))`.
- **Tests**: `tests/test_entrevista_gerar.py` — fixture `v2_env`; assert ordem dos eventos (AC-01), tolerância a falha de síntese/síntese geral (AC-02), `resultado` == `GET /resultados` + `sintese_geral`.
- **Gate**: `pytest tests/test_entrevista_gerar.py`

### T11 — Gate de regressão backend completo
- **What**: garantir suíte verde após refatorações.
- **Where**: `apps/api-personas-sinteticas-quali`
- **Depends on**: T2, T3, T4, T5, T6, T7, T8, T9, T10
- **Done when**: suíte completa passa.
- **Gate**: `pytest`

---

## Grupo E — Frontend

### T12 [P] — Service `gerarPesquisa` (SSE)
- **What**: async generator que consome `/personas/entrevistas/v2/gerar`.
- **Where**: `apps/web/src/features/research/services/entrevistas-gerar-sse.ts`
- **Depends on**: T10 (contrato)
- **Reuses**: `entrevistas-v2-sse.ts` (parser SSE, `ApiError`, `mensagemDeErro`).
- **Done when**: emite eventos tipados `iniciada | progress | resultado | error`; envia body com `objetivo`.
- **Tests**: `entrevistas-gerar-sse.test.ts` — mock de stream com a sequência completa.
- **Gate**: `pnpm --filter web test entrevistas-gerar-sse`

### T13 [P] — Tipos `ResultadosApi` + `mapResultados` com `sintese_geral`
- **What**: adicionar `sintese_geral?` ao `ResultadosApi` e mapear em `mapResultados`.
- **Where**: `apps/web/src/features/research/services/entrevistas-api.ts`
- **Depends on**: T10 (contrato)
- **Reuses**: tipo `SinteseGeral` de `apps/web/src/features/users/types.ts`.
- **Done when**: `mapResultados` deixa de fixar `sintese_geral: undefined` e passa a ler `api.sintese_geral`.
- **Tests**: `entrevistas-api.test.ts` — mapeia payload com `sintese_geral`.
- **Gate**: `pnpm --filter web test entrevistas-api`

### T14 — `useIniciarPesquisa` → consumo único de `gerarPesquisa`
- **What**: trocar o encadeamento `iniciarEntrevistaV2 → sintetizarEntrevista` por um único consumo de `gerarPesquisa`; popular o resultado no estado.
- **Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts`
- **Depends on**: T12, T13
- **Reuses**: `ReviewContext` (`setEntrevistaId`, `beginProcessing`/`updateProcessing`/`endProcessing`), `blocksToRoteiro`. Adicionar `objetivo` (de `groupObjectives`) ao body.
- **Done when**: `iniciada`→`setEntrevistaId`; `progress` usa `fase` no rótulo; `resultado`→guardado no estado (novo campo em `ReviewContext`, ex. `entrevistaResultado`) antes de `navigate("/quali/research")`.
- **Tests**: atualizar `use-iniciar-pesquisa.test.tsx` — uma chamada de stream; `resultado` no estado.
- **Gate**: `pnpm --filter web test use-iniciar-pesquisa`

### T15 — `ResearchView`/`use-entrevista-resultados` consomem o `resultado` do estado
- **What**: renderizar a partir do `resultado` recebido no stream, evitando `GET /resultados` quando presente; manter fallback.
- **Where**: `apps/web/src/features/research/ResearchView.tsx`, `.../hooks/use-entrevista-resultados.ts`
- **Depends on**: T14
- **Reuses**: `SinteseGeralCard`, `SinteseBlocos`, `RespostasView`, estados de loading/erro/vazio atuais.
- **Done when**: quando `entrevistaResultado` está no estado, não dispara `GET /resultados`; acesso direto à rota / refetch ainda usa o GET (fallback).
- **Tests**: teste de `ResearchView` — sem chamada de rede quando resultado presente; `SinteseGeralCard` renderiza.
- **Gate**: `pnpm --filter web test ResearchView`

### T16 — Gate de regressão + lint/typecheck frontend
- **What**: suíte web verde + typecheck.
- **Where**: `apps/web`
- **Depends on**: T12, T13, T14, T15
- **Done when**: testes e typecheck passam.
- **Gate**: `pnpm --filter web test && pnpm --filter web typecheck` (ajustar aos scripts reais do app)

---

## Grupo F — Validação final

### T17 — UAT interativo (feature user-facing)
- **What**: validar o fluxo ponta-a-ponta no app (ver `references/validate.md`).
- **Depends on**: T11, T16
- **Done when**: "Iniciar pesquisa" → 1 requisição → progresso por fase → `/quali/research` com síntese geral, sínteses e respostas, sem chamada extra a `/resultados`.
- **Gate**: walkthrough manual + AC-01..AC-06 conferidos.

---

## Grafo de dependências (resumo)

```
T1 → T2
T1 → T3 ─┐
T6 ──────┼→ T7 ─┐
T4 ──────┘      ├→ T8 → T10 ─┐
T5 ─────────────┘            ├→ T11
T3 → T9 ─────────────────────┘
T10 → T12 [P], T13 [P] → T14 → T15 → T16
T11 + T16 → T17
```

**Caminho crítico**: T1→T3/T6→T7→T8→T10→T11 (backend) e T10→T14→T15→T16 (frontend).
**Paralelizáveis**: T3 com T4/T5/T6; T12 com T13.
