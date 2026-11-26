---
name: ideation-workshop
type: recipe
backbone: "Creative Problem Solving (3 estágios, 6 passos) + crítica cega por pares"
readout-template: "library/visual-artifacts/readout-ideation-workshop.html"
roles:
  - id: researcher
    archetype: expert
    hint: "Empatia: usuário, necessidades, dores"
  - id: strategist
    archetype: expert
    hint: "Critérios, viabilidade de negócio, ajuste estratégico"
  - id: provocateur
    archetype: thinking-lens
    hint: "Divergência radical, provocação, 1+1=3"
  - id: executor
    archetype: expert
    hint: "Execução: o caminho mais rápido e barato de testar"
  - id: critic
    archetype: evaluator
    hint: "Falhas fatais, suposições, pontos cegos"
  - id: synthesizer
    archetype: synthesizer
    hint: "Padrões, clusters, síntese — transforma volume em estrutura"
phases:
  - id: 0
    name: "Setup & Enquadramento"
    primitive: frame-challenge
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Explorar o Desafio"
    primitive: parallel-inquiry
    participants: [researcher, strategist]
    hitl: true
    gate: framing
    fields:
      per_unit: [problem_statement, hmw]
      readout_block: [problem_statement_hmw, bastidores.resumo_problem_definition]
    tasks:
      researcher: "Mapeie grupos-alvo e a jornada atual com dores priorizadas, a partir do briefing."
      strategist: "Rascunhe 4-6 critérios-guia curtos e verificáveis a partir do briefing, com justificativa de 1 linha cada."
      orchestrator: "Consolidar definição de problema e critérios. Validar o problem statement com o usuário antes de avançar para divergência."
    artifact: 01-problem-definition
  - id: 2
    name: "Gerar Ideias"
    primitive: parallel-diverge
    participants: all
    slots: { provocateur: provocateur, critic: critic }
    fields:
      per_unit: [titulo, descricao, autor]
      readout_block: bastidores.ideias_por_participante
    artifact: 02-idea-raw
  - id: 3
    name: "Clusterizar"
    primitive: converge-cluster
    variant: inventario-clusterizado
    participants: [synthesizer]
    fields:
      per_unit: [nome, ideias, destaque, criterio]
      readout_block: decisao.ranking
    artifact: 03-idea-inventory
  - id: 4
    name: "Crítica por Pares"
    primitive: anonymous-peer-review
    participants: all
    fields:
      per_unit: [ponto_cego, o_que_todos_perderam, forca_relativa]
      readout_block: bastidores.critica_por_participante
    artifact: 04-peer-review
  - id: 5
    name: "Decidir"
    primitive: converge-decision-matrix
    participants: [strategist]
    hitl: true
    gate: winner
    fields:
      per_unit: [celulas, score, impacto, viabilidade]
      readout_block: [decisao, bastidores.resumo_decisao]
    tasks:
      orchestrator: "Apresentar o ranking de conceitos ao usuário (top 3 com pontuação e racional) antes de commitar o vencedor para a fase de plano de teste. Só avança após confirmação."
    artifact: 05-decision-matrix
  - id: 6
    name: "Planejar o Teste"
    primitive: parallel-inquiry
    participants: [executor, strategist]
    fields:
      per_unit: [hipotese_central, formato_teste, com_quem, o_que_medir, recursos, riscos_adocao]
      readout_block: plano
    tasks:
      executor: "Plano de teste do conceito vencedor: hipótese central, formato mais barato/rápido, com quem testar, o que medir, o que valida ou falseia a hipótese, e a primeira coisa a fazer segunda de manhã."
      strategist: "Plano de ação (acceptance finding): quem é responsável pelo quê, recursos necessários, riscos de adoção."
    artifact: 06-prototype-plan
  - id: 7
    name: "Síntese & Readout"
    primitive: synthesis
    fields:
      per_unit: [concordancias, divergencias, pontos_cegos, recomendacao, primeira_acao]
      readout_block: sintese
    artifact: readout
---

# Ideation Workshop — Workshop de Ideação Colaborativa

## Quando usar esta receita
Desafio aberto de inovação/design que pede exploração, ideias por múltiplas lentes e convergência estruturada. Não use para decisão binária (pressão sobre uma escolha única) nem para antecipar posições de atores reais.

## Lógica da receita
Diverge-Converge sobre o backbone CPS: entender o problema (fases 0-1), gerar com ousadia (fase 2), organizar sem julgar (fase 3), estressar com crítica cega (fase 4), decidir com critérios (fase 5), aterrissar em plano testável (fase 6), sintetizar (fase 7).

## Notas de condução
- O título sugerido do orquestrador é **Facilitador**.
- Proteja a divergência da crítica prematura (o `critic` também gera ideias na fase 2) e a convergência da indecisão.
- O papel `provocateur` lidera a ousadia na fase 2 com heurísticas de provocação (do repertório declarado no próprio `agent.md` do agente).

## Variações permitidas
- Sessão curta: fundir as fases 5 e 6 (decisão + plano numa rodada).
- Sem `executor` no elenco: o `strategist` assume o plano de teste (com perda declarada de profundidade).
