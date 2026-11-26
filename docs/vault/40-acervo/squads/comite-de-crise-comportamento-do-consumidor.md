---
tipo: "squad"
tags: ["acervo/squad", "ciclo/draft"]
aliases: ["Comitê de Crise: Sentimento do Consumidor"]
slug: "comite-de-crise-comportamento-do-consumidor"
ciclo_de_vida: "draft"
idioma: "pt-BR"
fases: 3
assentos: 3
fonte: "squads/comite-de-crise-comportamento-do-consumidor/squad.yaml"
---
# Comitê de Crise: Sentimento do Consumidor

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/comite-de-crise-comportamento-do-consumidor/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `comite-de-crise-comportamento-do-consumidor` · [[squad|o que é um squad]] · ciclo de vida **draft**
> Stress-test de um cenário fictício de futuro pela lente do consumidor (adoção, resistência, mudança de hábito) → manchete + matriz de impacto por especialista.

## Processo

```mermaid
flowchart LR
  f0["1. Enquadramento do cenário<br/><i>Em paralelo, sem se ver</i>"]
  f1["2. Deliberação do comitê<br/><i>Em paralelo, sem se ver</i>"]
  f2["3. Síntese: manchete + matriz de impacto + recomendação estratégica<br/><i>Convergir</i>"]
  f0 --> f1
  f1 --> f2
```

| # | Fase | Forma de interação | Quem participa | Pausa | Consolidação | Artefato |
|---|---|---|---|---|---|---|
| 1 | [[comite-de-crise-comportamento-do-consumidor--enquadramento-do-cenario|Enquadramento do cenário]] | Em paralelo, sem se ver | só o orquestrador | **Manual** (intervenção humana) | synthesize | `00-briefing` |
| 2 | [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] | Em paralelo, sem se ver | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]], [[analista-de-mercado|Analista de Mercado]] | Auto | synthesize | `01-deliberacao` |
| 3 | [[comite-de-crise-comportamento-do-consumidor--sintese-manchete-matriz-de-impacto|Síntese: manchete + matriz de impacto + recomendação estratégica]] | Convergir | só o orquestrador | Auto | synthesize | `readout` |

## Elenco
Orquestrador: **Coordenador do Comitê**

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] | Stakeholder | — | — | — |
| 2 | [[pesquisador-de-design|Pesquisador de Design]] | Especialista de domínio | — | — | — |
| 3 | [[analista-de-mercado|Analista de Mercado]] | Especialista de domínio | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-crisis-committee.html]]
- Módulos escolhidos (`entregavel.modulos`): **7** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--cartoes-de-conceito|Cards de conceito]], [[modulo--cartoes-de-oportunidade|Cards de oportunidade]], [[modulo--criterios-360|Critérios da avaliação 360º]], [[modulo--criterios-de-avaliacao|Critérios de avaliação]], [[modulo--criterios-de-priorizacao|Critérios de priorização]], [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--eliminados|Descartados fora do mapa]], [[modulo--enquadramento|Reenquadramento do desafio]], [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]], [[modulo--ideias-por-lente|Ideias por lente]], [[modulo--matriz-360|Matriz de priorização 360º]], [[modulo--matriz-de-decisao|Matriz de decisão]], [[modulo--matriz-de-priorizacao|Matriz de priorização]], [[modulo--ranking-de-conceitos|Ranking dos conceitos]], [[modulo--ranking-de-ideias|Ranking das ideias]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-da-crise|Cabeçalho da simulação]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 2 | [[modulo--enquadramento-da-crise|Enquadramento do cenário]] | orquestrador | a síntese do orquestrador | [[comite-de-crise-comportamento-do-consumidor--enquadramento-do-cenario|Enquadramento do cenário]] |
| 3 | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `inquiry`, `divergence` | [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] |
| 4 | [[modulo--leitura-transversal|Leitura transversal]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 5 | [[modulo--mapa-de-impactos|Mapa de impactos]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 6 | [[modulo--recomendacao-estrategica|Recomendação estratégica]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 7 | [[modulo--percurso-da-crise|Percurso da simulação]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `synthesis` | — (ninguém declara; o mapa medido responde) |

- Verificação: **ativa** · rubrica [[readout-crisis]] · amostras 1 · ancoragem sim · juiz herda o provider da síntese

## Contexto

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--comite-de-crise-comportamento-do-consumidor.canvas|squad--comite-de-crise-comportamento-do-consumidor]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
