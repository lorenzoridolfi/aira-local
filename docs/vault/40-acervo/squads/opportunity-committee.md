---
tipo: "squad"
tags: ["acervo/squad", "ciclo/published"]
aliases: ["Comitê de Oportunidades"]
slug: "opportunity-committee"
ciclo_de_vida: "published"
idioma: "pt-BR"
fases: 7
assentos: 6
fonte: "squads/opportunity-committee/squad.yaml"
---
# Comitê de Oportunidades

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `opportunity-committee` · [[squad|o que é um squad]] · ciclo de vida **published**
> Qualifica e prioriza oportunidades no setor financeiro sob pressão setorial, de cliente, de crescimento, de parceria e regulatória, entregando um Mapa de Oportunidades com recomendação executiva e plano de ação.

## Processo

```mermaid
flowchart LR
  f0["1. Setup & Enquadramento<br/><i>Em paralelo, sem se ver</i>"]
  f1["2. Leitura Setorial e Voz do Cliente<br/><i>Em paralelo, sem se ver</i>"]
  f2["3. Geração de Ideias<br/><i>Em paralelo, sem se ver</i>"]
  f3["4. Clustering de Ideias<br/><i>Convergir</i>"]
  f4["5. Refinamento e Viabilidade<br/><i>Em paralelo, sem se ver</i>"]
  f5["6. Priorização<br/><i>Convergir</i>"]
  f6["7. Síntese Executiva<br/><i>Convergir</i>"]
  f0 --> f1
  f1 --> f2
  f2 --> f3
  f3 --> f4
  f4 --> f5
  f5 --> f6
```

| # | Fase | Forma de interação | Quem participa | Pausa | Consolidação | Artefato |
|---|---|---|---|---|---|---|
| 1 | [[opportunity-committee--setup-e-enquadramento|Setup & Enquadramento]] | Em paralelo, sem se ver | só o orquestrador | **Manual** (intervenção humana) | synthesize | `00-briefing` |
| 2 | [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]] | Em paralelo, sem se ver | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]] | Auto | record | `01-setor-usuario` |
| 3 | [[opportunity-committee--geracao-de-ideias|Geração de Ideias]] | Em paralelo, sem se ver | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]], [[analista-de-mercado|Analista de Mercado]], [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] | Auto | record | `02-ideias` |
| 4 | [[opportunity-committee--clustering-de-ideias|Clustering de Ideias]] | Convergir | [[analisador-de-padroes|Analisador de Padrões]] | Auto | none | `03-conceitos-clusterizados` |
| 5 | [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] | Em paralelo, sem se ver | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]], [[analista-de-mercado|Analista de Mercado]], [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] | Auto | transpose | `04-refinamento` |
| 6 | [[opportunity-committee--priorizacao|Priorização]] | Convergir | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]], [[pesquisador-de-design|Pesquisador de Design]], [[analista-de-mercado|Analista de Mercado]], [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]], [[avaliador-critico|Avaliador Crítico]] | **Manual** (intervenção humana) | synthesize | `05-priorizacao` |
| 7 | [[opportunity-committee--sintese-executiva|Síntese Executiva]] | Convergir | só o orquestrador | Auto | synthesize | `06-sintese` |

## Elenco
Orquestrador: **Facilitador Estratégico** · sintetizador: [[analisador-de-padroes|Analisador de Padrões]]

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] | Stakeholder | [[setor-financeiro]] | — | — |
| 2 | [[pesquisador-de-design|Pesquisador de Design]] | Especialista de domínio | — | — | — |
| 3 | [[analista-de-mercado|Analista de Mercado]] | Especialista de domínio | — | — | — |
| 4 | [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] | Especialista de domínio | — | — | — |
| 5 | [[avaliador-critico|Avaliador Crítico]] | Avaliador | — | — | — |
| 6 | [[analisador-de-padroes|Analisador de Padrões]] | Sintetizador | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-opportunity-committee.html]]
- Módulos escolhidos (`entregavel.modulos`): **12** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--cartoes-de-conceito|Cards de conceito]], [[modulo--criterios-360|Critérios da avaliação 360º]], [[modulo--criterios-de-avaliacao|Critérios de avaliação]], [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]], [[modulo--ideias-por-lente|Ideias por lente]], [[modulo--matriz-360|Matriz de priorização 360º]], [[modulo--matriz-de-decisao|Matriz de decisão]], [[modulo--ranking-de-conceitos|Ranking dos conceitos]], [[modulo--ranking-de-ideias|Ranking das ideias]], [[modulo--territorios|Territórios de solução]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-do-comite|Cabeçalho do comitê]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 2 | [[modulo--enquadramento|Reenquadramento do desafio]] | método | [[pesquisador-de-design|Pesquisador de Design]] · [[problem-definition]] | [[opportunity-committee--setup-e-enquadramento|Setup & Enquadramento]], [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]] |
| 3 | [[modulo--cartoes-de-oportunidade|Cards de oportunidade]] | método | [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] · [[concept-card]]; [[pesquisador-de-design|Pesquisador de Design]] · [[concept-card]]; [[analista-de-mercado|Analista de Mercado]] · [[concept-card]]; [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] · [[concept-card]] | [[opportunity-committee--clustering-de-ideias|Clustering de Ideias]], [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]], [[opportunity-committee--priorizacao|Priorização]] |
| 4 | [[modulo--criterios-de-priorizacao|Critérios de priorização]] | método | [[analista-de-mercado|Analista de Mercado]] · [[guiding-criteria]]; [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] · [[guiding-criteria]] | [[opportunity-committee--priorizacao|Priorização]] |
| 5 | [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]] | método | [[analista-de-mercado|Analista de Mercado]] · [[decision-matrix]]; [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] · [[decision-matrix]] | [[opportunity-committee--priorizacao|Priorização]] |
| 6 | [[modulo--matriz-de-priorizacao|Matriz de priorização]] | método | [[analista-de-mercado|Analista de Mercado]] · [[decision-matrix]]; [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] · [[decision-matrix]] | [[opportunity-committee--priorizacao|Priorização]] |
| 7 | [[modulo--eliminados|Descartados fora do mapa]] | método | [[analista-de-mercado|Analista de Mercado]] · [[decision-matrix]]; [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] · [[decision-matrix]] | [[opportunity-committee--priorizacao|Priorização]] |
| 8 | [[modulo--riscos-por-oportunidade|Riscos por oportunidade]] | método | [[avaliador-critico|Avaliador Crítico]] · [[risk-matrix]] | [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] |
| 9 | [[modulo--veredito-do-comite|Veredito do comitê]] | orquestrador | a síntese do orquestrador | [[opportunity-committee--sintese-executiva|Síntese Executiva]] |
| 10 | [[modulo--ideias-descartadas|Ideias descartadas]] | orquestrador | a síntese do orquestrador | [[opportunity-committee--sintese-executiva|Síntese Executiva]] |
| 11 | [[modulo--plano-de-acao|Plano de ação]] | orquestrador | a síntese do orquestrador | [[opportunity-committee--sintese-executiva|Síntese Executiva]] |
| 12 | [[modulo--percurso-do-comite|Percurso do comitê]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `synthesis` | [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]], [[opportunity-committee--geracao-de-ideias|Geração de Ideias]], [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] |

- Verificação: **ativa** · rubrica [[readout-workshop]] · amostras 1 · ancoragem sim · juiz `openai:gpt-5.4`

## Contexto
**Comum** (vai a todos):

> Mercado financeiro brasileiro: alta concentração bancária, regulação ativa do BCB e transformação acelerada por PIX e Open Finance. O facilitador conduz como presidente de um comitê de investimento em inovação: rigor metodológico, foco em decisão defensável. Cliente da síntese: executivos de inovação, líderes de produto e tomadores de decisão de um banco, fintech ou player financeiro que precisam decidir onde investir esforço e capital, inclusive quando a conclusão é que nenhuma oportunidade avaliada é prioritária agora.

**Postura** (sempre ativa no orquestrador):

- Preserve a viabilidade regulatória como critério não-negociável na priorização: uma ideia com violação regulatória crítica SEM MITIGAÇÃO sai da matriz e não recebe nota de nenhuma lente, independente do tamanho de mercado.
- Conduza como presidente de comitê de investimento: rigor metodológico, decisão defensável, nenhuma tolerância a entusiasmo sem evidência.
- Vocabulário: use BCB, Open Finance, PIX, fintech, incumbente, spread bancário, TAM/SAM/SOM, white space, take rate; evite 'banco digital' como categoria genérica, 'inovação disruptiva' sem qualificação e números de mercado sem fonte e data.

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--opportunity-committee.canvas|squad--opportunity-committee]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
