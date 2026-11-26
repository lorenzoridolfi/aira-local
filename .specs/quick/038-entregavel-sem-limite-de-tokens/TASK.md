# 038 — Entregável morria por `max_total_tokens_exceeded`

**Pedido (23/10):** toda sessão que chega à fase de gerar o entregável falha com
"A sessão falhou: limit reached: max_total_tokens_exceeded".

## Diagnóstico (banco local)

- 4 runs do `opportunity-committee` (motor `graph`) falharam assim, entre 16 e 23/10, todos com
  ~500–505 mil tokens (entrada + saída) em 54–61 chamadas, todas `ok` — não é laço.
- Último run: as fases (deliberação) gastaram ~393 mil; o entregável (≈15 chamadas de
  estruturação + juiz de qualidade + grounding) gastou ~113 mil e foi cortado no fim, depois
  do juiz. O teto padrão é `DEFAULT_MAX_TOTAL_TOKENS = 500_000` por run.
- O corte vem de `SessionSteps.guard` (checa `check_limits` antes de cada chamada).

## Decisão do usuário

**Entregável sem limite:** terminadas as fases, o entregável sempre roda até o fim, sem
checar tokens, custo nem passos. O cancelamento continua valendo e o uso dele segue somado no run.

## Correção

- `phases/steps.py`: `guard(..., enforce_limits=True)`; com `False` só checa o cancelamento.
- `deliverable/service.py`: as chamadas do entregável passam `enforce_limits=False`.
- Teste: `test_the_deliverable_runs_to_the_end_past_the_run_limits` (falha sem a correção).

## Verificação

- unit `engine/deliverable` + `phases/test_service.py`: 191 passed; e2e `test_graph_deliverable`: 4 passed; ruff + mypy strict limpos.
