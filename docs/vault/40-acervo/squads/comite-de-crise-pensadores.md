---
tipo: "squad"
tags: ["acervo/squad", "ciclo/draft"]
aliases: ["Comitê de Crise: Visão Estratégica"]
slug: "comite-de-crise-pensadores"
ciclo_de_vida: "draft"
idioma: "pt-BR"
fases: 3
assentos: 4
fonte: "squads/comite-de-crise-pensadores/squad.yaml"
---
# Comitê de Crise: Visão Estratégica

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/comite-de-crise-pensadores/squad.yaml`.
> Não edite esta nota — edite a fonte e regenere.

**Squad** `comite-de-crise-pensadores` · [[squad|o que é um squad]] · ciclo de vida **draft**
> Stress-test de um cenário fictício de futuro por lentes especulativas (sistemas complexos, design fiction, longa duração, antropologia) → manchete + matriz de impacto.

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
| 1 | [[comite-de-crise-pensadores--enquadramento-do-cenario|Enquadramento do cenário]] | Em paralelo, sem se ver | só o orquestrador | **Manual** (intervenção humana) | synthesize | `00-briefing` |
| 2 | [[comite-de-crise-pensadores--deliberacao-do-comite|Deliberação do comitê]] | Em paralelo, sem se ver | [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]], [[ficcionista-especulativo|Ficcionista Especulativo]], [[historiador-de-longa-duracao|Historiador de Longa Duração]], [[antropologo-especulativo|Antropólogo Especulativo]] | Auto | synthesize | `01-deliberacao` |
| 3 | [[comite-de-crise-pensadores--sintese-manchete-matriz-de-impacto|Síntese: manchete + matriz de impacto + recomendação estratégica]] | Convergir | só o orquestrador | Auto | synthesize | `readout` |

## Elenco
Orquestrador: **Coordenador do Comitê**

| Assento | Especialista | Tipo | Dossiê | Motor | Sustentação |
|---|---|---|---|---|---|
| 1 | [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]] | Pensador | — | — | — |
| 2 | [[ficcionista-especulativo|Ficcionista Especulativo]] | Pensador | — | — | — |
| 3 | [[historiador-de-longa-duracao|Historiador de Longa Duração]] | Pensador | — | — | — |
| 4 | [[antropologo-especulativo|Antropólogo Especulativo]] | Pensador | — | — | — |

## Entregável e verificação
- Template do entregável: [[readout-crisis-committee.html]]
- Módulos escolhidos (`entregavel.modulos`): **7** · a lista do layout da forma · [[modulo|o que é um módulo]]
- O elenco traz e o squad NÃO escolheu: [[modulo--enquadramento|Reenquadramento do desafio]]

| # | Módulo | Origem | Chega pelo | Fase que o alimenta (`blocos_do_entregavel`) |
|---|---|---|---|---|
| 1 | [[modulo--cabecalho-da-crise|Cabeçalho da simulação]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 2 | [[modulo--enquadramento-da-crise|Enquadramento do cenário]] | orquestrador | a síntese do orquestrador | [[comite-de-crise-pensadores--enquadramento-do-cenario|Enquadramento do cenário]] |
| 3 | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `inquiry`, `divergence` | [[comite-de-crise-pensadores--deliberacao-do-comite|Deliberação do comitê]] |
| 4 | [[modulo--leitura-transversal|Leitura transversal]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 5 | [[modulo--mapa-de-impactos|Mapa de impactos]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 6 | [[modulo--recomendacao-estrategica|Recomendação estratégica]] | orquestrador | a síntese do orquestrador | — (ninguém declara; o mapa medido responde) |
| 7 | [[modulo--percurso-da-crise|Percurso da simulação]] | sistema | a mecânica da fase ou do motor, sem repertório · modos `synthesis` | — (ninguém declara; o mapa medido responde) |

- Verificação: **ativa** · rubrica [[readout-crisis]] · amostras 1 · ancoragem sim · juiz herda o provider da síntese

## Contexto

## Ver também

- Canvas desta chain: [[canvas/gerados/squad--comite-de-crise-pensadores.canvas|squad--comite-de-crise-pensadores]]
- [[01-autoria|A chain de autoria]] · [[chaves-do-squad|As chaves do squad]]
