# Tasks — coerência da pesquisa quali

Branch `feat/api-personas-pesquisa-coerencia`. Testes só dos arquivos tocados. Node 24.15.
Ordem pensada para cada passo ser verificável no relatório de LLM.

| # | Tarefa | Depende | Reqs |
|---|---|---|---|
| T1 | Cherry-pick 65a17d42e + aa2df6dd9; revert de 5c36bf87 | — | PC-01 |
| T2 | Regras de realismo sem exemplos/obrigação em `roteiro.py` (2 pontos) + goldens | T1 | PC-02 |
| T3 | Migration: `foco`, `introducao`, `guia` em `entrevistas`; `/v2/gerar` e `_gravar_no_rascunho` aceitam e gravam | — | PC-03 |
| T4 | Mensagem da entrevista: foco + "MATERIAL APRESENTADO" + contexto do grupo; fallback e v1 com objetivo | T1, T3 | PC-03, 05, 06 |
| T5 [P] | Front: guardar foco/introdução/guia do roteiro e enviar em `/v2/gerar` | contrato T3 | PC-04 |
| T6 | Entrevista por bloco + detecção de truncamento/JSON inválido + retry + erro explícito | T4 | PC-09, 10 |
| T7 | Síntese com "CONTEXTO DA PESQUISA" (bloco, pergunta, geral) | T3 | PC-07 |
| T8 | `respostas_por_bloco` paginada e ordenada | — | PC-08 |
| T9 | Roteiro sem foco com dados do grupo | — | PC-11 |
| T10 | Neutralizar tema antigo no prompt salvo | T1 | PC-12 |
| T11 | Lambda: sem `tema` no worker | — | PC-13 |
