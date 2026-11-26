---
name: concept-ideation-sprint
type: recipe
backbone: "Design Driven Data Science (reenquadramento empático → divergência multidisciplinar → clustering → concept cards → priorização 360º)"
roles:
  - id: methodology-lead
    archetype: expert
    hint: "Método e empatia: reenquadra o desafio pela lente humana e estrutura as ideias em conceitos detalhados"
  - id: sector-expert
    archetype: stakeholder
    hint: "Realidade setorial: ancora as ideias nas restrições físicas, técnicas e regulatórias do domínio"
  - id: tech-architect
    archetype: expert
    hint: "Viabilização técnica: conecta os desafios a soluções algorítmicas e integra sistemas existentes"
  - id: synthesizer
    archetype: synthesizer
    hint: "Padrões e clustering: organiza o volume de ideias em territórios de solução coerentes"
  - id: strategist
    archetype: expert
    hint: "ROI e viabilidade: garante que os conceitos finais sejam financeiramente sustentáveis"
phases:
  - id: 0
    name: "Setup & Enquadramento"
    primitive: frame-challenge
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Reenquadramento"
    primitive: parallel-inquiry
    participants: [methodology-lead]
    hitl: true
    gate: framing
    fields:
      per_unit: [pergunta_de_abertura]
      readout_block: [pergunta_de_abertura, processo.resumo_reenquadramento]
    tasks:
      methodology-lead: "Reenquadre o desafio pela lente humana e entregue uma pergunta de abertura validada que guiará a divergência."
      orchestrator: "Validar a pergunta de abertura com o usuário antes de avançar."
    artifact: 01-reenquadramento
  - id: 2
    name: "Ideação (Divergência)"
    primitive: parallel-diverge
    participants: [methodology-lead, sector-expert, tech-architect, strategist]
    fields:
      per_unit: [titulo, descricao, autor]
      readout_block: processo.divergencia_por_lente
    artifact: 02-idea-raw
  - id: 3
    name: "Clusterização"
    primitive: converge-cluster
    variant: inventario-clusterizado
    participants: [synthesizer]
    fields:
      per_unit: [nome, descricao, ideias]
      readout_block: [territorios, processo.criterio_de_clustering]
    artifact: 03-idea-inventory
  - id: 4
    name: "Detalhamento"
    primitive: parallel-inquiry
    participants: [methodology-lead]
    fields:
      per_unit: [nome, territorio, proposta_de_valor, tecnologia_habilitadora, logica_financeira, primeiro_passo]
      readout_block: conceitos
    tasks:
      methodology-lead: "Para cada cluster (território), produza um Concept Card. Um card por cluster."
      orchestrator: "Validar com o usuário se os concept cards capturam bem as intenções dos clusters antes de avançar para priorização."
    artifact: 04-concept-cards
  - id: 5
    name: "Priorização (Matriz 360º)"
    primitive: converge-decision-matrix
    participants: [methodology-lead, sector-expert, tech-architect, strategist]
    fields:
      per_unit: [celulas, score, impacto, viabilidade]
      readout_block: decisao
    tasks:
      methodology-lead: "Avalie cada conceito pelo critério Impacto na Experiência do Usuário: o quanto elimina fricção real e habilita novo comportamento."
      sector-expert: "Avalie cada conceito pelo critério Prontidão Técnica: o quanto é implementável com a infraestrutura e regulação atuais."
      tech-architect: "Avalie cada conceito pelo critério Viabilidade de Dados e IA: o quanto os dados necessários já existem e a integração é factível."
      strategist: "Avalie cada conceito pelo critério Potencial de ROI: o quanto reduz OPEX/CAPEX ou abre nova receita com modelo sustentável."
      orchestrator: "Consolidar as notas em ranking. Apresentar top 3 com pontuação, racional e divergências notáveis entre avaliadores. Validar com o usuário antes de commitar o conceito vencedor para a síntese."
    artifact: 05-decision-matrix
  - id: 6
    name: "Síntese & Readout"
    primitive: synthesis
    fields:
      per_unit: [principal, racional, proximos_passos]
      readout_block: recomendacao
    artifact: readout
readout-template: "library/visual-artifacts/readout-concept-ideation-sprint.html"
---

# Concept Ideation Sprint

## Quando usar esta receita

Desafio complexo que exige tanto validação técnica/setorial quanto criatividade centrada no humano, e que precisa chegar a conceitos detalhados e priorizados — não apenas a uma lista de ideias. Use quando o grupo tem perspectivas radicalmente diferentes (tecnologia, metodologia, negócio, domínio) e o resultado esperado são conceitos acionáveis com proposta de valor, tecnologia habilitadora e lógica financeira claros.

Não use para: decisão binária sobre uma escolha já mapeada (use `decision-council`); pure adversarial sobre uma tese (use `structured-debate`); qualificação de oportunidades com pressão regulatória explícita (use `opportunity-committee`).

## Lógica da receita

O backbone é o Design Driven Data Science: reenquadrar primeiro (fase 0), formular o HMW com a lente metodológica (fase 1), divergir com vozes multidisciplinares (fase 2), organizar sem julgar (fase 3), detalhar para tornar testável (fase 4), e só então avaliar com critérios explícitos por lente (fase 5). A fase de detalhamento (concept cards) é o diferencial desta receita — garante que a priorização incide sobre conceitos ricos, não sobre rótulos vagos.

## Notas de condução

- O título sugerido do orquestrador é **Facilitador**.
- A pergunta de abertura (fase 1) é o filtro de toda a sessão: os concept cards da fase 4 devem responder a ela; o ranking da fase 5 parte dela.
- Proteja a divergência na fase 2: os agentes geram sem julgar — o clustering e o detalhamento resolvem a qualidade depois.
- Na fase 4, o `methodology-lead` transforma clusters em conceitos; os demais agentes não participam do spawn, mas o orquestrador pode solicitar insumos pontuais de outros papéis antes de validar com o usuário.
- Na fase 5, cada agente avalia pelo seu critério declarado (ver tasks) e justifica sua nota — o objetivo é revelar divergências, não forçar consenso.

## Variações permitidas

- Sessão curta: fundir fases 4 e 5 (methodology-lead produz os cards já com notas iniciais; demais agentes completam a matriz numa rodada única).
- Sem `sector-expert` no elenco: o `tech-architect` absorve a avaliação de Prontidão Técnica (com perda declarada de profundidade setorial).
