---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "veredito-em-slide"
componente: "veredito-em-slide"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/veredito-em-slide"
---
# Veredito em slide

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/veredito-em-slide`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `veredito-em-slide` · origem **orquestrador** · [[modulo|o que é um módulo]]

A decisão em uma afirmação: o action title que diz o que fazer, uma linha de racional e o nome da vencedora.

| | |
|---|---|
| componente (registro do front) | `veredito-em-slide` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `apresentacao.veredito` |
| em uso por | [[readout-opportunity-committee.html]] |

## Contrato

```json
{
  "apresentacao": {
    "veredito": {
      "titulo": "Action title de até 12 palavras que AFIRMA uma conclusão, com verbo, e não rotula o tema: quem lê só o título entende o argumento. Sem travessão. Aqui: o que a organização deve fazer, a decisão do comitê.",
      "racional": "Uma frase de até 25 palavras com o argumento que decidiu: o mecanismo e a vantagem que fizeram esta oportunidade vencer.",
      "vencedora": "O nome exato do conceito recomendado, com a mesma grafia da matriz de priorização."
    }
  }
}
```
