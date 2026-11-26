---
name: ideation-workshop-v3
type: recipe
backbone: "Creative Problem Solving (3 estágios, 6 passos) + crítica cega por pares + indagação dialética (tese × antítese) + verificação independente do entregável"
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
    hint: "Divergência radical, provocação, 1+1=3, antítese deliberada"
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
  - id: 1
    name: "Explorar o Desafio"
    primitive: parallel-inquiry
    gate: framing
    participants: [researcher, strategist]
    fields:
      per_unit: [problem_statement, hmw]
      readout_block: [problem_statement_hmw, bastidores.resumo_problem_definition]
    tasks:
      researcher: "Mapeie grupos-alvo e a jornada atual com dores priorizadas, a partir do briefing."
      strategist: "Rascunhe 4-6 critérios-guia curtos e verificáveis a partir do briefing, com justificativa de 1 linha cada. Todos terão o mesmo peso na matriz da fase 5. Estes critérios são um CONTRATO: viram as colunas da matriz de decisão, não invente outros depois."
      orchestrator: "Consolidar definição de problema e critérios. Validar os dois com o usuário antes de avançar para divergência."
    artifact: 01-problem-definition
  - id: 2
    name: "Gerar Ideias"
    primitive: parallel-diverge
    participants: all
    fields:
      per_unit: [titulo, descricao, autor]
      readout_block: bastidores.ideias_por_participante
    tasks:
      provocateur: "Além do volume, produza ao menos UMA ideia que CONTRADIZ a premissa central do researcher (antítese deliberada): se o caminho óbvio é 'plataforma colaborativa', proponha o oposto estrutural. Marque-a como `antítese:`."
      critic: "Nesta fase a crítica está suspensa, você também gera ideias. Sua lente: ideias que neutralizam riscos ou atacam suposições do problema."
    artifact: 02-idea-raw   # outputs brutos agrupados (com autoria de TODOS, incl. crítico e antítese); garantia contra perda em falha de fase 3
  - id: 3
    name: "Clusterizar"
    primitive: converge-cluster
    variant: inventario-clusterizado
    participants: [synthesizer]
    fields:
      per_unit: [nome, ideias, destaque, criterio]
      readout_block: decisao.ranking
    tasks:
      synthesizer: "Garanta que os finalistas sejam MATERIALMENTE DISTINTOS: pelo menos dois clusters que difiram em grupo-alvo, mecanismo ou forma de captura de valor. Preserve a `antítese:` como cluster próprio."
      orchestrator: "Se todos os clusters forem variações de um único conceito, isto é um achado ('convergência prematura'): registre-o explicitamente."
    artifact: 03-idea-inventory
  - id: 4
    name: "Crítica por Pares"
    primitive: anonymous-peer-review
    participants: all
    fields:
      per_unit: [ponto_cego, o_que_todos_perderam, forca_relativa]
      readout_block: bastidores.critica_por_participante
    tasks:
      critic: "Para cada conceito finalista: explicite as 2-3 suposições críticas, aponte a mais frágil e descreva o modo de falha concreto, com uma mitigação possível. Termine com a frase de UMA linha que resume seu ponto mais forte."
    artifact: 04-peer-review   # consolidado COM atribuição por autor (revelada na transcrição), garante o crítico registrado como autor de uma contribuição própria
  - id: 5
    name: "Decidir"
    primitive: converge-decision-matrix
    gate: winner
    participants: [strategist]
    fields:
      per_unit: [celulas, score, impacto, viabilidade]
      readout_block: [decisao, bastidores.resumo_decisao]
    tasks:
      strategist: "Monte a matriz GRADE-COMPLETA: TODAS as ideias finalistas (>=3 quando existirem opções distintas reais) x TODOS os critérios-guia da fase 1 (mesmos eixos). Pontue cada célula (1-5) com justificativa de 1 linha. Registre também impacto e viabilidade (0-100, eixos do scatter). Se só existe UM conceito real, NÃO encene comparação: reporte 'sem disputa real' como achado."
      orchestrator: "Apresentar o ranking ao usuário antes de commitar o vencedor. Registrar qualquer divergência entre score e julgamento, e qualquer critério que tenha mudado em relação à fase 1 (rastreabilidade)."
    artifact: 05-decision-matrix
  - id: 6
    name: "Planejar o Teste"
    primitive: parallel-inquiry
    participants: [executor, strategist]
    fields:
      per_unit: [hipotese_central, formato_teste, com_quem, o_que_medir, recursos, riscos_adocao]
      readout_block: plano
    tasks:
      executor: "Plano de teste do conceito vencedor com HIPÓTESE FALSIFICÁVEL: 'Acreditamos que [ação] para [grupo-alvo] vai gerar [resultado mensurável]; saberemos que erramos se [sinal concreto]'. Depois: formato mais barato/rápido, com quem testar, o que medir, e a primeira coisa a fazer segunda de manhã."
      strategist: "Plano de ação: responsáveis por papel/função do patrocinador (nunca pessoas inventadas). Inclua recursos necessários e riscos de adoção."
    artifact: 06-prototype-plan
  - id: 7
    name: "Síntese & Readout"
    primitive: synthesis
    fields:
      per_unit: [concordancias, divergencias, pontos_cegos, recomendacao, primeira_acao]
      readout_block: sintese
    artifact: 07-sintese
---

# Ideation Workshop v3 — Workshop de Ideação (qualidade endurecida + verificação independente)

Promoção do `crew_v1.4`: parte da receita endurecida da `ideation-workshop-v2` (antítese
dialética, critérios-contrato, crítica atribuível, matriz grade-completa, hipótese
falsificável, gates HITL `framing`/`winner`) e acrescenta a contribuição realmente nova da V1.4
portável ao motor: a **verificação independente do entregável** (`verificador-independente`).

A verificação é ligada pelo manifesto do time (`quality_gate.enabled: true` em
`data/squads/innovation-crew-v3.yaml`), não pela receita: depois que o entregável é construído,
um agente de contexto fresco aplica as 6 dimensões canônicas (independent-check) e devolve um
veredito estruturado (`pass | pass-com-ressalvas | fail`), exposto no entregável nativo.

## Quando usar esta receita
Desafio aberto de inovação/design que pede exploração, ideias por múltiplas lentes e convergência estruturada, com um selo de verificação independente sobre o entregável. Não use para decisão binária (use `decision-council`) nem para antecipar posições de atores reais (use `synthetic-focus-group`).

## Lógica da receita
Diverge-Converge sobre o backbone CPS, com um mecanismo dialético embutido: entender o problema (fases 0-1, fixando critérios-guia), gerar com ousadia **e com uma antítese deliberada** (fase 2), organizar preservando o contraste (fase 3), estressar com crítica cega **atribuível** (fase 4), decidir com uma matriz grade-completa nos mesmos critérios (fase 5), aterrissar em plano testável com hipótese falsificável (fase 6), sintetizar (fase 7) e **verificar de forma independente** (quality-gate pós-síntese).

## Notas de condução
- O título sugerido do orquestrador é **Facilitador**.
- Proteja a divergência da crítica prematura (o `critic` também gera ideias na fase 2) e a convergência da indecisão.
- **Force o contraste, não só o volume.** O `provocateur` deve produzir ao menos uma antítese da premissa dominante (indagação dialética, fonte: Schwenk 1990; Schweiger et al.: +33-34% de qualidade de decisão vs. consenso). Se a sessão convergir cedo num único conceito, isso é um achado a reportar, não algo a maquiar com variações cosméticas.
- **Critérios são contrato.** Os 4-6 critérios-guia fixados na fase 1 são exatamente as colunas da matriz da fase 5. Mudança de critério entre as fases exige racional explícito (rastreabilidade).
- **Todo membro deve aparecer como autor.** Em particular o `critic`: ele gera ideias na fase 2 (preservadas com autoria) e produz a crítica atribuível da fase 4. Um readout em que o crítico não autorou nada falhou a receita.
- **Verificação é independente.** O verificador não viu o processo: avalia o entregável como o receptor final o veria. Um veredito `fail` ou `pass-com-ressalvas` não é maquiado, é exibido.

## Variações permitidas
- Sessão curta: fundir as fases 5 e 6 (decisão + plano numa rodada). A matriz grade-completa e a hipótese falsificável continuam obrigatórias.
- Sem `executor` no elenco: o `strategist` assume o plano de teste (com perda declarada de profundidade).
