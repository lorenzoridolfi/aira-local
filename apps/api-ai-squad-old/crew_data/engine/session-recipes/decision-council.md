---
name: decision-council
type: recipe
backbone: "LLM Council (Karpathy): paralelo puro + peer review cego + síntese do orquestrador"
readout-template: "library/visual-artifacts/readout-decision-council.html"
roles:
  - id: advisor
    archetype: thinking-lens
    min: 4
    max: 6
    hint: "Lentes cognitivas complementares com tensões mapeadas (ex.: contrarian, first-principles, expansionist, outsider, executor)"
phases:
  - id: 0
    name: "Setup & Enquadramento da Decisão"
    primitive: frame-challenge
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Aconselhamento Independente"
    primitive: parallel-inquiry
    variant: anonima
    participants: [advisor]
    fields:
      per_unit: [conselheiro, lente, texto, celulas]
      readout_block: [bastidores.posicoes_iniciais, mapa_posicoes.linhas]
    tasks:
      advisor: "Analise a decisão 100% pela sua lente: posição, raciocínio, maiores riscos/oportunidades que SUA lente revela."
    artifact: 01-advisor-positions
  - id: 2
    name: "Revisão Cega por Pares"
    primitive: anonymous-peer-review
    participants: [advisor]
    fields:
      per_unit: [critica_cruzada, ponto_divergente]
      readout_block: bastidores.critica_cruzada
    artifact: 02-peer-review
  - id: 3
    name: "Síntese Final"
    primitive: synthesis
    fields:
      per_unit: [concordancias, divergencias, pontos_cegos, opcao_recomendada, racional, dissent, primeira_acao]
      readout_block: veredito
    artifact: 03-sintese
---

# Decision Council — Conselho de Decisão

## Quando usar esta receita
Pressure-test de **uma** decisão de alto risco já formulada (fazer ou não, A ou B, agora ou depois). Não use para ideação aberta (use `ideation-workshop`).

## Lógica da receita
A adaptação do LLM Council: a mesma questão despachada para lentes independentes, crítica cega entre elas, síntese com autonomia. O valor está na independência radical das fases 1-2 — nenhum conselheiro vê os outros até a crítica, e na crítica não sabe quem escreveu o quê.

## Notas de condução
- O título sugerido do orquestrador é **Árbitro**.
- O elenco ideal cobre ângulos cognitivos, não disciplinas: o manifesto deve mapear as tensões entre conselheiros (quem maximiza o quê, quem ignora o quê).
- A síntese pode discordar da maioria — declare quando o argumento dissidente vencer.
