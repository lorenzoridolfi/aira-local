import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ConceptIdeationReadout, type ConceptIdeationData } from "./ConceptIdeationReadout";

const fullData: ConceptIdeationData = {
  meta: {
    squad: "Inteligência Estratégica Claro",
    question: "Como monetizar a infraestrutura de rede além da conectividade?",
    orchestrator: "Orquestrador",
    date: "20 de julho de 2026",
    members: [
      { name: "Estrategista de Mercado", lens: "p1" },
      { name: "Arquiteta de Rede", lens: "p2" },
    ],
  },
  titulo: "Monetização da rede além da conectividade",
  pergunta_de_abertura:
    "Como podemos transformar a capilaridade da rede em novas linhas de receita B2B?",
  territorios: [
    {
      nome: "Rede como plataforma",
      descricao: "Ideias que expõem ativos de rede como serviço para terceiros.",
      ideias: ["APIs de qualidade de rede para logística", "Edge computing em torres"],
    },
    {
      nome: "Dados como produto",
      descricao: "Ideias que empacotam dados anonimizados de mobilidade.",
      ideias: ["Painel de fluxo urbano para varejo"],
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
  ],
  decisao: {
    criterios: [
      { nome: "Potencial de receita", peso: 3 },
      { nome: "Viabilidade técnica", peso: 2 },
      { nome: "Aderência regulatória", peso: 2 },
    ],
    ranking: [
      { ideia: "Rede como sensor urbano", score: 31, vencedora: true, impacto: 80, viabilidade: 70 },
      { ideia: "Edge para logística", score: 24, vencedora: false, impacto: 65, viabilidade: 55 },
    ],
    matriz: [
      { ideia: "Rede como sensor urbano", vencedora: true, celulas: [5, 4, 4], total: 31 },
      { ideia: "Edge para logística", vencedora: false, celulas: [4, 3, 3], total: 24 },
    ],
  },
  recomendacao: {
    principal: "Avançar com Rede como sensor urbano, condicionado ao parecer de privacidade.",
    racional: "Maior score na matriz 360º e único conceito sem CAPEX novo.",
    proximos_passos: ["Jurídico valida o modelo de anonimização.", "Comercial mapeia 3 prefeituras candidatas."],
  },
  processo: {
    resumo_reenquadramento:
      "O desafio bruto pedia 'novas receitas'; a lente humana focou no ativo já instalado — a capilaridade da rede.",
    divergencia_por_lente: [
      { nome: "Estrategista de Mercado", contribuicao: "Trouxe o benchmark de operadoras europeias vendendo dados." },
      { nome: "Arquiteta de Rede", contribuicao: "Mapeou quais ativos suportam edge sem retrofit." },
    ],
    criterio_de_clustering: "Agrupamento por natureza do ativo monetizado (infraestrutura vs dado).",
  },
};

/* O motor normaliza campo sem fonte como "não disponível" e lista vazia; a UI
   deve omitir tudo em vez de imprimir o placeholder. */
const sparseData: ConceptIdeationData = {
  meta: {
    squad: "Inteligência Estratégica Claro",
    question: "Como monetizar a infraestrutura de rede além da conectividade?",
    orchestrator: "Orquestrador",
    date: "20 de julho de 2026",
    members: [],
  },
  titulo: "não disponível",
  pergunta_de_abertura: "não disponível",
  territorios: [],
  conceitos: [],
  decisao: {
    criterios: [],
    ranking: [],
    matriz: [],
  },
  recomendacao: {
    principal: "não disponível",
    racional: "não disponível",
    proximos_passos: ["não disponível"],
  },
  processo: {
    resumo_reenquadramento: "não disponível",
    divergencia_por_lente: [],
    criterio_de_clustering: "não disponível",
  },
};

describe("ConceptIdeationReadout — concept-ideation-sprint", () => {
  it("fixture completa: recomendação é a aba default; matriz 360º na aba Conceitos", () => {
    render(<ConceptIdeationReadout data={fullData} />);
    // cabeçalho: título + pergunta de abertura como lead
    expect(screen.getByText("Monetização da rede além da conectividade")).toBeInTheDocument();
    expect(
      screen.getByText("Como podemos transformar a capilaridade da rede em novas linhas de receita B2B?"),
    ).toBeInTheDocument();
    // aba default (Recomendação): hero + racional + conceito vencedor + ranking
    expect(screen.getByRole("tab", { name: "Recomendação" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // sem eyebrow "Recomendação do sprint" — a aba ativa já nomeia a seção
    expect(screen.queryByText("Recomendação do sprint")).toBeNull();
    expect(
      screen.getByText("Avançar com Rede como sensor urbano, condicionado ao parecer de privacidade."),
    ).toBeInTheDocument();
    expect(screen.getByText("Conceito vencedor")).toBeInTheDocument();
    expect(screen.getByText("Jurídico valida o modelo de anonimização.")).toBeInTheDocument();
    expect(screen.getByText("Ranking dos conceitos")).toBeInTheDocument();
    // demais abas em valor decrescente
    expect(screen.getByRole("tab", { name: "Conceitos priorizados" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Territórios" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bastidores" })).toBeInTheDocument();
    // aba Conceitos priorizados: matriz 360º + concept card (Radix ativa no mousedown)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Conceitos priorizados" }), { button: 0 });
    expect(screen.getByText("Matriz de priorização 360º")).toBeInTheDocument();
    expect(screen.getByText("Potencial de receita")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Para prefeituras e varejo, elimina a cegueira sobre fluxo de pessoas usando dados agregados da rede.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Piloto de 90 dias com uma prefeitura parceira.")).toBeInTheDocument();
  });

  it("matriz numérica cheia liga o heat sequencial (legenda de escala visível)", () => {
    render(<ConceptIdeationReadout data={fullData} />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Conceitos priorizados" }), { button: 0 });
    // células com ≥4 notas reais e distintas → heat com legenda de escala
    expect(screen.getByText("Nota menor")).toBeInTheDocument();
    expect(screen.getByText("maior")).toBeInTheDocument();
  });

  it("aba Territórios traz o mapa de proporção acima dos cards", () => {
    render(<ConceptIdeationReadout data={fullData} />);
    // Radix TabsTrigger ativa no mousedown (não no click)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Territórios" }), { button: 0 });
    // treemap: título + linha de leitura (o SVG em si depende de layout real)
    expect(screen.getByText("Mapa de territórios")).toBeInTheDocument();
    expect(
      screen.getByText("Área proporcional ao número de ideias do cluster"),
    ).toBeInTheDocument();
    // gêmeo em cards continua presente (o detalhe mora nele)
    expect(screen.getAllByText("Rede como plataforma").length).toBeGreaterThanOrEqual(1);
  });

  it("fixture com ausências não quebra nem imprime o placeholder", () => {
    render(<ConceptIdeationReadout data={sparseData} />);
    // título cai para a pergunta da sessão
    expect(
      screen.getByText("Como monetizar a infraestrutura de rede além da conectividade?"),
    ).toBeInTheDocument();
    // nada de "não disponível" na tela nem hero fantasma
    expect(screen.queryByText(/não disponível/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Conceito vencedor")).not.toBeInTheDocument();
    expect(screen.queryByText("Ranking dos conceitos")).not.toBeInTheDocument();
    // sem nenhuma aba disponível, o estado vazio assume
    expect(screen.getByText("Entregável sem conteúdo estruturado")).toBeInTheDocument();
  });
});
