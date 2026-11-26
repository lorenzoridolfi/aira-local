---
name: synthetic-focus-group
type: recipe
backbone: "Grupo focal sintético: posições nominais + negociação em rodadas + mapa de acordo"
readout-template: "library/visual-artifacts/readout-synthetic-focus-group.html"
roles:
  - id: stakeholder
    archetype: stakeholder
    min: 4
    max: 6
    hint: "Atores de um ecossistema de decisão real, cada um com dossiê próprio (kind: dossier) e pontos cegos autênticos do papel"
phases:
  - id: 0
    name: "Setup & Enquadramento do Tema"
    primitive: frame-challenge
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Posições de Abertura"
    primitive: parallel-inquiry
    variant: nominal
    participants: [stakeholder]
    fields:
      per_unit: [nome, interesse_central, o_que_defende, o_que_teme]
      readout_block: [stakeholders, bastidores.posicoes_abertura]
    tasks:
      stakeholder: "Posição de abertura sobre o tema, 100% pela lógica do seu papel: interesse central, o que defende, o que teme, condições mínimas. Ancorada no seu dossiê."
    artifact: 01-opening-positions
  - id: 2
    name: "Debate & Negociação"
    primitive: round-robin
    participants: [stakeholder]
    rounds: [reacao-cruzada, disrupcao, concessoes]
    fields:
      per_unit: [reacao_cruzada, disrupcao, concessoes]
      readout_block: bastidores
    artifact: 02-debate-rounds
  - id: 3
    name: "Mapa de Acordo"
    primitive: converge-cluster
    variant: mapa-de-acordo
    fields:
      per_unit: [areas_de_acordo, pontos_tensao, bloqueios_duros]
      readout_block: mapa_convergencia
    artifact: 03-convergence-map
  - id: 4
    name: "Síntese & Readout para o Cliente"
    primitive: synthesis
    fields:
      per_unit: [zona_de_acordo, bloqueios_duros, pontos_emergentes, recomendacao, primeira_acao]
      readout_block: sintese
    artifact: readout
---

# Synthetic Focus Group — Grupo Focal Sintético de Stakeholders

## Quando usar esta receita
Antecipar como múltiplos atores reais reagiriam, negociariam e convergiriam sobre um tema estratégico multi-stakeholder — sem reunir os atores reais. Não use para ideação (use `ideation-workshop`) nem para pressure-test de uma decisão por lentes cognitivas (use `decision-council`).

## Lógica da receita
O debate aqui é **nominal por design** (ao contrário do peer review cego): numa negociação, *quem* sustenta a posição é exatamente o ponto — poder, incentivos e credibilidade moldam o que é negociável. A sequência reação → disrupção → concessões extrai a dinâmica real do ecossistema; o mapa de acordo a caracteriza; a síntese serve ao cliente definido no manifesto.

## Notas de condução
- O título sugerido do orquestrador é **Moderador**.
- **Grounding por dossiê:** cada stakeholder lê apenas o próprio dossiê (ver `grounding-protocol.md`). Dossiê vazio → o agente declara premissas, nunca inventa fatos.
- **Persistência de posição** entre rodadas é obrigatória (ver `round-robin.md` e `spawn-protocol.md`).
- **Preserve os pontos cegos** de cada papel — o manifesto deve listá-los; um stakeholder que enxerga tudo perdeu a função.
- A rodada de disrupção pode ser pulada se o tema já embute o choque; a reação cruzada pode repetir se revelar muita tensão nova. Máx. ~4 rodadas.

## Variações permitidas
- Cliente da síntese ≠ participante (consultoria sobre ecossistema de terceiro): apenas ajuste o campo de cliente no manifesto.
- Rodada extra de "proposta de pacote": o orquestrador monta um pacote de acordo a partir das concessões e testa numa rodada final de reação.
