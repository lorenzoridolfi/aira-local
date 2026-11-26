# Context — decisões do usuário (2026-07-25)

Gray areas levantadas antes da spec e as respostas dadas.

## D-1 — Onde o histórico vive

**Decisão:** JSON em memória acumulado durante a `_run_session`; uma **thread dedicada**
recebe os eventos; **ao final, o histórico é emitido no log** (CloudWatch).

Descartado: tabela no Postgres (schema `crew`) e a opção híbrida. Consequência aceita:
sem migration, sem `store.py`, sem testes `-m pg` — e sem consulta SQL. A leitura é por
CloudWatch Insights, e a retenção é a do log group.

## D-2 — Granularidade

**Decisão:** opções 1 **e** 2 — registro **por chamada de LLM** *e* **por fase**.

Ou seja, o payload final carrega as duas listas (chamadas e fases) mais os totais da
sessão. Não é "por chamada, com fase derivada em consulta": os agregados de fase são
calculados pela thread coletora e vão prontos no JSON.

## D-3 — Tokens por chamada

**Decisão:** sim, mexer no provider.

Implica `stream_options={"include_usage": True}` no caminho streaming do
`OpenAICompatProvider` e leitura do `usage` do `get_final_message()` no
`AnthropicProvider`. O usuário aceitou o risco de tocar o chokepoint de geração.

⚠ Este é o ponto mais arriscado da feature — ver RK-1 na spec.

## D-4 — Exposição HTTP

**Decisão:** nenhum endpoint. Leitura só por log.

Mantém a regra de nunca expor a LLM ao cliente: `/squad/*` é alcançável pelo ALB sem
auth, e um histórico detalhado carrega provider, modelo e timings — exatamente o motivo
pelo qual `models_effective` já é excluído da resposta do `GET /sessions`
(`src/routes/sessions.py:285-289`).
