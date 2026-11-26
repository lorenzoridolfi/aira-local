---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "plano-de-teste"
componente: "plano-de-teste"
origem: "metodo"
modes: ["inquiry"]
fonte: "library/visual-artifacts/modulos/plano-de-teste"
---
# Plano de teste

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/plano-de-teste`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `plano-de-teste` · origem **método** · [[modulo|o que é um módulo]]

A hipótese falsificável, o formato do teste, com quem, o que medir, responsáveis, recursos e riscos de adoção.

| | |
|---|---|
| componente (registro do front) | `plano-de-teste` |
| modos em que o dado nasce | `inquiry` |
| requer | — |
| contrato | `plano.hipotese_central`, `plano.formato_teste`, `plano.com_quem`, `plano.o_que_medir`, `plano.responsaveis`, `plano.recursos`, `plano.riscos_adocao` |
| em uso por | [[readout-ideation-workshop.html]] |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--planejar-o-teste|Sprint de conceito · planejar-o-teste]] |
| gerado por (`gera:` do método) | [[prototype-testing-plan]] |

## Contrato

```json
{
  "plano": {
    "hipotese_central": "Acreditamos que [ação] para [grupo-alvo] vai gerar [resultado mensurável]; saberemos que erramos se [sinal/limiar concreto].",
    "formato_teste": "O formato mais barato e rápido de testar (protótipo de papel, carta-teste, piloto).",
    "com_quem": "Com quem testar: perfil e quantidade.",
    "o_que_medir": "O sinal concreto que diz se a hipótese se sustenta.",
    "responsaveis": [
      {
        "quem": "Papel ou pessoa",
        "o_que": "A parte do plano que essa pessoa toca."
      }
    ],
    "recursos": [
      "Recurso necessário para rodar o teste."
    ],
    "riscos_adocao": [
      "Risco que pode travar a adoção da solução."
    ]
  }
}
```
