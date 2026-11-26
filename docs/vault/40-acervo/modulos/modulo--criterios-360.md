---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "criterios-360"
componente: "criterios-360"
origem: "metodo"
modes: ["inquiry", "opening"]
fonte: "library/visual-artifacts/modulos/criterios-360"
---
# Critérios da avaliação 360º

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/criterios-360`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `criterios-360` · origem **método** · [[modulo|o que é um módulo]]

Um critério por lente avaliadora da matriz 360º.

| | |
|---|---|
| componente (registro do front) | `criterios-360` |
| modos em que o dado nasce | `inquiry`, `opening` |
| requer | — |
| contrato | `decisao.criterios` |
| em uso por | [[readout-concept-ideation-sprint.html]] |
| regras declaradas | `todos-ou-nenhum` em `decisao.criterios[].peso` (dente matriz) |
| escolhido por (`entregavel.modulos`) | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] |
| alimentado por (`blocos_do_entregavel`) | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Squad de Inteligência Estratégica Claro · priorizacao-matriz-360o]] |
| requerido por | [[modulo--matriz-360|Matriz de priorização 360º]] |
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
        "nome": "Nome do critério da matriz 360º (um por lente avaliadora)"
      }
    ]
  }
}
```
