---
tipo: "squad"
tags: ["acervo/squad", "ciclo/published"]
aliases: ["Simulação de Impactos"]
slug: "simulacao-de-impactos"
ciclo_de_vida: "published"
idioma: "pt-BR"
fases: 3
assentos: 6
fonte: "squads/simulacao-de-impactos/squad.yaml"
---
# Simulação de Impactos

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/simulacao-de-impactos/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `simulacao-de-impactos` · [[squad|o que é um squad]] · ciclo de vida **published**
> Simula os impactos de uma decisão ou mudança de cenário regulatória, competitiva ou macroeconômica por 6 lentes complementares, entregando Mapa de Impactos + Recomendação Estratégica acionável.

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
| 1 | [[simulacao-de-impactos--enquadramento-do-cenario|Enquadramento do cenário]] | Em paralelo, sem se ver | só o orquestrador | **Manual** (intervenção humana) | synthesize | `00-briefing` |
| 2 | [[simulacao-de-impactos--deliberacao-do-comite|Deliberação do comitê]] | Em paralelo, sem se ver | [[estrategista-de-negocio|Estrategista de Negócio]], [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]], [[regulador-compliance|Regulador / Compliance]], [[analista-de-mercado|Analista de Mercado]], [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]] | Auto | synthesize | `01-deliberacao` |
| 3 | [[simulacao-de-impactos--sintese-manchete-matriz-de-impacto|Síntese: manchete + matriz de impacto + recomendação estratégica]] | Convergir | só o orquestrador | Auto | synthesize | `readout` |

## Elenco
Orquestrador: **Coordenador da Simulação**

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[estrategista-de-negocio|Estrategista de Negócio]] | Especialista de domínio | — | — | — |
| 2 | [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] | Especialista de domínio | — | — | — |
| 3 | [[regulador-compliance|Regulador / Compliance]] | Stakeholder | — | — | — |
| 4 | [[analista-de-mercado|Analista de Mercado]] | Especialista de domínio | — | — | — |
| 5 | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] | Stakeholder | [[setor-financeiro]] | — | — |
| 6 | [[pesquisador-de-design|Pesquisador de Design]] | Especialista de domínio | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-crisis-committee.html]]
- Módulos escolhidos (`entregavel.modulos`): **7** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--cartoes-de-conceito|Cards de conceito]], [[modulo--cartoes-de-oportunidade|Cards de oportunidade]], [[modulo--criterios-360|Critérios da avaliação 360º]], [[modulo--criterios-de-avaliacao|Critérios de avaliação]], [[modulo--criterios-de-priorizacao|Critérios de priorização]], [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--eliminados|Descartados fora do mapa]], [[modulo--enquadramento|Reenquadramento do desafio]], [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]], [[modulo--ideias-por-lente|Ideias por lente]], [[modulo--matriz-360|Matriz de priorização 360º]], [[modulo--matriz-de-decisao|Matriz de decisão]], [[modulo--matriz-de-priorizacao|Matriz de priorização]], [[modulo--plano-de-teste|Plano de teste]], [[modulo--ranking-de-conceitos|Ranking dos conceitos]], [[modulo--ranking-de-ideias|Ranking das ideias]], [[modulo--riscos-por-oportunidade|Riscos por oportunidade]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-da-crise|Cabeçalho da simulação]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 2 | [[modulo--enquadramento-da-crise|Enquadramento do cenário]] | orquestrador | a síntese do orquestrador | [[simulacao-de-impactos--enquadramento-do-cenario|Enquadramento do cenário]] |
| 3 | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `inquiry`, `divergence` | [[simulacao-de-impactos--deliberacao-do-comite|Deliberação do comitê]] |
| 4 | [[modulo--leitura-transversal|Leitura transversal]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 5 | [[modulo--mapa-de-impactos|Mapa de impactos]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 6 | [[modulo--recomendacao-estrategica|Recomendação estratégica]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 7 | [[modulo--percurso-da-crise|Percurso da simulação]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `synthesis` | — (ninguém declara; o mapa medido responde) |

- Verificação: **ativa** · rubrica [[readout-crisis]] · amostras 1 · ancoragem sim · juiz `openai:gpt-5.4`

## Contexto
**Comum** (vai a todos):

> Comitê que simula, no setor financeiro, os impactos de uma decisão ou mudança de cenário (regulatória, competitiva ou macroeconômica) a partir de seis lentes complementares: estratégia, risco, regulatório, produto, competitivo e cliente. Cliente da síntese: comitê executivo que precisa decidir postura e próximos passos antes que o cenário se materialize.

**Postura** (sempre ativa no orquestrador):

- Na deliberação, cada especialista entrega Impacto / Efeito / Recomendação como listas de no máximo 4 itens curtos, sem parágrafos; o Mapa de Impactos é a matriz consolidada dessas 6 leituras lado a lado.
- A síntese não escolhe vencedor nem funde as lentes na matriz de impacto: preserva a autoria de cada especialista lado a lado. Só a Recomendação Estratégica consolida uma direção única, e ela deve ser rastreável aos impactos que a motivaram.
- Vocabulário de domínio ajustável por sessão conforme a natureza do cenário: se o cenário pressiona sobretudo compliance/exposição, priorize o dicionário Regulatório & Risco; se pressiona a base de clientes, o dicionário Voz do Cliente; se pressiona margem/capital, o dicionário Financeiro & Capital.…

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--simulacao-de-impactos.canvas|squad--simulacao-de-impactos]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
