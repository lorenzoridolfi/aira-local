---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "ideias-por-lente"
componente: "ideias-por-lente"
origem: "metodo"
modes: ["divergence"]
fonte: "library/visual-artifacts/modulos/ideias-por-lente"
---
# Ideias por lente

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/ideias-por-lente`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `ideias-por-lente` · origem **método** · [[modulo|o que é um módulo]]

As ideias concretas que cada participante gerou na divergência.

| | |
|---|---|
| componente (registro do front) | `ideias-por-lente` |
| modos em que o dado nasce | `divergence` |
| requer | — |
| contrato | `bastidores.ideias_por_participante` |
| em uso por | [[readout-ideation-workshop.html]] |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--gerar-ideias|Sprint de conceito · gerar-ideias]] |
| gerado por (`gera:` do método) | [[brainstorming]] |

## Contrato

```json
{
  "bastidores": {
    "ideias_por_participante": [
      {
        "nome": "Nome do participante",
        "ideias": [
          "Ideia 1",
          "Ideia 2"
        ]
      }
    ]
  }
}
```
