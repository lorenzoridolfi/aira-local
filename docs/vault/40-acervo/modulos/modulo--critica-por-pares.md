---
tipo: "modulo"
tags: ["acervo/modulo", "origem/sistema"]
slug: "critica-por-pares"
componente: "critica-por-pares"
origem: "sistema"
modes: ["critique"]
fonte: "library/visual-artifacts/modulos/critica-por-pares"
---
# Crítica por pares

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/critica-por-pares`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `critica-por-pares` · origem **sistema** · [[modulo|o que é um módulo]]

O resumo da crítica cega e a crítica mais afiada de cada lente, atribuída.

| | |
|---|---|
| componente (registro do front) | `critica-por-pares` |
| modos em que o dado nasce | `critique` |
| requer | — |
| contrato | `bastidores.critica_resumida`, `bastidores.critica_por_participante` |
| em uso por | [[readout-ideation-workshop.html]] |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--critica-por-pares|Sprint de conceito · critica-por-pares]] |

## Contrato

```json
{
  "bastidores": {
    "critica_resumida": "Resumo da crítica cega por pares.",
    "critica_por_participante": [
      {
        "nome": "Nome do participante",
        "critica": "A crítica mais afiada dessa lente (ponto cego/risco que ela levantou)."
      }
    ]
  }
}
```
