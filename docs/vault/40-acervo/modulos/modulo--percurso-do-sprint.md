---
tipo: "modulo"
tags: ["acervo/modulo", "origem/sistema"]
slug: "percurso-do-sprint"
componente: "percurso-do-sprint"
origem: "sistema"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/percurso-do-sprint"
---
# Percurso do sprint

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/percurso-do-sprint`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `percurso-do-sprint` · origem **sistema** · [[modulo|o que é um módulo]]

Como o desafio bruto virou a pergunta de abertura, o que cada lente trouxe na divergência e o critério de agrupamento.

| | |
|---|---|
| componente (registro do front) | `percurso-do-sprint` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `processo.resumo_reenquadramento`, `processo.divergencia_por_lente`, `processo.criterio_de_clustering` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--reenquadramento|Squad de Inteligência Estratégica Claro · reenquadramento]], [[squad-inteligencia-estrategica-claro--ideacao-divergencia|Squad de Inteligência Estratégica Claro · ideacao-divergencia]], [[squad-inteligencia-estrategica-claro--clusterizacao|Squad de Inteligência Estratégica Claro · clusterizacao]] |

## Contrato

```json
{
  "processo": {
    "resumo_reenquadramento": "Como o desafio bruto virou a pergunta de abertura (a lente humana aplicada).",
    "divergencia_por_lente": [
      {
        "nome": "Nome do participante",
        "contribuicao": "O que esta lente trouxe de mais específico na divergência."
      }
    ],
    "criterio_de_clustering": "O critério de agrupamento declarado na consolidação dos clusters."
  }
}
```
