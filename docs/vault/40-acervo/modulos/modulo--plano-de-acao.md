---
tipo: "modulo"
tags: ["acervo/modulo", "origem/orquestrador"]
slug: "plano-de-acao"
componente: "plano-de-acao"
origem: "orquestrador"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/plano-de-acao"
---
# Plano de ação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/plano-de-acao`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `plano-de-acao` · origem **orquestrador** · [[modulo|o que é um módulo]]

Uma linha por conceito recomendado: ação, responsável e parceiro.

| | |
|---|---|
| componente (registro do front) | `plano-de-acao` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `recomendacao.plano_de_acao` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--sintese-executiva|Comitê de Oportunidades · sintese-executiva]] |

## Contrato

```json
{
  "_opcionais": [
    "recomendacao.plano_de_acao.parceiro"
  ],
  "recomendacao": {
    "plano_de_acao": [
      {
        "oportunidade": "Nome do conceito.",
        "acao": "Ação concreta de próximo passo.",
        "responsavel": "Responsável sugerido: papel ou área (ex.: 'Diretoria de Produtos Digitais'), nunca pessoa inventada.",
        "parceiro": "Parceiro envolvido, se houver, ou 'não aplicável'."
      }
    ]
  }
}
```
