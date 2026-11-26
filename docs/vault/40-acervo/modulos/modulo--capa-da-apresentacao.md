---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "capa-da-apresentacao"
componente: "capa-da-apresentacao"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/capa-da-apresentacao"
---
# Capa da apresentação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/capa-da-apresentacao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `capa-da-apresentacao` · origem **orquestrador** · [[modulo|o que é um módulo]]

O bloco de capa: o título da apresentação e uma linha que situa o desafio; a data e os experts vêm do meta.

| | |
|---|---|
| componente (registro do front) | `capa-da-apresentacao` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `apresentacao.capa` |
| em uso por | [[readout-opportunity-committee.html]] |

## Contrato

```json
{
  "apresentacao": {
    "capa": {
      "titulo": "O título da apresentação em até 8 palavras: nomeia o tema decidido (a oportunidade ou a tendência), não repete a pergunta da sessão nem o título do documento palavra por palavra.",
      "subtitulo": "Uma linha de até 14 palavras que situa o desafio para quem chega sem contexto."
    }
  }
}
```
