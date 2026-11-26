# Design: onda 2

## Camadas

```
graph (infra)  ... close_phase(última) → deliverable → finish
                                          │ PhaseExecutionApi.build_deliverable(run_id, owner)
application/engine/deliverable/           │
  service.py      DeliverableService ─────┘  (estrutura → finaliza → gate → render → step DELIVERABLE)
  structuring.py  ondas, _structure_fragment, _ensure_*, _repara_headline  (LlmGateway)
  judge.py        verify_deliverable, ground_claims, amostras             (LlmGateway)
  prompts/        _SYNTH_SYSTEM, hints, juiz, grounding, chat  (*.v1.txt / .json, verbatim)
domain/deliverable/                         (puro, porte literal + quirks)
  json_tolerante.py, cap.py, coercao.py, reconcilia.py, legenda.py, dentes.py,
  claims.py, fontes.py, contexto.py, veredito.py (derive_verdict, maioria, rebaixamento)
ports/outbound:
  DeliverableCatalog.load(workflow_id, tenant) → ReadoutBundle(entry, templates{path|basename: html},
                                                  context_example, rubric|None, gate_cfg, recipe)
  SourceCatalog.titles/refs(tenant) → acervo slug/arquivo.md + títulos
  TemplateRenderer.render(bundle, context) → html          (infra: jinja2 — nova dependência)
  ChatRepository                                            (orch_chat)
```

- **Jinja só na infra.** `jinja2` entra no projeto e fica proibido em domain e application pelo import-linter. Os filtros `clean_refs` e `committee_order` são funções puras do domínio que o adaptador registra no ambiente Jinja.
- **Papéis de LLM novos.** `LlmCallRole.SYNTHESIS`, `JUDGE` e `CHAT` usam o deployment do orquestrador, exceto o `JUDGE` com `judge_model`, que é resolvido por alias.
- **Temperatura.** `temperature` opcional na porta. O adaptador omite o parâmetro em modelos gpt-5 e da série o, como o legado faz.
- **Persistência:**
  - Migration `orch_*`: step kind `DELIVERABLE`; tabela `orch_chat(id, run_id fk cascade, ordinal, role, text, created_at, unique(run_id, ordinal))`.
  - `orch_run.input.challenge` é reescrito pelo rename.
- **Grafo.** Novo nó `deliverable` entre a última `close_phase` e `finish`. A retomada pula esse nó se o step `DELIVERABLE` já tiver `SUCCEEDED`.
- **SSE.** `PhaseArtifactContent` continua igual. O ended e o detalhe de runs `graph` leem o artefato `DELIVERABLE` quando ele existe (E-8). O plano ganha `__deliverable__`.
- **Rerun.** `Run.requeue_for_rerun()` passa ERROR/CANCELLED para QUEUED (transição nova, com validação), limpa `error` e `finished_at` e avisa o worker. O motor `graph` retoma pelo banco, e `resumed_from_phases` são os steps PHASE `SUCCEEDED`. Para runs `loop`, o rerun também recoloca na fila, e o loop já retoma pelos steps.
- **Goldens.** Um script no venv do legado gera fixtures do pipeline determinístico (entrada `raw` mais `example` → JSON final) e do render (cada readout com o próprio `context_schema` → HTML). Os testes puros do legado são portados como paridade.
