---
name: methods-index
type: index
---

# Métodos — Índice

Lookup leve de todos os cards de método da `library/knowledge/methods/`. Uma linha por método: slug, `kind` e `visual-artifact`.

**Para que serve:** o `designer-de-entregaveis` consulta este índice (não os cards individuais) para descobrir, a partir dos slugs de `método-usado:` de uma fase, quais métodos têm template visual e qual é o template. É a fonte única dessa informação — basta este arquivo, sem abrir cada card.

A coluna `modes` é a lista canônica dos modos de primitiva em que o método é aplicável — usada pelos agentes ao filtrar o repertório de `## Seus instrumentos` conforme o `modo-da-primitiva:` passado no spawn.

**Regras:**
- `visual-artifact: none` → o método não gera visual; o designer o ignora.
- `kind: framework` e `kind: rubric` nunca têm visual (`visual-artifact: none` sempre).
- Os caminhos de `visual-artifact:` são relativos ao root do skill (`{root}/library/visual-artifacts/...`).

**Para expandir:** ao adicionar/alterar um card de método, atualize a linha correspondente aqui. O `visual-artifact:` e o `modes:` devem bater exatamente com o frontmatter do card.

---

| slug | kind | visual-artifact | modes |
|---|---|---|---|
| affinity-diagram | technique | library/visual-artifacts/affinity-diagram.html | synthesis, convergence |
| abstraction-laddering | technique | none | inquiry, opening |
| actors-map | technique | none | inquiry |
| brainstorming | technique | library/visual-artifacts/brainstorming.html | divergence |
| business-model-canvas | technique | library/visual-artifacts/business-model-canvas.html | inquiry, convergence |
| causes-diagram | technique | none | inquiry, critique |
| customer-experience-map | technique | library/visual-artifacts/customer-experience-map.html | inquiry |
| decision-matrix | technique | library/visual-artifacts/decision-matrix.html | convergence |
| experience-map | technique | none | inquiry |
| fishbone-diagram | technique | library/visual-artifacts/fishbone-diagram.html | inquiry, critique |
| frame-challenge | technique | none | opening, inquiry |
| guiding-criteria | technique | none | inquiry, opening |
| iceberg-model | technique | library/visual-artifacts/iceberg-model.html | inquiry, critique |
| people-connections-map | technique | none | inquiry |
| problem-definition | technique | library/visual-artifacts/problem-definition.html | inquiry |
| prototype-testing-plan | technique | library/visual-artifacts/prototype-testing-plan.html | inquiry |
| readout-crisis | rubric | none | verification |
| readout-workshop | rubric | none | verification |
| stakeholders-map | technique | library/visual-artifacts/stakeholders-map.html | inquiry |
| swot-analysis | technique | library/visual-artifacts/swot-analysis.html | inquiry, convergence, synthesis |
| target-group | technique | none | inquiry |
| wwwwwh | technique | library/visual-artifacts/wwwwwh.html | inquiry |
| competitive-landscape | technique | none | inquiry |
| market-sizing | technique | library/visual-artifacts/market-sizing.html | inquiry, convergence |
| regulatory-landscape | technique | none | inquiry, critique |
| fast-idea-generator | technique | library/visual-artifacts/fast-idea-generator.html | divergence, opening |
| analogies-metaphors | technique | library/visual-artifacts/analogies-metaphors.html | divergence, opening, inquiry |
| reframing | technique | library/visual-artifacts/reframing.html | opening, inquiry |
| issue-tree | technique | library/visual-artifacts/issue-tree.html | opening, inquiry |
| how-might-we | technique | library/visual-artifacts/how-might-we.html | opening, inquiry |
| concept-card | technique | library/visual-artifacts/concept-card.html | synthesis, convergence |
| empathy-map | technique | library/visual-artifacts/empathy-map.html | inquiry |
| steep-pestel | technique | library/visual-artifacts/steep-pestel.html | opening, inquiry |
| futures-wheel | technique | library/visual-artifacts/futures-wheel.html | inquiry, divergence |
| backcasting | technique | library/visual-artifacts/backcasting.html | sequence, convergence |
| scenario-planning | technique | library/visual-artifacts/scenario-planning.html | inquiry, divergence |
| risk-matrix | technique | library/visual-artifacts/risk-matrix.html | inquiry, critique, convergence |
| technology-impact-assessment | technique | library/visual-artifacts/technology-impact-assessment.html | inquiry, critique |
| tech-radar | technique | library/visual-artifacts/tech-radar.html | inquiry, convergence |
| design-fiction | technique | library/visual-artifacts/design-fiction.html | opening, inquiry, divergence |
| balancing-feedback-loop | technique | library/visual-artifacts/balancing-feedback-loop.html | inquiry, critique |
| reinforcing-feedback-loop | technique | library/visual-artifacts/reinforcing-feedback-loop.html | inquiry, critique |
| sensorial-brainstorming | technique | library/visual-artifacts/sensorial-brainstorming.html | divergence, opening |
