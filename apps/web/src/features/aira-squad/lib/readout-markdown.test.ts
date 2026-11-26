import { describe, it, expect } from "vitest";
import type {
  CrisisCommitteeData,
  OpportunityCommitteeData,
  ReadoutData,
} from "./squad-engine";
import {
  crisisCommitteeToMarkdown,
  deliverableToMarkdown,
  opportunityCommitteeToMarkdown,
  readoutToMarkdown,
} from "./readout-markdown";

const M = "não disponível";

const fullData: ReadoutData = {
  meta: {
    squad: "Innovation Squad",
    question: "Como reduzir o desperdício de alimentos?",
    orchestrator: "Facilitador",
    date: "23 de junho de 2026",
    members: [
      { name: "Pesquisador de Design", lens: "p1" },
      { name: "Estrategista de Negócio", lens: "p2" },
    ],
  },
  titulo: "Desperdício em supermercados",
  problem_statement_hmw: "Como podemos reduzir o descarte de perecíveis?",
  sintese: {
    concordancias: "Sinalização visível **muda** o comportamento de compra.",
    divergencias: "Desconto imediato vs acúmulo de pontos.",
    pontos_cegos: "A percepção de validade pelo cliente.",
    nome_da_recomendacao: "Sinalização com desconto",
    descricao_recomendacao: "Placas com desconto em perecíveis perto da validade.",
    racional: "Simples, escalável e de baixo custo.",
    criterios_sucesso: "Redução de 20% no desperdício em 60 dias.",
    primeira_acao: "Piloto em 1 loja por 2 semanas.",
  },
  decisao: {
    criterios: [
      { nome: "Redução de desperdício", peso: 3 },
      { nome: "Custo", peso: 2 },
    ],
    ranking: [
      { ideia: "Sinalização com desconto", score: 42, vencedora: true },
      { ideia: "Parcerias JIT", score: 30, vencedora: false },
    ],
    matriz: [
      { ideia: "Sinalização com desconto", vencedora: true, celulas: [5, 4], total: 42 },
      { ideia: "Parcerias JIT", vencedora: false, celulas: [4, 2], total: 30 },
    ],
  },
  bastidores: {
    resumo_problem_definition: "Perecíveis vencem antes da venda nas lojas médias.",
    ideias_por_participante: [
      { nome: "Pesquisador de Design", ideias: ["Sinalização", "App de validade"] },
      { nome: "Estrategista de Negócio", ideias: ["Parcerias JIT"] },
    ],
    critica_resumida: "A crítica cega convergiu na sinalização.",
    critica_por_participante: [
      { nome: "Avaliador Crítico", critica: "O desconto pode sinalizar produto de baixa qualidade." },
    ],
    resumo_decisao: "Sinalização venceu por simplicidade e custo.",
  },
  plano: {
    hipotese_central: "Desconto visível aumenta a compra de perecíveis próximos do vencimento.",
    formato_teste: "Piloto presencial em 1 loja.",
    com_quem: "Clientes recorrentes de uma loja de médio porte.",
    o_que_medir: "Redução do volume descartado por semana.",
    responsaveis: [{ quem: "Gerente da loja", o_que: "Instalar a sinalização." }],
    recursos: ["Placas físicas", "Treinamento da equipe"],
    riscos_adocao: ["Percepção de produto de baixa qualidade"],
  },
};

const emptyData: ReadoutData = {
  meta: { squad: M, question: "Pergunta?", orchestrator: M, date: M, members: [] },
  titulo: M,
  problem_statement_hmw: M,
  sintese: {
    concordancias: M,
    divergencias: M,
    pontos_cegos: M,
    nome_da_recomendacao: M,
    descricao_recomendacao: M,
    racional: M,
    criterios_sucesso: M,
    primeira_acao: M,
  },
  decisao: { criterios: [], ranking: [], matriz: []},
  bastidores: {
    resumo_problem_definition: M,
    ideias_por_participante: [],
    critica_resumida: M,
    resumo_decisao: M,
  },
  plano: {
    hipotese_central: M,
    formato_teste: M,
    com_quem: M,
    o_que_medir: M,
    responsaveis: [],
    recursos: [],
    riscos_adocao: [],
  },
};

describe("readoutToMarkdown", () => {
  it("monta todas as seções a partir do data completo", () => {
    const md = readoutToMarkdown(fullData);
    expect(md).toContain("# Desperdício em supermercados");
    expect(md).toContain("> Como podemos reduzir o descarte de perecíveis?");
    expect(md).toContain("## Síntese");
    expect(md).toContain("Conceito recomendado: Sinalização com desconto");
    expect(md).toContain("## Ideias levantadas");
    expect(md).toContain("- App de validade");
    expect(md).toContain("## Priorização");
    expect(md).toContain("### Ranking das ideias");
    expect(md).toContain("| Ideia |"); // tabela da matriz
    expect(md).toContain("(peso 3)");
    expect(md).toContain("## Plano de ação");
    expect(md).toContain("**Hipótese central:**");
    expect(md).toContain("## Bastidores");
    expect(md).toContain("A crítica de cada lente");
    expect(md).toContain("**Avaliador Crítico:** O desconto pode sinalizar");
    expect(md).toContain("Innovation Squad");
  });

  it("preserva o markdown inline dos campos (negrito do LLM)", () => {
    expect(readoutToMarkdown(fullData)).toContain("**muda**");
  });

  it("nunca vaza 'não disponível' no arquivo", () => {
    expect(readoutToMarkdown(fullData)).not.toContain(M);
    expect(readoutToMarkdown(emptyData)).not.toContain(M);
  });

  it("omite seções sem conteúdo (degradado) e mantém o cabeçalho", () => {
    const md = readoutToMarkdown(emptyData);
    expect(md).toContain("Pergunta?"); // a pergunta vira o título-fallback
    expect(md).not.toContain("## Síntese");
    expect(md).not.toContain("## Priorização");
    expect(md).not.toContain("## Plano de ação");
  });
});

const committeeData: OpportunityCommitteeData = {
  meta: {
    squad: "Comitê de Oportunidades",
    question: "Onde investir em crédito para PMEs?",
    orchestrator: "Facilitador",
    date: "29 de junho de 2026",
    members: [
      { name: "Especialista de Setor Financeiro", lens: "p1" },
      { name: "Analista de Mercado", lens: "p3" },
    ],
  },
  titulo: "Crédito para PMEs no Open Finance",
  brief: {
    desafio_qualificado: "Capturar o **white space** de crédito para PMEs via Open Finance.",
    contexto_de_mercado: "Incumbentes lentos; Open Finance abre dados de fluxo de caixa.",
    criterios_sucesso: ["Inadimplência < 5%", "CAC abaixo de R$ 200"],
    restricoes_criticas: ["Licença SCD do BCB", "Custo de funding"],
  },
  conceitos: [
    {
      nome: "Crédito por recebíveis",
      // Tag de proveniência de propósito: o export higieniza no render.
      conceito: "Antecipação com dados de fluxo [fonte: setor-financeiro/x.md].",
      justificativa: "Menor risco com dado real.",
      maturidade: "Validável",
      sizing: "TAM R$ 40bi",
      proximo_passo: "Piloto com 50 PMEs.",
      score: 48,
      rank: 1,
      impacto: 78,
      esforco: 62,
      lentes: { setorial: 5, cliente: 4, crescimento: 4, viabilidade: 3, parceria: 4, regulatoria: 2 },
      parceiro_sugerido: "BaaS X — white label",
    },
    {
      nome: "BNPL B2B",
      conceito: "Parcelamento entre empresas.",
      justificativa: "Adoção incerta.",
      maturidade: "Exploratório",
      sizing: "SAM R$ 8bi",
      proximo_passo: "Entrevistar 10 fornecedores.",
      score: 31,
      rank: 2,
    },
  ],
  decisao: {
    criterios: [
      { nome: "Ajuste setorial", peso: 3 },
      { nome: "Atratividade de mercado", peso: 2 },
    ],
    ranking: [
      { ideia: "Crédito por recebíveis", score: 48, vencedora: true },
      { ideia: "BNPL B2B", score: 31, vencedora: false },
    ],
    matriz: [
      { ideia: "Crédito por recebíveis", vencedora: true, celulas: [5, 4], total: 48 },
      { ideia: "BNPL B2B", vencedora: false, celulas: [3, 3], total: 31 },
    ],
  },
  riscos: {
    por_conceito: [
      {
        conceito: "Crédito por recebíveis",
        regulatorio: "Exige licença SCD.",
        mercado: "Incumbente pode copiar em 18 meses.",
        tecnico: "Integração Open Finance.",
        nivel: "medio",
        mitigacao: "Parceria com BaaS licenciado.",
      },
    ],
    premissas_criticas: ["Adesão ao compartilhamento Open Finance acima de 30%"],
  },
  recomendacao: {
    principal: "Avançar com crédito por recebíveis em piloto restrito.",
    racional: "Melhor relação risco-retorno com dado real de fluxo.",
    recomendados: [{ conceito: "Crédito por recebíveis", condicao: "Sob parceria BaaS" }],
    descartados: [{ conceito: "BNPL B2B", motivo: "Adoção incerta e funding caro" }],
    plano_de_acao: [{
      oportunidade: "Crédito por recebíveis",
      acao: "Fechar parceria BaaS e rodar piloto com 50 PMEs",
      responsavel: "Diretoria de Produtos PJ",
      parceiro: "BaaS X",
      prazo: "90 dias",
      investimento: "Médio",
    }],
  },
  bastidores: {
    leitura_setorial: "Open Finance maduro; incumbentes lentos.",
    voz_cliente: "PMEs penam com o prazo de recebíveis.",
    inventario_conceitos: "3 conceitos gerados, 2 finalistas.",
    pressao: "A crítica cega derrubou o BNPL.",
    viabilidade: "TAM grande, funding é o gargalo.",
    parcerias: "Mapeados BaaS e insurtechs como parceiros de distribuição.",
  },
};

describe("opportunityCommitteeToMarkdown", () => {
  it("monta as 3 seções: recomendação, mapa de oportunidades e contexto/método", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    expect(md).toContain("# Crédito para PMEs no Open Finance");
    expect(md).toContain("## Recomendação estratégica");
    expect(md).toContain("Conceitos para avançar");
    expect(md).toContain("### Riscos e restrições regulatórias por oportunidade");
    expect(md).toContain("## Mapa de oportunidades");
    // A matriz abre o Mapa desde 2026-08-12 (veio do Processo); o ranking
    // numerado saiu junto com as barras da tela.
    expect(md).toContain("### Ranking de conceito");
    expect(md).not.toContain("### Ranking dos conceitos");
    expect(md).toContain("## Processo");
    expect(md).toContain("### Reenquadramento do desafio");
    expect(md).toContain("**Critérios de sucesso**");
    expect(md).toContain("- Inadimplência < 5%");
    expect(md).toContain("| Conceito |"); // tabela da matriz
    expect(md).toContain("Premissas críticas declaradas");
    // O markdown sai com o `meta.squad` que recebeu: a tradução para o nome do
    // catálogo é do CanvasView (`withSquadDisplayName`), antes de exportar.
    expect(md).toContain("Comitê de Oportunidades");
  });

  it("plano de ação sem prazo nem investimento", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    // Decisão do designer (2026-08-05): a sessão não produz base para nenhum dos
    // dois. A fixture ainda os traz (sessão antiga persistida) — o export tem de
    // ignorá-los, não repassá-los.
    expect(md).toContain("| Oportunidade | Ação | Responsável | Parceiro |");
    expect(md).not.toContain("| Prazo |");
    expect(md).not.toContain("90 dias");
  });

  /* "não aplicável" é o preenchimento do motor quando o plano não envolve
     terceiro (`_opcionais` da receita) — ausência declarada, não conteúdo, e
     não deve virar texto na célula. `condicao` e `parceiro` também são
     opcionais no contrato; ausentes, a linha não pode quebrar o export. */
  it("parceiro 'não aplicável' vira travessão, e condicao/parceiro ausentes não quebram", () => {
    const md = opportunityCommitteeToMarkdown({
      ...committeeData,
      recomendacao: {
        ...committeeData.recomendacao,
        recomendados: [{ conceito: "Crédito por recebíveis" }],
        plano_de_acao: [
          { ...committeeData.recomendacao.plano_de_acao[0], parceiro: "não aplicável" },
        ],
      },
    });
    expect(md).not.toContain("não aplicável");
    expect(md).toContain("| Crédito por recebíveis | Fechar parceria BaaS e rodar piloto com 50 PMEs | Diretoria de Produtos PJ | — |");
  });

  it("riscos aninham por oportunidade dentro da recomendação", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    const bloco = md.slice(md.indexOf("### Riscos e restrições"), md.indexOf("## Mapa de oportunidades"));
    expect(bloco).toContain("**Crédito por recebíveis**");
    expect(bloco).toContain("- Regulatório: Exige licença SCD.");
    expect(bloco).toContain("- Mitigação: Parceria com BaaS licenciado.");
  });

  it("o conceito sai com síntese, lentes (Setorial por último) e parceiro sugerido", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    // a síntese é o campo `conceito` do motor — o `descricao` que o export lia
    // antes nunca existiu no schema e o texto nunca saía no arquivo
    expect(md).toContain("Antecipação com dados de fluxo");
    expect(md).toContain(
      "**Lentes:** Cliente 4 · Crescimento 4 · Viabilidade 3 · Parceria 4 · Regulatória 2 · Setorial 5",
    );
    expect(md).toContain("**Parceiro sugerido:** BaaS X — white label");
    expect(md).toContain("Impacto: 78");
  });

  it("higiene de proveniência: [fonte:] sai do arquivo", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    expect(md).not.toContain("[fonte:");
    expect(md).toContain("Antecipação com dados de fluxo.");
  });

  it("o 'Como podemos' entra no contexto do desafio quando existe", () => {
    const semHmw = opportunityCommitteeToMarkdown(committeeData);
    expect(semHmw).not.toContain("**Como podemos**");
    const comHmw = opportunityCommitteeToMarkdown({
      ...committeeData,
      brief: { ...committeeData.brief, como_podemos: "Como podemos antecipar recebíveis sem risco?" },
    });
    expect(comHmw).toContain("**Como podemos**");
    expect(comHmw).toContain("Como podemos antecipar recebíveis sem risco?");
  });

  it("as seções seguem a ordem das 3 abas do readout", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    const ordem = [
      "## Recomendação estratégica",
      "### Oportunidade de parceria",
      "### Riscos e restrições regulatórias por oportunidade",
      "## Mapa de oportunidades",
      "### Ranking de conceito",
      "## Processo",
      "### Premissas críticas declaradas",
    ].map((h) => md.indexOf(h));
    expect(ordem.every((i) => i >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
  });

  it("o desafio não abre o documento: vive no contexto, sem repetição", () => {
    const md = opportunityCommitteeToMarkdown(committeeData);
    // era lead em blockquote logo abaixo do título; agora é bloco do contexto
    expect(md).not.toContain("> Capturar o");
    expect(md).not.toContain("Desafio original: ");
    expect(md).toContain("**Desafio qualificado**");
    // a pergunta original do usuário continua no documento, uma única vez
    expect(md).toContain("**Desafio original**");
    expect(md.split("Onde investir em crédito para PMEs?")).toHaveLength(2);
  });

  it("preserva o markdown inline dos campos (negrito do LLM)", () => {
    expect(opportunityCommitteeToMarkdown(committeeData)).toContain("**white space**");
  });

  it("nunca vaza 'não disponível' no arquivo", () => {
    expect(opportunityCommitteeToMarkdown(committeeData)).not.toContain(M);
  });

  it("primeira ação e critério de sucesso entram na recomendação quando existem", () => {
    // Sessão antiga (a fixture) não traz os campos: as seções somem.
    const antiga = opportunityCommitteeToMarkdown(committeeData);
    expect(antiga).not.toContain("### Primeira ação");
    expect(antiga).not.toContain("### Critério de sucesso");
    const md = opportunityCommitteeToMarkdown({
      ...committeeData,
      recomendacao: {
        ...committeeData.recomendacao,
        primeira_acao: {
          acao: "Fechar a parceria BaaS e ativar o piloto na base consentida.",
          responsavel: "Diretoria de Produtos PJ",
          recursos: "Base de consentimentos Open Finance já ativa",
        },
        criterio_de_sucesso: {
          hipotese: "A antecipação por recebíveis converte melhor que o crédito padrão.",
          o_que_medir: "conversão sobre PMEs elegíveis acionadas",
          comparado_a: "a esteira de crédito atual no mesmo público",
          direcao: "maior, sem elevar inadimplência",
        },
      },
    });
    const bloco = md.slice(md.indexOf("## Recomendação estratégica"), md.indexOf("### Conceitos para avançar"));
    expect(bloco).toContain("### Primeira ação");
    expect(bloco).toContain("Fechar a parceria BaaS");
    expect(bloco).toContain("- Responsável: Diretoria de Produtos PJ");
    expect(bloco).toContain("### Critério de sucesso");
    expect(bloco).toContain("- Comparado a: a esteira de crédito atual no mesmo público");
    expect(bloco).toContain("- Direção: maior, sem elevar inadimplência");
  });
});

const crisisData: CrisisCommitteeData = {
  meta: {
    squad: "Comitê de Crise: Comportamento do Consumidor",
    question: "Em 2030 o Drex substitui 80% do dinheiro em espécie no Brasil.",
    orchestrator: "Coordenador do Comitê",
    date: "20 de julho de 2026",
    members: [
      { name: "Especialista de Setor Financeiro", lens: "p1" },
      { name: "Pesquisador de Design", lens: "p2" },
    ],
  },
  titulo: "Bancos terão que reinventar a monetização num país sem dinheiro em espécie",
  contexto_uma_linha: "A perda do float do varejo obriga a repensar o modelo de receita.",
  cenario: {
    cenario_original: "Em 2030 o Drex substitui 80% do dinheiro em espécie.",
    preocupacao_central: "Como o consumidor de baixa renda reage à moeda digital.",
    reenquadramento: "O recorte é a adoção pelo consumidor não bancarizado.",
  },
  matriz_impacto: [
    {
      especialista: "Especialista de Setor Financeiro",
      lente: "Contexto setorial",
      impactos: ["Fim do float do varejo"],
      efeitos: ["Compressão de margem"],
      recomendacoes: ["Rever o modelo de tarifas"],
    },
    {
      especialista: "Pesquisador de Design",
      lente: "Empatia",
      impactos: [M], // item sem fonte não vaza pro arquivo
      efeitos: ["Resistência por perda de anonimato"],
      recomendacoes: ["Piloto com público não bancarizado"],
    },
  ],
  leitura_transversal: ["As lentes divergem sobre a velocidade de adoção."],
  processo: {
    resumo_enquadramento: "Dois turnos: cenário bruto e preocupação declarada.",
    dinamica_do_painel: "Deliberação independente, sem contágio entre lentes.",
  },
};

describe("crisisCommitteeToMarkdown", () => {
  it("monta manchete, matriz por especialista, leitura transversal, cenário e bastidores", () => {
    const md = crisisCommitteeToMarkdown(crisisData);
    expect(md).toContain("# Bancos terão que reinventar a monetização");
    expect(md).toContain("## Matriz de impacto");
    expect(md).toContain("### Especialista de Setor Financeiro (Contexto setorial)");
    expect(md).toContain("**Impacto**");
    expect(md).toContain("- Fim do float do varejo");
    expect(md).toContain("## Leitura transversal");
    expect(md).toContain("## Cenário");
    expect(md).toContain("### Reenquadramento");
    expect(md).toContain("## Bastidores");
  });

  it("nunca vaza 'não disponível' no arquivo", () => {
    expect(crisisCommitteeToMarkdown(crisisData)).not.toContain(M);
  });

  /* A direção executiva e o mapa priorizado não chegavam a NENHUMA das duas
     superfícies do front (tela e .md) mesmo com o motor produzindo os dois em
     todas as sessões. Quem recebe o arquivo por e-mail lê a decisão antes da
     deliberação que a produziu — a mesma ordem da tela. */
  const comDecisao: CrisisCommitteeData = {
    ...crisisData,
    recomendacao_estrategica: {
      postura: "Defensiva-Preventiva",
      sintese_executiva: "Construir receita de serviços antes da perda do float.",
      acoes_prioritarias: [
        {
          acao: "Piloto de carteira",
          responsavel: "Produto de Contas",
          prazo: "90 dias",
          esforco: "Médio",
        },
      ],
      custo_de_inacao: "Compressão de margem antes da adoção em massa.",
      confianca: "Média",
    },
    mapa_impactos: [
      {
        area: "Receita de varejo",
        descricao: "Fim do float comprime a margem.",
        horizonte: "curto prazo",
        severidade: "alta",
        probabilidade: "alta",
        acao_dependencia: "Redesenhar a régua de tarifas.",
      },
    ],
  };

  it("a recomendação estratégica abre o arquivo, antes da matriz", () => {
    const md = crisisCommitteeToMarkdown(comDecisao);
    expect(md).toContain("## Recomendação estratégica");
    expect(md).toContain("**Postura recomendada:** Defensiva-Preventiva");
    expect(md).toContain("### Custo de inação");
    expect(md.indexOf("## Recomendação estratégica")).toBeLessThan(
      md.indexOf("## Matriz de impacto"),
    );
  });

  it("as ações prioritárias saem como tabela de 4 colunas", () => {
    const md = crisisCommitteeToMarkdown(comDecisao);
    expect(md).toContain("| Ação | Responsável | Prazo | Esforço |");
    expect(md).toContain("| Piloto de carteira | Produto de Contas | 90 dias | Médio |");
  });

  it("o mapa de impactos vira tabela — a grade não sobrevive em texto", () => {
    const md = crisisCommitteeToMarkdown(comDecisao);
    expect(md).toContain("## Mapa de impactos");
    expect(md).toContain(
      "| Receita de varejo | curto prazo | alta | alta | Fim do float comprime a margem. | Redesenhar a régua de tarifas. |",
    );
  });

  /* O "|" e a quebra de linha do texto do motor desalinham TODAS as linhas
     seguintes da tabela — e o campo é prosa livre, não valor controlado. */
  it("célula com pipe ou quebra de linha não parte a tabela", () => {
    const md = crisisCommitteeToMarkdown({
      ...comDecisao,
      mapa_impactos: [
        {
          ...comDecisao.mapa_impactos![0],
          descricao: "Margem | receita caem juntas.\nSem substituto à vista.",
        },
      ],
    });
    const linha = md.split("\n").find((l) => l.includes("Receita de varejo")) ?? "";
    expect(linha).toContain("Margem \\| receita caem juntas. Sem substituto à vista.");
    // 6 colunas → 7 barras não escapadas
    expect(linha.replace(/\\\|/g, "").split("|").length - 1).toBe(7);
  });

  it("sessão anterior à V1.8 não inventa seção vazia", () => {
    const md = crisisCommitteeToMarkdown(crisisData);
    expect(md).not.toContain("## Recomendação estratégica");
    expect(md).not.toContain("## Mapa de impactos");
  });
});

describe("deliverableToMarkdown despacha por receita", () => {
  it("escolhe o gerador certo pela forma do data", () => {
    expect(deliverableToMarkdown(fullData)).toBe(readoutToMarkdown(fullData));
    expect(deliverableToMarkdown(committeeData)).toBe(opportunityCommitteeToMarkdown(committeeData));
    expect(deliverableToMarkdown(crisisData)).toBe(crisisCommitteeToMarkdown(crisisData));
  });
});
