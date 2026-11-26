---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "matriz-de-priorizacao"
componente: "matriz-de-priorizacao"
origem: "metodo"
modes: ["convergence"]
requer: ["criterios-de-priorizacao"]
fonte: "library/visual-artifacts/modulos/matriz-de-priorizacao"
---
# Matriz de priorização

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/matriz-de-priorizacao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `matriz-de-priorizacao` · origem **método** · [[modulo|o que é um módulo]]

Uma linha por conceito com as células 1-5 por lente, a justificativa por célula e o total normalizado.

| | |
|---|---|
| componente (registro do front) | `matriz-de-priorizacao` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--criterios-de-priorizacao|Critérios de priorização]] |
| contrato | `decisao.matriz` |
| em uso por | [[readout-opportunity-committee.html]] |
| regras declaradas | `linha-da-matriz` em `decisao.matriz[]` (dente matriz) |
| reconcilia (em Python) | `_reconcile_decisao`, `_ensure_decisao` |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--priorizacao|Comitê de Oportunidades · priorizacao]] |
| requerido por | [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--veredito-do-comite|Veredito do comitê]] |
| gerado por (`gera:` do método) | [[decision-matrix]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "linha-da-matriz",
      "dente": "matriz",
      "caminho": "decisao.matriz[]",
      "criterios": "decisao.criterios[]",
      "celulas": "celulas",
      "total": "total",
      "escala": [
        1,
        5
      ],
      "nome": "ideia"
    }
  ],
  "decisao": {
    "matriz": [
      {
        "ideia": "Nome do conceito",
        "vencedora": true,
        "celulas": [
          4,
          4,
          5,
          3,
          2,
          4
        ],
        "justificativas": [
          "Racional de 1 linha da lente Setorial para este conceito.",
          "Racional de 1 linha da lente Cliente para este conceito.",
          "Racional de 1 linha da lente Crescimento para este conceito.",
          "Racional de 1 linha da lente Viabilidade para este conceito.",
          "Racional de 1 linha da lente Parceria para este conceito.",
          "Racional de 1 linha da lente Regulatória para este conceito."
        ],
        "total": 76
      }
    ]
  }
}
```
