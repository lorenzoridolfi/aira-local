---
tipo: "artefato"
tags: ["acervo/artefato", "categoria/readout"]
path: "library/visual-artifacts/readout-ideation-workshop.html"
categoria: "readout"
tem_contrato_json: true
fonte: "library/visual-artifacts/readout-ideation-workshop.html"
---
# readout-ideation-workshop.html

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/readout-ideation-workshop.html`.
> Não edite esta nota — edite a fonte e regenere.

**Artefato visual** `library/visual-artifacts/readout-ideation-workshop.html` · categoria **readout** · [[entregavel|o que é um entregável]]

Template do entregável de: [[innovation-crew-v3|Sprint de conceito]]

Tem contrato JSON (`.context.json`) — a síntese é estruturada contra ele, e é esse JSON (`Deliverable.data`) que o front lê.

No front: forma `ideation` → layout `IdeationReadout` sobre o registro de [[modulo|módulos]]. O HTML deste template é gerado a cada sessão e **não aparece na tela** — é fallback (`<iframe srcDoc>`) para sessão antiga ou forma desconhecida.

## Layout (`readout-ideation-workshop.layout.json`)

O exemplo da síntese é MONTADO destes módulos, nesta ordem (`deliverable._exemplo_montado`); o `.context.json` é o gêmeo conferido.

- **Recomendação**: [[modulo--recomendacao-da-ideacao|Recomendação da ideação]]
- **Ideias**: [[modulo--ideias-por-lente|Ideias por lente]]
- **Priorização**: [[modulo--ranking-de-ideias|Ranking das ideias]] → [[modulo--matriz-de-decisao|Matriz de decisão]] → [[modulo--criterios-de-avaliacao|Critérios de avaliação]]
- **Plano de ação**: [[modulo--plano-de-teste|Plano de teste]]
- **Bastidores**: [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]] → [[modulo--critica-por-pares|Crítica por pares]] → [[modulo--decisao-da-ideacao|Como o time decidiu]] → [[modulo--verificacao|Verificação independente]] → [[modulo--experts-da-sessao|Experts na sessão]]
- cabeçalho: [[modulo--cabecalho-da-ideacao|Cabeçalho da ideação]]

Tamanho do HTML: 14564 chars.
