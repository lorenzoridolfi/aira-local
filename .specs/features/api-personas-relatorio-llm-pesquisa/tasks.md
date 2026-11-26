# Tasks — relatório de LLM da pesquisa

Checkout principal, branch `feat/api-personas-relatorio-llm-pesquisa`. Testes só dos arquivos
tocados. Node 24.15.

| # | Tarefa | Reqs |
| --- | --- | --- |
| T1 | Migration `entrevista_id` + backfill; model; `LlmCallScope.entrevista_id`; recorder grava | PRP-01, 02 |
| T2 | Escopos nas rotas/serviços de entrevista, questionário e síntese (user_name, entrevista_id, ticket); persona e detalhe por chamada | PRP-02, 03 |
| T3 | Renderer generalizado (helpers comuns) + relatório da pesquisa + reader + service + script `--entrevista` | PRP-04..06 |
| T4 | Rota `/entrevistas/{id}/llm-report` + testes 403 (inclui mjv-member) nas duas rotas | PRP-07, 08 |
| T5 [P] | Front: serviço + item no ⋮ do QualiCard só mjv-admin + testes de visibilidade nos dois cards | PRP-09, 10 |
