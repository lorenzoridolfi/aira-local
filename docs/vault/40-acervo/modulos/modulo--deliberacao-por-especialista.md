---
tipo: "modulo"
tags: ["acervo/modulo", "origem/sistema"]
slug: "deliberacao-por-especialista"
componente: "deliberacao-por-especialista"
origem: "sistema"
modes: ["inquiry", "divergence"]
fonte: "library/visual-artifacts/modulos/deliberacao-por-especialista"
---
# Deliberação por especialista

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/deliberacao-por-especialista`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `deliberacao-por-especialista` · origem **sistema** · [[modulo|o que é um módulo]]

Uma linha por especialista do painel: impactos, efeitos e recomendações na cadeia causal do futures wheel.

| | |
|---|---|
| componente (registro do front) | `deliberacao-por-especialista` |
| modos em que o dado nasce | `inquiry`, `divergence` |
| requer | — |
| contrato | `matriz_impacto` |
| em uso por | [[readout-crisis-committee.html]] |
| reconcilia (em Python) | `_matriz_parity_defect`, `_ensure_matriz_parity` |
| escolhido por (`entregavel.modulos`) | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] |
| alimentado por (`blocos_do_entregavel`) | [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Comitê de Crise: Sentimento do Consumidor · deliberacao-do-comite]], [[comite-de-crise-pensadores--deliberacao-do-comite|Comitê de Crise: Visão Estratégica · deliberacao-do-comite]], [[comite-de-crise-risco--deliberacao-do-comite|Comitê de Crise: Cenários e Risco · deliberacao-do-comite]], [[simulacao-de-impactos--deliberacao-do-comite|Simulação de Impactos · deliberacao-do-comite]] |
| requerido por | [[modulo--leitura-transversal|Leitura transversal]], [[modulo--mapa-de-impactos|Mapa de impactos]] |

## Contrato

```json
{
  "matriz_impacto": [
    {
      "especialista": "Nome do especialista do painel.",
      "lente": "A lente do especialista, em poucas palavras.",
      "impactos": [
        "Um item de impacto na área do especialista (máximo 4 itens curtos)."
      ],
      "efeitos": [
        "Um item de efeito ou desdobramento (máximo 4 itens curtos)."
      ],
      "recomendacoes": [
        "Um item de recomendação acionável (máximo 4 itens curtos)."
      ]
    }
  ]
}
```
