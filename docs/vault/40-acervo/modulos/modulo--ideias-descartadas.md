---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "ideias-descartadas"
componente: "ideias-descartadas"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/ideias-descartadas"
---
# Ideias descartadas

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/ideias-descartadas`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `ideias-descartadas` · origem **orquestrador** · [[modulo|o que é um módulo]]

O que não avança, com o motivo sucinto.

| | |
|---|---|
| componente (registro do front) | `ideias-descartadas` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `recomendacao.descartados` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--sintese-executiva|Comitê de Oportunidades · sintese-executiva]] |

## Contrato

```json
{
  "recomendacao": {
    "descartados": [
      {
        "conceito": "Conceito descartado.",
        "motivo": "Motivo sucinto do descarte."
      }
    ]
  }
}
```
