---
tipo: simulacao
tags: [simulacao, execucao, acervo/squad]
aliases: [Simulação do Comitê de Oportunidades, A jornada do comitê]
squad: opportunity-committee
data: 2026-09-07
fonte: scratchpad/simular_comite.py → CrewRunner(provider=StubProvider()) · auditoria CREW_AUDIT_LOG
evidencia: simulacao-comite-de-oportunidades.json
---
# Uma sessão do Comitê de Oportunidades, do desafio ao veredito

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

> [!abstract] O que é isto
> **Uma sessão real do motor**, rodada em 07/09 com o `StubProvider` (offline, determinístico, sem custo) sobre o squad [[opportunity-committee]], com a auditoria ligada (`CREW_AUDIT_LOG`). O que está abaixo não foi desenhado à mão: cada nó do diagrama tem um evento no trilho (`simulacao-comite-de-oportunidades.json`, 48 eventos, 16 spawns). É a [[03-execucao|chain de execução]] com um squad de verdade dentro, mostrando que peça, que chave e que módulo o motor aciona a cada passo.
>
> O que o stub NÃO faz: produzir JSON. Por isso a estruturação do entregável cai no fallback, o juiz perde a amostra e a sessão sai `degraded`. Isso é o esperado: o que a simulação prova é o **encadeamento**, quem é convocado, o que entra em cada prompt, o que cada fase alimenta.

> [!note] Lido em 12/09: o que mudou em volta desta sessão
> O encadeamento abaixo continua valendo fase a fase: o runner é o mesmo. O que mudou é **onde** ele roda e o que fica gravado. Desde 12/09, com executor, esta mesma sessão vira nove [[passo|passos]] no diário (sete fases, o entregável, a verificação), e os dois `participacao: gate` (fases 1 e 6) **pausariam** numa sessão em Manual, com retomada por `/resume`. A frase sobre os gates que não pausaram, logo antes do entregável, descreve a execução autônoma de 07/09, que era a única possível na época. Ver [[executor]].

Desafio usado: *"Um banco médio brasileiro quer decidir onde investir em 2027 para crescer em pequenas e médias empresas usando Open Finance e PIX, sem ferir a regulação do BCB."*

## A jornada, fase a fase

Legenda dos nós: **chaves** (o que o `fases/<slug>.yaml` declara e o motor leu), **lente** (um spawn: agente + o que entrou no prompt), **orquestrador** (chamada sem lente), **artefato** (o `PhaseArtifact` gravado), **módulo** (o `blocos_do_entregavel` resolvido para os módulos que o squad escolheu em `entregavel.modulos`). Cada fase tem o seu diagrama logo abaixo da visão geral; os números são os medidos na sessão.

### Visão geral

```mermaid
flowchart LR
  START(["desafio<br/>+ pessoa"]) --> ABRE
  ABRE["<b>_abre_a_sessao</b><br/>pina o corpus<br/>resolve 6 assentos<br/>4 dossiês"]
  ABRE --> F1["1 · Setup<br/>frame-challenge<br/>orquestrador · gate"]
  F1 --> F2["2 · Leitura<br/>parallel-inquiry<br/>2 lentes"]
  F2 --> F3["3 · Geração<br/>parallel-diverge<br/>4 lentes"]
  F3 --> F4["4 · Clustering<br/>converge-cluster<br/>sintetizador"]
  F4 --> F5["5 · Refinamento<br/>parallel-inquiry<br/>4 lentes · sem métodos"]
  F5 --> F6["6 · Priorização<br/>converge-decision-matrix<br/>5 lentes · sem dossiê · gate"]
  F6 --> F7["7 · Síntese<br/>synthesis<br/>orquestrador"]
  F7 --> ENT["<b>_monta_o_entregavel</b><br/>12 módulos · 7 fragmentos<br/>regras · quality-gate · reparo"]
  ENT --> FIM(["SessionResult<br/>degraded"])
```

### Fase 1 · Setup & Enquadramento

`frame-challenge` · `participacao: gate` (marco `framing`) · `consolidacao: synthesize` · artefato `00-briefing`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>participantes: []<br/>contrato.por_unidade: [desafio_qualificado]"]
  O["<b>orquestrador</b> Facilitador Estratégico<br/>system 2.027 chars<br/>contexto comum + estratégico + postura<br/>user 1.105 chars"]
  A["<b>artefato</b> 00-briefing<br/>contributors 0/0 · phase_ok"]
  M["bloco brief.desafio_qualificado"] --> MOD["módulo <b>enquadramento</b><br/>origem método"]
  K --> O --> A --> M
```

### Fase 2 · Leitura Setorial e Voz do Cliente

`parallel-inquiry` (mode `inquiry`) · `consolidacao: record` · `leitura.dossie: 2` · `teto_de_palavras: 600` · artefato `01-setor-usuario`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>leitura.dossie 2<br/>unidades: pesquisador 3 (grupo-alvo)<br/>contrato.por_unidade por especialista<br/>nivel_da_fase: [como_podemos]"]
  K --> L1 & L2
  L1["<b>lente</b> setor-financeiro<br/>métodos: brainstorming · competitive-landscape · regulatory-landscape<br/>cortados pelo teto: actors-map · swot · concept-card<br/>recortes: estrutura-e-regulacao · players-e-movimentos<br/>user 15.814 chars"]
  L2["<b>lente</b> pesquisador-de-design<br/>métodos: brainstorming · target-group · cx-map · actors-map<br/>cortados: wwwwwh · problem-definition · empathy-map · concept-card<br/>recortes: comportamento-pme · letramento-financeiro<br/>user 16.356 chars"]
  L1 & L2 --> O["<b>orquestrador</b><br/>cabeçalho do record<br/>user 3.352 chars"]
  O --> A["<b>artefato</b> 01-setor-usuario<br/>2/2 ok"]
  A --> B1["bastidores.leitura_setorial<br/>bastidores.voz_cliente"] --> M1["módulo <b>percurso-do-comite</b><br/>origem sistema"]
  A --> B2["orchestrator: brief.como_podemos"] --> M2["módulo <b>enquadramento</b>"]
```

### Fase 3 · Geração de Ideias

`parallel-diverge` (mode `divergence`) · `consolidacao: record` · `leitura.dossie: 2` · `unidades: 5` · `teto_de_palavras: 400` · artefato `02-ideias`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>contrato.por_unidade:<br/>[titulo, descricao, problema, embasamento]<br/>tarefa_por_especialista × 4"]
  K --> L1 & L2 & L3 & L4
  L1["<b>lente</b> setor-financeiro<br/>brainstorming · competitive-landscape · regulatory-landscape<br/>2 recortes · user 16.818"]
  L2["<b>lente</b> pesquisador-de-design<br/>brainstorming · target-group · cx-map · actors-map<br/>2 recortes · user 15.624"]
  L3["<b>lente</b> analista-de-mercado<br/>brainstorming · market-sizing · business-model-canvas<br/>2 recortes · user 16.696"]
  L4["<b>lente</b> parcerias-e-ecossistema<br/>actors-map · stakeholders-map · business-model-canvas<br/>2 recortes · user 16.383"]
  L1 & L2 & L3 & L4 --> O["<b>orquestrador</b><br/>cabeçalho do record<br/>user 2.985 chars"]
  O --> A["<b>artefato</b> 02-ideias<br/>4/4 ok · 1.365 chars"]
  A --> B["bastidores.inventario_conceitos"] --> M["módulo <b>percurso-do-comite</b>"]
```

### Fase 4 · Clustering de Ideias

`converge-cluster` (mode `synthesis`) · `participantes: [sintetizador]` · `consolidacao: none` · `leitura.registro: true` · `leitura.anterior: [setup, geracao]` · artefato `03-conceitos-clusterizados`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>unidades 5<br/>contrato.por_unidade: [nome, conceito, ideias, id]<br/>nivel_da_fase: [criterio_de_agrupamento]"]
  K --> L["<b>lente</b> analisador-de-padroes<br/>o sintetizador, via _binda_synthesizer<br/>métodos: affinity-diagram · people-connections-map<br/>sem dossiê · registros 1.401 chars (íntegra, só as 2 fases)<br/>user 10.721"]
  L --> A["<b>artefato</b> 03-conceitos-clusterizados<br/>a contribuição, como escrita"]
  A --> B["conceitos"] --> M["módulo <b>cartoes-de-oportunidade</b><br/>origem método (concept-card)"]
```

### Fase 5 · Refinamento e Viabilidade

`parallel-inquiry` (mode `inquiry`) · `consolidacao: transpose` · `leitura.dossie: 2` · **`leitura.metodos: false`** · `leitura.registro: true` · `leitura.anterior: [setup, clustering]` · `unidades: 5` de `prior` (rótulo `conceito`) · `teto_de_palavras: 1100` · artefato `04-refinamento`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>metodos: false<br/>contrato.por_unidade por especialista<br/>nivel_da_fase: [resumo_do_conceito]"]
  K --> L["<b>4 lentes</b> setor · design · mercado · parcerias<br/><b>nenhum método no prompt</b><br/>os mesmos 2 recortes da fase 2<br/>user 9.4k a 11.3k"]
  L --> O["<b>orquestrador</b><br/>transpose sem unidades na contribuição:<br/>fail-soft, consolida por modelo<br/>user 4.425"]
  O --> A["<b>artefato</b> 04-refinamento<br/>4/4 ok"]
  A --> B1["conceitos"] --> M1["módulo <b>cartoes-de-oportunidade</b>"]
  A --> B2["riscos.por_conceito"] --> M2["módulo <b>riscos-por-oportunidade</b><br/>origem método (risk-matrix)"]
  A --> B3["bastidores.pressao"] --> M3["módulo <b>percurso-do-comite</b>"]
```

### Fase 6 · Priorização

`converge-decision-matrix` (mode `convergence`) · `participacao: gate` (marco `winner`) · `consolidacao: synthesize` · **`leitura.dossie: 0`** · `registro: true` · `direto: 2` · `anterior: [setup, clustering, refinamento]` · `lente:` os 4 refinadores · `unidades: 5` de `prior` · `teto_de_palavras: 500` · artefato `05-priorizacao`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>dossie 0 · lente: só a própria<br/>nivel_da_fase: [eliminados]<br/>tarefa: orchestrator_auto (sem pessoa)"]
  K --> L1 & L2
  L1["<b>4 lentes</b> setor · design · mercado · parcerias<br/>pontuam 1 a 5 pela própria lente<br/><b>nenhum recorte</b><br/>mercado: brainstorming · market-sizing · bmc<br/>cortados: guiding-criteria · <b>decision-matrix</b> · concept-card"]
  L2["<b>lente</b> avaliador-critico<br/>aplica o eliminatório regulatório<br/>causes-diagram · iceberg-model · fishbone"]
  L1 & L2 --> O["<b>orquestrador</b><br/>reescreve num registro novo<br/>postura: viabilidade regulatória<br/>user 5.830"]
  O --> A["<b>artefato</b> 05-priorizacao<br/>5/5 ok"]
  A --> B1["decisao"] --> M1["<b>criterios-de-priorizacao</b> · <b>matriz-de-priorizacao</b><br/><b>dispersao-impacto-esforco</b> · <b>eliminados</b><br/>origem método (guiding-criteria · decision-matrix)"]
  A --> B2["conceitos[].score"] --> M2["<b>cartoes-de-oportunidade</b><br/>score reconciliado da matriz"]
```

### Fase 7 · Síntese Executiva

`synthesis` · `participantes: []` · `consolidacao: synthesize` · `leitura.registro: true` · artefato `06-sintese`

```mermaid
flowchart LR
  K["<b>chaves</b><br/>contrato.por_unidade: [principal, racional,<br/>primeira_acao, criterio_de_sucesso,<br/>recomendados, descartados, plano_de_acao]"]
  K --> O["<b>orquestrador</b><br/>sintetize num readout decisivo<br/>system 2.027 · user 4.436"]
  O --> A["<b>artefato</b> 06-sintese"]
  A --> B["recomendacao"] --> M["<b>veredito-do-comite</b> · <b>ideias-descartadas</b> · <b>plano-de-acao</b><br/>origem orquestrador"]
```

Os dois `participacao: gate` (fases 1 e 6) não pausaram porque a simulação rodou sem `gate_pause` (autônoma, `interactive=False`); é o que a [[03-execucao]] descrevia em 07/09: o gate é honrado no código e o efeito real chega com a retomada. O efeito chegou em 12/09, com o [[executor]]: em Manual a sessão pausa como `awaiting` e volta por `/resume`.

## O entregável: do exemplo montado ao veredito

### A montagem: 12 módulos, na ordem do layout

```mermaid
flowchart LR
  subgraph ORQ["origem orquestrador"]
    direction TB
    M1["cabecalho-do-comite<br/>titulo"]
    M9["veredito-do-comite<br/>recomendacao.*"]
    M10["ideias-descartadas"]
    M11["plano-de-acao"]
  end
  subgraph MET["origem método (gera:)"]
    direction TB
    M2["enquadramento<br/>brief.* ← problem-definition"]
    M3["cartoes-de-oportunidade<br/>conceitos ← concept-card<br/>regras premissa-fecha · cifra-sem-tag"]
    M4["criterios-de-priorizacao<br/>decisao.criterios ← guiding-criteria<br/>regra todos-ou-nenhum"]
    M6["matriz-de-priorizacao<br/>decisao.matriz ← decision-matrix<br/>regra linha-da-matriz"]
    M5["dispersao-impacto-esforco<br/>decisao.ranking ← decision-matrix<br/>regra numerico"]
    M7["eliminados<br/>decisao.eliminados ← decision-matrix"]
    M8["riscos-por-oportunidade<br/>riscos.* ← risk-matrix"]
  end
  subgraph SIS["origem sistema"]
    M12["percurso-do-comite<br/>bastidores.*"]
  end
```

### O que o motor fez com eles

```mermaid
flowchart TB
  ART["7 artefatos · 16 contribuições cruas (panel 16/16)"]
  ART --> MONT["<b>_exemplo_montado</b><br/>os 12 módulos acima, contrato + _opcionais + _regras"]
  MONT --> STR["<b>structured.py</b> · 7 fragmentos<br/>brief · conceitos · decisao · riscos · recomendacao · bastidores · titulo<br/>2 tentativas cada · stub: 0 de 7 estruturados → fallback"]
  STR --> REG["<b>regras.py</b> aplica as _regras<br/>linha-da-matriz acusou: matriz ausente"]
  REG --> REN["<b>deliverable.py</b> renderiza<br/>31.213 chars · 19 missing_slots"]
  REN --> JUIZ["<b>quality-gate</b><br/>rubrica readout-workshop · 22 dimensões · 1 amostra<br/>juiz declarado openai:gpt-5.4, herda o stub<br/>amostra perdida: veredito não disponível"]
  JUIZ -->|fail| REP["<b>ciclo de reparo</b> (full)<br/>re-estrutura os 7 fragmentos · não converteu"]
  REP --> DEG["<b>Deliverable</b> degraded<br/>reprovado no quality-gate: matriz de decisão ausente"]
  DEG --> FIM(["SessionResult · degraded"])
```

## O que entrou em cada prompt, medido

| Fase | Forma | Quem | Métodos no prompt (mode da primitiva ∩ card, teto 9.000 chars) | Recortes (`leitura.dossie`) | user (chars) |
|---|---|---|---|---|---|
| 1 Setup | frame-challenge | orquestrador | — | — | 1.105 |
| 2 Leitura | parallel-inquiry | setor · design | 3 · 4 (3 · 4 cortados pelo teto) | 2 · 2 | 15.814 · 16.356 |
| 3 Geração | parallel-diverge | setor · design · mercado · parcerias | 3 · 4 · 3 · 3 | 2 cada | 15.624 a 16.818 |
| 4 Clustering | converge-cluster | sintetizador | 2 (affinity-diagram · people-connections-map) | 0 (não tem dossiê) | 10.721 |
| 5 Refinamento | parallel-inquiry | os 4 refinadores | **0** (`metodos: false`) | 2 cada | 9.380 a 11.337 |
| 6 Priorização | converge-decision-matrix | os 4 + avaliador-critico | 3 · 4 · 3 · 3 · 3 | **0** (`dossie: 0`) | 10.560 a 11.825 |
| 7 Síntese | synthesis | orquestrador | — | — | 4.436 |

O `system` de cada lente fica estável na sessão inteira (4.361 a 5.514 chars: persona + contexto comum + dossiê); o do orquestrador tem 2.027 chars e é o único com o contexto estratégico; a postura vai aos dois (a lente também lê "viabilidade regulatória não negociável"). É o não-vazamento que a [[04-injecao]] descreve, visto acontecer.

## Os três mapas seção → fase, neste squad

| Seção | medido (o que o motor usa) | declarado (`blocos_do_entregavel`) | derivado (fase × `gera:` × módulo) |
|---|---|---|---|
| `brief` | frame-challenge · parallel-inquiry | frame-challenge · parallel-inquiry | parallel-inquiry |
| `conceitos` | converge-cluster · peer-review · parallel-inquiry · decision-matrix · synthesis | converge-cluster · parallel-inquiry · decision-matrix | parallel-inquiry · decision-matrix |
| `decisao` | parallel-diverge · converge-cluster · decision-matrix | decision-matrix | parallel-inquiry · decision-matrix |
| `riscos` | parallel-inquiry · peer-review · decision-matrix | parallel-inquiry | decision-matrix |
| `recomendacao` | decision-matrix · synthesis | synthesis | synthesis |
| `bastidores` | (não focado) | parallel-inquiry · parallel-diverge | converge-cluster |
| `titulo` | frame-challenge · synthesis | (ninguém declara) | synthesis |

O medido responde "o que o modelo precisa **ler** para escrever a seção"; o declarado, "o que o autor disse"; o derivado, "quem **escreve**". Nenhum coincide, e é por isso que o default continua `medido` ([[entregavel#Quem alimenta o quê — `blocos_do_entregavel`]]).

## O que a simulação mostrou que o mapa não dizia

1. **`concept-card` nunca chega a um prompt neste squad.** A chain de herança diz que `cartoes-de-oportunidade` chega pelos quatro refinadores via `concept-card` (e a guarda 2 aceita). Na sessão: nas fases 2, 3 e 6 o método é o último da tabela do card e cai no teto de 9.000 chars; na fase 5, a única que refina, `leitura.metodos: false` desliga todos. Herdar é poder, não fazer; aqui é poder que nunca vira prompt. Quem decide se isto é problema é o autor do squad: ou o card sobe o `concept-card` na ordem (o `ordinal` é o corte), ou a fase 5 liga `metodos: 1`.
2. **`decision-matrix` cai pelo teto na fase da matriz.** Para o analista de mercado e para parcerias, o método que gera `matriz-de-priorizacao`, `dispersao-impacto-esforco` e `eliminados` fica fora do prompt em `priorizacao` (o card lista `brainstorming`, `market-sizing`, `business-model-canvas` antes). A matriz sai mesmo assim porque a tarefa por especialista já diz "pontue de 1 a 5", e o dente da matriz é do motor. Mesma decisão do item 1: ordem no card ou `leitura.metodos` na fase.
3. **O sintetizador entra como lente, não como orquestrador.** `participantes: [sintetizador]` resolve `analisador-de-padroes` via `_binda_synthesizer` e ele passa pelo mesmo `_uma_lente` dos demais (spawn com métodos filtrados por `synthesis`). É o que a [[03-execucao]] desenha; a simulação confirma que ele não recebe o contexto estratégico.
4. **`transpose` tem fail-soft.** Sem unidades na contribuição (o stub não as escreve), a consolidação cai para "por modelo" com aviso, em vez de derrubar a fase. `phase_ok` ficou `true`.
5. **O reparo roda mesmo sem juiz.** O quality-gate perdeu a amostra (stub), o veredito ficou "não disponível" e o motor ainda assim entrou no ciclo de reparo `full` com o motivo do dente da matriz. É o comportamento certo (o dente é do motor, não do juiz), e custa um segundo passe de 7 estruturações.

## Como repetir

```bash
cd apps/api-ai-squad
.venv/Scripts/python.exe <scratch>/simular_comite.py "$PWD" <pasta-de-saida>
```

O script vive no scratchpad da sessão de 07/09 e não no repo, de propósito: é uma medição, não uma ferramenta. Ele importa `pytest` e `conftest` para herdar o ambiente hermético da suíte, força `CORPUS_SOURCE=files` nos dois `config`, liga `AUDIT_LOG` para a pasta de saída e chama `CrewRunner(provider=StubProvider()).run(squad_slug=..., interactive=False)`. O trilho consolidado está em `simulacao-comite-de-oportunidades.json` ao lado desta nota; o `.jsonl` bruto da auditoria (480 KB, com todos os prompts) ficou fora do repo.

## Ver também

[[opportunity-committee]] (a nota gerada, com a tabela módulo → por quem chega → fase) · [[canvas/gerados/squad--opportunity-committee.canvas|o canvas do squad]] · [[03-execucao]] · [[modulo]] · [[RELATORIO]]
