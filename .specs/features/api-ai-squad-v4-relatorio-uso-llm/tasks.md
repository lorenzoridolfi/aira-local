# Tasks — relatório de uso da LLM

Branch: `feat/api-ai-squad-v4-relatorio-uso-llm` (de `origin/develop`). Raiz: `apps/api-ai-squad`.

| T | O quê | Onde | Dep. | Req. | Gate | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 [P] | `llm_call_context` (CallContext, call_context, call_detail, challenge_digest, PURPOSE_BY_OPERATION, purpose_for); setting `llm_call_log_enabled` + `local_auth_name`; `Principal.name`; auth lê claim `name` | `app/shared/application/*`, `app/bootstrap/settings.py`, `app/shared/application/auth.py` | — | RL-07,08,09,12 | unit dos arquivos | Done |
| T2 [P] | migration `v4_0005_llm_call_log` (tabela + `orch_run.created_by_name`); `LlmCallModel`; `OWN_TABLES`; `Run.created_by_name` domínio/mapper; `StartRun` grava `principal.name`; `Session.created_by_name` | `migrations/`, `persistence/`, `domain/run.py`, `start_run.py`, `ports/inbound/phase_execution.py`, `phases/service.py:336` | — | RL-01,10 | unit + integration da migration | Done |
| T3 | porta `LlmCallLog` + `SqlLlmCallLog` + `CallLoggingLlmGateway` (fail-open, agendado, drain) + montagem no container (Azure e LiteLLM, sob flag) | `ports/outbound/llm_call_log.py`, `infrastructure/persistence/llm_call_log.py`, `infrastructure/llm/call_logging.py`, `bootstrap/container.py` | T1,T2 | RL-01..06 | unit + integration adaptador | Done |
| T4 | `call_context` nas entradas (triagem, chat, cast, run_engine, graph executor) e `call_detail` nos pontos do D-4 | use cases + engine | T1,T2 | RL-07,11,12,13 | unit existentes verdes + novos | Done |
| T5 | `scripts/llm_usage_report.py` (I/O por `DATABASE_URL` + `render_report` puro) + golden | `scripts/`, `tests/unit/scripts/` | T2 | RL-14..19 | unit golden | Done |
| T6 | jornada local com flag ligada → relatório real em `docs/relatorios/`; AD-28 em `docs/decisions.md`; STATE | — | T3,T4,T5 | sucesso | relatório gerado | Done |
