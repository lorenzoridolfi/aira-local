---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "enquadramento"
componente: "enquadramento"
origem: "metodo"
modes: ["opening", "inquiry"]
fonte: "library/visual-artifacts/modulos/enquadramento"
---
# Reenquadramento do desafio

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/enquadramento`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `enquadramento` · origem **método** · [[modulo|o que é um módulo]]

O desafio qualificado, o 'Como podemos' que a leitura setorial produziu e o contexto de mercado.

| | |
|---|---|
| componente (registro do front) | `enquadramento` |
| modos em que o dado nasce | `opening`, `inquiry` |
| requer | — |
| contrato | `brief.desafio_qualificado`, `brief.como_podemos`, `brief.contexto_de_mercado` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--setup-e-enquadramento|Comitê de Oportunidades · setup-e-enquadramento]], [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Comitê de Oportunidades · leitura-setorial-e-voz-do-cliente]] |
| gerado por (`gera:` do método) | [[how-might-we]], [[problem-definition]] |

## Contrato

```json
{
  "brief": {
    "desafio_qualificado": "O desafio estratégico reescrito com precisão após a leitura setorial — o que se decide e por quê.",
    "como_podemos": "Uma frase 'Como podemos…' que reenquadra o desafio a partir do que as lentes revelaram: curta, fechada o suficiente para ser acionável e aberta o suficiente para permitir ideação.",
    "contexto_de_mercado": "Síntese do ambiente: players, movimentos competitivos recentes e o contexto regulatório de referência (BCB, PIX, Open Finance)."
  }
}
```
