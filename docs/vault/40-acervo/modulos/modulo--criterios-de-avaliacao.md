---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "criterios-de-avaliacao"
componente: "criterios-de-avaliacao"
origem: "metodo"
modes: ["inquiry", "opening"]
fonte: "library/visual-artifacts/modulos/criterios-de-avaliacao"
---
# Critérios de avaliação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/criterios-de-avaliacao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `criterios-de-avaliacao` · origem **método** · [[modulo|o que é um módulo]]

Os critérios-guia da matriz de decisão.

| | |
|---|---|
| componente (registro do front) | `criterios-de-avaliacao` |
| modos em que o dado nasce | `inquiry`, `opening` |
| requer | — |
| contrato | `decisao.criterios` |
| em uso por | [[readout-ideation-workshop.html]] |
| regras declaradas | `todos-ou-nenhum` em `decisao.criterios[].peso` (dente matriz) |
| escolhido por (`entregavel.modulos`) | [[innovation-crew-v3|Sprint de conceito]] |
| alimentado por (`blocos_do_entregavel`) | [[innovation-crew-v3--decidir|Sprint de conceito · decidir]] |
| requerido por | [[modulo--matriz-de-decisao|Matriz de decisão]] |
| gerado por (`gera:` do método) | [[guiding-criteria]] |

## Contrato

```json
{
  "_regras": [
    {
      "regra": "todos-ou-nenhum",
      "dente": "matriz",
      "caminho": "decisao.criterios[].peso",
      "tipo": "numero",
      "mensagem": "pesos dos critérios parcialmente numéricos"
    }
  ],
  "decisao": {
    "criterios": [
      {
        "nome": "Critério"
      }
    ]
  }
}
```
