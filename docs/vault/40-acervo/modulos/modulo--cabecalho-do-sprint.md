---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "cabecalho-do-sprint"
componente: "cabecalho-do-sprint"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/cabecalho-do-sprint"
---
# Cabeçalho do sprint

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/cabecalho-do-sprint`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `cabecalho-do-sprint` · origem **orquestrador** · [[modulo|o que é um módulo]]

Título do sprint e a pergunta de abertura validada no reenquadramento.

| | |
|---|---|
| componente (registro do front) | `cabecalho-do-sprint` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `titulo`, `pergunta_de_abertura` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--reenquadramento|Squad de Inteligência Estratégica Claro · reenquadramento]] |

## Contrato

```json
{
  "titulo": "Título curto do sprint (4 a 8 palavras). Nomeie o tema; não repita a pergunta literal.",
  "pergunta_de_abertura": "A pergunta de abertura validada no reenquadramento (formato 'Como podemos...?'), exatamente como guiou a divergência."
}
```
