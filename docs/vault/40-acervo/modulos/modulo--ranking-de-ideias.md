---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "ranking-de-ideias"
componente: "ranking-de-ideias"
origem: "metodo"
modes: ["convergence"]
requer: ["matriz-de-decisao"]
fonte: "library/visual-artifacts/modulos/ranking-de-ideias"
---
# Ranking das ideias

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/ranking-de-ideias`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `ranking-de-ideias` · origem **método** · [[modulo|o que é um módulo]]

O ranking por score, com impacto e viabilidade 0-100 por ideia.

| | |
|---|---|
| componente (registro do front) | `ranking-de-ideias` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--matriz-de-decisao|Matriz de decisão]] |
| contrato | `decisao.ranking` |
| em uso por | [[readout-ideation-workshop.html]] |
| regras declaradas | `numerico` em `decisao.ranking[].score` (dente matriz) |
| reconcilia (em Python) | `_ranking_derivado` |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--clusterizar|Sprint de conceito · clusterizar]], [[innovation-crew-v3--decidir|Sprint de conceito · decidir]] |
| requerido por | [[modulo--recomendacao-da-ideacao|Recomendação da ideação]] |
| gerado por (`gera:` do método) | [[decision-matrix]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "numerico",
      "dente": "matriz",
      "caminho": "decisao.ranking[].score",
      "nome": "ideia",
      "mensagem": "ranking de «{nome}» sem score numérico"
    }
  ],
  "decisao": {
    "ranking": [
      {
        "ideia": "Nome da ideia",
        "score": 42,
        "vencedora": true,
        "impacto": 80,
        "viabilidade": 65
      }
    ]
  }
}
```
