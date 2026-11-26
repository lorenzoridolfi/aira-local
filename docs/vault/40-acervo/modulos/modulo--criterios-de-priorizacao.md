---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "criterios-de-priorizacao"
componente: "criterios-de-priorizacao"
origem: "metodo"
modes: ["inquiry", "opening"]
fonte: "library/visual-artifacts/modulos/criterios-de-priorizacao"
---
# Critérios de priorização

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/criterios-de-priorizacao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `criterios-de-priorizacao` · origem **método** · [[modulo|o que é um módulo]]

As seis lentes canônicas do comitê, na ordem que a receita pede ao modelo.

| | |
|---|---|
| componente (registro do front) | `criterios-de-priorizacao` |
| modos em que o dado nasce | `inquiry`, `opening` |
| requer | — |
| contrato | `decisao.criterios` |
| em uso por | [[readout-opportunity-committee.html]] |
| regras declaradas | `todos-ou-nenhum` em `decisao.criterios[].peso` (dente matriz) |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--priorizacao|Comitê de Oportunidades · priorizacao]] |
| requerido por | [[modulo--cartoes-de-oportunidade|Cards de oportunidade]], [[modulo--matriz-de-priorizacao|Matriz de priorização]] |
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
        "nome": "Setorial"
      },
      {
        "nome": "Cliente"
      },
      {
        "nome": "Crescimento"
      },
      {
        "nome": "Viabilidade"
      },
      {
        "nome": "Parceria"
      },
      {
        "nome": "Regulatória"
      }
    ]
  }
}
```
