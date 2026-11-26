---
name: structured-debate
type: recipe
backbone: "Debate adversarial por turnos: proponente vs. oponente com mediação"
readout-template: "library/visual-artifacts/readout-structured-debate.html"
roles:
  - id: proponent
    archetype: thinking-lens
    hint: "Defende a posição/tese com os melhores argumentos disponíveis"
  - id: opponent
    archetype: evaluator
    hint: "Contesta especificamente os argumentos reais — não os que gostaria de combater"
  - id: mediator
    archetype: thinking-lens
    hint: "Julga o mérito dos argumentos, não as posições; pede esclarecimento antes de decidir"
phases:
  - id: 0
    name: "Setup & Enquadramento da Tese"
    primitive: frame-challenge
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Debate por Turnos"
    primitive: round-robin
    variant: turnos-adversariais
    participants: [proponent, opponent, mediator]
    rounds: [defesa, contestacao, replica, mediacao]
    fields:
      per_unit: [defesa, contestacao, replica, mediacao]
      phase_level: [argumentos_sobreviveram, argumentos_cairam, ressalvas]
      readout_block: [debate, argumentos]
    artifact: 01-debate-record
  - id: 2
    name: "Síntese"
    primitive: synthesis
    fields:
      per_unit: [resultado, argumento_decisivo, primeira_acao]
      readout_block: [tese, veredito]
    artifact: 02-sintese
---

# Structured Debate — Debate Estruturado

## Quando usar esta receita
Uma tese controversa que merece adversarial puro: vale a pena fazer X? A afirmação Y se sustenta? Use quando o valor está no choque direto de argumentos, não na diversidade de lentes (use `decision-council` para isso).

## Lógica da receita
A variante de turnos adversariais do `round-robin` (a única sequencial): o proponente defende, o oponente contesta os argumentos **reais**, o proponente replica incorporando ou refutando com evidência nova, o mediador julga o mérito. A síntese final separa o que sobreviveu ao ataque do que caiu.

## Notas de condução
- O título sugerido do orquestrador é **Mediador da Sessão** (o `mediator` agente julga o mérito; o orquestrador conduz o processo).
- A réplica é opcional — pule se a contestação não trouxe material novo.
- Esta receita demonstra a propriedade central do framework: um tipo de sessão inteiramente novo usando **zero** componentes novos — apenas uma combinação inédita de primitivas existentes.
