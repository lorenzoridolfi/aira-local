---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "enquadramento-da-crise"
componente: "enquadramento-da-crise"
origem: "orquestrador"
modes: ["opening"]
fonte: "library/visual-artifacts/modulos/enquadramento-da-crise"
---
# Enquadramento do cenário

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/enquadramento-da-crise`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `enquadramento-da-crise` · origem **orquestrador** · [[modulo|o que é um módulo]]

O cenário como o usuário o trouxe, a preocupação central e o recorte autorado na orquestração.

| | |
|---|---|
| componente (registro do front) | `enquadramento-da-crise` |
| modos em que o dado nasce | `opening` |
| requer | — |
| contrato | `cenario.cenario_original`, `cenario.preocupacao_central`, `cenario.reenquadramento` |
| em uso por | [[readout-crisis-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] |
| alimentado por (`blocos_do_entregavel`) | [[comite-de-crise-comportamento-do-consumidor--enquadramento-do-cenario|Comitê de Crise: Sentimento do Consumidor · enquadramento-do-cenario]], [[comite-de-crise-pensadores--enquadramento-do-cenario|Comitê de Crise: Visão Estratégica · enquadramento-do-cenario]], [[comite-de-crise-risco--enquadramento-do-cenario|Comitê de Crise: Cenários e Risco · enquadramento-do-cenario]], [[simulacao-de-impactos--enquadramento-do-cenario|Simulação de Impactos · enquadramento-do-cenario]] |

## Contrato

```json
{
  "cenario": {
    "cenario_original": "O cenário fictício de futuro exatamente como o usuário o trouxe.",
    "preocupacao_central": "O que mais preocupa o usuário neste cenário (resposta do segundo turno do enquadramento).",
    "reenquadramento": "O recorte específico do cenário autorado na orquestração (um parágrafo, até 100 palavras)."
  }
}
```
