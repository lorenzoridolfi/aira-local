# Design — pausa HITL da fase (motor `graph`)

Caminhos relativos a `apps/api-ai-squad/app/modules/orchestration/` salvo indicação.

## Visão

```
close_phase(fase N, pausa?) ──tx──► passo SUCCEEDED + índice N+1 + HumanRequest(OPEN, step=fase N)
                                    + run RUNNING→WAITING_HUMAN  ── evento human.requested
        │ grafo: close_phase → route_after_close: paused → END (executor libera o lease)
        ▼
stream: snapshot com gate aberto → frame `gate {kind, phase_id}` (sem `ended`, stream aberto)
        ▼
POST /squad/v1/session/{id}/approve {adjustment?, winner?}
   tx: HumanRequest ANSWERED (texto composto) + run WAITING_HUMAN→QUEUED → notify
        ▼
worker reivindica → resume_state(índice N+1) → fases seguintes com o ajuste no prior
```

Sem migration: o gate é um `orch_human_request` ligado ao passo `PHASE` da fase pausada; `kind`
e `phase_id` são derivados (passo → `workflow_step_key` → passo do workflow → `gate`).

## Decisões de design

- **DD-1 Pausa DEPOIS da fase** (paridade v1 `runner.py:357-363`): o que precisa de validação é
  o artefato da fase. A pausa é atômica com o `succeed` (mesma tx), então crash entre fechar e
  pausar não existe; retomada nunca reexecuta a fase (o índice já avançou) — HITL-04.
- **DD-2 Última fase não pausa** (HITL-03): `close_phase` só pausa se `index + 1 < len(phases)`.
  Fase pulada não tem artefato, não pausa.
- **DD-3 Ajuste como acréscimo que não se resume.** `compose_prior` resume fases antigas para o
  `## Resumo`; anexar o ajuste ao texto o perderia na 2ª fase seguinte. `compose_prior` passa a
  aceitar, por bloco, um `adjustment` opcional, acrescentado DEPOIS do corpo (direto ou resumido)
  como `\n\n## Ajuste do facilitador (substitui o acima)\n<texto>` (cap `direct_max_chars`). O
  `briefing` (texto da fase 0) recebe o mesmo acréscimo. O entregável (`deliverable/inputs.py`)
  compõe o prior pelo mesmo caminho. Chat fica fora (lê o readout/detalhe).
- **DD-4 Aprovação sem texto.** `HumanRequest.answer_with` exige texto: a aprovação sem ajuste
  grava a constante `GATE_APPROVED = "Aprovado sem ajuste."` e o prior a ignora.
- **DD-5 `kind`.** `WorkflowStep` ganha `gate: str | None` (o `squad_phase.gate` cru, sem o
  override de `completion_criteria`); `kind = gate if gate in {framing, winner} else "review"`.
  O codec do catálogo lê com default `None` (entradas antigas no Redis).
- **DD-6 Plano enquanto aguarda.** `_phase_status`: run `WAITING_HUMAN` → a fase do índice
  corrente é `pending` (não `running`); as anteriores `done`. O `progress` da fase N+1 só sai quando
  o run volta a rodar.
- **DD-7 Concorrência do approve.** O use case salva o run com `owner=None` (versão otimista);
  `ConcurrentModificationError` ou run já `QUEUED` → 409.
- **DD-8 Motor `loop` intocado.** O gate só é lido do snapshot de runs `graph`.

## Componentes

| Arquivo | Mudança |
|---|---|
| `domain/session_plan.py` | `PhaseSpec.human_review: HumanReview = NEVER`; `pauses` property |
| `infrastructure/persistence/session_catalog.py` `_phase` | `human_review=_review(row.hitl)` (inválido → `NEVER`) |
| `infrastructure/cache/session_codec.py` | encode/decode `human_review` (default `nunca`) |
| `domain/workflow.py` + `mappers_catalog.py` + `cache/catalog_codec.py` | `WorkflowStep.gate` |
| `domain/human.py` | `GATE_APPROVED`, `compose_gate_answer(adjustment, winner) -> str`, `gate_adjustment(answer) -> str \| None` |
| `application/engine/phases/steps.py` `succeed` | parâmetro `pause_question: str \| None`: após `advance_step`, abre `HumanRequest` (step = passo da fase) e `run.wait_for_human`; evento `HUMAN_REQUESTED`; retorna se pausou |
| `application/ports/inbound/phase_execution.py` | `close_phase` → `bool` (pausou); `ClosedPhase.adjustment`; `SessionState` idem no briefing |
| `application/engine/phases/service.py` | `close_phase` decide a pausa (DD-2); `_closed` lê os pedidos respondidos (`history` passa a trazê-los) e preenche `adjustment`; `_prior`/`briefing` usam-no |
| `domain/session_text.py` `compose_prior` | blocos `(name, text, adjustment?)` (DD-3); `prior_blocks_for` repassa |
| `application/engine/deliverable/inputs.py` | prior com os ajustes |
| `infrastructure/engine/graph/topology.py` | `GraphState.paused`; `close_phase` grava; aresta condicional `close_phase → END` se pausou, senão `route` |
| `infrastructure/engine/graph/executor.py` | nada além do que já faz (`_stopped` devolve `STOPPED, WAITING_HUMAN`); só teste |
| `domain/session_stream.py` | `SessionGate{kind, phase_id, request_id}`; `SessionSnapshot.gate`; DD-6; `FrameTracker` emite `gate` uma vez por `request_id`, depois dos `phase`/`progress`; `SessionDetail.paused_gate` |
| `application/use_cases/session_stream.py` `load_session` | carrega o pedido aberto (`get_open_for_run`) em runs `graph` `WAITING_HUMAN` |
| `application/use_cases/session_gate.py` (novo) + porta inbound | `ApproveSessionGate`: tenant → 404; sem gate aberto → 409; `answer_with(compose…)`, `resume_after_human`, commit, `notify_quietly` |
| `interfaces/http/compat_session_run_router.py` | `POST /squad/v1/session/{id}/approve` (`WritePrincipal`, `ApproveIn{adjustment?, winner?}` `extra=forbid`, max 20000); detalhe com `paused_gate` |
| `bootstrap/container.py` + `interfaces/http/dependencies.py` | wiring do use case |
| gateway | conferir que `/squad/v1/session/{id}/approve` passa (prefixo `/squad/v1/session` já roteado com JWT) |
| `apps/web/.../lib/squad-engine.ts` | `approveSquadGate` → `/squad/v1/session/{id}/approve`; `SquadGate.kind` aceita `"review"`; `patchSquadMode` deixa de ser chamado |
| `apps/web/.../lib/gate-readout.ts` | título/hint de `review` ("Revise a fase antes de seguir" / "O squad pausou nesta fase para sua validação. Aprove ou descreva um ajuste.") |
| `apps/web/.../CanvasView.tsx` | remover a chamada a `patchSquadMode` no toggle (HITL-13) |

## Riscos

- `succeed` é usado por LENS/TURN/CONVENE/PHASE: o parâmetro novo é opcional e só o `close_phase`
  passa. Goldens do prompt não mudam sem ajuste (bloco só aparece com `adjustment`).
- O stream fica aberto indefinidamente enquanto aguarda (ping 15 s já existe, ALB idle 60 s OK).
