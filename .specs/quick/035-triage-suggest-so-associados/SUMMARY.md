# 035 — Resumo

- `workflow_projection.squad_associated_to`: audiência sem o `all_clients`.
- `SqlAlchemyTriageCandidateReader` passa a usá-lo (antes `squad_visible_to`).
- Teste: "Geral" sem associação deixa de ser candidato; com associação, entra.
- Gate: 24 passed (integração em PG + e2e da triagem).
- Efeito: cliente que só tinha squads "Geral" passa a receber `{suggestions: []}` (sem chamar a LLM).
