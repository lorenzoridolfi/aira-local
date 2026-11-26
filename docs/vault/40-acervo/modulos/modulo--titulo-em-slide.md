---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "titulo-em-slide"
componente: "titulo-em-slide"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/titulo-em-slide"
---
# Título em slide

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/titulo-em-slide`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `titulo-em-slide` · origem **orquestrador** · [[modulo|o que é um módulo]]

O action title de um slide de conteúdo e a linha que lê o componente do template abaixo dele. Um bloco só para todos os slides: o texto mora numa lista indexada pelo valor do slide.

| | |
|---|---|
| componente (registro do front) | `titulo-em-slide` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `apresentacao.slides` |
| em uso por | [[readout-opportunity-committee.html]] |

## Contrato

```json
{
  "apresentacao": {
    "slides": [
      {
        "valor": "o valor do slide, exatamente como a lista de slides desta chamada o nomeia; uma entrada por slide, sem repetir e sem inventar valor que não esteja na lista.",
        "titulo": "Action title de até 12 palavras que AFIRMA uma conclusão, com verbo, e não rotula o tema: quem lê só o título entende o argumento. Sem travessão. Aqui: a conclusão que o componente deste slide prova.",
        "leitura": "Uma frase de até 20 palavras que lê o componente abaixo do título: o que ele mostra e por quê."
      }
    ]
  }
}
```
