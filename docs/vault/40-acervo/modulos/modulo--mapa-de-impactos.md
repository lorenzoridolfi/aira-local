---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "mapa-de-impactos"
componente: "mapa-de-impactos"
origem: "orquestrador"
modes: ["synthesis"]
requer: ["deliberacao-por-especialista"]
fonte: "library/visual-artifacts/modulos/mapa-de-impactos"
---
# Mapa de impactos

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/mapa-de-impactos`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `mapa-de-impactos` · origem **orquestrador** · [[modulo|o que é um módulo]]

De 5 a 8 impactos priorizados, classificados em horizonte × severidade com probabilidade.

| | |
|---|---|
| componente (registro do front) | `mapa-de-impactos` |
| modos em que o dado nasce | `synthesis` |
| requer | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] |
| contrato | `mapa_impactos` |
| em uso por | [[readout-crisis-committee.html]] |
| regras declaradas | `cardinalidade` em `mapa_impactos[]` (dente mapa), `enum` em `mapa_impactos[]` (dente mapa) |
| escolhido por (`entregavel.modulos`) | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] |
| requerido por | [[modulo--recomendacao-estrategica|Recomendação estratégica]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "cardinalidade",
      "dente": "mapa",
      "caminho": "mapa_impactos[]",
      "min": 5,
      "max": 8,
      "mensagem": "mapa de impactos com {n} item(ns) — o contrato exige de 5 a 8"
    },
    {
      "regra": "enum",
      "dente": "mapa",
      "caminho": "mapa_impactos[]",
      "nome": "area",
      "exige": true,
      "campos": {
        "horizonte": [
          "imediato",
          "curto prazo",
          "medio-longo prazo"
        ],
        "severidade": [
          "alta",
          "media",
          "baixa"
        ],
        "probabilidade": [
          "alta",
          "media",
          "baixa"
        ]
      },
      "mensagem_agregada": "impacto(s) sem horizonte/severidade/probabilidade classificáveis nos enums da grade: {itens}",
      "maximo_itens": 4
    }
  ],
  "mapa_impactos": [
    {
      "area": "De 5 a 8 impactos priorizados no total, destilados da deliberação. Área ou dimensão afetada dentro do domínio da lente (produto, processo, segmento, linha de P&L).",
      "descricao": "1-2 frases específicas ao cenário simulado, nomeando o produto, processo ou segmento real afetado.",
      "horizonte": "Quando o impacto se materializa. É um JULGAMENTO da síntese, não um dado a extrair dos registros: todo impacto tem horizonte, nunca deixe em branco nem 'não disponível'. Escreva só o rótulo: imediato | curto prazo | medio-longo prazo",
      "severidade": "Gravidade do impacto. É um JULGAMENTO da síntese, não um dado a extrair dos registros: todo impacto tem severidade, nunca deixe em branco nem 'não disponível'. Escreva só o rótulo, sem grau intermediário nem qualificação: alta | media | baixa",
      "probabilidade": "Confiança da simulação neste impacto. É um JULGAMENTO da síntese, não um dado a extrair dos registros: nunca deixe em branco nem 'não disponível'. Escreva só o rótulo, sem grau intermediário nem qualificação: alta | media | baixa",
      "acao_dependencia": "O que precisa acontecer a seguir e de qual área depende."
    }
  ]
}
```
