/**
 * Fixtures de entregável para o preview dev-only (/dev/readouts).
 *
 * Espelham as fixtures dos testes dos readouts — dados plausíveis o bastante
 * para o passe visual (skill dataviz, passo "render it and look at it") sem
 * depender de uma sessão real do motor. Só entram no bundle dev (rota gated
 * por IS_DEV + lazy).
 */

import type {
  ConceptIdeationData,
  CrisisCommitteeData,
  OpportunityCommitteeData,
  ReadoutData,
} from "../aira-squad/lib/squad-engine";

export const conceptFixture: ConceptIdeationData = {
  meta: {
    squad: "Inteligência estratégica",
    question: "Como monetizar a infraestrutura de rede além da conectividade?",
    orchestrator: "Orquestrador",
    date: "20 de julho de 2026",
    members: [
      { name: "Estrategista de Negócio", lens: "p1" },
      { name: "Expert em Tecnologia", lens: "p2" },
      { name: "Analisador de Padrões", lens: "p3" },
    ],
  },
  titulo: "Monetização da rede além da conectividade",
  pergunta_de_abertura:
    "Como podemos transformar a capilaridade da rede em novas linhas de receita B2B?",
  territorios: [
    {
      nome: "Rede como plataforma",
      descricao: "Ideias que expõem ativos de rede como serviço para terceiros.",
      ideias: [
        "APIs de qualidade de rede para logística",
        "Edge computing em torres",
        "Slicing 5G para eventos",
      ],
    },
    {
      nome: "Dados como produto",
      descricao: "Ideias que empacotam dados anonimizados de mobilidade.",
      ideias: ["Painel de fluxo urbano para varejo", "Score de cobertura para imobiliárias"],
    },
    {
      nome: "Eficiência de campo",
      descricao: "Ideias que cortam OPEX de manutenção com o dado já coletado.",
      ideias: ["Manutenção preditiva de torres"],
    },
  ],
  conceitos: [
    {
      nome: "Rede como sensor urbano",
      territorio: "Dados como produto",
      proposta_de_valor:
        "Para prefeituras e varejo, elimina a cegueira sobre fluxo de pessoas usando dados agregados da rede.",
      tecnologia_habilitadora: "Agregação anonimizada de sinalização de rede em zonas censitárias.",
      logica_financeira: "Assinatura B2B por praça, sem CAPEX novo — a rede já coleta o dado.",
      primeiro_passo: "Piloto de 90 dias com uma prefeitura parceira.",
    },
    {
      nome: "Edge para logística",
      territorio: "Rede como plataforma",
      proposta_de_valor:
        "Para operadores logísticos, habilita rastreio de frota com latência baixa nas rodovias cobertas.",
      tecnologia_habilitadora: "Micro data centers nas torres existentes.",
      logica_financeira: "Receita por nó de edge contratado; CAPEX compartilhado com o parceiro.",
      primeiro_passo: "Prova de conceito em um corredor rodoviário.",
    },
    {
      nome: "Manutenção preditiva",
      territorio: "Eficiência de campo",
      proposta_de_valor:
        "Para a própria operação, corta visitas de campo usando telemetria que a rede já emite.",
      tecnologia_habilitadora: "Modelos de anomalia sobre telemetria de rádio existente.",
      logica_financeira: "Redução de OPEX de campo; payback estimado em 8 meses.",
      primeiro_passo: "Backtest com 12 meses de telemetria de uma regional.",
    },
  ],
  decisao: {
    criterios: [
      { nome: "Potencial de receita", peso: 3 },
      { nome: "Viabilidade técnica", peso: 2 },
      { nome: "Aderência regulatória", peso: 2 },
      { nome: "Tempo até o piloto", peso: 1 },
    ],
    ranking: [
      { ideia: "Rede como sensor urbano", score: 31, vencedora: true, impacto: 80, viabilidade: 70 },
      { ideia: "Edge para logística", score: 24, vencedora: false, impacto: 65, viabilidade: 45 },
      { ideia: "Manutenção preditiva", score: 22, vencedora: false, impacto: 40, viabilidade: 85 },
    ],
    matriz: [
      { ideia: "Rede como sensor urbano", vencedora: true, celulas: [5, 4, 3, 4], total: 31 },
      { ideia: "Edge para logística", vencedora: false, celulas: [4, 3, 4, 2], total: 24 },
      { ideia: "Manutenção preditiva", vencedora: false, celulas: [2, 5, 5, 3], total: 22 },
    ],
  },
  recomendacao: {
    principal: "Avançar com Rede como sensor urbano, condicionado ao parecer de privacidade.",
    racional: "Maior score na matriz 360º e único conceito sem CAPEX novo.",
    proximos_passos: [
      "Jurídico valida o modelo de anonimização.",
      "Comercial mapeia 3 prefeituras candidatas.",
    ],
  },
  processo: {
    resumo_reenquadramento:
      "O desafio bruto pedia 'novas receitas'; a lente humana focou no ativo já instalado — a capilaridade da rede.",
    divergencia_por_lente: [
      { nome: "Estrategista de Negócio", contribuicao: "Benchmark de operadoras europeias vendendo dados." },
      { nome: "Expert em Tecnologia", contribuicao: "Mapeou quais ativos suportam edge sem retrofit." },
    ],
    criterio_de_clustering: "Agrupamento por natureza do ativo monetizado (infraestrutura vs dado).",
  },
};

export const crisisClientFixture: CrisisCommitteeData = {
  meta: {
    squad: "Cenários do cliente",
    question: "Em 2030 o Drex substitui 80% do dinheiro em espécie no Brasil.",
    orchestrator: "Coordenador do comitê",
    date: "20 de julho de 2026",
    members: [
      { name: "Especialista de Setor Financeiro", lens: "p1" },
      { name: "Pesquisador de Design", lens: "p2" },
      { name: "Analista de Mercado", lens: "p3" },
    ],
  },
  titulo: "Bancos terão que reinventar a monetização num país sem dinheiro em espécie",
  contexto_uma_linha: "A perda do float do varejo obriga a repensar o modelo de receita.",
  cenario: {
    cenario_original:
      "Em 2030 o Drex substitui 80% do dinheiro em espécie no Brasil. O saque some das periferias, o troco vira QR code e o comércio informal precisa decidir entre formalizar o fluxo ou migrar para moedas paralelas.",
    preocupacao_central: "Como o consumidor de baixa renda reage à moeda digital.",
    reenquadramento: "O recorte é a adoção do Drex pelo consumidor não bancarizado.",
  },
  matriz_impacto: [
    {
      especialista: "Especialista de Setor Financeiro",
      lente: "Contexto setorial",
      impactos: ["Fim do float do varejo", "Tarifas de saque desaparecem"],
      efeitos: ["Compressão de margem nos bancos de varejo"],
      recomendacoes: ["Rever o modelo de tarifas", "Testar receitas de serviços sobre o Drex"],
    },
    {
      especialista: "Pesquisador de Design",
      lente: "Empatia com o consumidor",
      impactos: ["Fricção de adoção na baixa renda"],
      efeitos: ["Resistência por perda de anonimato", "Dependência de intermediários informais"],
      recomendacoes: ["Piloto com público não bancarizado"],
    },
    {
      especialista: "Analista de Mercado",
      lente: "Sizing e captura",
      impactos: ["Novo mercado de serviços sobre o Drex"],
      efeitos: ["Corrida por infraestrutura de carteiras"],
      recomendacoes: ["Mapear white spaces de serviços"],
    },
  ],
  leitura_transversal: [
    "As lentes divergem sobre a velocidade de adoção, não sobre a direção.",
    "O não bancarizado é o gargalo comum às três leituras.",
    "Toda recomendação converge para pilotos pequenos antes de 2028.",
  ],
  /* Postura Proativa — a das três que avança. As outras duas fixtures cobrem
     Defensiva-Preventiva e Monitoramento, então o /dev/readouts mostra os três
     tons do badge sem precisar de disparo real. */
  recomendacao_estrategica: {
    postura: "Proativa",
    sintese_executiva:
      "Antecipar a perda do float construindo receita de serviços sobre o Drex antes que ela vire commodity: cobrança programável para o pequeno comércio e conciliação automática para o informal que se formaliza. O piloto com não bancarizados é o que separa desenho de tese.",
    acoes_prioritarias: [
      {
        acao: "Piloto de carteira Drex com público não bancarizado",
        responsavel: "Produto de Contas",
        prazo: "90 dias",
        esforco: "Médio",
      },
      {
        acao: "Redesenhar a régua de tarifas sem receita de saque",
        responsavel: "Diretoria Financeira",
        prazo: "6 meses",
        esforco: "Alto",
      },
      {
        acao: "Mapear white spaces de serviços programáveis sobre o Drex",
        responsavel: "Inteligência de Mercado",
        prazo: "60 dias",
        esforco: "Baixo",
      },
    ],
    custo_de_inacao:
      "Sem receita substituta, a compressão de margem do varejo chega antes da adoção em massa: a tarifa de saque some por regulação, não por escolha, e o banco entra na disputa por serviços com dois anos de atraso sobre quem já testou.",
    confianca: "Média",
  },
  mapa_impactos: [
    {
      area: "Receita de varejo",
      descricao:
        "Fim do float e das tarifas de saque comprime a margem do varejo bancário antes que a receita de serviços sobre o Drex esteja de pé.",
      horizonte: "curto prazo",
      severidade: "alta",
      probabilidade: "alta",
      acao_dependencia: "Redesenhar a régua de tarifas — depende da Diretoria Financeira.",
    },
    {
      area: "Adoção pelo não bancarizado",
      descricao:
        "Resistência por perda de anonimato e dependência de intermediários informais atrasam a migração do público de baixa renda.",
      horizonte: "imediato",
      severidade: "alta",
      probabilidade: "media",
      acao_dependencia: "Piloto com público não bancarizado antes de escalar o produto.",
    },
    {
      area: "Infraestrutura de carteiras",
      descricao:
        "Corrida por infraestrutura de carteiras define quem fica com a camada de serviços sobre o Drex.",
      horizonte: "medio-longo prazo",
      severidade: "media",
      probabilidade: "alta",
      acao_dependencia: "Decisão de construir ou integrar carteira — depende de Tecnologia.",
    },
    {
      area: "Comércio informal",
      descricao:
        "O troco em QR code força a decisão entre formalizar o fluxo ou migrar para moedas paralelas.",
      horizonte: "medio-longo prazo",
      severidade: "baixa",
      probabilidade: "media",
      acao_dependencia: "Observar sem ação imediata; reavaliar quando o Drex passar de 40% do varejo.",
    },
  ],
  processo: {
    resumo_enquadramento: "Dois turnos: cenário bruto e preocupação declarada.",
    dinamica_do_painel: "Deliberação independente, sem contágio entre lentes.",
  },
};

export const crisisRiskFixture: CrisisCommitteeData = {
  meta: {
    squad: "Cenários de risco",
    question: "Um apagão de 72 horas nos três maiores provedores de nuvem atinge o sistema financeiro em 2029.",
    orchestrator: "Coordenador do comitê",
    date: "20 de julho de 2026",
    members: [
      { name: "Especialista de Setor Financeiro", lens: "p1" },
      { name: "Gestora de Risco e Compliance", lens: "p2" },
      { name: "Expert em Tecnologia", lens: "p3" },
    ],
  },
  titulo: "Resiliência operacional vira licença para operar depois do apagão",
  contexto_uma_linha:
    "Setenta e duas horas sem nuvem transformam contingência de anexo regulatório em vantagem competitiva.",
  cenario: {
    cenario_original:
      "Em 2029 um incidente em cadeia derruba os três maiores provedores de nuvem por 72 horas. Pix, mobile banking e antifraude operam degradados; o caixa físico vira o único canal em milhares de municípios.",
    preocupacao_central: "Quanto da operação crítica sobrevive sem nuvem — e por quanto tempo.",
    reenquadramento:
      "O recorte é a exposição institucional: dependência concentrada de nuvem nos serviços críticos e a régua regulatória de continuidade.",
  },
  matriz_impacto: [
    {
      especialista: "Especialista de Setor Financeiro",
      lente: "Contexto setorial",
      impactos: ["Pix e TED indisponíveis por horas", "Corrida ao caixa físico remanescente"],
      efeitos: ["Perda de confiança no banco 100% digital"],
      recomendacoes: ["Mapear os serviços críticos por provedor", "Acordar SLA de degradação com o BCB"],
    },
    {
      especialista: "Gestora de Risco e Compliance",
      lente: "Risco e conformidade",
      impactos: ["Plano de continuidade estoura o RTO declarado"],
      efeitos: ["Sanção por descumprir a régua de resiliência", "Provisão extraordinária no trimestre"],
      recomendacoes: ["Testar o plano com cenário severo-mas-plausível anual"],
    },
    {
      especialista: "Expert em Tecnologia",
      lente: "Arquitetura e operação",
      impactos: ["Dependência concentrada em um provedor por camada"],
      efeitos: ["Failover parcial: dado replica, orquestração não"],
      recomendacoes: ["Priorizar multi-região antes de multi-nuvem", "Exercício de caos trimestral nos serviços críticos"],
    },
  ],
  leitura_transversal: [
    "As três lentes apontam o mesmo gargalo: orquestração, não armazenamento.",
    "Contingência testada em sala não sobrevive a 72 horas reais.",
    "Resiliência deixa de ser custo e vira argumento comercial B2B.",
  ],
  recomendacao_estrategica: {
    postura: "Defensiva-Preventiva",
    sintese_executiva:
      "Fechar a exposição de orquestração antes da próxima janela regulatória: multi-região nos serviços críticos primeiro, multi-nuvem depois, e um exercício de caos trimestral que produza evidência auditável. O RTO declarado hoje não sobrevive a 72 horas reais, e é ele que o BCB cobra.",
    acoes_prioritarias: [
      {
        acao: "Mapear serviços críticos por provedor e camada",
        responsavel: "Arquitetura",
        prazo: "Imediato (30 dias)",
        esforco: "Médio",
      },
      {
        acao: "Multi-região nos serviços de orquestração",
        responsavel: "Infraestrutura",
        prazo: "6 meses",
        esforco: "Alto",
      },
      {
        acao: "Exercício de caos trimestral com cenário severo-mas-plausível",
        responsavel: "Risco Operacional",
        prazo: "90 dias",
        esforco: "Médio",
      },
      {
        acao: "Acordar SLA de degradação com o regulador",
        responsavel: "Compliance",
        prazo: "6 meses",
        esforco: "Baixo",
      },
    ],
    custo_de_inacao:
      "Um evento de 72 horas com o RTO atual estoura a régua de resiliência e abre sanção no trimestre, com provisão extraordinária — e a perda de confiança no canal digital chega antes da multa.",
    confianca: "Alta",
  },
  mapa_impactos: [
    {
      area: "Continuidade regulatória",
      descricao:
        "O plano de continuidade estoura o RTO declarado ao regulador, expondo o banco a sanção por descumprir a régua de resiliência.",
      horizonte: "imediato",
      severidade: "alta",
      probabilidade: "alta",
      acao_dependencia: "Testar o plano com cenário severo-mas-plausível — depende de Risco Operacional.",
    },
    {
      area: "Arquitetura de nuvem",
      descricao:
        "Dependência concentrada em um provedor por camada: o dado replica, a orquestração não, e o failover fica parcial.",
      horizonte: "curto prazo",
      severidade: "alta",
      probabilidade: "media",
      acao_dependencia: "Priorizar multi-região antes de multi-nuvem — depende de Infraestrutura.",
    },
    {
      area: "Confiança no canal digital",
      descricao:
        "A corrida ao caixa físico remanescente durante a indisponibilidade corrói a proposta do banco 100% digital.",
      horizonte: "curto prazo",
      severidade: "media",
      probabilidade: "media",
      acao_dependencia: "Plano de comunicação de crise e canal degradado assistido.",
    },
    {
      area: "Posicionamento B2B",
      descricao:
        "Resiliência comprovada vira argumento comercial junto a clientes institucionais que auditam fornecedores.",
      horizonte: "medio-longo prazo",
      severidade: "baixa",
      probabilidade: "media",
      acao_dependencia: "Levar a evidência de caos trimestral para o discurso comercial.",
    },
    {
      /* Sem horizonte nem severidade classificáveis — o motor degrada a sessão
         quando isto acontece, mas o impacto NÃO some do entregável: cai na
         lista rotulada abaixo da grade. É o caso que a fixture existe para
         provar. */
      area: "Cadeia de fornecedores de terceiro nível",
      descricao:
        "Fornecedores dos fornecedores compartilham o mesmo provedor sem que o mapa de dependências alcance.",
      horizonte: "não disponível",
      severidade: "não disponível",
      probabilidade: "baixa",
      acao_dependencia: "Estender o inventário de dependências ao terceiro nível.",
    },
  ],
  processo: {
    resumo_enquadramento: "Dois turnos: cenário bruto e preocupação declarada pelo usuário.",
    dinamica_do_painel: "Deliberação independente, sem contágio entre lentes.",
  },
};

export const crisisThinkersFixture: CrisisCommitteeData = {
  meta: {
    squad: "Cenários de ruptura",
    question: "Em 2035, agentes de IA negociam entre si a maior parte das compras domésticas.",
    orchestrator: "Coordenador do comitê",
    date: "20 de julho de 2026",
    members: [
      { name: "Cientista de Sistemas Complexos", lens: "p1" },
      { name: "Ficcionista Especulativo", lens: "p2" },
      { name: "Historiador de Longa Duração", lens: "p3" },
      { name: "Antropólogo Especulativo", lens: "p4" },
    ],
  },
  titulo: "O cliente de 2035 é um software — e ele não sente lealdade",
  contexto_uma_linha:
    "Quando o agente compra sozinho, marca, app e gerente disputam a atenção de um algoritmo.",
  cenario: {
    cenario_original:
      "Em 2035, agentes pessoais de IA fazem a maior parte das compras domésticas: comparam, negociam e pagam entre si. O humano só define orçamento e vetos.",
    preocupacao_central: "O que acontece com o relacionamento bancário quando o cliente não abre mais o app.",
    reenquadramento:
      "O recorte é a desintermediação da relação: o banco passa a vender para o agente, não para a pessoa — e precisa ser legível por máquina.",
  },
  matriz_impacto: [
    {
      especialista: "Cientista de Sistemas Complexos",
      lente: "Sistemas complexos",
      impactos: ["Loops de otimização entre agentes amplificam picos de demanda"],
      efeitos: ["Volatilidade sincronizada em contas e crédito rotativo"],
      recomendacoes: ["Simular o sistema com agentes antes de expor APIs de negociação"],
    },
    {
      especialista: "Ficcionista Especulativo",
      lente: "Ficção especulativa",
      impactos: ["O 'gerente de banco' vira um prompt de sistema"],
      efeitos: ["Marcas sem API viram invisíveis na prateleira do agente"],
      recomendacoes: ["Prototipar a 'agência bancária para agentes' como artefato de ficção"],
    },
    {
      especialista: "Historiador de Longa Duração",
      lente: "História de longa duração",
      impactos: ["Repete a virada do telefonista para a discagem direta"],
      efeitos: ["A confiança migra da instituição para o protocolo"],
      recomendacoes: ["Estudar como bancos sobreviveram às desintermediações anteriores"],
    },
    {
      especialista: "Antropólogo Especulativo",
      lente: "Antropologia",
      impactos: ["Rituais de consumo somem do cotidiano da família"],
      efeitos: ["Status deixa de se expressar pela marca do cartão"],
      recomendacoes: ["Etnografia com os primeiros adotantes de compra delegada"],
    },
  ],
  leitura_transversal: [
    "Nenhuma lente prevê o fim do banco — todas preveem o fim do app como canal.",
    "A disputa muda de atenção humana para prioridade no ranking do agente.",
    "Confiança auditável por máquina é o novo ativo de marca.",
  ],
  recomendacao_estrategica: {
    postura: "Monitoramento",
    sintese_executiva:
      "Nenhum impacto de severidade alta chega dentro do horizonte de decisão: o cenário é de 2035 e a incerteza está na velocidade, não na direção. O que cabe agora é instrumentar — simular o sistema com agentes e acompanhar os primeiros adotantes de compra delegada — para reconhecer a virada antes dela virar disputa de preço.",
    acoes_prioritarias: [
      {
        acao: "Simular o sistema com agentes antes de expor APIs de negociação",
        responsavel: "Pesquisa e Inovação",
        prazo: "12 meses",
        esforco: "Médio",
      },
      {
        acao: "Etnografia com os primeiros adotantes de compra delegada",
        responsavel: "Pesquisa de Design",
        prazo: "6 meses",
        esforco: "Baixo",
      },
      {
        acao: "Definir o gatilho que muda a postura de monitorar para agir",
        responsavel: "Estratégia",
        prazo: "90 dias",
        esforco: "Baixo",
      },
    ],
    custo_de_inacao:
      "Sem instrumentação, a virada só fica visível quando a marca já saiu do ranking do agente — e recuperar prioridade num leilão entre máquinas custa preço, não relacionamento.",
    confianca: "Baixa",
  },
  mapa_impactos: [
    {
      area: "Canal de relacionamento",
      descricao:
        "O app deixa de ser o ponto de contato: o banco passa a vender para o agente do cliente, não para a pessoa.",
      horizonte: "medio-longo prazo",
      severidade: "alta",
      probabilidade: "media",
      acao_dependencia: "Tornar a oferta legível por máquina — depende de Produto e de APIs públicas.",
    },
    {
      area: "Estabilidade de crédito",
      descricao:
        "Loops de otimização entre agentes amplificam picos sincronizados de demanda em conta e rotativo.",
      horizonte: "medio-longo prazo",
      severidade: "media",
      probabilidade: "baixa",
      acao_dependencia: "Simular o sistema com agentes antes de expor APIs de negociação.",
    },
    {
      area: "Marca e status",
      descricao:
        "Status deixa de se expressar pela marca do cartão; a confiança migra da instituição para o protocolo.",
      horizonte: "medio-longo prazo",
      severidade: "baixa",
      probabilidade: "media",
      acao_dependencia: "Etnografia com adotantes de compra delegada para acompanhar o deslocamento.",
    },
  ],
  processo: {
    resumo_enquadramento: "Dois turnos: cenário bruto e preocupação declarada pelo usuário.",
    dinamica_do_painel: "Extrapolação independente por lente — o comitê existe para divergir, não validar.",
  },
};

export const ideationFixture: ReadoutData = {
  meta: {
    squad: "Sprint de conceito",
    question: "Como reduzir o desperdício em supermercados?",
    orchestrator: "Orquestrador",
    date: "20 de julho de 2026",
    members: [
      { name: "Pesquisador de Design", lens: "p1" },
      { name: "Catalisador Criativo", lens: "p2" },
      { name: "Avaliador Crítico", lens: "p3" },
    ],
  },
  titulo: "Desperdício em supermercados",
  problem_statement_hmw: "Como podemos reduzir o descarte de perecíveis antes da validade?",
  sintese: {
    concordancias: "Sinalização visível **muda** o comportamento de compra no corredor.",
    divergencias: "Desconto progressivo vs doação com incentivo fiscal.",
    pontos_cegos: "Percepção de validade como proxy de qualidade.",
    nome_da_recomendacao: "Sinalização com desconto progressivo",
    descricao_recomendacao: "Placas dinâmicas com desconto crescente em perecíveis próximos da validade.",
    racional: "Simples, escalável e testável em uma loja em duas semanas.",
    criterios_sucesso: "Redução de 20% no descarte em 90 dias.",
    primeira_acao: "Piloto em 1 loja com a categoria de laticínios.",
  },
  decisao: {
    criterios: [
      { nome: "Redução do descarte", peso: 3 },
      { nome: "Custo de implantação", peso: 2 },
      { nome: "Velocidade de teste", peso: 1 },
    ],
    ranking: [
      { ideia: "Sinalização com desconto", score: 26, vencedora: true, impacto: 75, viabilidade: 85 },
      { ideia: "Doação com incentivo", score: 20, vencedora: false, impacto: 70, viabilidade: 40 },
      { ideia: "App de ofertas relâmpago", score: 17, vencedora: false, impacto: 55, viabilidade: 50 },
    ],
    matriz: [
      { ideia: "Sinalização com desconto", vencedora: true, celulas: [5, 4, 5], total: 26 },
      { ideia: "Doação com incentivo", vencedora: false, celulas: [4, 3, 2], total: 20 },
      { ideia: "App de ofertas relâmpago", vencedora: false, celulas: [3, 2, 3], total: 17 },
    ],
  },
  bastidores: {
    resumo_problem_definition: "Perecíveis vencem na gôndola antes da venda; o descarte é invisível ao cliente.",
    ideias_por_participante: [
      {
        nome: "Pesquisador de Design",
        ideias: ["Sinalização com desconto progressivo", "Gôndola dedicada a 'consumo hoje'"],
      },
      { nome: "Catalisador Criativo", ideias: ["App de ofertas relâmpago", "Doação com incentivo fiscal"] },
    ],
    critica_resumida: "A doação depende de logística que nenhuma loja piloto tem.",
    critica_por_participante: [
      { nome: "Avaliador Crítico", critica: "O desconto progressivo pode treinar o cliente a esperar o preço cair." },
    ],
    resumo_decisao: "Matriz ponderada com pesos definidos pelo estrategista.",
  },
  plano: {
    hipotese_central: "Desconto visível aumenta a compra de itens próximos da validade.",
    formato_teste: "Piloto A/B em 2 lojas",
    com_quem: "Clientes da loja âncora",
    o_que_medir: "Descarte semanal por categoria",
    responsaveis: [{ quem: "Estrategista de Negócio", o_que: "Definir a régua de desconto" }],
    recursos: ["Placas dinâmicas", "Relatório de descarte por SKU"],
    riscos_adocao: ["Cliente condicionado a esperar desconto"],
  },
  verificacao: {
    veredito: "pass-com-ressalvas",
    ok: true,
    dimensoes: [
      { dimensao: "Aderência ao desafio", status: "ok", observacao: "Cobre o problema enquadrado." },
      { dimensao: "Acionabilidade", status: "ressalva", observacao: "Plano sem prazo definido." },
    ],
    itens: [{ severidade: "media", item: "Definir o prazo do piloto." }],
  },
};

export const opportunityFixture: OpportunityCommitteeData = {
  meta: {
    squad: "Ranking de oportunidades",
    question: "Onde investir em crédito para PMEs?",
    orchestrator: "Orquestrador",
    date: "20 de julho de 2026",
    members: [
      { name: "Especialista de Setor Financeiro", lens: "p1" },
      { name: "Analista de Mercado", lens: "p2" },
    ],
  },
  titulo: "Crédito para PMEs no Open Finance",
  brief: {
    desafio_qualificado: "Capturar o white space de crédito para PMEs via Open Finance.",
    contexto_de_mercado: "Incumbentes lentos; Open Finance abre dados de fluxo.",
    criterios_sucesso: ["Inadimplência < 5%", "CAC < R$ 400"],
    restricoes_criticas: ["Licença SCD do BCB"],
  },
  conceitos: [
    {
      nome: "Crédito por recebíveis",
      conceito: "Antecipação com dados de fluxo do Open Finance.",
      justificativa: "Menor risco com dado real de faturamento.",
      maturidade: "Validável",
      sizing: "TAM R$ 40 bi",
      proximo_passo: "Piloto com 50 PMEs.",
      score: 48,
      rank: 1,
      impacto: 85,
      esforco: 30,
      lentes: { setorial: 5, cliente: 4, crescimento: 4, viabilidade: 4, parceria: 4, regulatoria: 3 },
      parceiro_sugerido: "BaaS X — white label",
    },
    {
      nome: "Conta garantida dinâmica",
      conceito: "Limite rotativo recalculado por fluxo de caixa semanal.",
      justificativa: "Alta recorrência, mas exige motor de risco novo.",
      maturidade: "Exploratório",
      sizing: "TAM R$ 12 bi",
      proximo_passo: "Modelar o risco com dados sintéticos.",
      score: 34,
      rank: 2,
      impacto: 60,
      esforco: 55,
      lentes: { setorial: 4, cliente: 3, crescimento: 3, viabilidade: 2, parceria: 2, regulatoria: 3 },
      parceiro_sugerido: "nenhum parceiro necessário",
    },
  ],
  decisao: {
    criterios: [
      { nome: "Ajuste setorial", peso: 3 },
      { nome: "Viabilidade técnica", peso: 2 },
    ],
    ranking: [
      { ideia: "Crédito por recebíveis", score: 48, vencedora: true, impacto: 85, esforco: 30 },
      { ideia: "Conta garantida dinâmica", score: 34, vencedora: false, impacto: 60, esforco: 55 },
    ],
    matriz: [
      { ideia: "Crédito por recebíveis", vencedora: true, celulas: [5, 4], total: 48 },
      { ideia: "Conta garantida dinâmica", vencedora: false, celulas: [4, 2], total: 34 },
    ],
    eliminados: [{ conceito: "Distribuição fora do app", motivo: "perda de controle de consentimento" }],
  },
  riscos: {
    por_conceito: [
      {
        conceito: "Crédito por recebíveis",
        regulatorio: "Exige licença SCD.",
        mercado: "Incumbente copia em 18 meses.",
        tecnico: "Integração Open Finance.",
        nivel: "medio",
        mitigacao: "Parceria com BaaS.",
      },
      {
        conceito: "Conta garantida dinâmica",
        regulatorio: "Res. 4.966 impacta provisão.",
        mercado: "Educação de mercado cara.",
        tecnico: "Motor de risco novo.",
        nivel: "alto",
        mitigacao: "Fase 2, após validar recebíveis.",
      },
    ],
    premissas_criticas: ["Adesão Open Finance acima de 30%"],
  },
  recomendacao: {
    principal: "Avançar com crédito por recebíveis.",
    racional: "Melhor risco-retorno com dado real.",
    recomendados: [{ conceito: "Crédito por recebíveis", condicao: "Sob parceria BaaS" }],
    descartados: [{ conceito: "Conta garantida dinâmica", motivo: "Motor de risco imaturo" }],
    plano_de_acao: [
      {
        oportunidade: "Crédito por recebíveis",
        acao: "Fechar parceria BaaS e desenhar o piloto com 50 PMEs",
        responsavel: "Diretoria de Produtos PJ",
        parceiro: "BaaS X",
      },
    ],
  },
  bastidores: {
    leitura_setorial: "Open Finance maduro; incumbentes presos ao legado.",
    voz_cliente: "PMEs penam com prazo de recebíveis.",
    inventario_conceitos: "não disponível",
    pressao: "não disponível",
    viabilidade: "não disponível",
    parcerias: "Mapeados BaaS e insurtechs como parceiros de distribuição.",
  },
  verificacao: {
    veredito: "pass-com-ressalvas",
    dimensoes: [{ dimensao: "Aderência ao desafio", status: "ok", observacao: "Cobre o brief." }],
    itens: [],
    ok: true,
  },
};
