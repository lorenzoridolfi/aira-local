---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "recomendacao-estrategica"
componente: "recomendacao-estrategica"
origem: "orquestrador"
modes: ["synthesis"]
requer: ["mapa-de-impactos"]
fonte: "library/visual-artifacts/modulos/recomendacao-estrategica"
---
# Recomendação estratégica

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/recomendacao-estrategica`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `recomendacao-estrategica` · origem **orquestrador** · [[modulo|o que é um módulo]]

A postura, a síntese executiva, as 3 a 5 ações prioritárias, o custo de inação e a confiança.

| | |
|---|---|
| componente (registro do front) | `recomendacao-estrategica` |
| modos em que o dado nasce | `synthesis` |
| requer | [[modulo--mapa-de-impactos|Mapa de impactos]] |
| contrato | `recomendacao_estrategica.postura`, `recomendacao_estrategica.sintese_executiva`, `recomendacao_estrategica.acoes_prioritarias`, `recomendacao_estrategica.custo_de_inacao`, `recomendacao_estrategica.confianca` |
| em uso por | [[readout-crisis-committee.html]] |
| regras declaradas | `enum` em `recomendacao_estrategica` (dente mapa), `cardinalidade` em `recomendacao_estrategica.acoes_prioritarias[]` (dente mapa), `obrigatorios` em `recomendacao_estrategica.acoes_prioritarias[]` (dente mapa) |
| escolhido por (`entregavel.modulos`) | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "enum",
      "dente": "mapa",
      "caminho": "recomendacao_estrategica",
      "comparacao": "exata",
      "campos": {
        "postura": [
          "Proativa",
          "Defensiva-Preventiva",
          "Monitoramento"
        ]
      },
      "mensagem": "postura «{valor}» fora do enum ({opcoes})"
    },
    {
      "regra": "cardinalidade",
      "dente": "mapa",
      "caminho": "recomendacao_estrategica.acoes_prioritarias[]",
      "min": 3,
      "max": 5,
      "mensagem": "{n} ação(ões) prioritárias — o contrato exige de 3 a 5"
    },
    {
      "regra": "obrigatorios",
      "dente": "mapa",
      "caminho": "recomendacao_estrategica.acoes_prioritarias[]",
      "campos": [
        "acao",
        "responsavel",
        "prazo",
        "esforco"
      ],
      "mensagem": "{n} ação(ões) sem ação/responsável/prazo/esforço preenchidos"
    }
  ],
  "recomendacao_estrategica": {
    "postura": "A postura recomendada diante do cenário, ancorada nos impactos de maior severidade do mapa. Escreva só o rótulo, sem complemento nem parêntese: Proativa | Defensiva-Preventiva | Monitoramento",
    "sintese_executiva": "2-3 frases que justificam a postura citando os impactos de MAIOR severidade do mapa de impactos.",
    "acoes_prioritarias": [
      {
        "acao": "De 3 a 5 ações no total. Ação concreta e priorizada, ligada a um impacto do mapa ou a uma recomendação da matriz.",
        "responsavel": "Área ou papel responsável sugerido (ex.: 'Diretoria de Produtos Digitais'), nunca pessoa inventada.",
        "prazo": "Prazo sugerido para a ação.",
        "esforco": "Escreva só o rótulo, sem grau intermediário: Baixo | Médio | Alto"
      }
    ],
    "custo_de_inacao": "O que acontece se nada for feito. Quantifique sempre que a deliberação der base numérica (valor, faixa de perda, percentual, prazo regulatório), citando a tag [fonte:] ou [premissa:] de origem; sem base numérica nos registros, descreva o mecanismo concreto da perda — nunca uma frase genérica de urgência.",
    "confianca": "Nível de certeza da recomendação. Escreva só o rótulo: Alta | Média | Baixa"
  }
}
```
