---
tipo: "squad"
tags: ["acervo/squad", "ciclo/draft"]
aliases: ["Squad de Inteligência Estratégica Claro"]
slug: "squad-inteligencia-estrategica-claro"
ciclo_de_vida: "draft"
idioma: "pt-BR"
fases: 7
assentos: 4
fonte: "squads/squad-inteligencia-estrategica-claro/squad.yaml"
---
# Squad de Inteligência Estratégica Claro

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/squad-inteligencia-estrategica-claro/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `squad-inteligencia-estrategica-claro` · [[squad|o que é um squad]] · ciclo de vida **draft**
> Traduz gargalos de infraestrutura de telecom em conceitos priorizados de eficiência (OPEX/CAPEX) e novas receitas → concept cards + priorização 360º.

## Processo

```mermaid
flowchart LR
  f0["1. Setup & Enquadramento<br/><i>Em paralelo, sem se ver</i>"]
  f1["2. Reenquadramento<br/><i>Em paralelo, sem se ver</i>"]
  f2["3. Ideação (Divergência)<br/><i>Em paralelo, sem se ver</i>"]
  f3["4. Clusterização<br/><i>Convergir</i>"]
  f4["5. Detalhamento<br/><i>Em paralelo, sem se ver</i>"]
  f5["6. Priorização (Matriz 360º)<br/><i>Convergir</i>"]
  f6["7. Síntese & Readout<br/><i>Convergir</i>"]
  f0 --> f1
  f1 --> f2
  f2 --> f3
  f3 --> f4
  f4 --> f5
  f5 --> f6
```

| # | Fase | Forma de interação | Quem participa | Pausa | Consolidação | Artefato |
|---|---|---|---|---|---|---|
| 1 | [[squad-inteligencia-estrategica-claro--setup-e-enquadramento|Setup & Enquadramento]] | Em paralelo, sem se ver | só o orquestrador | **Manual** (intervenção humana) | synthesize | `00-briefing` |
| 2 | [[squad-inteligencia-estrategica-claro--reenquadramento|Reenquadramento]] | Em paralelo, sem se ver | [[design-thinker|Design Thinker]] | **Manual** (intervenção humana) | synthesize | `01-reenquadramento` |
| 3 | [[squad-inteligencia-estrategica-claro--ideacao-divergencia|Ideação (Divergência)]] | Em paralelo, sem se ver | [[design-thinker|Design Thinker]], [[especialista-de-setor-telecom|Especialista de Setor Telecom]], [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]], [[estrategista-de-negocio|Estrategista de Negócio]] | Auto | synthesize | `02-idea-raw` |
| 4 | [[squad-inteligencia-estrategica-claro--clusterizacao|Clusterização]] | Convergir | [[analisador-de-padroes|Analisador de Padrões]] | Auto | synthesize | `03-idea-inventory` |
| 5 | [[squad-inteligencia-estrategica-claro--detalhamento|Detalhamento]] | Em paralelo, sem se ver | [[design-thinker|Design Thinker]] | Auto | synthesize | `04-concept-cards` |
| 6 | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Priorização (Matriz 360º)]] | Convergir | [[design-thinker|Design Thinker]], [[especialista-de-setor-telecom|Especialista de Setor Telecom]], [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]], [[estrategista-de-negocio|Estrategista de Negócio]] | Auto | synthesize | `05-decision-matrix` |
| 7 | [[squad-inteligencia-estrategica-claro--sintese-e-readout|Síntese & Readout]] | Convergir | só o orquestrador | Auto | synthesize | `readout` |

## Elenco
Orquestrador: **Orquestrador** · sintetizador: [[analisador-de-padroes|Analisador de Padrões]]

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[design-thinker|Design Thinker]] | Especialista de domínio | — | — | — |
| 2 | [[especialista-de-setor-telecom|Especialista de Setor Telecom]] | Stakeholder | — | — | — |
| 3 | [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] | Especialista de domínio | — | — | — |
| 4 | [[estrategista-de-negocio|Estrategista de Negócio]] | Especialista de domínio | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-concept-ideation-sprint.html]]
- Módulos escolhidos (`entregavel.modulos`): **10** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--cartoes-de-oportunidade|Cards de oportunidade]], [[modulo--criterios-de-avaliacao|Critérios de avaliação]], [[modulo--criterios-de-priorizacao|Critérios de priorização]], [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--eliminados|Descartados fora do mapa]], [[modulo--enquadramento|Reenquadramento do desafio]], [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]], [[modulo--ideias-por-lente|Ideias por lente]], [[modulo--matriz-de-decisao|Matriz de decisão]], [[modulo--matriz-de-priorizacao|Matriz de priorização]], [[modulo--plano-de-teste|Plano de teste]], [[modulo--ranking-de-ideias|Ranking das ideias]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-do-sprint|Cabeçalho do sprint]] | orquestrador | a síntese do orquestrador | [[squad-inteligencia-estrategica-claro--reenquadramento|Reenquadramento]] |
| 2 | [[modulo--territorios|Territórios de solução]] | método | [[analisador-de-padroes|Analisador de Padrões]] · [[affinity-diagram]] | [[squad-inteligencia-estrategica-claro--clusterizacao|Clusterização]] |
| 3 | [[modulo--cartoes-de-conceito|Cards de conceito]] | método | [[design-thinker|Design Thinker]] · [[concept-card]] | [[squad-inteligencia-estrategica-claro--detalhamento|Detalhamento]] |
| 4 | [[modulo--criterios-360|Critérios da avaliação 360º]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[guiding-criteria]] | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Priorização (Matriz 360º)]] |
| 5 | [[modulo--ranking-de-conceitos|Ranking dos conceitos]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[decision-matrix]] | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Priorização (Matriz 360º)]] |
| 6 | [[modulo--matriz-360|Matriz de priorização 360º]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[decision-matrix]] | [[squad-inteligencia-estrategica-claro--priorizacao-matriz-360o|Priorização (Matriz 360º)]] |
| 7 | [[modulo--veredito-do-sprint|Veredito do sprint]] | orquestrador | a síntese do orquestrador | [[squad-inteligencia-estrategica-claro--sintese-e-readout|Síntese & Readout]] |
| 8 | [[modulo--percurso-do-sprint|Percurso do sprint]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `synthesis` | [[squad-inteligencia-estrategica-claro--reenquadramento|Reenquadramento]], [[squad-inteligencia-estrategica-claro--ideacao-divergencia|Ideação (Divergência)]], [[squad-inteligencia-estrategica-claro--clusterizacao|Clusterização]] |
| 9 | [[modulo--dispersao-de-conceitos|Mapa de impacto e viabilidade]] | sistema | a mecânica da fase ou do motor, sem repertório | — (ninguém declara; o mapa medido responde) |
| 10 | [[modulo--experts-da-sessao|Experts na sessão]] | sistema | a mecânica da fase ou do motor, sem repertório | — (ninguém declara; o mapa medido responde) |

- Verificação: bloco ausente (sem gate — o motor pula o passo)

## Contexto

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--squad-inteligencia-estrategica-claro.canvas|squad--squad-inteligencia-estrategica-claro]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
