---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "matriz-de-decisao"
componente: "matriz-de-decisao"
origem: "metodo"
modes: ["convergence"]
requer: ["criterios-de-avaliacao"]
fonte: "library/visual-artifacts/modulos/matriz-de-decisao"
---
# Matriz de decisão

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/matriz-de-decisao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `matriz-de-decisao` · origem **método** · [[modulo|o que é um módulo]]

Uma linha por ideia com as células e o total.

| | |
|---|---|
| componente (registro do front) | `matriz-de-decisao` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--criterios-de-avaliacao|Critérios de avaliação]] |
| contrato | `decisao.matriz` |
| em uso por | [[readout-ideation-workshop.html]] |
| regras declaradas | `linha-da-matriz` em `decisao.matriz[]` (dente matriz) |
| reconcilia (em Python) | `_reconcile_decisao`, `_ensure_decisao` |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--decidir|Sprint de conceito · decidir]] |
| requerido por | [[modulo--ranking-de-ideias|Ranking das ideias]] |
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
        "ideia": "Nome da ideia",
        "vencedora": true,
        "celulas": [
          5,
          4
        ],
        "total": 42
      }
    ]
  }
}
```
