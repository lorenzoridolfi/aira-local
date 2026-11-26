# Receitas — Catálogo Canônico

Uma receita é uma sequência nomeada de primitivas com papéis (sockets) definidos. Ela é agnóstica de domínio e de agentes: declara **papéis** com arquétipos e dicas de lente; o manifesto do time pluga **agentes** da biblioteca nesses papéis. Tipos de sessão novos quase sempre são receitas novas — não primitivas novas, não pastas novas.

| Receita | Para quê | Primitivas usadas | Papéis |
| --- | --- | --- | --- |
| `ideation-workshop` | Ideação colaborativa Diverge-Converge (backbone CPS) | frame → inquiry → diverge → cluster → peer-review → matrix → inquiry → synthesis | researcher, strategist, provocateur, executor, critic, synthesizer |
| `ideation-workshop-v2` | Variante endurecida da ideação: antítese antes da matriz, matriz grade-completa, hipótese falsificável no plano | frame → inquiry → diverge → cluster → peer-review → matrix → inquiry → synthesis | researcher, strategist, provocateur, executor, critic, synthesizer |
| `ideation-workshop-v3` | v2 + gates HITL (framing/winner) e pronta para verificação independente do entregável (quality-gate no manifesto) | frame → inquiry (gate) → diverge → cluster → peer-review → matrix (gate) → inquiry → synthesis | researcher, strategist, provocateur, executor, critic, synthesizer |
| `decision-council` | Pressure-test de uma decisão de alto risco | frame → inquiry (anônima) → peer-review → synthesis | advisor ×4-6 |
| `synthetic-focus-group` | Simular negociação de stakeholders reais | frame → inquiry (nominal) → round-robin → cluster (mapa) → synthesis | stakeholder ×4-6 |
| `structured-debate` | Adversarial puro sobre uma tese | frame → round-robin (turnos adversariais) → synthesis | proponent, opponent, mediator |
| `opportunity-committee` | Qualificação e priorização de oportunidades sob pressão setorial (regulatória, competitiva, de viabilidade, de ecossistema) | frame → inquiry (setor + usuário) → diverge → cluster → inquiry (refinamento) → matrix (gate eliminatório) → synthesis | sector-specialist, researcher, market-analyst, partnership-specialist, validator, synthesizer |
| `concept-ideation-sprint` | Ideação multidisciplinar com detalhamento de conceitos e priorização 360º (backbone Design Driven Data Science) | frame → inquiry (HMW) → diverge → cluster → inquiry (concept cards) → matrix → synthesis | methodology-lead, sector-expert, tech-architect, synthesizer, strategist |
| `crisis-committee` | Deliberação de comitê de crise sobre um cenário fictício de futuro → manchete de impacto + matriz de impacto (Impacto/Efeito/Recomendação por especialista) | frame (dois turnos) → inquiry (nominal) → synthesis | panelist ×3-4 |

<!-- Para adicionar uma receita, consulte INGEST.md. -->
