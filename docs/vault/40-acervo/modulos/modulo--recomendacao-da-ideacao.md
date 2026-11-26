---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "recomendacao-da-ideacao"
componente: "recomendacao-da-ideacao"
origem: "orquestrador"
modes: ["synthesis"]
requer: ["ranking-de-ideias"]
fonte: "library/visual-artifacts/modulos/recomendacao-da-ideacao"
---
# Recomendação da ideação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/recomendacao-da-ideacao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `recomendacao-da-ideacao` · origem **orquestrador** · [[modulo|o que é um módulo]]

O conceito vencedor com racional e primeira ação, e a síntese: convergências, divergências, pontos cegos e critérios de sucesso.

| | |
|---|---|
| componente (registro do front) | `recomendacao-da-ideacao` |
| modos em que o dado nasce | `synthesis` |
| requer | [[modulo--ranking-de-ideias|Ranking das ideias]] |
| contrato | `sintese.concordancias`, `sintese.divergencias`, `sintese.pontos_cegos`, `sintese.nome_da_recomendacao`, `sintese.descricao_recomendacao`, `sintese.racional`, `sintese.primeira_acao` |
| em uso por | [[readout-ideation-workshop.html]] |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--sintese-e-readout|Sprint de conceito · sintese-e-readout]] |

## Contrato

```json
{
  "sintese": {
    "concordancias": "Onde a equipe concorda.",
    "divergencias": "Onde diverge.",
    "pontos_cegos": "Pontos cegos capturados.",
    "nome_da_recomendacao": "Título curto da ideia/conceito vencedor.",
    "descricao_recomendacao": "Descrição concreta do conceito.",
    "racional": "Por que esse venceu.",
    "primeira_acao": "A próxima ação concreta (o teste mais barato)."
  }
}
```
