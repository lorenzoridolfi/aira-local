---
name: opportunity-committee
type: recipe
backbone: "Qualificação de Oportunidade + Pressão Setorial + Priorização por Critério"
readout-template: "library/visual-artifacts/readout-opportunity-committee.html"
roles:
  - id: sector-specialist
    archetype: stakeholder
    hint: "Domínio setorial: tendências, movimentos competitivos, ambiente regulatório, white spaces"
  - id: researcher
    archetype: expert
    hint: "Empatia: usuário, necessidades, dores, barreiras de adoção"
  - id: market-analyst
    archetype: expert
    hint: "Sizing de oportunidade, modelo de monetização, requisitos operacionais de alto nível"
  - id: partnership-specialist
    archetype: expert
    hint: "Fit de ecossistema: parceiros potenciais, modelo de parceria, risco de dependência"
  - id: validator
    archetype: evaluator
    hint: "Stress de premissas, pressão regulatória e de compliance, quebra de groupthink"
  - id: synthesizer
    archetype: synthesizer
    hint: "Padrões, clusters, síntese — transforma volume em estrutura priorizada"
phases:
  - id: 0
    name: "Setup & Enquadramento"
    primitive: frame-challenge
    fields:
      per_unit: [desafio_qualificado]
      readout_block: brief.desafio_qualificado
    artifact: 00-briefing
    hitl: true
    gate: framing
  - id: 1
    name: "Leitura Setorial e Voz do Cliente"
    primitive: parallel-inquiry
    participants: [sector-specialist, researcher]
    # A leitura setorial e a voz do cliente são o material bruto da sessão: o
    # orquestrador não tem o que transpor aqui, só o que formular (o "Como
    # podemos"). Registro íntegro + cabeçalho.
    # O registro fica ARQUIVADO, não circula: nenhuma fase seguinte declara
    # `inject.record` sobre ele. Quem herda esta fase é a ideação, e o que ela
    # precisa é o "Como podemos" — o reenquadramento que o cabeçalho carrega.
    consolidate: record
    # A voz do cliente registra um bloco POR GRUPO-ALVO; a leitura setorial é uma
    # leitura só. Com um número único para a fase, necessidades, dores e
    # hipóteses saíam em três parágrafos soltos cobrindo os quatro grupos ao mesmo
    # tempo, e não dava para saber qual dor era de qual público ("o ideal é
    # aninhar necessidades, dores e hipóteses dentro de grupo alvo", revisão do
    # designer, 2026-08-06, item 1). Medido em 6527b12c4b50: os grupos vieram
    # numerados 1) 2) 3) 4) dentro de um parágrafo do campo `grupos_alvo`.
    units:
      researcher: 3
    unit:
      researcher: grupo-alvo
    # As duas lentes já entregavam ~460 e ~630 palavras contra um teto de 400 da
    # primitiva: o teto não estava sendo respeitado e não descrevia o trabalho da
    # fase. 600 é o que a fase de fato produz, e dividido pelos 3 grupos dá 200
    # por bloco para a voz do cliente.
    budget: 600
    # Sem teto, esta fase abria tudo o que o card declara: medido em
    # 3a59d1cbbaf3, o researcher abriu 5 slices de 6 no catálogo. Duas bastam
    # para a leitura de abertura ("podemos limitar a quantidade de dossiês para
    # até 2 para otimizar o processo", revisão do Edu, 2026-08-07).
    #
    # ATENÇÃO — o que este número faz em cada caminho é DIFERENTE, e a redação
    # anterior ("o catálogo de ferramenta também é montado com este limite")
    # estava errada, o que induziu diagnóstico errado em 2026-08-11:
    #   · pré-injeção (fallback): corta as N PRIMEIRAS da ordem do card;
    #   · ferramenta (ativo): o catálogo lista TODAS as declaradas — 8 a 11 nos
    #     logs — e N vira orçamento de ABERTURAS (`toolbox.build` só ajusta
    #     `_dossier_left`). O agente vê tudo e escolhe 2.
    # A consequência prática: a coluna "Para que serve" do card é o critério de
    # escolha real, não a ordem. Slice com descrição travada em segmento é
    # descartada por um desafio de outro segmento mesmo estando em 1º lugar.
    inject:
      dossier: 2
    fields:
      per_unit:
        sector-specialist: [players_e_movimentos, ambiente_regulatorio, white_spaces, premissas]
        researcher: [grupo_alvo, necessidades, dores, hipoteses]
      phase_level: [como_podemos]
      notes:
        como_podemos: "uma frase 'Como podemos…' que reenquadra o desafio à luz do que as lentes revelaram, fechada o suficiente para ser acionável e aberta o suficiente para permitir ideação"
        grupo_alvo: "quem é este público, nomeado e delimitado: quem é, o que faz, por que este recorte e não outro"
        necessidades: "o que ESTE grupo precisa resolver, na linguagem dele, nunca a necessidade genérica de todos"
        dores: "onde dói hoje para ESTE grupo, específico e observável"
        hipoteses: "o que ainda é aposta sobre ESTE grupo, sem evidência no dossiê, declarada como hipótese"
      # O exemplo é de OUTRO SETOR de propósito (logística), e não pode voltar a
      # ser do domínio do desafio: com o conteúdo respondendo à pergunta que
      # acabou de ser feita, não existe como o modelo separar forma de conteúdo.
      # Medido em 53aba4753fef: o primeiro grupo-alvo saiu como o exemplo com
      # sinônimos, frase por frase (revisão do Edu, 2026-08-07).
      example:
        researcher: |
          ### Transportadora regional que reentrega o mesmo pacote três vezes
          **necessidades:** fechar a rota do dia sabendo quais endereços vão falhar, antes de o veículo sair da base.
          **dores:** descobre o endereço errado no portão do cliente, com o motorista parado e a janela de entrega perdida.
          **hipoteses:** se a falha de endereço aparecer na conferência da carga, o despacho corrige sem depender do motorista [premissa: sem evidência no dossiê].
      readout_block:
        sector-specialist: bastidores.leitura_setorial
        researcher: bastidores.voz_cliente
        orchestrator: brief.como_podemos
    tasks:
      sector-specialist: "Leia o desafio pela lente setorial: o que o mercado permite, quem já se move, o que a regulação abre e fecha."
      # O número dos grupos vive AQUI, não no contrato de saída: é decisão de
      # condução, e o contrato genérico deixou de imprimir números justamente
      # para não plantar alvo em fase que deve concluir a quantidade do material.
      researcher: "Leia o desafio pela lente do cliente: quem sente a dor, o quão forte, e o que é hipótese vs. evidência. Entregue de 1 a 3 grupos-alvo, os que o material sustenta, e para CADA um, dentro do bloco dele, as necessidades, as dores e as hipóteses daquele grupo — nunca as três listas soltas cobrindo todos os grupos ao mesmo tempo."
      orchestrator: "Consolidar a leitura setorial e a voz do cliente como contexto de base para as fases seguintes. Ao final, articule uma frase 'Como podemos…' que reenquadre o desafio inicial de acordo com o que as lentes revelaram — curta e objetiva, fechada o suficiente para ser acionável e aberta o suficiente para permitir ideação. Registre-a numa seção própria '## Como podemos', em uma linha, para a fase de geração de ideias partir dela."
    artifact: 01-setor-usuario
  - id: 2
    name: "Geração de Ideias"
    primitive: parallel-diverge
    participants: [sector-specialist, researcher, market-analyst, partnership-specialist]
    # 20 ideias com título, descrição, problema e autor: reescrevê-las é copiar
    # com perda. O clustering da fase 3 precisa delas como foram geradas.
    # Sem `inject.record`: a ideação parte do "Como podemos" da fase 1, não do
    # registro bruto dela. Divergir não é revisar o material de entrada, e o
    # registro ocupava 49% do prompt daqui (revisão do designer, 2026-08-05).
    consolidate: record
    # ALVO, ao contrário das outras fases: em divergência o número é escolha de
    # condução, e o contrato pede "exatamente 5" a cada uma das 4 lentes = 20
    # ideias para a fase 3 agrupar.
    units: 5
    # ~80 palavras por ideia × 5. O `budget_per_unit: 40` da primitiva foi
    # calibrado para uma ideia de título + descrição; aqui são cinco campos, e o
    # que a descrição precisa ganhar (ser compreensível por quem não leu as
    # fases anteriores) não cabe em 40 palavras divididas por cinco.
    budget: 400
    # Mesmo teto da fase 1: divergir não precisa do dossiê inteiro.
    inject:
      dossier: 2
    fields:
      # Sem `autor`: o registro já grava cada lote de ideias sob o cabeçalho
      # '### Nome (papel)' da própria lente (consolidate: record), então o campo
      # repetia o nome dentro de cada bloco. "Não precisa desse dado na geração
      # das ideias porque ele já está incluindo o autor no topo de cada bloco"
      # (revisão do designer, 2026-08-06).
      per_unit: [titulo, descricao, problema, embasamento]
      # A definição de cada campo vai para a LENTE, no contrato de saída. Antes
      # ela vivia em tasks.orchestrator — que não escreve ideia nenhuma, e no
      # modo `record` só escreve o cabeçalho: a definição não chegava a quem
      # precisava dela, e o orquestrador ainda gerava uma seção de validação
      # inútil tentando cumpri-la.
      notes:
        titulo: "nome curto e concreto da ideia"
        descricao: "o mecanismo: o que exatamente se constrói e como funciona, em 1-2 frases que se entendem sem ter lido as fases anteriores"
        problema: "o problema que esta ideia soluciona: a dor ou JTBD específico que ela ataca, em 1 frase, nunca o mecanismo (isso já está na descrição)"
        embasamento: "o dado ou a intuição de onde a ideia nasceu, com [fonte: arquivo] quando vem do dossiê ou [premissa: base] quando é aposta sua, ou 'aposta livre'"
      readout_block: bastidores.inventario_conceitos
    tasks:
      sector-specialist: "Gere ideias a partir de assimetrias do setor e habilitadores regulatórios subutilizados."
      researcher: "Gere ideias a partir de dores não atendidas da jornada do usuário."
      market-analyst: "Gere ideias como variações de modelo de negócio e monetização."
      partnership-specialist: "Gere ideias a partir de modelos de parceria e ecossistema."
    artifact: 02-ideias
  - id: 3
    name: "Clustering de Ideias"
    primitive: converge-cluster
    participants: [synthesizer]
    # SEM consolidação: o artefato é o documento de clusters do synthesizer, como
    # ele o escreveu. Com uma lente só, o cabeçalho do orquestrador saía com um
    # '## Resumo' que parafraseava a única contribuição e um '## Por lente' com
    # uma lente — "não faz sentido esse bloco, não tiveram lentes nessa fase" e
    # "não tá agregando nada essa etapa" (revisão do designer, 2026-08-06, item
    # 6). Custo medido em 6527b12c4b50: 6,42s e um prompt de 43.137 chars para
    # devolver 2.197. O critério de agrupamento não se perde: passou a ser pedido
    # ao synthesizer, que é quem o lê dos próprios conceitos — o orquestrador
    # adivinhava o critério de outro.
    consolidate: none
    # Agrupar é a tarefa: o synthesizer precisa das 20 ideias da fase 2 como
    # foram geradas, não do consolidado delas. `record: true` agora traz SÓ o
    # registro: o cabeçalho da ideação vinha junto e abria com "a fase convergiu
    # em cinco frentes concretas", um pré-agrupamento entregue de bandeja à fase
    # que existe para decidir quantos grupos o material rende ("isso influencia
    # na resposta", item 3). Eram 4.474 chars, 17% do prompt.
    #
    # `prior: [0, 2]` — o briefing (a bússola leve para nomear, que a task usa) e
    # as ideias. A leitura setorial e a voz do cliente saem: 3.544 chars, 13% do
    # prompt, para uma tarefa que é sobre as ideias ("não tem a ver com a
    # tarefa", item 2).
    inject:
      record: true
      prior: [0, 2]
    # Dimensão de ORÇAMENTO, não teto declarado: N × 250 palavras da primitiva. O
    # número não aparece no prompt — o contrato de saída dizia "o teto de
    # palavras cobre até 8 grupos", e o 8 plantado ali vira alvo ("isso vai fazer
    # ele se limitar na quantidade de grupos", revisão do designer, 2026-08-06,
    # item 4). Continua vivendo aqui porque dimensiona o orçamento.
    # ATENÇÃO: mexer aqui pede rebalancear os `budget:` das fases 4 e 5, que são
    # dimensionados por conceito — foi feito junto (1760→1100, 800→500).
    #
    # 8 → 5 em 2026-08-11. O 4 foi TENTADO no mesmo dia e revertido: os dois
    # disparos entregaram SEIS conceitos (5154cf108114 com units 5,
    # d2919eb70bb8 com units 4), 31 chamadas cada, US$ 0,99 contra 0,96 — dentro
    # do ruído de uma corrida. Este número NÃO é o lever: o que derrubou a
    # contagem de 7-8 para 6, e a conta de ~US$ 1,32 para 0,99, foi o critério de
    # FUSÃO acrescentado à task, que veio no mesmo commit e estava confundido com
    # ele. Bate com o teto de tokens nunca morder (máx. 3.955 de 8.000): o agente
    # escreve o que tem, e o orçamento só corta quando estoura. Reverter para 5
    # devolve a folga de 22% do bloco de clustering, que o 4 reduzia à metade sem
    # comprar nada.
    #
    # O que motivou o corte, medido sobre 30 sessões concluídas:
    #
    #   · o 8 quase nunca era alcançado — só 2 de 30 sessões chegaram lá, e a
    #     mediana é 5. O teto de orçamento estava dimensionado para um regime
    #     que quase não acontece;
    #   · a completude do card cai depois do primeiro conceito: 0,4 campo vazio
    #     no G1 contra 1,2-1,5 do G3 em diante, com os chars do card CONSTANTES
    #     (~1.500). O modelo não escreve menos nos conceitos da cauda, escreve
    #     o mesmo tamanho com mais buraco.
    #
    # O que este número NÃO conserta, e é preciso dizer para ninguém ler a
    # mudança como cura: 74% dos campos vazios do corpus (90 de ~121) são
    # `proximo_passo`, `sizing` e `maturidade` — os TRÊS que só o market-analyst
    # preenche. É problema de uma lente, não de quantos conceitos existem. Com 5
    # grupos cada um segue com ~30% de chance de sair sem sizing.
    #
    # A conta do count não é feita aqui. Este campo é orçamento; quem move o
    # número de grupos é o critério de FUSÃO acrescentado à task — simétrico ao
    # de divisão que já existia e que empurrava só para cima. Critério, não
    # alvo: plantar "produza 4 a 5" repetiria exatamente o erro de 06/08.
    #
    # O ORÇAMENTO COMPORTA AS IDEIAS QUE CHEGAM — conferido, não suposto. A fase
    # 2 entrega 20 ideias (`units: 5` × 4 lentes) e o clustering as distribui
    # sem descartar nenhuma, então cortar o número de grupos ENGORDA cada bloco.
    # Medida a inclinação em 87 blocos reais do corpus: **91 palavras de base +
    # 26 por ideia listada**.
    #
    #   20 ideias ÷ 5 grupos = 4 por grupo → 91 + 26×4 ≈ 195 palavras/bloco
    #   contra o teto de 250 da primitiva, e 5×195 = 975 contra o teto de fase
    #   de 1.250 (250 × units). Folga de 22%.
    #
    # E é essa folga que faz 5 ser o número, não 4: com 4 grupos o bloco vai a
    # 221 palavras e a folga cai para 12%, sem que a contagem de conceitos ou o
    # custo mudem (medido). Pagar margem por nada é o pior dos dois lados.
    #
    # Por isso a fase 2 NÃO mudou junto: os 20 continuam cabendo. Mas a conta é
    # frágil dos dois lados — mexer no `units` da fase 2 ou no daqui reaperta o
    # bloco, e o sintoma seria o mesmo que a fase 5 já descreve (as últimas
    # linhas cortadas). `test_phase_units.py` prende a aritmética.
    units: 5
    fields:
      per_unit: [nome, conceito, ideias, id]
      # Sem orquestrador na fase (`consolidate: none`), o campo de nível de fase
      # é pedido ao próprio synthesizer no contrato de saída — que é quem lê o
      # critério dos conceitos que acabou de escrever.
      phase_level: [criterio_de_agrupamento]
      notes:
        criterio_de_agrupamento: "por qual eixo você separou os grupos, em 1-2 frases, lendo-o dos próprios conceitos"
        nome: "o nome do grupo, curto e concreto"
        conceito: "um parágrafo: a proposta de oportunidade em que este grupo converge, o que a organização efetivamente construiria"
        # Uma linha por ideia, em lista: o campo saía como parágrafo corrido
        # emendando autor, título e destaque de quatro ou cinco ideias seguidas
        # ("essa formatação tá ruim de ler, tinham que ser listas aninhadas",
        # revisão do designer, 2026-08-06, item 5).
        ideias: "as ideias que entraram neste grupo, UMA POR LINHA numa lista com hífen, começando na linha de baixo, cada linha com a lente, o título da ideia e o que ela acrescenta ao grupo. A lente é o NOME de quem escreveu a ideia, como aparece no cabeçalho do registro ('### Nome da lente (papel)') — nunca o identificador entre parênteses, que é interno do sistema"
        id: "o identificador curto do grupo, G1, G2, G3…"
      # Este bloco foi COLADO de uma sessão real do mesmo desafio da demo
      # (6527b12c4b50, 06/08 13:46, commit a7b2613): o prompt entregava o
      # gabarito e pedia para o modelo olhar só a diagramação. Exemplo nunca sai
      # de saída real de desafio da demo — ver engine/ingest/recipe.md.
      #
      # E trocar o DOMÍNIO não bastou. Medido no disparo 351ac18cc0fc: os 8 de 8
      # blocos da fase 3 abriram o `conceito` com a frase literal do exemplo
      # ("o grupo converge numa iniciativa única:", 57 chars) — o mesmo eco da
      # sessão pré-correção. A troca de domínio matou o vazamento de CONTEÚDO e
      # deixou o de FORMA intacto, porque uma frase bem-formada é um molde.
      #
      # A regra que sai disso, e vale para todo exemplo do acervo: valor LITERAL
      # só em campo de formato MECÂNICO (id, enum, número) — que é para o que o
      # exemplo existe, conforme o comentário de `runner._output_contract` (as
      # cinco lentes entregaram a nota em quatro escalas diferentes). Campo de
      # PROSA vai em `<>`, o marcador que o contrato já usa e que nunca vazou:
      # ele ensina a disposição sem entregar o fraseado.
      #
      # SEGUNDA MEDIÇÃO (ede347eb1aed, 10/08): a notação `<>` matou o eco da
      # FRASE — 0 de 7 blocos repetiram "o grupo converge numa iniciativa
      # única:", contra 8 de 8 antes. Mas trocou um eco por outro menor: os 7
      # de 7 abriram com **"Construir"**, e o verbo estava no meu próprio
      # marcador ("o que a organização CONSTRUIRIA").
      #
      # A lição que faltava: em campo de prosa, o marcador não pode oferecer a
      # PALAVRA que o modelo precisa escrever. Um verbo posto exatamente onde a
      # saída precisa de um verbo é um molde, mesmo dentro de `<>`. O marcador
      # abaixo é só de substantivos: descreve o que a frase tem de conter sem
      # conjugar nada. Proibir ("não comece pelo verbo") seria a cura errada —
      # custa token em toda chamada e a §2 do benchmark manda tornar
      # impossível, não proibido.
      example: |
        ### <o nome do conceito, sem prefixo de cluster>
        **conceito:** <um parágrafo: a decisão única que une o grupo, e o efeito dela na organização>
        **ideias:**
        - <Lente, Título da ideia: o que ela acrescenta ao grupo>
        - <uma linha por ideia do grupo, no mesmo formato, sempre em lista com hífen>
        **id:** G1
      readout_block: conceitos
    tasks:
      synthesizer: "Agrupe as ideias por tema, usando o que está em jogo (do briefing) como bússola leve para nomear — sem filtrar nem descartar. Clustering organiza, não julga: não ranqueie, não descarte e não indique qual grupo é mais promissor. Depois de agrupar, formule por grupo o conceito: um parágrafo que evolui o agrupamento numa proposta de oportunidade coerente — o que a organização efetivamente construiria, tratando os mecanismos do cluster como componentes de uma única iniciativa. Se a melhor síntese de um grupo ainda soa como 'ideias que fazem X, Y e Z' sem um verbo de decisão único, o grupo não converge — divida-o em dois antes de entregar. E o inverso vale com a mesma força: se dois grupos seriam construídos pela MESMA decisão, mudando só o público, o canal ou o momento, eles são um grupo — funda-os, e registre a variação dentro do conceito único em vez de abrir um grupo para cada recorte. Quando duas ideias de lentes diferentes atacam o mesmo problema por mecanismos distintos, registre essa convergência espontânea no próprio conceito."
    artifact: 03-conceitos-clusterizados
  - id: 4
    name: "Refinamento e Viabilidade"
    primitive: parallel-inquiry
    participants: [sector-specialist, researcher, market-analyst, partnership-specialist]
    # O corpo do artefato é reagrupamento, não redação: as quatro lentes já
    # entregam os mesmos conceitos, na mesma ordem, cada uma sob '### G1…### Gn'
    # (4 de 4 idênticas em 6527b12c4b50), então virar a tabela de lado é um
    # `groupby`. A chamada que fazia isso lia 70.567 chars e devolvia 35.802 de
    # paráfrase — e era por ela que entravam o conceito renomeado e o juízo de
    # valor antes da fase 5. Ao orquestrador sobra o que ele não tinha: o resumo
    # e os campos de nível de conceito, que só existem cruzando as quatro lentes.
    consolidate: transpose
    # Detalhar um conceito JÁ sintetizado pela própria lente não precisa de
    # repertório de método: o que decide aqui é a expertise, e o card do método
    # entra como ruído disputando espaço com os conceitos. O dossiê fica (a fase
    # faz afirmação factual e a régua de fonte exige lastro), mas limitado a 2
    # aberturas — o agente escolhe quais, dentre todas as declaradas (ver a nota
    # sobre os dois caminhos na fase 1).
    inject:
      methods: false
      dossier: 2
      # Cada lente detalha CADA conceito da fase 3: os conceitos como o
      # synthesizer os escreveu são o objeto da tarefa, não pano de fundo.
      record: true
      # Briefing + conceitos. O consolidado da ideação (4.492 chars) e a leitura
      # setorial (3.544) saem: são 30% do prompt em material que a fase 3 já
      # digeriu, e o que se refina aqui é o conceito, não a ideia solta que o
      # originou ("desnecessário no prompt", revisão do designer, 2026-08-06,
      # item 7).
      prior: [0, 3]
    # Cada lente cobre TODOS os conceitos, com 5 campos por conceito — 8 no do
    # market-analyst, que passou a registrar maturidade, sizing e próximo passo.
    # O `budget_per_unit: 400` da primitiva parallel-inquiry pressupõe uma
    # unidade por resposta e aqui vira instrução impossível: o modelo não entrega
    # os conceitos todos em 400 palavras, então escreve o que precisa e o teto
    # duro corta no meio. ~220 palavras por conceito × os 5 da fase 3 (ver
    # `units:` lá — este número acompanha aquele). As ~40 palavras a mais por
    # conceito pagam os três campos que mudaram de dono: o teto é por fase e não
    # por papel, e mantê-lo em 1440 cortaria no market-analyst justamente o
    # sizing e o próximo passo que o entregável vai ler. Número de partida,
    # remedir.
    #
    # 1760 → 1100 em 2026-08-11, acompanhando a fase 3 (8 → 5). As palavras POR
    # CONCEITO não mudam: 220 continuam sendo 220, e é isso que preserva a
    # densidade de cada card. Baixar o teto sem baixar o número de conceitos
    # seria o corte que já foi medido e reprovado três vezes hoje.
    budget: 1100
    # A unidade de registro AQUI é o conceito, não a lente. A primitiva
    # `parallel-inquiry` registra por participante, o que descreve o inquérito
    # genérico; nesta fase cada lente cobre todos os conceitos da fase 3, e o
    # rótulo herdado fazia o contrato dizer "um bloco por lente" enquanto a task
    # dizia "para CADA UM dos conceitos" — o modelo resolvia a contradição
    # escrevendo UM bloco só, com o título literal '### <funcionamento>'
    # (revisão do designer, 2026-08-06, item 5). Acompanha o `units:` da fase 3.
    unit: conceito
    # 8 → 5 em 2026-08-11, junto com a fase 3 e a 5. Os três andam JUNTOS: este
    # é o número que o contrato de saída anuncia à lente, e deixá-lo acima do da
    # fase 3 diria à lente para cobrir conceitos que não existem — o espelho
    # exato do defeito que o comentário da fase 5 descreve.
    units: 5
    # As unidades não são criadas aqui: são os conceitos da fase 3, e a fase
    # cobre todos. Sem isto o contrato dizia "não existe número-alvo de
    # conceitos" à mesma lente cuja task diz "para CADA UM, sem pular nenhum".
    units_from: prior
    fields:
      # O primeiro campo é o CABEÇALHO do bloco (vira '### <…>'): tem de ser a
      # identidade da unidade, não o primeiro conteúdo dela.
      #
      # Maturidade, sizing e próximo passo eram `phase_level`: quem os escrevia
      # era o orquestrador, na consolidação. Só que consolidar não é criar — "o
      # orquestrador está criando conteúdo enquanto deveria só consolidar o que
      # já existe; se isso não tiver sido criado antes, precisa ser criado pelos
      # agentes (em específico o analista de mercado)" (revisão do designer,
      # 2026-08-07). Os três passam a ser campos do market-analyst, a lente com
      # competência para os três, e a definição de cada um viaja no contrato de
      # saída DELE — antes ela vivia em `tasks`, fora do formato obrigatório, e
      # o modelo cumpria o formato.
      per_unit:
        sector-specialist: &lente_comum [conceito, funcionamento, riscos, mitigacao, comentarios_adicionais]
        researcher: *lente_comum
        partnership-specialist: *lente_comum
        market-analyst: [conceito, funcionamento, riscos, mitigacao, comentarios_adicionais, maturidade, sizing, proximo_passo]
      # O que sobra para o orquestrador é o que lente nenhuma tem: as quatro
      # lidas juntas, na língua de quem não estava na sessão.
      phase_level: [resumo_do_conceito]
      notes:
        conceito: "o id e o nome do conceito da fase 3, exatamente como o synthesizer os escreveu, ex.: 'G1, Conferência de endereço antes da rota'"
        funcionamento: "como este conceito funcionaria na prática pela SUA lente: o mecanismo concreto, não o resumo que já está no cluster"
        riscos: "o que pode dar errado neste conceito, pela sua lente, nomeado e específico"
        mitigacao: "o que fazer a respeito de cada risco acima"
        comentarios_adicionais: "o que mais só a sua lente enxerga neste conceito e qual oportunidade de inovação ou diferenciação ele ainda não explorou; 'não disponível' quando não houver"
        # A lista fechada de maturidade é a mesma que o entregável espera ler
        # (ver `deliverable.py`, bloco `conceitos`): sem ela declarada aqui, o
        # extrator procurava um vocabulário que a receita nunca pediu.
        maturidade: "o estágio de prontidão deste conceito, exatamente um destes três valores: exploratório, validável ou pronto para piloto"
        sizing: "o tamanho da oportunidade com a premissa central declarada junto e a tag [fonte: …] ou [premissa: …] que a sustenta — nunca número solto"
        proximo_passo: "UMA ação concreta que destrava este conceito, não uma lista de frentes"
        # O designer pediu "até 600 palavras por conceito" (2026-08-07). A
        # entrada por conceito são ~880 (4 lentes × 220): 600 comprime 1,5× e
        # devolve ~4.800 palavras na chamada — o tamanho exato do documento
        # parafraseado que o `transpose` tirou daqui. 220 comprime 4× e é o que
        # cabe em quem explica a ideia sem reescrever a fase.
        resumo_do_conceito: "o conceito explicado para quem não estava na sessão: o que é, para quem, como funciona e por que importa, lendo as quatro lentes juntas. Linguagem simples, sem jargão e sem sigla; tem de bastar para entender a ideia sem abrir nenhum outro documento. Até 220 palavras. Sem as tags [fonte: …]/[premissa: …] — elas ficam no registro das lentes, logo abaixo"
      # Os riscos vivem DENTRO do conceito, nunca num mapa à parte: "ficam
      # descontextualizados do conceito, não dá pra entender direito"
      # (revisão do designer, 2026-08-06, item 13).
      #
      # Exemplo por papel: o do market-analyst mostra os três campos que só ele
      # registra. Sem isso, ele lia um exemplo de 5 campos e um formato de 8 —
      # e o exemplo, que manda seguir "ao pé da letra", ganharia a disputa.
      example:
        sector-specialist: &exemplo_lente |
          ### G1, Conferência de endereço antes da rota
          **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
          **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
          **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
          **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
        researcher: *exemplo_lente
        partnership-specialist: *exemplo_lente
        market-analyst: |
          ### G1, Conferência de endereço antes da rota
          **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
          **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
          **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
          **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
          **maturidade:** validável
          **sizing:** cerca de um terço das rotas urbanas da base passa por endereço com falha repetida [premissa: proporção estimada do histórico de reentrega, não medida].
          **proximo_passo:** medir numa praça só quanto do atraso de doca vem de pacote marcado, antes de ampliar a marcação para a base inteira.
      readout_block: [conceitos, riscos.por_conceito, bastidores.pressao]
    # Os comentários adicionais são a única abertura da fase para o que não veio
    # dos conceitos: detalhar por lente responde "isto funciona?", e sozinho
    # fecha a sessão dentro do que a fase 3 já delimitou. As quatro lentes passam
    # a responder também "o que daqui vira diferencial ou inovação ainda não
    # explorada?" — no MESMO campo, sem campo novo: "é mais sobre a forma de
    # pensar na tarefa" (revisão do designer, 2026-08-07). O exemplo mostra o
    # campo preenchido porque 'não disponível' ali ensinava a saída de emergência
    # como resposta padrão.
    tasks:
      sector-specialist: "Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente setorial — mecanismo em termos de regulação e dinâmica de mercado, não o resumo já existente no cluster. Registre riscos regulatórios/competitivos e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre."
      researcher: "Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente do cliente — a mecânica da jornada, qual dor resolve, maior barreira de adoção. Registre riscos de adoção/experiência e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre."
      market-analyst: "Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente de negócio — mecânica de monetização e unit economics. Registre riscos de execução/monetização e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre. Além disso, e só você — as outras três lentes não registram estes campos —, para CADA conceito: maturidade, sizing e o próximo passo, a ação concreta que destrava aquele conceito. O contrato de saída traz a definição de cada um."
      partnership-specialist: "Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente de ecossistema — arquitetura de parceria, se precisa de parceiro e qual, e o que a parceria destrava que a organização não faria sozinha: o acesso, o dado, o canal ou a capacidade que vira diferencial. Parceria aqui não é só requisito de execução, é caminho de inovação. Se um conceito não depende de parceria, declare explicitamente 'nenhum parceiro necessário' dentro do funcionamento — nunca force um parceiro onde não há fit real. Registre risco de dependência/concentração e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre."
      # O que as lentes escreveram já está gravado e é reinserido pelo motor: a
      # task só descreve o que sobra para o orquestrador. Manter aqui a descrição
      # do documento inteiro fazia ele reescrevê-lo por cima do que já existia.
      # A DEFINIÇÃO do resumo (para quem, linguagem, teto, tags) vive numa fonte
      # só — `notes.resumo_do_conceito`, que o motor imprime no mesmo prompt: a
      # task repetia as mesmas frases quase palavra por palavra e as duas cópias
      # podiam divergir. Aqui fica só a condução, que a nota não tem.
      orchestrator: "Você não cria conteúdo nesta fase: funcionamento, riscos, mitigação, maturidade, sizing e próximo passo já foram registrados pelas lentes e serão gravados na íntegra abaixo do que você escrever. O que você escreve é o resumo de cada conceito, conforme a definição do campo no formato de saída. Ele sai das quatro lentes daquele conceito lidas juntas — não acrescente mecanismo, risco, número nem ação que nenhuma delas registrou, e não escolha entre elas quando divergirem: relate a divergência. Refinar não é escolher: nenhum conceito é vencedor, habilitador, secundário ou descartado aqui, e o resumo relata o que a fase produziu sem tomar posição. A seleção é da fase 5."
    artifact: 04-refinamento
  - id: 5
    name: "Priorização"
    primitive: converge-decision-matrix
    participants: [sector-specialist, researcher, market-analyst, partnership-specialist, validator]
    gate: winner
    # Mesmo defeito da fase 4: o `budget_per_unit: 30` da primitiva vale por
    # célula, e aqui cada lente pontua TODOS os conceitos com justificativa de
    # uma linha mais as linhas NOTA (o market-analyst ainda soma duas lentes e
    # Impacto/Esforço). Com 150 palavras o teto duro cortava as últimas linhas
    # NOTA — que são justamente o insumo da matriz. ~100 palavras por conceito ×
    # os 5 da fase 3 (acompanha o `units:` de lá). Número de partida, remedir.
    # 800 → 500 em 2026-08-11, junto com a fase 3; 100 por conceito, intactos.
    budget: 500
    # Acompanha o teto da fase 3: sem isto o contrato diria à lente que o
    # orçamento cobre menos conceitos do que chegam, e ela cortaria os últimos —
    # que é exatamente como a matriz perdia linhas. Os três (`units` daqui, da
    # fase 3 e da 4) andam JUNTOS, sempre.
    units: 5
    # Idem fase 4: pontuar não cria conceito, pontua os que vieram.
    unit: conceito
    units_from: prior
    # Pontuar exige ler O QUE se pontua. Com o default de 1 direto, os conceitos
    # da fase 3 chegavam aqui como um parágrafo de resumo de 1.811 chars, sem um
    # único id (medido em 0a94fda9c127): a lente pontuava de memória do que o
    # refinamento citava. 2 = clustering (verbatim) + refinamento.
    inject:
      record: true
      direct: 2
      # Briefing + conceitos + refinamento. Sem isto a priorização carregava a
      # leitura setorial e o consolidado da ideação (8.036 chars) num prompt que
      # já é o maior da sessão.
      prior: [0, 3, 4]
      # Cada lente pontua lendo o conceito e o que ELA MESMA levantou no
      # refinamento. Medido em 6527b12c4b50: 57.624 chars de insumo por lente
      # para 3.751 de saída, e 35.402 desses chars eram as outras três lentes —
      # a lente do cliente lia unit economics para pontuar aderência a JTBD.
      # O `validator` fica de fora do recorte: ele ELIMINA conceito, e eliminar
      # exige ver o risco que as outras levantaram.
      lens: [sector-specialist, researcher, market-analyst, partnership-specialist]
      # Pontuar não é afirmar fato novo: o lastro do conceito já foi estabelecido
      # na fase 4 e chega aqui com as tags [fonte: …] dentro do refinamento, que
      # é o que a justificativa cita. Medido em 6527b12c4b50, as cinco lentes
      # abriram de 2 a 5 slices de dossiê (~9.800 chars cada, reenviadas a cada
      # rodada de ferramenta) para escrever uma nota de 1 a 5.
      dossier: 0
    fields:
      # `lentes` como primeiro campo fazia o cabeçalho do bloco ser a LENTE:
      # medido em 0a94fda9c127, os cinco agentes entregaram oito blocos cada um,
      # todos intitulados com o nome da própria lente ('### Cliente' × 8), sem o
      # conceito em lugar nenhum do cabeçalho. Mesmo defeito do
      # '### <funcionamento>' da fase 4 (item 5), numa fase que ele não printou.
      #
      # `rank` saiu: ranquear é resultado da MATRIZ, não de uma lente. Cada uma
      # inventava o próprio 1..8, e dois agentes repetiram a posição 1 (um
      # quatro vezes) na mesma resposta.
      #
      # `impacto`/`esforco` são do market-analyst e só dele — a receita já dizia
      # isso na task, mas o campo aparecia para todos e as outras lentes o
      # preenchiam com prosa ('impacto: alto, porque…'), quando o readout espera
      # 0-100.
      per_unit:
        sector-specialist: [conceito, score, justificativa]
        researcher: [conceito, score, justificativa]
        partnership-specialist: [conceito, score, justificativa]
        validator: [conceito, score, justificativa]
        market-analyst: [conceito, score_crescimento, score_viabilidade, justificativa, impacto, esforco]
      phase_level: [eliminados]
      notes:
        conceito: "o id e o nome do conceito como vieram da fase 3, ex.: 'G1, Conferência de endereço antes da rota'"
        score: "SÓ o número inteiro de 1 a 5, sem barra, sem /100, sem percentual, sem tag e sem texto"
        score_crescimento: "SÓ o número inteiro de 1 a 5 da lente Crescimento, isolado da Viabilidade"
        score_viabilidade: "SÓ o número inteiro de 1 a 5 da lente Viabilidade, isolado do Crescimento"
        justificativa: "por que essa nota, em 1 linha específica a este conceito"
        impacto: "SÓ o número inteiro de 0 a 100, seguido de vírgula e a justificativa em 1 linha"
        esforco: "SÓ o número inteiro de 0 a 100, seguido de vírgula e a justificativa em 1 linha"
      # Formato rígido com exemplo: é o que faz as cinco lentes responderem
      # igual. A prova está na própria fase — a linha 'NOTA' tem formato exato e
      # exemplo na task, e saiu idêntica nos cinco agentes, enquanto o
      # '**score:** <…>' saiu em quatro escalas diferentes.
      # O exemplo desta fase é o mais perigoso do arquivo: além do conceito, ele
      # entrega a NOTA. Em 3a59d1cbbaf3 a vencedora tinha o nome do exemplo e
      # células coerentes com ele. Domínio neutro, obrigatoriamente.
      example:
        sector-specialist: |
          ### G1, Conferência de endereço antes da rota
          **score:** 4
          **justificativa:** a doca já é ponto de controle obrigatório, inserir a checagem ali custa pouco.
        researcher: |
          ### G1, Conferência de endereço antes da rota
          **score:** 4
          **justificativa:** ataca a reentrega, que é a falha que o destinatário sente primeiro.
        partnership-specialist: |
          ### G1, Conferência de endereço antes da rota
          **score:** 3
          **justificativa:** depende da base de endereços de quem contrata o frete, mas a doca continua da transportadora.
        validator: |
          ### G1, Conferência de endereço antes da rota
          **score:** 3
          **justificativa:** o ganho é plausível, mas nada no material mede a taxa de falha por região.
        market-analyst: |
          ### G1, Conferência de endereço antes da rota
          **score_crescimento:** 4
          **score_viabilidade:** 3
          **justificativa:** corta reentrega na operação que já roda, sem depender de contrato novo.
          **impacto:** 78, atua sobre a rota existente e reduz o custo por entrega.
          **esforco:** 62, exige histórico de falha por região e disciplina de doca.
      readout_block: [decisao, "conceitos[].score"]
    tasks:
      sector-specialist: "Pontue cada conceito de 1 a 5 pela lente Setorial: ajuste e timing de mercado. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Setorial — <nome do conceito>: <número inteiro 1-5>'."
      researcher: "Pontue cada conceito de 1 a 5 pela lente Cliente: aderência ao JTBD e fricção de adoção. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Cliente — <nome do conceito>: <número inteiro 1-5>'."
      market-analyst: "Pontue cada conceito de 1 a 5 em duas lentes distintas: Crescimento (sizing, velocidade de captura) e Viabilidade (robustez de execução) — nunca colapsadas em uma. Justificativa de 1 linha por nota. Estime também, de forma independente e com justificativa própria, Impacto e Esforço (0-100) para o mapa de oportunidades — nunca derive por fórmula mecânica a partir das notas de Crescimento/Viabilidade; use-as como referência de direção, não como cálculo. Termine com duas linhas por conceito no formato EXATO: 'NOTA Crescimento — <nome do conceito>: <1-5>' e 'NOTA Viabilidade — <nome do conceito>: <1-5>'."
      partnership-specialist: "Pontue cada conceito de 1 a 5 pela lente Parceria: dependência ou benefício de parceiro externo. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Parceria — <nome do conceito>: <número inteiro 1-5>'."
      validator: "Primeiro, aplique o critério eliminatório: marque todo conceito com violação regulatória crítica sem mitigação — esse conceito sai da matriz e não recebe nota de nenhuma lente. Nos conceitos restantes, pontue cada um de 1 a 5 pela lente Regulatória: resistência a teste de compliance e fragilidade de premissas. Justificativa de 1 linha por nota. Termine com uma linha por conceito não-eliminado no formato EXATO: 'NOTA Regulatória — <nome do conceito>: <número inteiro 1-5>', e uma linha 'ELIMINADO — <nome>: <motivo curto>' por conceito eliminado."
      orchestrator: "Registre os conceitos eliminados pela lente Regulatória numa lista própria (conceito + motivo), fora da matriz. Monte a matriz, com os conceitos restantes, com EXATAMENTE estas 6 lentes canônicas, nesta ordem — nunca renomear, fundir ou substituir: Setorial, Cliente, Crescimento, Viabilidade, Parceria, Regulatória. Todas com o mesmo peso, células SEMPRE na escala de 1 a 5; o total de cada conceito é o score normalizado de 0 a 100: round(100 × soma das células / (5 × número de lentes da matriz)), conforme `converge-decision-matrix.md` — nunca a soma bruta nem notas 0-100 nas células. O artefato consolidado carrega a matriz com as justificativas por célula de cada lente, agrupadas por lente — não só os números. Apresente o ranking ao usuário — TODOS os conceitos não-eliminados, pelo Total, nunca um corte de topo —, junto da lista de eliminados, antes de commitar para síntese. Só avança após confirmação."
      # O ORÇAMENTO é a segunda tentativa, e a primeira falhou por metade.
      #
      # Era "máximo ~600 palavras" com exigência de completude na mesma frase —
      # 12 de 13 sessões violavam, por 1,6x a 3,4x. O conserto trocou o teto por
      # "o tamanho acompanha o número de conceitos e de lentes", copiando a cura
      # do Claude Code 1.0→2.0… pela metade: a 2.0 substituiu o teto duro por
      # regra calibrada que MANTÉM um número. Aqui o número saiu e não voltou.
      #
      # Resultado medido no disparo 351ac18cc0fc: 2.248 palavras, o MAIOR
      # artefato de fase 5 das 31 sessões do comitê, 9% acima do recorde
      # anterior. Calibrar sem número não calibra: solta.
      #
      # E a variável que a regra nomeava não varia — são 5 conceitos em toda
      # sessão recente, então "acompanha o número de conceitos" era nomear uma
      # constante. O orçamento abaixo sai da distribuição real dos 31 artefatos
      # (mediana 312 palavras/conceito, p25 251, p75 371; a faixa que ninguém
      # reclamou é 1.339-1.680 no total). 300/conceito + 250 fixo permite o que
      # já era aceito e corta o excesso desta sessão em 22%.
      orchestrator_auto: "Artefato ENXUTO, só resultado final. ORÇAMENTO de tamanho: cerca de 300 palavras por conceito não-eliminado da matriz, mais 250 para eliminados, ranking e justificativas — com os 5 conceitos típicos, cerca de 1.750 no total. Não é teto de corte: é orçamento para DISTRIBUIR entre TODOS os itens que a tarefa pede, para caberem todos. Faltando espaço, corte ESCOPO (menos detalhe por célula), nunca a completude da tabela: nunca raciocínio de bastidor ('espera', 'o prompt diz', notas implícitas, correções de cálculo em voz alta). ABRA o artefato com a tabela-resumo da matriz: uma linha por conceito não-eliminado (nome LIMPO, sem prefixo de cluster), colunas EXATAMENTE nesta ordem — Setorial | Cliente | Crescimento | Viabilidade | Parceria | Regulatória | Total. Cada célula é a nota inteira 1-5 que o agente daquela lente declarou na linha 'NOTA' da contribuição dele (nunca 0, nunca 0-100, sem texto, sem tag, sem intervalo); Total = round(100 × soma das células / (5 × número de lentes da matriz)), conforme `converge-decision-matrix.md` — nunca a soma bruta. Depois da tabela: a lista de eliminados pela lente Regulatória (conceito + motivo — eliminado não recebe nota e não entra na matriz nem no ranking), o ranking final (TODOS os conceitos da matriz, pelo Total — a matriz mostra todos e o ranking também, senão o leitor vê conceito na tabela que sumiu do ranking), os Impacto/Esforço (0-100) da lente de negócio por conceito, e as justificativas de 1 linha por célula, agrupadas por lente. Sem usuário presente: não faça perguntas nem aguarde confirmação."
    artifact: 05-priorizacao
  - id: 6
    name: "Síntese Executiva"
    primitive: synthesis
    # A síntese nomeia o vencedor e o descreve: os conceitos verbatim da fase 3
    # entram junto do refinamento e da priorização (os três blocos diretos de
    # `PRIOR_DIRECT_SYNTHESIS`), senão o texto do conceito chega só parafraseado.
    inject:
      record: true
    fields:
      per_unit: [principal, racional, primeira_acao, criterio_de_sucesso, recomendados, descartados, plano_de_acao]
      readout_block: recomendacao
    tasks:
      orchestrator: "A recomendação nomeia o conceito vencedor da matriz e responde explicitamente às premissas críticas e pontos cegos registrados na sessão: nomeie a premissa que mais ameaça a recomendação e como o plano a trata (condição, salvaguarda ou monitoramento) — premissa levantada e não endereçada é defeito de síntese. A PRIMEIRA AÇÃO é UMA só: a ação concreta que destrava o conceito vencedor, com o responsável sugerido (papel ou área, nunca pessoa inventada) e os recursos que a organização JÁ tem. Não ofereça frentes paralelas nem deixe a escolha para o leitor; o plano de ação vem depois dela, como passos subsequentes, com EXATAMENTE uma linha por conceito recomendado — plano com menos linhas que recomendados é defeito de síntese: Oportunidade, Ação concreta, Responsável sugerido, e Parceiro (ou 'não aplicável'). Declare também o CRITÉRIO DE SUCESSO: o que precisa ser verdade para a primeira ação provar a tese, escrito como a comparação e a direção (o que medir, contra qual referência, para que lado) — a forma, de outro setor, é 'reentregas por rota abaixo da média da praça no mesmo período, sem alongar o tempo de doca'; use a ESTRUTURA dela e nada do conteúdo. NÃO invente número, limiar, percentual, prazo nem nível de investimento em lugar nenhum: a sessão não produz base para nenhum deles, e o número sairia de opinião — critério sem número continua sendo critério, porque o que o define é a referência de comparação, não a meta. Refira-se a cada conceito SEMPRE pelo nome canônico da matriz — nunca pelo ID de cluster (G1, G2…): o entregável não publica a legenda de IDs, e sigla sem legenda é ruído para o leitor. Todo score citado na prosa é o Total da matriz da priorização — nunca nota intermediária de agente ou de artefato: prosa que diz um número e matriz que mostra outro é defeito de síntese. ANCORE o que você afirma: toda afirmação da recomendação, da primeira ação e do critério de sucesso que assevera um fato do mundo — mercado, regulação, comportamento do cliente, capacidade instalada — leva a tag da origem dela: [fonte: …] quando vem do dossiê ou do registro das fases, [premissa: …] quando é suposição declarada na sessão. Dado específico herdado já chega com a tag: preserve-a. Afirmação que não é nem uma coisa nem outra não entra na recomendação. As tags não chegam ao leitor (o entregável as limpa na renderização), então nunca troque a frase precisa por uma vaga para escapar da tag."
    artifact: 06-sintese
---

# Opportunity Committee — Comitê de Oportunidades

## Quando usar esta receita
Desafio estratégico que pede qualificação e priorização de oportunidades sob pressão setorial real — regulatória, competitiva e de viabilidade — antes de qualquer investimento. Ideal quando o ponto de partida é uma pergunta aberta sobre onde entrar ou como rentabilizar em um setor específico.

Não use para ideação livre sem restrições setoriais, para pressure-test de uma decisão já tomada, ou para antecipar posições de stakeholders.

## Lógica da receita
A sequência separa deliberadamente enquadramento e contexto (fases 0-1) de geração (fase 2) de clustering (fase 3) de refinamento e viabilidade (fase 4) de priorização (fase 5). Isso evita que o entusiasmo pela ideia contamine a leitura de mercado e que a pressão regulatória aconteça antes de haver conceitos estruturados para pressionar.

O briefing da fase 0 usa o enquadramento padrão do `frame-challenge`: desafio, contexto, o que está em jogo, restrições, cliente do resultado. O ambiente regulatório é aprofundado na leitura setorial (fase 1) e pressionado por conceito no refinamento (fase 4). O gate `framing` valida o enquadramento com o usuário antes de qualquer geração; a matriz da fase 5 pontua contra as 6 lentes canônicas da receita.

A fase de clustering (fase 3) organiza o volume gerado antes da pressão: conceitos agrupados por tema reduzem redundância e garantem que a crítica trabalhe sobre estrutura, não sobre ruído. O critério de agrupamento declarado pelo synthesizer também serve de bússola para a priorização. Agrupar não basta — o synthesizer evolui cada grupo num conceito sintetizado (um parágrafo de "o que a organização construiria"), não numa lista de mecanismos que compartilham tema; é esse conceito, não o agrupamento bruto, que o refinamento aprofunda.

O refinamento (fase 4) aprofunda o conceito já sintetizado com quatro lentes antes de qualquer
pontuação. Cada lente contribui o que só ela enxerga — o funcionamento do conceito sob esse ângulo,
mais riscos e mitigação — em vez de preencher os mesmos campos estruturados fora da própria
competência; maturidade, sizing e próximo passo são de nível de conceito, produzidos uma vez pelo
market-analyst, não repetidos por lente. Ao orquestrador não sobra campo nenhum para criar: ele
consolida, e o que consolida é o resumo de cada conceito para quem não estava na sessão — as quatro
lentes lidas juntas, em linguagem simples e sem depender de outro documento (ver
`fields.per_unit`/`fields.phase_level` da fase para o detalhe dos campos).

A priorização (fase 5) usa seis lentes de peso igual para evitar que um único critério domine. As
cinco lentes de avaliação do briefing do domínio (Cliente, Crescimento, Viabilidade, Parceria,
Regulatória) ganham a lente Setorial — o ajuste e timing de mercado que só o sector-specialist
enxerga — como extensão declarada, não substituição: as cinco continuam presentes com o mesmo
peso. O orquestrador apresenta o ranking ao usuário (gate `winner`) antes de commitar para
síntese; em modo autônomo, a condução `orchestrator_auto` mantém o mesmo contrato de matriz
(lentes canônicas, células 1-5, score /100, eliminados fora da matriz) sem o roteiro de
confirmação.

## Notas de condução
- O título sugerido do orquestrador é de facilitador criativo.
- Preserve a separação entre a leitura setorial e a voz do cliente (fase 1) — as duas perspectivas devem se desenvolver independentemente antes de se encontrarem na geração.
- Na fase 3, o synthesizer não filtra nem descarta — clustering organiza, não julga. Seleção é trabalho do refinamento (fase 4) e da priorização (fase 5). Sintetizar o conceito também não é julgar: é interpretar o que o grupo já contém, nunca cortar ideias dele.
- Na fase 3, um grupo cuja síntese ainda enumera mecanismos em vez de decidir um conceito único não está pronto — divida-o antes de entregar.
- A fase 3 não tem consolidação (`consolidate: none`): o artefato é o documento de clusters do synthesizer, e o critério de agrupamento sai da mão dele, no fim da própria resposta. Fase de um agente só não tem o que consolidar — o cabeçalho vira paráfrase de uma lente sozinha.
- Cada fase declara em `inject.prior` de quais fases anteriores ela vive. Fase que herda tudo paga por tudo: o padrão histórico (sem declaração) é a cadeia inteira, e nas fases 3, 4 e 5 isso era ~30% do prompt em material que a tarefa não usa.
- Na fase 4, nenhuma lente deve preencher um campo fora da própria competência só para satisfazer o schema — se algo genuinamente não se aplica, isso é conteúdo do funcionamento ou dos comentários adicionais, não um campo estruturado à parte.
- O orquestrador deve registrar explicitamente as premissas declaradas por agentes sem dossier populado — elas são parte do artefato de viabilidade.

## Variações permitidas
- Sem `sector-specialist` no elenco: o `market-analyst` acumula a dimensão setorial (com perda declarada de profundidade em contexto regulatório).
- Sem `partnership-specialist` no elenco: a lente Parceria é omitida da matriz e nenhum parceiro é sugerido nos conceitos — perda declarada, não preenchida por outro papel.
- Sessão focada em priorização de oportunidades já mapeadas: pular fases 1-3, iniciar na fase 4 com os conceitos como input do briefing.
- Sessão de revisão trimestral de pipeline: reusar a receita com os conceitos do ciclo anterior como input do frame-challenge.
