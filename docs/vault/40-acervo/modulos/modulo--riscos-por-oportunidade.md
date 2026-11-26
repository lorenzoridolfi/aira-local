---
tipo: "modulo"
tags: ["acervo/modulo", "origem/metodo"]
slug: "riscos-por-oportunidade"
componente: "riscos-por-oportunidade"
origem: "metodo"
modes: ["inquiry", "critique", "convergence"]
requer: ["cartoes-de-oportunidade"]
fonte: "library/visual-artifacts/modulos/riscos-por-oportunidade"
---
# Riscos por oportunidade

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/modulos/riscos-por-oportunidade`.
> Não edite esta nota — edite a fonte e regenere.

**Módulo do entregável** `riscos-por-oportunidade` · origem **método** · [[modulo|o que é um módulo]]

Risco regulatório, de mercado e técnico por conceito, com nível e mitigação, mais as premissas críticas declaradas.

| | |
|---|---|
| componente (registro do front) | `riscos-por-oportunidade` |
| modos em que o dado nasce | `inquiry`, `critique`, `convergence` |
| requer | [[modulo--cartoes-de-oportunidade|Cards de oportunidade]] |
| contrato | `riscos.por_conceito`, `riscos.premissas_criticas` |
| em uso por | [[readout-opportunity-committee.html]] |
| escolhido por (`entregavel.modulos`) | [[opportunity-committee|Comitê de Oportunidades]] |
| alimentado por (`blocos_do_entregavel`) | [[opportunity-committee--refinamento-e-viabilidade|Comitê de Oportunidades · refinamento-e-viabilidade]] |
| gerado por (`gera:` do método) | [[risk-matrix]] |

## Contrato

```json
{
  "riscos": {
    "por_conceito": [
      {
        "conceito": "Nome do conceito avaliado.",
        "regulatorio": "Risco regulatório concreto (restrição que bloqueia, obrigação que exige redesenho) — herdado da lente Regulatória do analista de risco.",
        "mercado": "Risco de mercado/competitivo (incumbente que copia, adoção fraca).",
        "tecnico": "Risco técnico/operacional que pesa no custo de entrega — herdado da lente de Viabilidade (o Analista de Mercado, que registra risco de execução e monetização no refinamento).",
        "nivel": "alto",
        "mitigacao": "Mitigação sugerida — 'isso seria mitigado se…'."
      }
    ],
    "premissas_criticas": [
      "Premissa declarada por um agente em substituição a dado de dossier ausente."
    ]
  }
}
```
