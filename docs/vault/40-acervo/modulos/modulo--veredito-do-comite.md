---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "veredito-do-comite"
componente: "veredito-do-comite"
origem: "orquestrador"
modes: ["synthesis"]
requer: ["matriz-de-priorizacao"]
fonte: "library/visual-artifacts/modulos/veredito-do-comite"
---
# Veredito do comitê

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/veredito-do-comite`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `veredito-do-comite` · origem **orquestrador** · [[modulo|o que é um módulo]]

A recomendação executiva, o racional, a primeira ação com o critério de sucesso, e quem avança.

| | |
|---|---|
| componente (registro do front) | `veredito-do-comite` |
| modos em que o dado nasce | `synthesis` |
| requer | [[modulo--matriz-de-priorizacao|Matriz de priorização]] |
| contrato | `recomendacao.principal`, `recomendacao.racional`, `recomendacao.primeira_acao`, `recomendacao.criterio_de_sucesso`, `recomendacao.recomendados` |
| em uso por | [[readout-opportunity-committee.html]] |
| reconcilia (em Python) | `_reconcile_recomendacao` |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--sintese-executiva|Comitê de Oportunidades · sintese-executiva]] |

## Contrato

```json
{
  "_opcionais": [
    "recomendacao.recomendados.condicao"
  ],
  "recomendacao": {
    "principal": "A oportunidade escolhida, o que ela é na prática e por que começar por ela agora.",
    "racional": "O argumento que sustenta a escolha: mecanismo, vantagem que decidiu e riscos que carrega.",
    "primeira_acao": {
      "acao": "A única ação concreta que destrava o conceito vencedor agora.",
      "responsavel": "Papel ou área responsável (ex.: 'Diretoria de Produtos Digitais'), nunca pessoa inventada.",
      "recursos": "Recursos que a organização JÁ tem e que essa ação usa; nunca orçamento novo, prazo ou investimento."
    },
    "criterio_de_sucesso": {
      "hipotese": "A hipótese central que a primeira ação coloca à prova.",
      "o_que_medir": "A métrica observável que decide a hipótese (ex.: conversão sobre elegíveis acionados).",
      "comparado_a": "A referência contra a qual medir (ex.: o CRM atual da organização no mesmo público).",
      "direcao": "Para que lado o resultado prova a tese, sem número, meta ou prazo."
    },
    "recomendados": [
      {
        "conceito": "Conceito a avançar.",
        "condicao": "Condição/contingência de investimento, se houver."
      }
    ]
  }
}
```
