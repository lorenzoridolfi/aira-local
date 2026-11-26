---
tipo: "artefato"
tags: ["acervo/artefato", "categoria/readout"]
path: "library/visual-artifacts/readout-concept-ideation-sprint.html"
categoria: "readout"
tem_contrato_json: true
fonte: "library/visual-artifacts/readout-concept-ideation-sprint.html"
---
# readout-concept-ideation-sprint.html

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/readout-concept-ideation-sprint.html`.
> Não edite esta nota — edite a fonte e regenere.

**Artefato visual** `library/visual-artifacts/readout-concept-ideation-sprint.html` · categoria **readout** · [[entregavel|o que é um entregável]]

Template do entregável de: [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]]

Tem contrato JSON (`.context.json`) — a síntese é estruturada contra ele, e é esse JSON (`Deliverable.data`) que o front lê.

No front: forma `concept-sprint` → layout `ConceptIdeationReadout` sobre o registro de [[modulo|módulos]]. O HTML deste template é gerado a cada sessão e **não aparece na tela** — é fallback (`<iframe srcDoc>`) para sessão antiga ou forma desconhecida.

## Layout (`readout-concept-ideation-sprint.layout.json`)

O exemplo da síntese é MONTADO destes módulos, nesta ordem (`deliverable._exemplo_montado`); o `.context.json` é o gêmeo conferido.

- **Recomendação**: [[modulo--veredito-do-sprint|Veredito do sprint]] → [[modulo--ranking-de-conceitos|Ranking dos conceitos]]
- **Conceitos priorizados**: ([[modulo--dispersao-de-conceitos|Mapa de impacto e viabilidade]] · [[modulo--matriz-360|Matriz de priorização 360º]] · [[modulo--criterios-360|Critérios da avaliação 360º]]) → [[modulo--cartoes-de-conceito|Cards de conceito]]
- **Territórios**: [[modulo--territorios|Territórios de solução]]
- **Bastidores**: [[modulo--percurso-do-sprint|Percurso do sprint]] → [[modulo--experts-da-sessao|Experts na sessão]]
- cabeçalho: [[modulo--cabecalho-do-sprint|Cabeçalho do sprint]]

Tamanho do HTML: 9279 chars.
