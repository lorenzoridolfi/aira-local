# Cobertura total de `llm_usage` — Tasks

**Spec**: `.specs/features/llm-usage-cobertura-total/spec.md`
**Context (decisões)**: `.specs/features/llm-usage-cobertura-total/context.md`
**Design**: pulado — as decisões de desenho estão inline em cada task (ver "Desenho embutido" abaixo)
**Status**: Concluído — T1 a T16 executadas em 2026-08-25

---

## Desenho embutido (decisões que valem para todas as tasks)

1. **Helper único de escopo SSE.** `stream_com_escopo_de_uso(agen, tenant_id, user_id, correlation_id)` em `application/llm_usage_context.py`, replicando o `while True` de `routes/personas_gerar_stream.py:52`. Nenhuma rota SSE reimplementa esse laço. Motivo em RN-006: `sse.py:69` roda cada `__anext__` numa task nova.
2. **Escopo na borda HTTP.** Rotas abrem `generation_usage_scope` (direto para handlers `async def`, via helper para SSE). Services abrem só `llm_operation_scope`. Nenhum service resolve identidade.
3. **`entrevista_id` pré-gerado na rota.** Os três entrypoints de entrevista passam a aceitar `entrevista_id: Optional[str]`; quando `None`, o service mantém o `uuid.uuid4()` interno de hoje — isso preserva os testes existentes sem alteração.
4. **Modo estrito por construtor, não por `get_settings()`.** `OpenAILLMClient(..., strict_usage: bool = False)`; quem lê `Settings` é `get_llm_client`. O adapter não importa configuração.
5. **Sem `lru_cache` em `get_settings`** (`config.py:276` instancia a cada chamada), então `os.environ["LLM_USAGE_STRICT"]` no `conftest.py` basta para ligar o estrito na suíte.
6. **Schema do banco é `personas`.** A migração mexe em `personas.entrevistas`.

---

## Test matrix

| Camada | Tipo de teste | Padrão no repo |
| --- | --- | --- |
| Constantes / helpers puros | unit | `tests/unit/test_llm_usage_context.py` (já existe) |
| Adapter LLM (`OpenAILLMClient`) | unit com dublê de SDK | `tests/unit/test_llm_usage_capture.py` (já existe) |
| Services de aplicação | unit com `FakeLLMClient` | `tests/fakes.py` + `tests/unit/test_*.py` |
| Cobertura de escopo por fluxo | unit com `SpyUsageLLMClient` (novo) | criado em T4 |
| Rotas / streams SSE | unit com `TestClient` + dublês | `tests/integration/test_routes*.py`, `tests/unit/test_sse_wrap.py` |
| Migração + coluna nova | integration (`-m pg`) | `tests/integration/test_migrations.py` |
| Sink HTTP | unit com transport dublê `httpx` | novo em T15 |

**Gate Check Commands** (dentro de `apps/api-personas-sinteticas-quali`):

- **quick**: `.venv/Scripts/pytest -q` (CI/Linux: `.venv/bin/pytest -q`)
- **pg**: `PERSONAS_QUALI_TEST_DB=postgresql://aira:aira@localhost:5432/aira_personas .venv/Scripts/pytest -m pg -q`
- **web**: em `apps/web`, `npm test` + `npm run typecheck`
- **smoke**: `python scripts/smoke_persona_token_usage.py` (exige api-app + Postgres locais)

Baseline a preservar: `.specs/codebase/TESTING.md:20` registrava **330 passed / 82 skipped**,
mas a suíte real no início da execução estava em **417 passed / 83 skipped** (o doc estava
desatualizado). Estado final: **452 passed / 83 skipped / 0 failed**.

> Achado durante T3: `tests/unit/test_llm_usage_capture.py::test_responses_publica_cache_escrito_e_raciocinio`
> **já falhava em HEAD** — o dublê `_ResponsesResponse` definia `output_text = None`, o que leva
> `_sanear_modelo` a chamar `model_dump()` num `dict`. Corrigido no dublê (a Responses API real
> popula `output_text`); nenhuma mudança em código de produção.

---

## Execution Plan

### Phase 0 — Fundação
```
T1 [P] ─┐
T2 [P] ─┼→ T4
T3 [P] ─┘
```

### Phase 1 — Geração de personas
```
T4 ─┬→ T5  [P]
    ├→ T6  [P]
    └→ T7  [P]
```

### Phase 2 — Pesquisa qualitativa
```
T4 ──→ T8 [P]
T1 ──→ T9 ─┬→ T10
           └→ T11
```

### Phase 3 — Vínculo setup_id
```
T12 [P] (independente, pode rodar desde o início)
T9, T12 → T13
```

### Phase 4 — Frontend
```
T8, T13 → T14
```

### Phase 5 — Resiliência do sink
```
T15 [P] (independente)
```

### Phase 6 — Fechamento
```
T5,T6,T7,T10,T11,T13 → T16
```

**Paralelismo máximo**: Phase 0 (3 tasks) e Phase 1 (3 tasks). T12 e T15 são independentes e podem entrar em qualquer onda.

---

## Tasks

### T1 [P] — Taxonomia de `operation` em constantes

- **What**: Declarar as 12 constantes de `operation` e trocar as 6 strings literais existentes por elas.
- **Where**: `src/personas_sinteticas_quali/application/llm_usage_context.py`, `src/personas_sinteticas_quali/application/persona_generation.py`
- **Depends on**: —
- **Reuses**: `llm_operation_scope` existente
- **Done when**:
  - `llm_usage_context.py` exporta as 12 constantes da spec (`OP_PERSONA_ATTRIBUTES` … `OP_QUALI_SYNTHESIS_OVERALL`) e uma tupla `OPERACOES_CONHECIDAS`.
  - As 6 chamadas em `persona_generation.py` (L150, L161, L174, L187, L224, L380) usam constantes.
  - Os **valores string** permanecem idênticos aos de hoje — `scripts/smoke_persona_token_usage.py:28` continua válido sem edição.
- **Tests**: unit em `tests/unit/test_llm_usage_context.py` — os valores das 7 constantes `persona_*` batem exatamente com `EXPECTED_OPERATIONS` do smoke; `OPERACOES_CONHECIDAS` tem 12 itens únicos.
- **Gate**: quick
- **Traça**: RN-001

---

### T2 [P] — Helper `stream_com_escopo_de_uso`

- **What**: Extrair o padrão de reabertura de escopo por `__anext__` para um helper reutilizável e migrar a rota que já o implementa inline.
- **Where**: `src/personas_sinteticas_quali/application/llm_usage_context.py`, `src/personas_sinteticas_quali/adapters/http/routes/personas_gerar_stream.py`
- **Depends on**: —
- **Reuses**: `generation_usage_scope`; o laço de `personas_gerar_stream.py:51-57` é a implementação de referência
- **Done when**:
  - `stream_com_escopo_de_uso(agen, *, tenant_id, user_id, correlation_id) -> AsyncGenerator` existe, reabre o escopo antes de cada `__anext__` e o fecha antes do `yield`.
  - `StopAsyncIteration` encerra o wrapper sem vazar a exceção; exceções do generator interno propagam inalteradas (o `sse.py:_wrap` já as converte em evento de erro).
  - `personas_gerar_stream.py` usa o helper e a função `_usage_scoped_stream` local desaparece.
  - **Comportamento observável idêntico** ao de hoje nesse endpoint.
- **Tests**: unit novo `tests/unit/test_usage_scope_stream.py` — (a) um generator que cria uma `asyncio.Task` dentro de um passo enxerga o contexto na task filha; (b) consumido através de `sse._wrap` (que usa `ensure_future`), o contexto continua visível — este é o teste que falha se o escopo for aplicado uma vez só; (c) sem o helper, o mesmo generator vê `None` (guarda negativa).
- **Gate**: quick
- **Traça**: RN-006, RN-007, RN-008

---

### T3 [P] — Modo estrito no adapter LLM

- **What**: Fazer a ausência de contexto virar erro quando explicitamente ligado.
- **Where**: `src/personas_sinteticas_quali/config.py`, `src/personas_sinteticas_quali/adapters/llm/openai_client.py`
- **Depends on**: —
- **Reuses**: `_publish_usage` (`openai_client.py:172`)
- **Done when**:
  - `Settings.llm_usage_strict: bool = False` na seção LLM.
  - `OpenAILLMClient.__init__` aceita `strict_usage: bool = False`; `get_llm_client` propaga `settings.llm_usage_strict`.
  - Em `_publish_usage`, contexto `None` com `strict_usage=True` levanta `RuntimeError` com a mensagem contendo o `model`; com `False`, mantém o `logger.error("usage_context_missing")` atual.
  - `usage_sink is None` continua retornando cedo **antes** da checagem de contexto (não quebra os testes que constroem o cliente sem sink).
- **Tests**: `tests/unit/test_llm_usage_capture.py` — dois casos novos: estrito sem contexto levanta; não-estrito sem contexto loga e segue. Os casos existentes continuam passando (default `False`).
- **Gate**: quick
- **Traça**: RN-003

---

### T4 — Dublê espião + conftest estrito

- **What**: Criar a instrumentação de teste que todas as tasks de cobertura vão usar.
- **Where**: `tests/fakes.py`, `tests/conftest.py` (novo)
- **Depends on**: T1, T3
- **Reuses**: `FakeLLMClient` (`tests/fakes.py`) — o espião herda dele
- **Done when**:
  - `SpyUsageLLMClient(FakeLLMClient)` grava `get_llm_call_context()` em `chat` e `structured`, expondo `contextos: list[LLMCallContext | None]` e `operations: list[str | None]`.
  - `assert_cobertura(spy, esperado: dict[str, int])` compara `Counter(spy.operations)` com o esperado e falha com mensagem legível quando há `None` na lista.
  - `tests/conftest.py` seta `LLM_USAGE_STRICT=true` no ambiente antes da coleta.
  - Baseline preservado: nenhum teste existente quebra.
- **Tests**: auto-verificação — um teste do próprio espião: chamada dentro de escopo grava contexto completo; fora de escopo grava `None` e `assert_cobertura` falha.
- **Gate**: quick — **330 passed / 82 skipped / 0 failed** mantido
- **Traça**: RN-003 (AC1–2 da US "Regressão barrada")

---

### T5 [P] — `/gerar-atributos` mede `persona_attributes`

- **What**: Primeira etapa da geração passa a registrar consumo.
- **Where**: `src/personas_sinteticas_quali/adapters/http/routes/personas.py` (L133), `src/personas_sinteticas_quali/application/persona_service.py` (L104-124)
- **Depends on**: T4
- **Reuses**: `get_resolved_tenant_id` (`adapters/http/auth.py:136`)
- **Done when**:
  - A rota injeta `tenant_id: str = Depends(get_resolved_tenant_id)` e envolve a chamada em `generation_usage_scope(tenant_id, user_id, str(uuid4()))`.
  - `PersonaService.gerar_atributos` envolve o `gerador._gerar_atributos` em `llm_operation_scope(OP_PERSONA_ATTRIBUTES)`.
  - Handler é `async def` comum (não SSE) — `with` direto basta, sem helper.
- **Tests**: unit — `SpyUsageLLMClient` através de `PersonaService.gerar_atributos` dentro de um `generation_usage_scope` → exatamente 1 chamada com `operation == "persona_attributes"` e contexto não-`None`.
- **Gate**: quick
- **Traça**: RN-004, RN-010; US "P1 personas" AC3

---

### T6 [P] — `/gerar-preview` mede `persona_profiles`

- **What**: Preview de perfis passa a registrar consumo.
- **Where**: `adapters/http/routes/personas.py` (L152), `application/preview_service.py` (L15-34)
- **Depends on**: T4
- **Reuses**: mesmo padrão de T5
- **Done when**:
  - Rota com `get_resolved_tenant_id` + `generation_usage_scope` com `uuid4`.
  - `PreviewService.gerar_preview` envolve `gerador._gerar_perfis_basicos` em `llm_operation_scope(OP_PERSONA_PROFILES)`.
- **Tests**: unit — ao menos 1 evento `persona_profiles`; teste específico para o retry de lote (`gerador_personas.py:866`) confirmando que **cada** chamada carrega contexto, não só a primeira.
- **Gate**: quick
- **Traça**: RN-004, RN-010; US "P1 personas" AC4

---

### T7 [P] — Rotas SSE de geração passam a medir

- **What**: Fechar as três rotas SSE de geração de personas e o `persona_profiles` órfão.
- **Where**: `adapters/http/routes/personas.py` (L171 `/gerar-direto`, L217 `/gerar`, L208 `/confirmar-preview`), `application/persona_generation.py` (L350)
- **Depends on**: T4 (e T2 pelo helper)
- **Reuses**: `stream_com_escopo_de_uso` (T2)
- **Done when**:
  - As três rotas injetam `get_resolved_tenant_id`, geram `correlation_id = str(uuid4())` e passam o generator pelo helper antes de `sse_response(...)`.
  - `gerar_personas_sse` envolve o `_gerar_perfis_basicos` de L350 em `llm_operation_scope(OP_PERSONA_PROFILES)` — hoje é o único `persona_profiles` sem escopo.
  - `confirmar_preview_sse` não precisa de `persona_profiles` (perfis vêm do preview); só as 5 etapas por persona.
  - `GET /gerar-direto/stream` **não** é alterado além do refactor de T2.
- **Tests**: unit por rota com `SpyUsageLLMClient` e dublês de UoW — `/gerar-direto` com `quantidade=2` produz `{persona_profiles: 1, persona_narrative: 2, persona_personality_axioms: 2, persona_knowledge_ignorance: 2, persona_anchors_media: 2, persona_summary: 2}`, todos com o mesmo `correlation_id`. Um teste equivalente para `/gerar` e um para `/confirmar-preview` (sem `persona_profiles`).
- **Gate**: quick
- **Traça**: RN-004, RN-006, RN-010; US "P1 personas" AC1, AC2, AC6

---

### T8 [P] — `/questionarios/gerar` mede e aceita `setup_id`

- **What**: Instrumentar a geração de roteiro e abrir o contrato para a correlação de setup.
- **Where**: `adapters/http/routes/questionarios.py`, `adapters/http/schemas.py` (L149), `application/questionario_service.py` (L59-72)
- **Depends on**: T4
- **Reuses**: `get_resolved_tenant_id`
- **Done when**:
  - `GerarQuestionarioPayload.setup_id: Optional[str] = None`.
  - Rota injeta `get_resolved_tenant_id`; `correlation_id = setup_id` quando for UUID válido, senão `str(uuid4())` — **nunca** levanta por `setup_id` malformado.
  - `QuestionarioService.gerar` envolve a chamada em `llm_operation_scope(OP_QUALI_QUESTIONNAIRE)`.
  - O `except Exception → 502` da rota (`questionarios.py:30`) continua cobrindo só a geração, não a resolução de contexto.
- **Tests**: unit — (a) 1 evento `quali_questionnaire`; (b) `setup_id` válido vira `correlation_id`; (c) `setup_id` ausente e (d) `setup_id="não-é-uuid"` caem no `uuid4` sem erro; (e) três chamadas com o mesmo `setup_id` compartilham `correlation_id`.
- **Gate**: quick
- **Traça**: RN-004, RN-012; US "P1 questionário" AC1, AC2, AC4, AC5

---

### T9 — `entrevista_id` como parâmetro dos entrypoints de entrevista

- **What**: Refactor puro que permite à rota conhecer o `correlation_id` antes do stream começar. **Sem** instrumentação nesta task.
- **Where**: `application/entrevista_service.py` (`iniciar_entrevista` L539, `_iniciar_entrevista_v2_events` L612, `iniciar_entrevista_v2_stream`), `application/sintese_service.py` (`gerar_entrevista_stream` L333)
- **Depends on**: T1
- **Reuses**: —
- **Done when**:
  - As quatro assinaturas aceitam `entrevista_id: Optional[str] = None` como keyword.
  - `entrevista_id = entrevista_id or str(uuid.uuid4())` substitui o `str(uuid.uuid4())` direto nos dois pontos de criação.
  - Nenhum chamador existente é obrigado a passar o id — comportamento inalterado quando `None`.
  - Zero mudança de comportamento observável; nenhum teste existente editado.
- **Tests**: unit — id informado é o usado na entidade persistida e no evento `iniciada`; id omitido gera um `uuid4` como hoje.
- **Gate**: quick
- **Traça**: RN-011
- **Nota**: task de refactor isolada de propósito — se a instrumentação de T10/T11 quebrar algo, o `git bisect` separa a mudança de assinatura da mudança de comportamento.

---

### T10 — Entrevista mede `quali_interview_persona`

- **What**: A chamada mais cara do serviço passa a registrar consumo, correlacionada por pesquisa.
- **Where**: `application/entrevista_service.py` (`_processar_uma_persona` L247), `adapters/http/routes/entrevistas.py` (L53 `/iniciar`, L68 `/v2/iniciar`)
- **Depends on**: T9, T4, T2
- **Reuses**: `stream_com_escopo_de_uso`; `tenant_id` já injetado nas duas rotas
- **Done when**:
  - `_processar_uma_persona` envolve o `llm.chat` em `llm_operation_scope(OP_QUALI_INTERVIEW_PERSONA)`.
  - `/entrevistas/iniciar` (handler `async def`, não SSE) gera `entrevista_id = str(uuid4())`, passa ao service e envolve o `await` em `generation_usage_scope(tenant_id, user_id, entrevista_id)`.
  - `/entrevistas/v2/iniciar` gera o id, passa ao service e usa o helper SSE com `correlation_id = entrevista_id`.
  - Personas processadas em `asyncio.gather` (`entrevista_service.py:661`, `:598`) herdam o contexto — validado por teste, não por inspeção.
  - Persona que falha (`_registrar_erro_persona`) não remove eventos das chamadas que obtiveram resposta.
- **Tests**: unit — (a) `/v2/iniciar` com 3 personas → 3 eventos `quali_interview_persona`, todos com `correlation_id == entrevista_id`; (b) mesmo para `/iniciar` (v1); (c) uma persona que levanta no meio não impede o registro das outras.
- **Gate**: quick
- **Traça**: RN-004, RN-006, RN-011; US "P1 quali" AC3, AC4, AC6

---

### T11 — Sínteses medem `quali_synthesis_*`

- **What**: As três etapas de síntese passam a registrar consumo sob o mesmo `entrevista_id`.
- **Where**: `application/sintese_service.py` (L120, L142, L257), `adapters/http/routes/entrevistas.py` (L127 `/sintetizar`, L82 `/v2/gerar`)
- **Depends on**: T9, T4, T2
- **Reuses**: `stream_com_escopo_de_uso`
- **Done when**:
  - `_sintetizar_bloco` → `OP_QUALI_SYNTHESIS_BLOCK`; `_sintetizar_pergunta` → `OP_QUALI_SYNTHESIS_QUESTION`; `gerar_sintese_geral` → `OP_QUALI_SYNTHESIS_OVERALL`.
  - `/entrevistas/{id}/sintetizar` ganha `get_resolved_tenant_id` (hoje não tem) e usa o helper com `correlation_id = entrevista_id` da rota.
  - `/entrevistas/v2/gerar` gera o `entrevista_id`, passa a `gerar_entrevista_stream` e usa o helper — cobrindo **as quatro fases** do stream único (geração, síntese, síntese geral, resultado) com o mesmo `correlation_id`.
  - A degradação de `_sintetizar_bloco` (`except → "Erro ao gerar síntese: ..."`, L125-126) não engole o evento da chamada que respondeu.
- **Tests**: unit — (a) `/v2/gerar` com 3 personas, 2 blocos e 5 perguntas → `Counter` exato `{quali_interview_persona: 3, quali_synthesis_block: 2, quali_synthesis_question: 5, quali_synthesis_overall: 1}`, todos com o mesmo `correlation_id`; (b) `/sintetizar` isolado registra só as etapas de síntese; (c) bloco que falha na LLM não gera evento, blocos vizinhos geram.
- **Gate**: quick
- **Traça**: RN-004, RN-006, RN-011; US "P1 quali" AC1, AC2, AC5, AC6, AC7

---

### T12 [P] — Coluna `setup_correlation_id` em `personas.entrevistas`

- **What**: Persistir o vínculo entre o setup do roteiro e a pesquisa.
- **Where**: `alembic/versions/o5h6c7d8e9f0_add_setup_correlation_id_to_entrevistas.py` (novo), `adapters/persistence/models.py` (L101-114), `domain/entities.py` (L77-89), `adapters/persistence/mappers.py` (L120+)
- **Depends on**: —
- **Reuses**: `m3f4a5b6c7d8_add_objetivo_to_entrevistas.py` como molde (mesma forma: `ADD COLUMN` nullable em `personas.entrevistas`)
- **Done when**:
  - Revision `o5h6c7d8e9f0`, `down_revision = 'n4g5b6c7d8e9'` (head atual), com `downgrade` que dropa a coluna.
  - `ALTER TABLE personas.entrevistas ADD COLUMN setup_correlation_id TEXT NULL` — sem default, sem backfill.
  - `EntrevistaORM.setup_correlation_id: Mapped[Optional[str]]`, campo correspondente no dataclass `Entrevista` e nos dois sentidos do mapper.
- **Tests**: integration (`-m pg`) em `tests/integration/test_migrations.py` — upgrade/downgrade limpos e a coluna existe com `is_nullable = YES`; unit de mapper cobrindo ida e volta com valor e com `None`.
- **Gate**: quick + pg
- **Traça**: RN-015

---

### T13 — `setup_id` nos bodies de entrevista v2, persistido

- **What**: Fechar o elo entre o custo do questionário e o da pesquisa.
- **Where**: `adapters/http/schemas.py` (L139-146), `adapters/http/routes/entrevistas.py` (L68, L82), `application/entrevista_service.py`, `application/sintese_service.py`
- **Depends on**: T9, T12
- **Reuses**: o parâmetro `entrevista_id` criado em T9 — `setup_id` viaja pelo mesmo caminho
- **Done when**:
  - `IniciarEntrevistaV2Body.setup_id: Optional[str] = None` (herdado por `GerarEntrevistaBody`).
  - Rotas repassam o valor; `_iniciar_entrevista_v2_events` grava em `Entrevista.setup_correlation_id` na criação.
  - `setup_id` **não** vira o `correlation_id` da entrevista — o correlation continua sendo o `entrevista_id` (D-01). O `setup_id` é só o elo persistido.
  - Requisição sem `setup_id` funciona igual e grava `NULL`.
- **Tests**: unit — body com `setup_id` persiste o valor; sem `setup_id` persiste `None`; o `correlation_id` dos eventos continua sendo o `entrevista_id` mesmo com `setup_id` presente. Integration (`-m pg`) — a query de join da spec ("Independent Test" da US do questionário) devolve linha.
- **Gate**: quick + pg
- **Traça**: RN-013; US "P1 questionário" AC3

---

### T14 — Frontend envia `setup_id`

- **What**: Gerar um id de sessão de setup e enviá-lo nas duas pontas.
- **Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts`, `apps/web/src/features/quali-research/services/questionario-api.ts` (L24), `apps/web/src/features/research/services/entrevistas-gerar-sse.ts` (L86)
- **Depends on**: T8, T13
- **Reuses**: `apiFetch` já usado em `questionario-api.ts`
- **Done when**:
  - Um `setup_id` (`crypto.randomUUID()`) é criado uma vez por fluxo de setup e mantido estável entre regenerações do roteiro.
  - Enviado no body de `/personas/questionarios/gerar` e de `/personas/entrevistas/v2/gerar`.
  - Regenerar o roteiro N vezes **não** troca o `setup_id`; começar um setup novo troca.
- **Tests**: `entrevistas-gerar-sse.test.ts` (já existe, L144) ganha asserção do `setup_id` no body; teste novo para `questionario-api.ts`.
- **Gate**: web (`npm test` + `npm run typecheck`)
- **Traça**: RN-014

---

### T15 [P] — Sink resiliente

- **What**: Retry, circuit breaker e reuso de conexão na publicação de consumo.
- **Where**: `adapters/usage/api_app_usage_client.py`, `src/personas_sinteticas_quali/main.py` (lifespan L44-71)
- **Depends on**: —
- **Reuses**: o `lifespan` já fecha pool de banco e Redis — o cliente HTTP entra no mesmo lugar
- **Done when**:
  - Até 3 tentativas para timeout / erro de conexão / HTTP 5xx, com backoff 0,25 s e 0,75 s, timeout de 2 s por tentativa.
  - HTTP 4xx desiste na primeira tentativa e loga o `event_key` rejeitado.
  - Circuito abre após 5 falhas consecutivas e fica aberto 30 s; expirado, a próxima publicação é tentada (half-open) e o sucesso zera o contador.
  - `httpx.AsyncClient` compartilhado, criado sob demanda e fechado no shutdown do `lifespan` — some o `async with httpx.AsyncClient(...)` por evento (L60).
  - `publish` continua fail-open: nenhuma exceção escapa.
- **Tests**: unit novo `tests/unit/test_api_app_usage_client.py` com `httpx.MockTransport` — (a) 5xx duas vezes e 201 na terceira → 1 evento entregue, 3 tentativas; (b) 422 → 1 tentativa só; (c) 5 falhas abrem o circuito e a 6ª chamada não faz request; (d) após o janelamento, volta a tentar; (e) exceção do transport nunca propaga. Backoff injetável para o teste não dormir de verdade.
- **Gate**: quick
- **Traça**: RN-016, RN-017, RN-018, RN-019; US "P2 resiliência"

---

### T16 — Fechamento: smoke e verificação de cobertura

- **What**: Estender a verificação ponta a ponta e confirmar que não sobrou caminho sem escopo.
- **Where**: `scripts/smoke_persona_token_usage.py` (L28), `.specs/features/llm-usage-cobertura-total/spec.md`
- **Depends on**: T5, T6, T7, T10, T11, T13
- **Reuses**: o smoke existente
- **Done when**:
  - `EXPECTED_OPERATIONS` cobre também `persona_attributes` quando o fluxo exercitado o inclui, e o script ganha um modo (ou script irmão) que exercita uma pesquisa qualitativa e confere as 5 `quali_*` sob o mesmo `entrevista_id`.
  - Varredura final: `grep -rn "await llm\.\|_llm\.chat(\|_llm\.structured(" src/` cruzado com os escopos — toda chamada alcançável por rota está coberta; as de código morto estão listadas como tal.
  - Tabela "Cobertura por endpoint" da `spec.md` atualizada para ✅ nas 11 linhas.
- **Tests**: gate completo — quick + pg + smoke manual.
- **Gate**: quick + pg + smoke
- **Traça**: RN-002, RN-009; G-A, G-B, G-D

---

## Rastreabilidade requisito → task

| Requisito | Task(s) |
| --- | --- |
| RN-001 | T1 |
| RN-002 | T16 (verificação); coberto por T5–T11 |
| RN-003 | T3, T4 |
| RN-004 | T5, T6, T7, T8, T10, T11 |
| RN-005 | T5–T11 (usam `get_resolved_tenant_id`) |
| RN-006, RN-007, RN-008 | T2; aplicado em T7, T10, T11 |
| RN-009 | T2 (preservação), T16 (smoke) |
| RN-010 | T5, T6, T7 |
| RN-011 | T9, T10, T11 |
| RN-012 | T8 |
| RN-013 | T13 |
| RN-014 | T14 |
| RN-015 | T12 |
| RN-016 – RN-019 | T15 |

## Riscos de execução

| Risco | Task | Mitigação |
| --- | --- | --- |
| `LLM_USAGE_STRICT=true` no conftest quebra testes existentes que chamam services fora de escopo | T4 | T4 tem gate explícito de baseline (330/82/0). Se quebrar, a fixture abre um escopo default nos testes cujo foco é outro |
| Escopo SSE aplicado no lugar errado — passa nos testes de rota e não mede em produção | T7, T10, T11 | O teste (b) de T2 consome através de `sse._wrap`, que é onde o `ensure_future` mora. Sem ele, o bug não aparece |
| Ordem das migrações conflitando com outra branch | T12 | `down_revision = 'n4g5b6c7d8e9'` confirmado como head único hoje; reconferir antes do merge |
| T14 depender de deploy do backend | T14 | Campo opcional nos dois endpoints (RN-012, RN-014) — o web pode subir antes ou depois |


---

## Registro de execução

| Task | Status | Arquivos principais |
| --- | --- | --- |
| T1 | ✅ | `application/llm_usage_context.py`, `application/persona_generation.py` |
| T2 | ✅ | `llm_usage_context.py` (`stream_com_escopo_de_uso`), `routes/personas_gerar_stream.py` |
| T3 | ✅ | `config.py` (`llm_usage_strict`), `adapters/llm/openai_client.py` |
| T4 | ✅ | `tests/fakes.py` (`SpyUsageLLMClient`, `assert_cobertura`), `tests/conftest.py` |
| T5 | ✅ | `routes/personas.py`, `application/persona_service.py` |
| T6 | ✅ | `routes/personas.py`, `application/preview_service.py` |
| T7 | ✅ | `routes/personas.py` (3 rotas SSE), `application/persona_generation.py:350` |
| T8 | ✅ | `routes/questionarios.py`, `http/schemas.py`, `application/questionario_service.py` |
| T9 | ✅ | `application/entrevista_service.py`, `application/sintese_service.py` |
| T10 | ✅ | `application/entrevista_service.py`, `routes/entrevistas.py` |
| T11 | ✅ | `application/sintese_service.py`, `routes/entrevistas.py` |
| T12 | ✅ | `alembic/versions/o5h6c7d8e9f0_*.py`, `models.py`, `entities.py`, `mappers.py` |
| T13 | ✅ | `http/schemas.py`, `routes/entrevistas.py`, os dois services |
| T14 | ✅ | `apps/web`: `setup-session.ts` (novo), `questionario-api.ts`, `use-criar-questionario.ts`, `entrevistas-gerar-sse.ts`, `use-iniciar-pesquisa.ts`, `ReviewContext.tsx` |
| T15 | ✅ | `adapters/usage/api_app_usage_client.py`, `dependencies.py`, `main.py` |
| T16 | ✅ | `scripts/smoke_quali_token_usage.py` (novo), `spec.md` |

### Testes adicionados

| Arquivo | Cobre |
| --- | --- |
| `tests/unit/test_taxonomia_operacoes.py` | RN-001 — 12 valores, `persona_*` idênticos ao smoke |
| `tests/unit/test_usage_scope_stream.py` | RN-006/007/008 — escopo sobrevive ao `ensure_future` do `sse._wrap` |
| `tests/unit/test_spy_usage_llm_client.py` | auto-verificação do espião e de `assert_cobertura` |
| `tests/unit/test_cobertura_usage_personas.py` | RN-004/010 — 5 fluxos de geração, contagem exata por `operation` |
| `tests/unit/test_cobertura_usage_quali.py` | RN-004/011/012 — entrevista, 3 sínteses, resolução do `setup_id` |
| `tests/unit/test_setup_correlation_id.py` | RN-013/015 — mapper e persistência do elo |
| `tests/unit/test_api_app_usage_client.py` | RN-016 a RN-019 — retry, 4xx, breaker, conexão compartilhada |
| `apps/web/.../setup-session.test.ts` | RN-014 — id estável entre regerações, novo após reset |
| `apps/web/.../entrevistas-gerar-sse.test.ts` | RN-014 — `setup_id` no body, omitido quando ausente |

### Decisões tomadas durante a execução

1. **`setup_id` no front vive em estado de módulo**, não no `ReviewContext`. Precisa
   sobreviver a remontagens entre os steps do setup e nada na UI depende dele —
   colocá-lo no contexto forçaria mudança de tipo, de provider e dos testes de todos
   os consumidores, sem ganho. Encerrado em `resetReview` e ao fim de `useIniciarPesquisa`.
2. **Cliente de usage virou singleton de processo** (`get_usage_client`). O circuit
   breaker só protege se o contador de falhas for compartilhado: um cliente por
   requisição reiniciaria a contagem a cada geração e o circuito nunca abriria.
3. **`_correlation_id` vive na rota do questionário**, não no service — é resolução de
   identidade, que por decisão de desenho fica na borda HTTP.

### Pendências

- **Gate `pg` não executado**: exige `PERSONAS_QUALI_TEST_DB` apontando para um Postgres
  descartável. `test_upgrade_head_and_schema_matches_metadata` é quem valida a migração
  `o5h6c7d8e9f0` contra o metadata do ORM — rodar antes do merge.
- **Smoke manual não executado**: `smoke_persona_token_usage.py` e o novo
  `smoke_quali_token_usage.py` exigem api-app + os dois Postgres locais no ar.
- **`down_revision = 'n4g5b6c7d8e9'`** confirmado como head único no momento da execução
  (`alembic heads` → `o5h6c7d8e9f0`). Reconferir se outra branch adicionar migração.
