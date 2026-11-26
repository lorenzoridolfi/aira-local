---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "veredito-do-sprint"
componente: "veredito-do-sprint"
origem: "orquestrador"
modes: ["synthesis"]
requer: ["ranking-de-conceitos"]
fonte: "library/visual-artifacts/modulos/veredito-do-sprint"
---
# Veredito do sprint

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/veredito-do-sprint`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `veredito-do-sprint` · origem **orquestrador** · [[modulo|o que é um módulo]]

O conceito vencedor com a condição de avanço, o racional e os próximos passos.

| | |
|---|---|
| componente (registro do front) | `veredito-do-sprint` |
| modos em que o dado nasce | `synthesis` |
| requer | [[modulo--ranking-de-conceitos|Ranking dos conceitos]] |
| contrato | `recomendacao.principal`, `recomendacao.racional`, `recomendacao.proximos_passos` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--sintese-e-readout|Squad de Inteligência Estratégica Claro · sintese-e-readout]] |

## Contrato

```json
{
  "recomendacao": {
    "principal": "O conceito vencedor e a condição de avanço, em uma frase.",
    "racional": "Por que este conceito venceu, ancorado nas notas e argumentos reais.",
    "proximos_passos": [
      "Um próximo passo acionável (quem faz o quê)."
    ]
  }
}
```
