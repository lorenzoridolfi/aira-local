# Contexto — decisões do usuário (15/10/2026)

## Diagnóstico que motivou as perguntas

- Motor default `graph` (`bootstrap/settings.py:192`): topologia `close_phase → route` sem saída
  para pausa (`infrastructure/engine/graph/topology.py`). `PhaseSpec` (`domain/session_plan.py:137`)
  não tem `hitl`.
- `squad_phase.hitl` só vira dica de prompt no motor `loop` (`context_builder.py:56`, MAP-4).
- SSE da sessão (`domain/session_stream.py` `FrameTracker`) só emite `plan/phase/progress/ended`;
  `WAITING_HUMAN` não é terminal → stream fica mudo. Detalhe: `paused_gate: None` fixo
  (`compat_session_run_router.py:116`).
- Front (`apps/web/src/features/aira-squad`): UI de gate completa, aprova em v1
  (`lib/squad-engine.ts:791` `/squad/sessions/{id}/approve`, `:808` `PATCH …/hitl`).
- Semântica do Studio (`studio/compose/phase-run-mode.ts`): `nunca` | `manual` (pausa em Manual,
  Auto segue) | `sempre` (pausa até em Auto).
- v1 (`api-ai-squad-old/src/engine/runner.py:357-363`): pausa DEPOIS da fase com `gate` se a sessão
  está em hitl; ajuste entra no prior via `_bloco_do_prior`.

## Perguntas e respostas

1. **Como o motor decide se pausa?** → "Deve pausar se caso a fase pedir para pausar."
   Interpretação: `manual` e `sempre` pausam; modo Auto/Manual ignorado (D-1).
2. **Como retoma?** → Reusar a UI de gate do front (frame `gate` + `/approve`) (D-2).
3. **Fase 5 (gate `winner`, `hitl=nunca`) do Comitê deve pausar?** → Não, só o dado do Studio
   manda (D-3).
