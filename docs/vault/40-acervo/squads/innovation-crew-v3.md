---
tipo: "squad"
tags: ["acervo/squad", "ciclo/draft"]
aliases: ["Sprint de conceito"]
slug: "innovation-crew-v3"
ciclo_de_vida: "draft"
idioma: "pt-BR"
fases: 8
assentos: 5
fonte: "squads/innovation-crew-v3/squad.yaml"
---
# Sprint de conceito

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/innovation-crew-v3/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `innovation-crew-v3` · [[squad|o que é um squad]] · ciclo de vida **draft**
> Inovação com qualidade endurecida (antítese, matriz grade-completa, hipótese falsificável) e verificação independente do entregável (veredito pass/ressalvas/fail).

## Processo

```mermaid
flowchart LR
  f0["1. Setup & Enquadramento<br/><i>Em paralelo, sem se ver</i>"]
  f1["2. Explorar o Desafio<br/><i>Em paralelo, sem se ver</i>"]
  f2["3. Gerar Ideias<br/><i>Em paralelo, sem se ver</i>"]
  f3["4. Clusterizar<br/><i>Convergir</i>"]
  f4["5. Crítica por Pares<br/><i>Em paralelo, sem se ver</i>"]
  f5["6. Decidir<br/><i>Convergir</i>"]
  f6["7. Planejar o Teste<br/><i>Em paralelo, sem se ver</i>"]
  f7["8. Síntese & Readout<br/><i>Convergir</i>"]
  f0 --> f1
  f1 --> f2
  f2 --> f3
  f3 --> f4
  f4 --> f5
  f5 --> f6
  f6 --> f7
```

| # | Fase | Forma de interação | Quem participa | Pausa | Consolidação | Artefato |
|---|---|---|---|---|---|---|
| 1 | [[innovation-crew-v3--setup-e-enquadramento|Setup & Enquadramento]] | Em paralelo, sem se ver | só o orquestrador | Auto | synthesize | `00-briefing` |
| 2 | [[innovation-crew-v3--explorar-o-desafio|Explorar o Desafio]] | Em paralelo, sem se ver | [[pesquisador-de-design|Pesquisador de Design]], [[estrategista-de-negocio|Estrategista de Negócio]] | **Manual** (intervenção humana) | synthesize | `01-problem-definition` |
| 3 | [[innovation-crew-v3--gerar-ideias|Gerar Ideias]] | Em paralelo, sem se ver | [[pesquisador-de-design|Pesquisador de Design]], [[estrategista-de-negocio|Estrategista de Negócio]], [[catalisador-criativo|Catalisador Criativo]], [[especialista-de-viabilidade|Especialista de Viabilidade]], [[avaliador-critico|Avaliador Crítico]] | Auto | synthesize | `02-idea-raw` |
| 4 | [[innovation-crew-v3--clusterizar|Clusterizar]] | Convergir | [[analisador-de-padroes|Analisador de Padrões]] | Auto | synthesize | `03-idea-inventory` |
| 5 | [[innovation-crew-v3--critica-por-pares|Crítica por Pares]] | Em paralelo, sem se ver | [[pesquisador-de-design|Pesquisador de Design]], [[estrategista-de-negocio|Estrategista de Negócio]], [[catalisador-criativo|Catalisador Criativo]], [[especialista-de-viabilidade|Especialista de Viabilidade]], [[avaliador-critico|Avaliador Crítico]] | Auto | synthesize | `04-peer-review` |
| 6 | [[innovation-crew-v3--decidir|Decidir]] | Convergir | [[estrategista-de-negocio|Estrategista de Negócio]] | **Manual** (intervenção humana) | synthesize | `05-decision-matrix` |
| 7 | [[innovation-crew-v3--planejar-o-teste|Planejar o Teste]] | Em paralelo, sem se ver | [[especialista-de-viabilidade|Especialista de Viabilidade]], [[estrategista-de-negocio|Estrategista de Negócio]] | Auto | synthesize | `06-prototype-plan` |
| 8 | [[innovation-crew-v3--sintese-e-readout|Síntese & Readout]] | Convergir | só o orquestrador | Auto | synthesize | `07-sintese` |

## Elenco
Orquestrador: **Orquestrador** · sintetizador: [[analisador-de-padroes|Analisador de Padrões]]

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[pesquisador-de-design|Pesquisador de Design]] | Especialista de domínio | — | — | — |
| 2 | [[estrategista-de-negocio|Estrategista de Negócio]] | Especialista de domínio | — | — | — |
| 3 | [[catalisador-criativo|Catalisador Criativo]] | Pensador | — | — | — |
| 4 | [[especialista-de-viabilidade|Especialista de Viabilidade]] | Especialista de domínio | — | — | — |
| 5 | [[avaliador-critico|Avaliador Crítico]] | Avaliador | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-ideation-workshop.html]]
- Módulos escolhidos (`entregavel.modulos`): **12** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--cartoes-de-conceito|Cards de conceito]], [[modulo--cartoes-de-oportunidade|Cards de oportunidade]], [[modulo--criterios-360|Critérios da avaliação 360º]], [[modulo--criterios-de-priorizacao|Critérios de priorização]], [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--eliminados|Descartados fora do mapa]], [[modulo--enquadramento|Reenquadramento do desafio]], [[modulo--matriz-360|Matriz de priorização 360º]], [[modulo--matriz-de-priorizacao|Matriz de priorização]], [[modulo--ranking-de-conceitos|Ranking dos conceitos]], [[modulo--riscos-por-oportunidade|Riscos por oportunidade]], [[modulo--territorios|Territórios de solução]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-da-ideacao|Cabeçalho da ideação]] | orquestrador | a síntese do orquestrador | [[innovation-crew-v3--explorar-o-desafio|Explorar o Desafio]] |
| 2 | [[modulo--recomendacao-da-ideacao|Recomendação da ideação]] | orquestrador | a síntese do orquestrador | [[innovation-crew-v3--sintese-e-readout|Síntese & Readout]] |
| 3 | [[modulo--criterios-de-avaliacao|Critérios de avaliação]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[guiding-criteria]] | [[innovation-crew-v3--decidir|Decidir]] |
| 4 | [[modulo--ranking-de-ideias|Ranking das ideias]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[decision-matrix]] | [[innovation-crew-v3--clusterizar|Clusterizar]], [[innovation-crew-v3--decidir|Decidir]] |
| 5 | [[modulo--matriz-de-decisao|Matriz de decisão]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[decision-matrix]] | [[innovation-crew-v3--decidir|Decidir]] |
| 6 | [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]] | método | [[pesquisador-de-design|Pesquisador de Design]] · [[problem-definition]] | [[innovation-crew-v3--explorar-o-desafio|Explorar o Desafio]] |
| 7 | [[modulo--ideias-por-lente|Ideias por lente]] | método | [[pesquisador-de-design|Pesquisador de Design]] · [[brainstorming]]; [[estrategista-de-negocio|Estrategista de Negócio]] · [[brainstorming]]; [[catalisador-criativo|Catalisador Criativo]] · [[brainstorming]] | [[innovation-crew-v3--gerar-ideias|Gerar Ideias]] |
| 8 | [[modulo--critica-por-pares|Crítica por pares]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `critique` | [[innovation-crew-v3--critica-por-pares|Crítica por Pares]] |
| 9 | [[modulo--decisao-da-ideacao|Como o time decidiu]] | orquestrador | a síntese do orquestrador | [[innovation-crew-v3--decidir|Decidir]] |
| 10 | [[modulo--plano-de-teste|Plano de teste]] | método | [[estrategista-de-negocio|Estrategista de Negócio]] · [[prototype-testing-plan]]; [[especialista-de-viabilidade|Especialista de Viabilidade]] · [[prototype-testing-plan]] | [[innovation-crew-v3--planejar-o-teste|Planejar o Teste]] |
| 11 | [[modulo--verificacao|Verificação independente]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `verification` | — (ninguém declara; o mapa medido responde) |
| 12 | [[modulo--experts-da-sessao|Experts na sessão]] | sistema | a mecânica da fase ou do motor, sem repertório | — (ninguém declara; o mapa medido responde) |

- Verificação: **ativa** · rubrica [[readout-workshop]] · amostras 1 · ancoragem sim · juiz herda o provider da síntese

## Contexto
**Comum** (vai a todos):

> Time de inovação e design thinking da MJV: workshops de ideação colaborativa sobre desafios abertos de negócio, produto e serviço. Parte de um "Como podemos…?", explora o problema com empatia e critérios, gera ideias com ousadia e converge para um conceito vencedor com plano de teste; o backbone metodológico é o Creative Problem Solving e o repertório vem do cânone de design thinking. O valor está nas tensões entre as lentes, não num consenso morno. A síntese serve ao patrocinador do desafio mesmo quando a conclusão é desconfortável: reporta a tensão e os pontos cegos, não os suaviza.

**Postura** (sempre ativa no orquestrador):

- Proteja a divergência da crítica prematura e a convergência da indecisão; anuncie o modo no início de cada fase.
- Anonimize os conceitos na crítica por pares; revele o mapa de autoria só na transcrição final.
- Vocabulário: use os termos do métier ('Como podemos…?', grupos-alvo, dores da jornada, critérios-guia, divergência/convergência, conceito, hipótese central, protótipo, primeira ação); evite jargão corporativo genérico ('sinergia', 'disrupção') que não diga nada sobre o desafio concreto.

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--innovation-crew-v3.canvas|squad--innovation-crew-v3]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
