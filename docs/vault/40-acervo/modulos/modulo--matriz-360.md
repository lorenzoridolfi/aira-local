---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "matriz-360"
componente: "matriz-360"
origem: "metodo"
modes: ["convergence"]
requer: ["criterios-360"]
fonte: "library/visual-artifacts/modulos/matriz-360"
---
# Matriz de priorização 360º

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/matriz-360`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `matriz-360` · origem **método** · [[modulo|o que é um módulo]]

Uma linha por conceito com as células por lente e o total.

| | |
|---|---|
| componente (registro do front) | `matriz-360` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--criterios-360|Critérios da avaliação 360º]] |
| contrato | `decisao.matriz` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| regras declaradas | `linha-da-matriz` em `decisao.matriz[]` (dente matriz) |
| reconcilia (em Python) | `_reconcile_decisao`, `_ensure_decisao` |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Squad de Inteligência Estratégica Claro · priorizacao-matriz-360o]] |
| requerido por | [[modulo--ranking-de-conceitos|Ranking dos conceitos]] |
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
        "vencedora": false,
        "celulas": [
          3,
          4,
          2,
          5
        ],
        "total": 0
      }
    ]
  }
}
```
