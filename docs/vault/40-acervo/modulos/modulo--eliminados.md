---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "eliminados"
componente: "eliminados"
origem: "metodo"
modes: ["convergence"]
fonte: "library/visual-artifacts/modulos/eliminados"
---
# Descartados fora do mapa

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/eliminados`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `eliminados` · origem **método** · [[modulo|o que é um módulo]]

Conceitos eliminados antes da matriz por violação regulatória crítica, com o motivo.

| | |
|---|---|
| componente (registro do front) | `eliminados` |
| modos em que o dado nasce | `convergence` |
| requer | — |
| contrato | `decisao.eliminados` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--priorizacao|Comitê de Oportunidades · priorizacao]] |
| gerado por (`gera:` do método) | [[decision-matrix]] |

## Contrato

```json
{
  "decisao": {
    "eliminados": [
      {
        "conceito": "Nome do conceito eliminado antes da matriz.",
        "motivo": "Violação regulatória crítica sem mitigação, apontada pela lente Regulatória."
      }
    ]
  }
}
```
