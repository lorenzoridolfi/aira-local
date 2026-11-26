# 035 — Triagem sugere só squads associados ao cliente

**Pedido (16/10/2026):** em `/canvas/triage`, a sugestão de squads (`POST /squad/v1/session/suggestions`)
deve levar à LLM SOMENTE os squads associados ao cliente; a LLM decide quais devolver.

**Decisão:** "associado" = linha em `ai_crew.squad_tenant` para o tenant efetivo. Squad "Geral"
(`all_clients`) sem associação NÃO entra na triagem. `start_run` e catálogo seguem com a audiência
completa (D-10). mjv-admin sem cliente (`unscoped`) segue vendo todos.

- **TSA-01** — candidatos da triagem = squads ativos, publicados e associados ao tenant.

**Verificação:** `tests/integration/catalog/test_triage_candidates.py` + `tests/e2e/test_session_triage.py`.
