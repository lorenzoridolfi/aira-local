# Tasks — relatório de uso da LLM (api-personas)

Worktree `../Plataform-personas-relatorio`, branch `feat/api-personas-relatorio-uso-llm`
(de `origin/develop` 5dd7c989). Node 24.15. Testes: só os arquivos tocados
(`PYTHONPATH=src uv run pytest <arquivos>` no app; `vitest run <arquivo>` no web).

| # | Tarefa | Onde | Depende | Reqs | Pronto quando |
| --- | --- | --- | --- | --- | --- |
| T1 | Contexto `LlmCallScope`, catálogo `DESCRICAO_OPERACAO`, `purpose_for`, reabertura em `stream_com_escopo_de_uso` | `application/llm_usage_context.py` | — | PRL-07 | testes de contexto/catálogo verdes |
| T2 | Port `LlmCallEntry`/`LlmCallLog`/`render_prompt`; migration `y5r6s7t8u9v0`; model `LlmCall`; `SqlLlmCallLog`; `LlmCallRecorder` + singleton + drain no lifespan | `ports/llm.py`, `alembic/versions`, `adapters/persistence`, `adapters/llm/call_log.py`, `dependencies.py`, `main.py` | T1 | PRL-01..05 | recorder testado (agenda, drena, fail-open) |
| T3 | Instrumentar os 3 pontos de rede do `OpenAILLMClient` (+ LiteLLM por herança) e ligar o recorder em `get_llm_client`/`get_llm` | `adapters/llm/openai_client.py` | T2 | PRL-01..06 | ok/erro/sem contexto/fallback gravam; ledger inalterado |
| T4 | Escopos nas rotas/ticket/worker (`user_name`, `grupo_id`, `persona_id`, detalhe) + `get_current_user_name` | `routes/personas.py`, `routes/personas_gerar_stream.py`, `gerar_direto_stream_service.py`, `persona_generation.py`, `auth.py` | T1 | PRL-08..10 | worker grava `persona_id` = id salvo; ticket leva `user_name` |
| T5 | Relatório puro + leitor SQL + service + script stdout | `application/llm_usage_report.py`, `application/llm_usage_report_service.py`, `adapters/persistence/llm_usage_report.py`, `scripts/llm_usage_report.py` | T2 | PRL-11..15, 21 | render testado (operador × cliente) |
| T6 | Rota `GET /personas/grupos/{id}/llm-report` + guard mjv-admin | `routes/grupos.py`, `auth.py` | T5 | PRL-16..20 | 200/403/404 testados |
| T7 [P] | Front: serviço + item no ⋮ do `PersonaCard` + handler mjv-admin na Home | `apps/web/src/features/synthetic-users` | contrato D-6 | PRL-22..24 | vitest dos arquivos tocados verde, `tsc` limpo |

T1–T6 em sequência (um agente); T7 em paralelo (o contrato HTTP é fixo no design).
