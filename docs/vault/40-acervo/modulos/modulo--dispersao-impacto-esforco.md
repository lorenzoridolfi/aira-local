---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "dispersao-impacto-esforco"
componente: "dispersao-impacto-esforco"
origem: "metodo"
modes: ["convergence"]
requer: ["matriz-de-priorizacao"]
fonte: "library/visual-artifacts/modulos/dispersao-impacto-esforco"
---
# Mapa impacto × esforço

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/dispersao-impacto-esforco`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `dispersao-impacto-esforco` · origem **método** · [[modulo|o que é um módulo]]

O ranking dos conceitos com impacto e esforço 0-100, lido por quadrante.

| | |
|---|---|
| componente (registro do front) | `dispersao-impacto-esforco` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--matriz-de-priorizacao|Matriz de priorização]] |
| contrato | `decisao.ranking` |
| em uso por | [[readout-opportunity-committee.html]] |
| regras declaradas | `numerico` em `decisao.ranking[].score` (dente matriz) |
| reconcilia (em Python) | `_ranking_derivado` |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--priorizacao|Comitê de Oportunidades · priorizacao]] |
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
        "ideia": "Nome do conceito",
        "score": 42,
        "vencedora": true,
        "impacto": 80,
        "esforco": 35
      }
    ]
  }
}
```
