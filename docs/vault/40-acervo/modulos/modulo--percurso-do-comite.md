---
tipo: "modulo"
tags: ["acervo/modulo", "origem/sistema"]
slug: "percurso-do-comite"
componente: "percurso-do-comite"
origem: "sistema"
modes: ["synthesis"]
fonte: "library/visual-artifacts/modulos/percurso-do-comite"
---
# Percurso do comitê

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/percurso-do-comite`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `percurso-do-comite` · origem **sistema** · [[modulo|o que é um módulo]]

O que cada fase descobriu, narrado para quem não esteve na sessão.

| | |
|---|---|
| componente (registro do front) | `percurso-do-comite` |
| modos em que o dado nasce | `synthesis` |
| requer | — |
| contrato | `bastidores.leitura_setorial`, `bastidores.voz_cliente`, `bastidores.inventario_conceitos`, `bastidores.pressao`, `bastidores.viabilidade`, `bastidores.parcerias` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Comitê de Oportunidades · leitura-setorial-e-voz-do-cliente]], [[opportunity-committee--geracao-de-ideias|Comitê de Oportunidades · geracao-de-ideias]], [[opportunity-committee--refinamento-e-viabilidade|Comitê de Oportunidades · refinamento-e-viabilidade]] |

## Contrato

```json
{
  "bastidores": {
    "leitura_setorial": "Resumo da leitura setorial e do contexto competitivo.",
    "voz_cliente": "Resumo dos grupos-alvo e dores identificados.",
    "inventario_conceitos": "Resumo do inventário de conceitos gerados, por participante.",
    "pressao": "Resumo do desenvolvimento e pressão por lente sobre os conceitos, com nível de risco e mitigação por conceito.",
    "viabilidade": "Resumo da análise de viabilidade (sizing e modelos).",
    "parcerias": "Resumo do mapeamento de parceiros potenciais e modelos de parceria avaliados."
  }
}
```
