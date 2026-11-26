---
tipo: "indice"
tags: ["acervo"]
---
# Acervo — o que existe montado hoje

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `crew_data/`.
> Não edite esta nota — edite a fonte e regenere.

Contagens do parser (`CorpusGraph.counts()`):

| Coleção | Quantos |
|---|---|
| agentes | 23 |
| linhas de repertório: agente → método | 109 |
| linhas de repertório: agente → recorte(s) de dossiê | 45 |
| tensões agente↔agente | 41 |
| métodos | 43 |
| dossiês (= domínios; cada um é uma PASTA) | 1 |
| recortes (= os documentos dentro dos dossiês) | 26 |
| artefatos visuais | 9 |
| squads | 7 |
| assentos (elenco) | 31 |
| fases | 34 |
| módulos do entregável | 43 |

> [!note] Por que "dossiês" é um número pequeno
> Para o parser, o PRD e a tela, **dossiê é o domínio** (a pasta `library/knowledge/dossiers/<slug>/`) e **recorte é o documento** (cada `.md` dentro dela; na tela, "documento"). Quando um agente "tem vários dossiês", ele tem várias **linhas** na tabela `## Seus dossiês`, cada uma apontando para recortes — quase sempre do mesmo domínio. O número sobe quando nascer uma segunda pasta (telecom, seguros…), não quando entram mais arquivos.

## Squads

| Squad | Ciclo | Fases | Assentos | Verificação |
|---|---|---|---|---|
| [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]] | draft | 3 | 3 | ativa · readout-crisis |
| [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]] | draft | 3 | 4 | ativa · readout-crisis |
| [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]] | draft | 3 | 3 | ativa · readout-crisis |
| [[innovation-crew-v3|Sprint de conceito]] | draft | 8 | 5 | ativa · readout-workshop |
| [[opportunity-committee|Comitê de Oportunidades]] | published | 7 | 6 | ativa · readout-workshop |
| [[simulacao-de-impactos|Simulação de Impactos]] | published | 3 | 6 | ativa · readout-crisis |
| [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] | draft | 7 | 4 | ausente |

## Agentes por tipo

### Especialista de domínio (`expert`) — 9

- [[analista-de-mercado|Analista de Mercado]] — 8 métodos · 9 linhas de dossiê · senta em 3
- [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] — 5 métodos · 2 linhas de dossiê · senta em 1
- [[design-thinker|Design Thinker]] — 11 métodos · 0 linhas de dossiê · senta em 1
- [[especialista-de-viabilidade|Especialista de Viabilidade]] — 2 métodos · 1 linhas de dossiê · senta em 1
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] — 6 métodos · 8 linhas de dossiê · senta em 1
- [[estrategista-de-negocio|Estrategista de Negócio]] — 10 métodos · 4 linhas de dossiê · senta em 3
- [[expert-em-tecnologia|Expert em Tecnologia]] — 5 métodos · 4 linhas de dossiê · senta em 1
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] — 6 métodos · 5 linhas de dossiê · senta em 2
- [[pesquisador-de-design|Pesquisador de Design]] — 8 métodos · 6 linhas de dossiê · senta em 4

### Pensador (`thinking-lens`) — 5

- [[antropologo-especulativo|Antropólogo Especulativo]] — 4 métodos · 0 linhas de dossiê · senta em 1
- [[catalisador-criativo|Catalisador Criativo]] — 7 métodos · 0 linhas de dossiê · senta em 1
- [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]] — 6 métodos · 0 linhas de dossiê · senta em 1
- [[ficcionista-especulativo|Ficcionista Especulativo]] — 7 métodos · 0 linhas de dossiê · senta em 1
- [[historiador-de-longa-duracao|Historiador de Longa Duração]] — 4 métodos · 0 linhas de dossiê · senta em 1

### Stakeholder (`stakeholder`) — 7

- [[cliente-usuario|Cliente / Usuário]] — 0 métodos · 0 linhas de dossiê · senta em 0
- [[diretor-financeiro|Diretor Financeiro (CFO)]] — 0 métodos · 0 linhas de dossiê · senta em 0
- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] — 6 métodos · 6 linhas de dossiê · senta em 4
- [[especialista-de-setor-telecom|Especialista de Setor Telecom]] — 6 métodos · 0 linhas de dossiê · senta em 1
- [[lider-de-operacoes|Líder de Operações]] — 0 métodos · 0 linhas de dossiê · senta em 0
- [[parceiro-comercial|Parceiro Comercial / Canal]] — 0 métodos · 0 linhas de dossiê · senta em 0
- [[regulador-compliance|Regulador / Compliance]] — 0 métodos · 0 linhas de dossiê · senta em 1

### Avaliador (`evaluator`) — 1

- [[avaliador-critico|Avaliador Crítico]] — 6 métodos · 0 linhas de dossiê · senta em 2

### Sintetizador (`synthesizer`) — 1

- [[analisador-de-padroes|Analisador de Padrões]] — 2 métodos · 0 linhas de dossiê · senta em 1

## Métodos por modo

### convergência — 9

- [[affinity-diagram]] (technique) — usado por 1
- [[backcasting]] (technique) — usado por 1
- [[business-model-canvas]] (technique) — usado por 4
- [[concept-card]] (technique) — usado por 5
- [[decision-matrix]] (technique) — usado por 3
- [[market-sizing]] (technique) — usado por 1
- [[risk-matrix]] (technique) — usado por 2
- [[swot-analysis]] (technique) — usado por 6
- [[tech-radar]] (technique) — usado por 1

### crítica — 8

- [[balancing-feedback-loop]] (technique) — usado por 1
- [[causes-diagram]] (technique) — usado por 5
- [[fishbone-diagram]] (technique) — usado por 2
- [[iceberg-model]] (technique) — usado por 5
- [[regulatory-landscape]] (technique) — usado por 4
- [[reinforcing-feedback-loop]] (technique) — usado por 1
- [[risk-matrix]] (technique) — usado por 2
- [[technology-impact-assessment]] (technique) — usado por 1

### divergência — 7

- [[analogies-metaphors]] (technique) — usado por 3
- [[brainstorming]] (technique) — usado por 8
- [[design-fiction]] (technique) — usado por 1
- [[fast-idea-generator]] (technique) — usado por 2
- [[futures-wheel]] (technique) — usado por 2
- [[scenario-planning]] (technique) — usado por 3
- [[sensorial-brainstorming]] (technique) — usado por 1

### análise — 35

- [[abstraction-laddering]] (technique) — usado por 0
- [[actors-map]] (technique) — usado por 5
- [[analogies-metaphors]] (technique) — usado por 3
- [[balancing-feedback-loop]] (technique) — usado por 1
- [[business-model-canvas]] (technique) — usado por 4
- [[causes-diagram]] (technique) — usado por 5
- [[competitive-landscape]] (technique) — usado por 3
- [[concept-card]] (technique) — usado por 5
- [[customer-experience-map]] (technique) — usado por 2
- [[design-fiction]] (technique) — usado por 1
- [[empathy-map]] (technique) — usado por 2
- [[experience-map]] (technique) — usado por 1
- [[fishbone-diagram]] (technique) — usado por 2
- [[frame-challenge]] (technique) — usado por 2
- [[futures-wheel]] (technique) — usado por 2
- [[guiding-criteria]] (technique) — usado por 3
- [[how-might-we]] (technique) — usado por 3
- [[iceberg-model]] (technique) — usado por 5
- [[issue-tree]] (technique) — usado por 2
- [[market-sizing]] (technique) — usado por 1
- [[people-connections-map]] (technique) — usado por 3
- [[problem-definition]] (technique) — usado por 2
- [[prototype-testing-plan]] (technique) — usado por 3
- [[reframing]] (technique) — usado por 4
- [[regulatory-landscape]] (technique) — usado por 4
- [[reinforcing-feedback-loop]] (technique) — usado por 1
- [[risk-matrix]] (technique) — usado por 2
- [[scenario-planning]] (technique) — usado por 3
- [[stakeholders-map]] (technique) — usado por 2
- [[steep-pestel]] (technique) — usado por 2
- [[swot-analysis]] (technique) — usado por 6
- [[target-group]] (technique) — usado por 3
- [[tech-radar]] (technique) — usado por 1
- [[technology-impact-assessment]] (technique) — usado por 1
- [[wwwwwh]] (technique) — usado por 2

### abertura — 11

- [[abstraction-laddering]] (technique) — usado por 0
- [[analogies-metaphors]] (technique) — usado por 3
- [[design-fiction]] (technique) — usado por 1
- [[fast-idea-generator]] (technique) — usado por 2
- [[frame-challenge]] (technique) — usado por 2
- [[guiding-criteria]] (technique) — usado por 3
- [[how-might-we]] (technique) — usado por 3
- [[issue-tree]] (technique) — usado por 2
- [[reframing]] (technique) — usado por 4
- [[sensorial-brainstorming]] (technique) — usado por 1
- [[steep-pestel]] (technique) — usado por 2

### sequência — 1

- [[backcasting]] (technique) — usado por 1

### síntese — 3

- [[affinity-diagram]] (technique) — usado por 1
- [[concept-card]] (technique) — usado por 5
- [[swot-analysis]] (technique) — usado por 6

### verificação — 2

- [[readout-crisis|Entregável de comitê de crise]] (rubric) — usado por 1
- [[readout-workshop|Entregável de workshop de ideação]] (rubric) — usado por 1

## Dossiês

- [[setor-financeiro]] — 26 recortes · 9 agentes

## Artefatos visuais

O front prefere o JSON (`deliverable.data`) ao HTML: para os templates com componente nativo, o HTML é gerado e não aparece na tela. Ver [[entregavel#Quem vê o HTML — quase ninguém]].

| Artefato | Categoria | Squads (N1) | No front |
|---|---|---|---|
| [[_readout-base.css]] | partial | — | partial do Jinja |
| [[_readout.html]] | partial | — | partial do Jinja |
| [[readout-concept-ideation-sprint.html]] | readout | [[squad-inteligencia-estrategica-claro|Squad de Inteligência Estratégica Claro]] | `ConceptIdeationReadout` (nativo) |
| [[readout-crisis-committee.html]] | readout | [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]] | `CrisisCommitteeReadout` (nativo) |
| [[readout-decision-council.html]] | readout | **ninguém** | só `<iframe>` — sem componente |
| [[readout-ideation-workshop.html]] | readout | [[innovation-crew-v3|Sprint de conceito]] | `IdeationReadout` (nativo) |
| [[readout-opportunity-committee.html]] | readout | [[opportunity-committee|Comitê de Oportunidades]] | `OpportunityCommitteeReadout` (nativo) |
| [[readout-structured-debate.html]] | readout | **ninguém** | só `<iframe>` — sem componente |
| [[readout-synthetic-focus-group.html]] | readout | **ninguém** | só `<iframe>` — sem componente |

## Módulos do entregável

Um módulo é contrato + componente; o squad compõe o entregável escolhendo entre os que herdou. Ver [[modulo]].

| Módulo | Origem | Modos | Requer | Em uso por |
|---|---|---|---|---|
| [[modulo--cabecalho-da-crise|Cabeçalho da simulação]] | orquestrador | synthesis | — | [[readout-crisis-committee.html]] |
| [[modulo--cabecalho-da-ideacao|Cabeçalho da ideação]] | orquestrador | synthesis | — | [[readout-ideation-workshop.html]] |
| [[modulo--cabecalho-do-comite|Cabeçalho do comitê]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--cabecalho-do-sprint|Cabeçalho do sprint]] | orquestrador | synthesis | — | [[readout-concept-ideation-sprint.html]] |
| [[modulo--capa-da-apresentacao|Capa da apresentação]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--cartoes-de-conceito|Cards de conceito]] | metodo | synthesis, convergence | [[modulo--territorios|Territórios de solução]] | [[readout-concept-ideation-sprint.html]] |
| [[modulo--cartoes-de-oportunidade|Cards de oportunidade]] | metodo | synthesis, convergence | [[modulo--criterios-de-priorizacao|Critérios de priorização]] | [[readout-opportunity-committee.html]] |
| [[modulo--criterios-360|Critérios da avaliação 360º]] | metodo | inquiry, opening | — | [[readout-concept-ideation-sprint.html]] |
| [[modulo--criterios-de-avaliacao|Critérios de avaliação]] | metodo | inquiry, opening | — | [[readout-ideation-workshop.html]] |
| [[modulo--criterios-de-priorizacao|Critérios de priorização]] | metodo | inquiry, opening | — | [[readout-opportunity-committee.html]] |
| [[modulo--critica-por-pares|Crítica por pares]] | sistema | critique | — | [[readout-ideation-workshop.html]] |
| [[modulo--decisao-da-ideacao|Como o time decidiu]] | orquestrador | convergence | — | [[readout-ideation-workshop.html]] |
| [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | sistema | inquiry, divergence | — | [[readout-crisis-committee.html]] |
| [[modulo--dispersao-de-conceitos|Mapa de impacto e viabilidade]] | sistema | — | [[modulo--ranking-de-conceitos|Ranking dos conceitos]] | [[readout-concept-ideation-sprint.html]] |
| [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]] | metodo | convergence | [[modulo--matriz-de-priorizacao|Matriz de priorização]] | [[readout-opportunity-committee.html]] |
| [[modulo--eliminados|Descartados fora do mapa]] | metodo | convergence | — | [[readout-opportunity-committee.html]] |
| [[modulo--enquadramento|Reenquadramento do desafio]] | metodo | opening, inquiry | — | [[readout-opportunity-committee.html]] |
| [[modulo--enquadramento-da-crise|Enquadramento do cenário]] | orquestrador | opening | — | [[readout-crisis-committee.html]] |
| [[modulo--enquadramento-da-ideacao|Como o problema foi enquadrado]] | metodo | inquiry | — | [[readout-ideation-workshop.html]] |
| [[modulo--experts-da-sessao|Experts na sessão]] | sistema | — | — | [[readout-concept-ideation-sprint.html]], [[readout-ideation-workshop.html]] |
| [[modulo--ideias-descartadas|Ideias descartadas]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--ideias-por-lente|Ideias por lente]] | metodo | divergence | — | [[readout-ideation-workshop.html]] |
| [[modulo--leitura-transversal|Leitura transversal]] | orquestrador | synthesis | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | [[readout-crisis-committee.html]] |
| [[modulo--mapa-de-impactos|Mapa de impactos]] | orquestrador | synthesis | [[modulo--deliberacao-por-especialista|Deliberação por especialista]] | [[readout-crisis-committee.html]] |
| [[modulo--matriz-360|Matriz de priorização 360º]] | metodo | convergence | [[modulo--criterios-360|Critérios da avaliação 360º]] | [[readout-concept-ideation-sprint.html]] |
| [[modulo--matriz-de-decisao|Matriz de decisão]] | metodo | convergence | [[modulo--criterios-de-avaliacao|Critérios de avaliação]] | [[readout-ideation-workshop.html]] |
| [[modulo--matriz-de-priorizacao|Matriz de priorização]] | metodo | convergence | [[modulo--criterios-de-priorizacao|Critérios de priorização]] | [[readout-opportunity-committee.html]] |
| [[modulo--percurso-da-crise|Percurso da simulação]] | sistema | synthesis | — | [[readout-crisis-committee.html]] |
| [[modulo--percurso-do-comite|Percurso do comitê]] | sistema | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--percurso-do-sprint|Percurso do sprint]] | sistema | synthesis | — | [[readout-concept-ideation-sprint.html]] |
| [[modulo--plano-de-acao|Plano de ação]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--plano-de-teste|Plano de teste]] | metodo | inquiry | — | [[readout-ideation-workshop.html]] |
| [[modulo--ranking-de-conceitos|Ranking dos conceitos]] | metodo | convergence | [[modulo--matriz-360|Matriz de priorização 360º]] | [[readout-concept-ideation-sprint.html]] |
| [[modulo--ranking-de-ideias|Ranking das ideias]] | metodo | convergence | [[modulo--matriz-de-decisao|Matriz de decisão]] | [[readout-ideation-workshop.html]] |
| [[modulo--recomendacao-da-ideacao|Recomendação da ideação]] | orquestrador | synthesis | [[modulo--ranking-de-ideias|Ranking das ideias]] | [[readout-ideation-workshop.html]] |
| [[modulo--recomendacao-estrategica|Recomendação estratégica]] | orquestrador | synthesis | [[modulo--mapa-de-impactos|Mapa de impactos]] | [[readout-crisis-committee.html]] |
| [[modulo--riscos-por-oportunidade|Riscos por oportunidade]] | metodo | inquiry, critique, convergence | [[modulo--cartoes-de-oportunidade|Cards de oportunidade]] | [[readout-opportunity-committee.html]] |
| [[modulo--territorios|Territórios de solução]] | metodo | synthesis, convergence | — | [[readout-concept-ideation-sprint.html]] |
| [[modulo--titulo-em-slide|Título em slide]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--veredito-do-comite|Veredito do comitê]] | orquestrador | synthesis | [[modulo--matriz-de-priorizacao|Matriz de priorização]] | [[readout-opportunity-committee.html]] |
| [[modulo--veredito-do-sprint|Veredito do sprint]] | orquestrador | synthesis | [[modulo--ranking-de-conceitos|Ranking dos conceitos]] | [[readout-concept-ideation-sprint.html]] |
| [[modulo--veredito-em-slide|Veredito em slide]] | orquestrador | synthesis | — | [[readout-opportunity-committee.html]] |
| [[modulo--verificacao|Verificação independente]] | sistema | verification | — | [[readout-ideation-workshop.html]] |

## Formas de interação em uso

| Slug | Família | Rótulo | Fases |
|---|---|---|---|
| `parallel-inquiry` | `fanout` | Em paralelo, sem se ver | 10 |
| `frame-challenge` | `fanout` | Em paralelo, sem se ver | 7 |
| `synthesis` | `converge` | Convergir | 7 |
| `parallel-diverge` | `fanout` | Em paralelo, sem se ver | 3 |
| `converge-cluster` | `converge` | Convergir | 3 |
| `converge-decision-matrix` | `converge` | Convergir | 3 |
| `anonymous-peer-review` | `fanout` | Em paralelo, sem se ver | 1 |

## Canvas gerados

- [[canvas/gerados/squads-x-agentes.canvas|squads × agentes]]
- [[canvas/gerados/repertorio-completo.canvas|repertório completo]]
- [[canvas/gerados/squad--comite-de-crise-comportamento-do-consumidor.canvas|squad · Comitê de Crise: Sentimento do Consumidor]]
- [[canvas/gerados/squad--comite-de-crise-pensadores.canvas|squad · Comitê de Crise: Visão Estratégica]]
- [[canvas/gerados/squad--comite-de-crise-risco.canvas|squad · Comitê de Crise: Cenários e Risco]]
- [[canvas/gerados/squad--innovation-crew-v3.canvas|squad · Sprint de conceito]]
- [[canvas/gerados/squad--opportunity-committee.canvas|squad · Comitê de Oportunidades]]
- [[canvas/gerados/squad--simulacao-de-impactos.canvas|squad · Simulação de Impactos]]
- [[canvas/gerados/squad--squad-inteligencia-estrategica-claro.canvas|squad · Squad de Inteligência Estratégica Claro]]
