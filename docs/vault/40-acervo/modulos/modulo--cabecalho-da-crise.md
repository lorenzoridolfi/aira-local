---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "cabecalho-da-crise"
componente: "cabecalho-da-crise"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/cabecalho-da-crise"
---
# Cabeçalho da simulação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/cabecalho-da-crise`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `cabecalho-da-crise` · origem **orquestrador** · [[modulo|o que é um módulo]]

Manchete de impacto e a frase de contexto que a expande.

| | |
|---|---|
| componente (registro do front) | `cabecalho-da-crise` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `titulo`, `contexto_uma_linha` |
| em uso por | [[readout-crisis-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] |

## Contrato

```json
{
  "titulo": "Manchete de impacto: uma frase forte que resume o cenário e a deliberação do comitê (não repita a pergunta literal).",
  "contexto_uma_linha": "Uma frase explicativa curta que expande a manchete."
}
```
