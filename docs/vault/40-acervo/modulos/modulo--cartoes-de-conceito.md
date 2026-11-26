---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "cartoes-de-conceito"
componente: "cartoes-de-conceito"
origem: "metodo"
modes: ["synthesis", "convergence"]
requer: ["territorios"]
fonte: "library/visual-artifacts/modulos/cartoes-de-conceito"
---
# Cards de conceito

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/cartoes-de-conceito`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `cartoes-de-conceito` · origem **método** · [[modulo|o que é um módulo]]

Um concept card por cluster detalhado: proposta de valor, tecnologia habilitadora, lógica financeira e primeiro passo.

| | |
|---|---|
| componente (registro do front) | `cartoes-de-conceito` |
| modos em que o dado nasce | `synthesis`, `convergence` |
| requer | [[modulo--territorios|Territórios de solução]] |
| contrato | `conceitos` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| reconcilia (em Python) | `_reconcile_conceitos`, `_ensure_parity` |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--detalhamento|Squad de Inteligência Estratégica Claro · detalhamento]] |
| gerado por (`gera:` do método) | [[concept-card]] |

## Contrato

```json
{
  "conceitos": [
    {
      "nome": "Nome do concept card (um por cluster detalhado).",
      "territorio": "O território de origem do conceito.",
      "proposta_de_valor": "Para quem e qual atrito real o conceito elimina ou qual novo comportamento habilita.",
      "tecnologia_habilitadora": "A tecnologia ou dado que viabiliza o conceito (o mecanismo, não só o rótulo).",
      "logica_financeira": "Como o conceito reduz OPEX/CAPEX ou abre nova receita, com o modelo em uma frase.",
      "primeiro_passo": "O primeiro passo concreto para testar o conceito."
    }
  ]
}
```
