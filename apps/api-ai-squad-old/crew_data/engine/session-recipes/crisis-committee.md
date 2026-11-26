---
name: crisis-committee
type: recipe
backbone: "Sala de crise / stress-test de cenário: enquadramento em dois turnos + deliberação paralela independente + síntese em manchete e matriz de impacto"
readout-template: "library/visual-artifacts/readout-crisis-committee.html"
roles:
  - id: panelist
    archetype: expert
    min: 3
    max: 6
    hint: "Especialista ou lente que avalia o impacto do cenário sob sua perspectiva irredutível (setor, consumidor, risco, tecnologia, ou lente de futuro). Arquétipo indicativo — o socket aceita lentes heterogêneas (stakeholder, expert, thinking-lens)."
phases:
  - id: 0
    name: "Enquadramento do cenário"
    primitive: frame-challenge
    hitl: true
    gate: framing
    fields:
      per_unit: [cenario_original, preocupacao_central, reenquadramento]
      readout_block: cenario
    tasks:
      orchestrator: "Roteiro de DOIS turnos com o usuário (não é ideação; é enquadramento). Turno 1: capture o cenário fictício de futuro que o usuário traz (não um problema atual) e registre-o. Turno 2: pergunte exatamente 'O que mais te preocupa neste cenário?' e registre a resposta. Depois, escreva o reenquadramento — um recorte mais específico do cenário que incorpora a preocupação declarada — em UM parágrafo de no máximo 100 palavras. Apresente o reenquadramento ao usuário e confirme antes de avançar."
      orchestrator_auto: "Sessão autônoma, sem usuário presente: não faça perguntas nem proponha turnos de conversa. A partir do desafio enviado, derive em uma única passada: (1) o cenário fictício de futuro que ele descreve; (2) a preocupação central mais crítica implícita — assuma a leitura mais plausível, declare-a como premissa e rotule a seção literalmente 'Preocupação central:' (nunca 'Premissa central' — é este rótulo que o entregável estrutura); (3) o reenquadramento em UM parágrafo de no máximo 100 palavras."
    artifact: 00-briefing
  - id: 1
    name: "Deliberação do comitê"
    primitive: parallel-inquiry
    variant: nominal
    participants: [panelist]
    fields:
      per_unit: [lente, impactos, efeitos, recomendacoes]
      readout_block: matriz_impacto
    tasks:
      panelist: "Avalie o cenário reenquadrado 100% pela sua lente: o que ele provoca na sua área, o desdobramento, e o que fazer diante disso."
    artifact: 01-deliberacao
  - id: 2
    name: "Síntese: manchete + matriz de impacto + recomendação estratégica"
    primitive: synthesis
    fields:
      per_unit: [leitura_transversal, contexto_uma_linha, mapa_impactos, recomendacao_estrategica]
      readout_block: (raiz)
    tasks:
      orchestrator: "Escreva a manchete de impacto (uma frase que resume o cenário e a deliberação do grupo) + uma frase explicativa curta abaixo dela. Monte a matriz de impacto preservando a autoria de cada lente. Depois, priorize: destile da deliberação de 5 a 8 impactos priorizados (mapa de impactos — NUNCA menos de 5: com o painel inteiro deliberando há sempre material para pelo menos 5 impactos distintos), cada um com área/dimensão afetada, descrição de 1-2 frases específica ao cenário (nomeando produto, processo ou segmento real), horizonte temporal (imediato 0-30 dias / curto prazo 1-6 meses / medio-longo prazo 6-12+ meses), severidade (alta/media/baixa), probabilidade (alta/media/baixa, a confiança da simulação) e a ação ou dependência requerida (o que precisa acontecer a seguir e de qual área depende). Em seguida, monte a recomendação estratégica: escolha a postura ancorada nos impactos de maior severidade do mapa — o rótulo é EXATAMENTE um destes três, sem complemento nem parêntese: Proativa, Defensiva-Preventiva ou Monitoramento (qualquer qualificação adicional vai na síntese executiva, nunca no rótulo); escreva a síntese executiva em 2-3 frases; liste de 3 a 5 ações prioritárias (ação, responsável sugerido, prazo, esforço); descreva o custo de inação QUANTIFICADO sempre que a deliberação der base numérica (valor de multa, faixa de perda, % de churn, prazo regulatório — cite a tag [fonte:]/[premissa:] de origem; sem base numérica nos registros, descreva o mecanismo concreto da perda, nunca uma frase genérica de urgência); declare o nível de confiança da recomendação (Alta/Média/Baixa)."
    artifact: readout
---

# Crisis Committee — Comitê de Crise de Cenários

<!-- A receita declara papéis e sequência; NUNCA nomes de agentes, domínios ou conteúdo
     de negócio — isso pertence ao manifesto do time. -->

## Quando usar esta receita
Quando o usuário traz um **cenário fictício de futuro** (não um problema ou desafio atual) e quer que uma banca de especialistas, em formato de comitê de crise, delibere sobre seus impactos. O entregável é uma leitura executiva: manchete de impacto + matriz de impacto (uma linha por especialista). Não use para priorizar oportunidades já formuladas (use `opportunity-committee`), nem para pressionar uma decisão binária já tomada (use `decision-council`), nem para ideação aberta (use `ideation-workshop`).

## Lógica da receita
O valor está em três movimentos. Primeiro, um enquadramento de **dois turnos**: o cenário bruto do usuário é estreitado por uma única pergunta deliberada ("o que mais te preocupa?"), e o orquestrador devolve um recorte específico de ≤100 palavras — isso alinha o comitê sem diluir o cenário. Segundo, **deliberação paralela e independente**: cada lente lê o mesmo cenário reenquadrado sem ver as outras, evitando contágio e groupthink. Terceiro, a **síntese em matriz**: uma manchete de impacto no topo e uma matriz que preserva a autoria de cada lente lado a lado — a divergência entre especialistas é informação, não ruído a ser aparado.

## Notas de condução
- O título sugerido do orquestrador é **Coordenador do Comitê**.
- A fase 0 usa `frame-challenge`, mas roteiriza **dois turnos** com o usuário: o segundo ("o que mais te preocupa?") é passo de design da receita, não uma pergunta de clarificação de vaguidade. O reenquadramento é sempre autorado pelo orquestrador e limitado a 100 palavras.
- O roteiro de dois turnos só vale em **modo manual** (HITL ligado, usuário presente no gate). Em **modo auto** o motor usa `tasks.orchestrator_auto`: o orquestrador deriva cenário + preocupação central + reenquadramento do próprio desafio, numa passada, sem perguntar nada — mesmo shape de saída (três seções, reenquadramento ≤100 palavras).
- O socket `panelist` recebe lentes de arquétipos heterogêneos num único papel (como `advisor` em `decision-council`); o manifesto pluga de 3 a 6 agentes nele.
- Na deliberação, preserve o formato Impacto/Efeito/Recomendação com listas de no máximo 4 itens — é o que a matriz do readout consome.
- A síntese não vota nem escolhe um vencedor: consolida a leitura do comitê. A manchete resume; a matriz mostra as lentes lado a lado.

## Variações permitidas
- Tamanho do painel entre 3 e 6 especialistas (via `min`/`max` do socket e do manifesto).
- Título do orquestrador ajustável pelo manifesto.
