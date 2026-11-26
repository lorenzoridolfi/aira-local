# Convocação da fase — Tasks

**Design**: `.specs/features/api-ai-squad-v4-convocacao-da-fase/design.md`
**Status**: Done · 2026-10-13 (T15: AD-26; a linha do vault fica para a branch `chore/integracao-obsidian`)

**Gates** (em `apps/api-ai-squad-v4`, Python 3.13 via `uv`; rodar só os testes tocados):
- **quick**: `uv run pytest <arquivos de teste da task> -q` + `uv run ruff check <arquivos>` + `uv run mypy --strict <arquivos de app/>`
- **contracts**: `uv run lint-imports` (tasks que mexem em camadas ou imports)
- **full** (só T14/T15): `uv run pytest tests/e2e/test_graph_session.py tests/unit/orchestration -q` (o e2e exige Docker por causa dos testcontainers)

---

## Execution Plan

```
Fase 1 · Fundação (paralelo)
  T1 [P] domain/convocation
  T2 [P] domain/step (ORCHESTRATION por fase)
  T3 [P] session_plan (campos novos)
  T6 [P] prompts convene + ConvenePromptBuilder base (system/user/retry)

Fase 2 · Leitura e persistência
  T2 ──→ T4 steps.convene_sequence + publish_decision
  T3 ──→ T5 session_catalog + codec (s4)
  T1,T3,T6 ──→ T7 material "designados" no SessionPromptBuilder
  T8 [P] settings + PhaseServiceSettings  (sem dependência)

Fase 3 · Serviço
  T1,T4,T5,T6,T8 ──→ T9 SessionPhaseService.convene
  T7,T9 ──→ T10 run_lens aplica a designação

Fase 4 · Grafo e composição
  T9 ──→ T11 port + topologia (nó CONVENE, filtro)
  T8,T9,T11 ──→ T12 container (wiring)

Fase 5 · P2 e aceite
  T9,T11 ──→ T13 [P] visibilidade (evento + designated no artefato)
  T10,T12,T13 ──→ T14 e2e (convoca, retoma, degrada)
  T14 ──→ T15 docs (decisions AD-26, spec CONV-*, STATE)
```

---

## Tasks

### T1 [P] — `domain/convocation.py`
- **What**: os tipos `Candidate`, `CandidateMethod`, `DesignatedMethod`, `ConvenedSeat`, `Convocation` (`to_json`, `from_json`, `public_json`, `everyone`, `convened_roles`, `methods_for`), `CONVENE_SCHEMA_NAME`, `CONVENE_SCHEMA`, `PARA_QUE_MAX_CHARS`, `ConvocationError` e `validate_convocation`.
- **Where**: `app/modules/orchestration/domain/convocation.py`
- **Depends on**: —
- **Reuses**: o padrão de `admin/domain/cast.py` (parse tolerante + validate)
- **Done when**: CONV-02, 06, 07, 08 e os edge cases (`role_id` duplicado, convocado e dispensado ao mesmo tempo, `role_id` desconhecido, método fora do repertório, `para_que` longo, nenhum válido → erro, ordem dos candidatos) cobertos.
- **Tests**: unit `tests/unit/orchestration/domain/test_convocation.py`
- **Gate**: quick

### T2 [P] — `domain/step.py`: ORCHESTRATION com chave por fase
- **What**: `_GRAPH_KINDS = PHASE_SCOPED_KINDS | {ORCHESTRATION}` em `phase_idempotency_key`, `begin_phase_scoped` e `succeed_with_artifact`; `CONVENE_KEY_PART`. `PHASE_SCOPED_KINDS` e `RunStep.begin` (loop) não mudam.
- **Where**: `app/modules/orchestration/domain/step.py`
- **Depends on**: —
- **Done when**: chave `"{run}:{fase}:orchestration:convene"`; `RunStep.begin(kind=ORCHESTRATION)` do loop segue funcionando; `begin(kind=LENS)` segue recusado.
- **Tests**: unit, acrescentar em `tests/unit/orchestration/domain/test_graph_engine_steps.py` (+ `test_step_decision_artifact_human.py` segue verde)
- **Gate**: quick

### T3 [P] — `domain/session_plan.py`: contexto estratégico e resumos
- **What**: `StrategicContext` (+ `is_empty`), `SessionPlan.strategic`, `Seat.description`, `Seat.archetype` e `SeatMethod.description`, todos com default.
- **Where**: `app/modules/orchestration/domain/session_plan.py`
- **Depends on**: —
- **Done when**: os construtores existentes compilam sem mudança e os campos normalizam (`strip`).
- **Tests**: unit `tests/unit/orchestration/domain/test_session_plan.py`
- **Gate**: quick

### T4 — `steps.py`: slot da convocação e evento
- **What**: `CONVENE_SLOT = 0`, `convene_sequence(phase_index)`, `convene_slot(phase_index, phase_key) -> StepSlot` e `PhaseSteps.publish_decision(run_id, data)` (`DECISION_MADE`).
- **Where**: `app/modules/orchestration/application/engine/phases/steps.py`
- **Depends on**: T2
- **Done when**: a sequence não colide com lente, turno, fase nem entregável; `begin` + `succeed` de um slot `ORCHESTRATION` grava o artefato e o `usage` (com fakes).
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_steps_convene.py`
- **Gate**: quick

### T5 — `session_catalog` + `session_codec`
- **What**: ler `squad_version.context_strategic/objective_*`, `expert_version.description/archetype` e `method_version.description`; preencher `SessionPlan.strategic`, `Seat` e `SeatMethod`; codec com os campos novos e `SESSION_CODEC_VERSION = "s4"`; o fake `tests/fakes/session_catalog.py` aceita os campos.
- **Where**: `infrastructure/persistence/session_catalog.py`, `infrastructure/cache/session_codec.py`, `tests/fakes/session_catalog.py`
- **Depends on**: T3
- **Done when**: o round-trip do codec preserva tudo; o plano lido do banco traz os campos (integração).
- **Tests**: unit `tests/unit/orchestration/infrastructure/cache/` (codec) + integration `tests/integration/…session_catalog…` (só a asserção nova)
- **Gate**: quick + o teste de integração tocado

### T6 [P] — prompts `convene/` + `ConvenePromptBuilder`
- **What**: `convene_system.v1.txt`, `convene_strategic.v1.txt`, `convene_user.v1.txt` e `convene_retry.v1.txt`; `convene_prompts_root()` e `convene_prompt_repository()` em `prompt_files.py`; `ConvenePromptBuilder.system/user/retry`.
- **Where**: `application/engine/prompts/convene/`, `application/engine/prompt_files.py`, `application/engine/phases/convene_prompts.py`, `pyproject.toml` (package data, se for preciso)
- **Depends on**: — (recebe `Candidate` de T1 só por tipo; se rodar em paralelo, usar o protocolo mínimo e ajustar no merge)
- **Done when**: o bloco estratégico é omitido quando vazio; o user lista os candidatos com a tabela de repertório; **nenhum** arquivo novo em `prompts/session/` (os goldens seguem verdes).
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_convene_prompts.py` (snapshots próprios) + `test_session_prompt_goldens.py` verde
- **Gate**: quick

### T7 — material "designados" no `SessionPromptBuilder`
- **What**: `material_methods_designated.v1.txt` e `material_tools_methods_designated.v1.txt` (em `convene/`); `lens_tools(..., designated_methods=None)` e `preinjected_material(..., designated_methods=None)`. Com `None`, nada muda; com tupla, o seat é filtrado aos designados, na ordem do `ordinal`, `purpose` → `para_que`; com tupla vazia, sem métodos.
- **Where**: `application/engine/phases/prompts.py`, `application/engine/prompts/convene/`
- **Depends on**: T1, T3, T6
- **Done when**: CONV-08 e CONV-09 nos dois caminhos; o caminho `None` sai byte a byte igual (goldens verdes).
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_prompts.py` (casos novos)
- **Gate**: quick

### T8 [P] — settings
- **What**: `session_convene: bool = True` e `session_convene_max_attempts: int = 3` em `bootstrap/settings.py`; `PhaseServiceSettings.convene` e `.convene_max_attempts` com validação (≥ 1).
- **Where**: `app/bootstrap/settings.py`, `application/engine/phases/service.py` (só o dataclass de settings)
- **Depends on**: —
- **Done when**: env `SESSION_CONVENE=false` é lido; o default é `true`.
- **Tests**: unit `tests/unit/bootstrap/test_settings.py`
- **Gate**: quick

### T9 — `SessionPhaseService.convene`
- **What**: o método do design §7: flag desligada sem passo; run legado sem passo; passo em cache; candidatos; até N tentativas com `convene_retry`; validação; degradação; `LlmTerminalError` → `fail_run`; `succeed` + `publish_decision` sem `rationale`.
- **Where**: `application/engine/phases/service.py` (+ o construtor recebe `ConvenePromptBuilder`), `tests/.../phases/phase_harness.py`
- **Depends on**: T1, T4, T5, T6, T8
- **Done when**: CONV-01, 02, 04, 05, 11, 12, 13, 14 e 17 cobertos com o fake de LLM (respostas roteirizadas): 4 candidatos → 2 convocados; 1 candidato → uma chamada; 3 inválidas → degradado gravado; retomada sem chamada; terminal → run `FAILED`; cancelado → `RunStopped`; o evento não traz `rationale`; o prompt da convocação traz o contexto estratégico.
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_service_convene.py`
- **Gate**: quick

### T10 — `run_lens` aplica a designação
- **What**: ler a convocação da fase (`steps.find(convene_slot)`) e passar `designated_methods` ao builder; `None` sem convocação ou com convocação degradada.
- **Where**: `application/engine/phases/service.py`
- **Depends on**: T7, T9
- **Done when**: CONV-09 e CONV-10: a lente recebe só os designados; o system e o user da lente **não** contêm `rationale`, `context_strategic` nem `objective_*` (asserção nas mensagens enviadas ao fake).
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_service.py` (casos novos)
- **Gate**: quick

### T11 — port + topologia
- **What**: `PhaseExecutionApi.convene`; `GraphState.convened`; nó `CONVENE` (`LENSES → CONVENE → FAN_OUT`); `sends` e `consolidate` filtram pelos convocados na ordem do plano; zerar ao trocar de fase; os fakes do port nos testes implementam `convene`.
- **Where**: `application/ports/inbound/phase_execution.py`, `infrastructure/engine/graph/topology.py`, `tests/unit/orchestration/infrastructure/engine/graph/test_executor.py`, `tests/.../deliverable/deliverable_harness.py`
- **Depends on**: T9
- **Done when**: CONV-03: com 4 membros e 2 convocados, só 2 `Send`, e a consolidação recebe 2 na ordem do plano; a retomada passa por `CONVENE` (cache) sem refazer lentes; as fases `ORCHESTRATOR` e `ROUND_ROBIN` não passam por `CONVENE`.
- **Tests**: unit `tests/unit/orchestration/infrastructure/engine/graph/test_executor.py` (+ `test_topology` se existir)
- **Gate**: quick + contracts

### T12 — container
- **What**: ligar `ConvenePromptBuilder`, o repositório `convene` e os settings novos em `bootstrap/container.py`.
- **Where**: `app/bootstrap/container.py`
- **Depends on**: T8, T9, T11
- **Done when**: o container sobe com a flag nos dois valores.
- **Tests**: unit `tests/unit/bootstrap/test_container.py`
- **Gate**: quick + contracts

### T13 [P] — P2: visibilidade no detalhe
- **What**: `PhaseArtifactContent.designated` (opcional, omitido quando vazio, `from_json` tolerante); o `consolidate` do serviço preenche a partir da convocação; `session_stream` expõe no detalhe da fase.
- **Where**: `domain/phase_artifact.py`, `application/engine/phases/service.py`, `domain/session_stream.py`
- **Depends on**: T9, T11
- **Done when**: CONV-18; artefatos antigos (sem o campo) continuam legíveis.
- **Tests**: unit `tests/unit/orchestration/domain/test_session_stream_graph.py` + `test_phase_artifact` (se existir)
- **Gate**: quick

### T14 — e2e
- **What**: run `graph` real (Postgres e Redis em testcontainers, LLM fake roteirizado): fase `fanout` com 3 membros e 2 convocados; artefatos e passos conferidos; matar e retomar sem chamada nova; degradação com respostas inválidas; `SESSION_CONVENE=false` igual ao fluxo atual; `alembic heads` = `v4_0003`.
- **Where**: `tests/e2e/test_graph_convene.py`
- **Depends on**: T10, T12, T13
- **Done when**: CONV-11, CONV-13 e CONV-15 verdes em integração.
- **Tests**: e2e
- **Gate**: full

### T15 — documentação
- **What**: `apps/api-ai-squad-v4/docs/decisions.md` ganha a AD-26 (convocação, com os desvios A1–A6); a spec atualiza o status CONV-*; `docs/vault/00-arquitetura/alvo-x-hoje.md` (na branch do vault) ganha a linha "Convocar com escolha de assento e método: ✅ v4 graph".
- **Depends on**: T14
- **Gate**: —

---

## Validação pré-aprovação

**Check 1 — granularidade**: cada task é um módulo ou uma mudança coesa num arquivo. T9 e T10 tocam o mesmo `service.py`, mas são comportamentos distintos e testáveis em separado. ✅

**Check 2 — diagrama × dependências**

| Task | Depends on (definição) | No diagrama | OK |
|---|---|---|---|
| T1 | — | Fase 1 [P] | ✅ |
| T2 | — | Fase 1 [P] | ✅ |
| T3 | — | Fase 1 [P] | ✅ |
| T4 | T2 | T2 → T4 | ✅ |
| T5 | T3 | T3 → T5 | ✅ |
| T6 | — | Fase 1 [P] | ✅ |
| T7 | T1, T3, T6 | T1,T3,T6 → T7 | ✅ |
| T8 | — | [P] | ✅ |
| T9 | T1, T4, T5, T6, T8 | idem | ✅ |
| T10 | T7, T9 | idem | ✅ |
| T11 | T9 | T9 → T11 | ✅ |
| T12 | T8, T9, T11 | idem | ✅ |
| T13 | T9, T11 | idem | ✅ |
| T14 | T10, T12, T13 | idem | ✅ |
| T15 | T14 | T14 → T15 | ✅ |

**Check 3 — testes co-locados**

| Task | Camada | Teste exigido | No Tests | OK |
|---|---|---|---|---|
| T1, T2, T3 | domain | unit | unit | ✅ |
| T4, T6, T7, T9, T10 | application | unit (fakes) | unit | ✅ |
| T5 | infrastructure/persistence | unit + integração | unit + integração | ✅ |
| T8, T12 | bootstrap | unit | unit | ✅ |
| T11 | infrastructure/engine | unit | unit | ✅ |
| T13 | domain + application | unit | unit | ✅ |
| T14 | aceite | e2e | e2e | ✅ |
| T15 | docs | — | — | ✅ |

## Rastreabilidade

| Req | Tasks |
|---|---|
| CONV-01 | T6, T9 |
| CONV-02 | T1, T9 |
| CONV-03 | T11 |
| CONV-04 | T9 |
| CONV-05 | T4, T9 |
| CONV-06, 07 | T1 |
| CONV-08, 09 | T7, T10 |
| CONV-10 | T10 |
| CONV-11..14 | T9, T14 |
| CONV-15 | T5, T14 |
| CONV-16 | T6, T7 |
| CONV-17 | T9 |
| CONV-18 | T13 |
| CONV-19 | — (P3, fora deste lote) |

**Coverage**: 19 requisitos; 18 mapeados; CONV-19 adiado (P3, decisão Q4).
