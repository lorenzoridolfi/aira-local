---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "cartoes-de-oportunidade"
componente: "cartoes-de-oportunidade"
origem: "metodo"
modes: ["synthesis", "convergence"]
requer: ["criterios-de-priorizacao"]
fonte: "library/visual-artifacts/modulos/cartoes-de-oportunidade"
---
# Cards de oportunidade

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/cartoes-de-oportunidade`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `cartoes-de-oportunidade` · origem **método** · [[modulo|o que é um módulo]]

Um card por conceito priorizado: síntese, justificativa, maturidade, sizing, próximo passo, notas por lente e parceiro sugerido.

| | |
|---|---|
| componente (registro do front) | `cartoes-de-oportunidade` |
| modos em que o dado nasce | `synthesis`, `convergence` |
| requer | [[modulo--criterios-de-priorizacao|Critérios de priorização]] |
| contrato | `conceitos` |
| em uso por | [[readout-opportunity-committee.html]] |
| regras declaradas | `premissa-fecha` em `conceitos[].sizing` (aviso), `cifra-sem-tag` em `conceitos[].sizing` (aviso) |
| reconcilia (em Python) | `_reconcile_conceitos`, `_ensure_parity` |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--clustering-de-ideias|Comitê de Oportunidades · clustering-de-ideias]], [[opportunity-committee--refinamento-e-viabilidade|Comitê de Oportunidades · refinamento-e-viabilidade]], [[opportunity-committee--priorizacao|Comitê de Oportunidades · priorizacao]] |
| requerido por | [[modulo--riscos-por-oportunidade|Riscos por oportunidade]] |
| gerado por (`gera:` do método) | [[concept-card]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "premissa-fecha",
      "caminho": "conceitos[].sizing",
      "nome": "nome"
    },
    {
      "regra": "cifra-sem-tag",
      "caminho": "conceitos[].sizing",
      "nome": "nome"
    }
  ],
  "conceitos": [
    {
      "nome": "Nome curto do conceito.",
      "conceito": "A síntese unificada da oportunidade (herdada e aprofundada desde o clustering, fase 3) em 2 a 4 frases — o que a organização efetivamente construiria, não uma lista de mecanismos do cluster.",
      "justificativa": "Por que este conceito tem mérito — ou por que lidera/perde posição.",
      "maturidade": "Estágio: exploratório, validável ou pronto para piloto.",
      "sizing": "Tamanho de oportunidade estimado (TAM-SAM-SOM ou bottom-up) com a premissa central.",
      "proximo_passo": "A próxima ação concreta para avançar este conceito.",
      "score": 42,
      "rank": 1,
      "impacto": 80,
      "esforco": 35,
      "lentes": {
        "setorial": 4,
        "cliente": 4,
        "crescimento": 5,
        "viabilidade": 3,
        "parceria": 4,
        "regulatoria": 2
      },
      "parceiro_sugerido": "Nome do parceiro e modelo de parceria, ou 'nenhum parceiro necessário' quando a lente de Parceria concluir que o conceito não depende de parceria."
    }
  ]
}
```
