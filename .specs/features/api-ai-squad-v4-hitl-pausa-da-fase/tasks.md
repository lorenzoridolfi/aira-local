# Tasks — pausa HITL da fase

Gate de cada tarefa: só os testes tocados (`uv run pytest <arquivos> -q` em `apps/api-ai-squad`;
`pnpm vitest run <arquivos>` em `apps/web`), sem install nem suíte inteira. Node 24.15.

| # | Tarefa | Onde | Depende | Req | Pronto quando |
|---|---|---|---|---|---|
| T1 | `PhaseSpec.human_review` + `pauses`; `session_catalog._phase`; `session_codec` (default `nunca`) | domain/session_plan, persistence/session_catalog, cache/session_codec | — | HITL-01 | testes de session_plan/codec cobrem manual/sempre/nunca/inválido/entrada antiga |
| T2 | `WorkflowStep.gate` no domínio, mapper e catalog_codec | domain/workflow, mappers_catalog, cache/catalog_codec | — | HITL-07 | mapper leva `phase.gate` cru; codec com default |
| T3 | `compose_gate_answer` / `gate_adjustment` / `GATE_APPROVED`; `compose_prior` com `adjustment` por bloco | domain/human, domain/session_text | — | HITL-05 | teste: ajuste sobrevive ao resumo; sem ajuste = bytes iguais (goldens intactos) |
| T4 | `PhaseSteps.succeed(pause_question=…)`: pedido + `wait_for_human` na mesma tx, evento `HUMAN_REQUESTED` | engine/phases/steps | — | HITL-02 | teste: run `WAITING_HUMAN`, índice N+1, pedido OPEN ligado ao passo PHASE |
| T5 | `SessionPhaseService.close_phase` → `bool` (DD-2); `_closed`/`_prior`/briefing com ajustes; porta inbound | engine/phases/service, ports/inbound/phase_execution | T1,T3,T4 | HITL-02/03/05 | testes: pausa em manual/sempre, não pausa em nunca/última; prior da fase N+2 contém o ajuste |
| T6 | Topologia: `paused` → END; teste do executor (STOPPED + WAITING_HUMAN, lease liberado; retomada roda N+1 sem refazer N) | graph/topology, graph/executor (teste) | T5 | HITL-02/04 | testes de topologia/executor/integração do grafo |
| T7 | Entregável com ajustes no prior | engine/deliverable/inputs | T3 | HITL-05 | teste de inputs |
| T8 | Snapshot/stream: `SessionGate`, DD-6, frame `gate` único, detalhe `paused_gate`; `load_session` lê pedido aberto | domain/session_stream, use_cases/session_stream | T2 | HITL-06/07/08/14 | testes de FrameTracker (ao vivo + catch-up + retomada) |
| T9 | `ApproveSessionGate` + rota `/approve` + wiring | use_cases/session_gate, compat_session_run_router, bootstrap | T8 | HITL-09/10/11/12 | testes: 200/404/409/concorrente; cancel aguardando segue OK |
| T10 | Front: URL do approve, `kind: review`, toggle sem PATCH v1 | apps/web aira-squad | T9 | HITL-13 | vitest de gate-readout/squad-engine |
| T11 | UAT local (Comitê de Oportunidades, Febraban) — roteiro da spec | — | T1–T10 | todos | 4 passos do critério de aceite OK |

Paralelos: T1, T2, T3, T4 [P]; T7 [P] com T5/T6; T10 [P] após contrato de T9 fixado.

## Status (15/10/2026)

| # | Status | Verificação |
|---|---|---|
| T1–T9 | ✅ | unit: 1543 passam em `tests/unit/orchestration` (1 falha PRÉ-EXISTENTE em develop: `test_fake_catalog_applies_tenant_visibility`); e2e novo `tests/e2e/test_graph_session_gate.py` ✅ (Postgres + worker reais) |
| T10 | ✅ | `pnpm --filter web typecheck` limpo; vitest dos 4 arquivos tocados: 75 passam |
| T11 | ⏳ | UAT manual pendente (extensão do Chrome desconectada; sessão real consome LLM) |

Falhas pré-existentes em develop (iguais sem esta mudança): `test_session_stream_cancel.py::{test_stream_follows_the_run_to_the_end, test_detail_of_a_completed_session_matches_the_stream}`, `test_human_and_events.py::test_request_human_pauses_and_the_answer_resumes_until_completed`, `integration/worker/test_graph_engine.py::test_the_worker_runs_loop_and_graph_runs_side_by_side`.

Pendência fora do escopo do front (🟡): comentário de `src/providers/RunModeProvider.tsx:14` ainda cita `patchSquadMode`.
