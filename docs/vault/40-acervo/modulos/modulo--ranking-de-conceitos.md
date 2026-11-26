---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "ranking-de-conceitos"
componente: "ranking-de-conceitos"
origem: "metodo"
modes: ["convergence"]
requer: ["matriz-360"]
fonte: "library/visual-artifacts/modulos/ranking-de-conceitos"
---
# Ranking dos conceitos

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/ranking-de-conceitos`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `ranking-de-conceitos` · origem **método** · [[modulo|o que é um módulo]]

O ranking por score com impacto e viabilidade por conceito.

| | |
|---|---|
| componente (registro do front) | `ranking-de-conceitos` |
| modos em que o dado nasce | `convergence` |
| requer | [[modulo--matriz-360|Matriz de priorização 360º]] |
| contrato | `decisao.ranking` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| regras declaradas | `numerico` em `decisao.ranking[].score` (dente matriz) |
| reconcilia (em Python) | `_ranking_derivado` |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Squad de Inteligência Estratégica Claro · priorizacao-matriz-360o]] |
| requerido por | [[modulo--dispersao-de-conceitos|Mapa de impacto e viabilidade]], [[modulo--veredito-do-sprint|Veredito do sprint]] |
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
        "score": 0,
        "vencedora": false,
        "impacto": 50,
        "viabilidade": 50
      }
    ]
  }
}
```
