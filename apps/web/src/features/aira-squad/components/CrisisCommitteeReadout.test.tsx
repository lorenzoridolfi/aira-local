import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CrisisCommitteeData } from "../lib/squad-engine";
import { CrisisCommitteeReadout } from "./CrisisCommitteeReadout";
import { DeliverableReadout } from "./DeliverableReadout";
import { ReadoutPrintContext } from "./readout-print-context";

/* O chip de fonte (`SourceChips`) busca a slice com o token e o cliente selecionado; o
   `AuthProvider` real chama `/auth/refresh`, então a suíte o substitui (convenção). */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const M = "não disponível";

const crisisData: CrisisCommitteeData = {
  meta: {
    squad: "Simulação de Impactos",
    question: "Em 2030 o Drex substitui 80% do dinheiro em espécie no Brasil.",
    orchestrator: "Coordenador do Comitê",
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
    cenario_original: "Em 2030 o Drex substitui 80% do dinheiro em espécie.",
    preocupacao_central: "Como o consumidor de baixa renda reage à moeda digital.",
    reenquadramento: "O recorte é a adoção do Drex pelo consumidor não bancarizado.",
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
      impactos: ["Fricção de adoção na baixa renda"],
      efeitos: ["Resistência por perda de anonimato"],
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
  leitura_transversal: ["As lentes divergem sobre a velocidade de adoção."],
  recomendacao_estrategica: {
    postura: "Defensiva-Preventiva",
    sintese_executiva: "Construir receita de serviços sobre o Drex antes da perda do float.",
    acoes_prioritarias: [
      {
        acao: "Piloto de carteira com não bancarizados",
        responsavel: "Produto de Contas",
        prazo: "90 dias",
        esforco: "Médio",
      },
      {
        acao: "Redesenhar a régua de tarifas",
        responsavel: "Diretoria Financeira",
        prazo: "6 meses",
        esforco: "Alto",
      },
    ],
    custo_de_inacao: "Compressão de margem chega antes da adoção em massa.",
    confianca: "Média",
  },
  mapa_impactos: [
    {
      area: "Receita de varejo",
      descricao: "Fim do float comprime a margem antes da receita substituta existir.",
      horizonte: "curto prazo",
      severidade: "alta",
      probabilidade: "alta",
      acao_dependencia: "Redesenhar a régua de tarifas.",
    },
    {
      area: "Infraestrutura de carteiras",
      descricao: "Corrida define quem fica com a camada de serviços.",
      horizonte: "medio-longo prazo",
      severidade: "media",
      probabilidade: "baixa",
      acao_dependencia: "Decidir construir ou integrar.",
    },
  ],
  processo: {
    resumo_enquadramento: "Dois turnos: cenário bruto e preocupação declarada.",
    dinamica_do_painel: "Deliberação independente, sem contágio entre lentes.",
  },
};

/** Fixture com ausências: matriz parcial e campos "não disponível" do motor. */
const sparseData: CrisisCommitteeData = {
  meta: {
    squad: "Simulação de Impactos",
    question: "Cenário X",
    orchestrator: "Coordenador do Comitê",
    date: M,
    members: [],
  },
  titulo: M,
  contexto_uma_linha: M,
  cenario: { cenario_original: M, preocupacao_central: M, reenquadramento: M },
  matriz_impacto: [
    {
      especialista: "Gestora de Risco e Compliance",
      lente: M,
      impactos: ["Exposição regulatória imediata"],
      efeitos: [M],
      recomendacoes: [],
    },
    // linha inteira sem conteúdo real → filtrada
    { especialista: M, lente: M, impactos: [M], efeitos: [], recomendacoes: [] },
  ],
  leitura_transversal: [M],
  processo: { resumo_enquadramento: M, dinamica_do_painel: M },
};

/* Modo impressão: as abas viram capítulos em sequência, então as três coexistem
   no DOM e o teste não precisa clicar para alcançar a evidência. */
function renderAll(data: CrisisCommitteeData = crisisData) {
  render(
    <ReadoutPrintContext.Provider value={true}>
      <CrisisCommitteeReadout data={data} />
    </ReadoutPrintContext.Provider>,
  );
}

/* A Simulação passou a ler como o Comitê de Oportunidades: 3 abas,
   decisão-primeiro. O que muda de verdade não é o número de abas — é QUEM abre
   o documento. Antes abria a exposição por lente e o leitor montava a decisão
   sozinho; agora abre a postura recomendada. */
describe("CrisisCommitteeReadout — 3 abas, decisão-primeiro", () => {
  it("a Recomendação é a primeira aba e a ativa", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveTextContent("Recomendação");
    expect(tabs[0]).toHaveAttribute("data-state", "active");
    expect(tabs[1]).toHaveTextContent("Mapa de impactos");
    expect(tabs[2]).toHaveTextContent("Processo");
  });

  it("a manchete abre o documento, não a pergunta original", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    expect(
      screen.getByText("Bancos terão que reinventar a monetização num país sem dinheiro em espécie"),
    ).toBeInTheDocument();
    // a pergunta original vive no chat e na aba de contexto
    expect(
      screen.queryByText("Em 2030 o Drex substitui 80% do dinheiro em espécie no Brasil."),
    ).toBeNull();
  });
});

/* O bloco que o entregável nativo perdia inteiro: o motor produz
   `recomendacao_estrategica` desde a V1.8, valida a postura contra um enum
   fechado e a usa no grounding do quality-gate — e nada disso chegava na tela. */
describe("CrisisCommitteeReadout — a direção executiva", () => {
  it("a postura vem rotulada: sozinha, a palavra não diz que é a recomendação do comitê", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    expect(screen.getByText("Postura recomendada")).toBeInTheDocument();
    expect(screen.getByText("Defensiva-Preventiva")).toBeInTheDocument();
  });

  it("a síntese executiva é o veredito — vem antes das ações que a executam", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    const sintese = screen.getByText(/Construir receita de serviços sobre o Drex/);
    const acoes = screen.getByText("Ações prioritárias");
    expect(sintese.compareDocumentPosition(acoes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("as ações prioritárias saem na tabela de 4 colunas, com dono e prazo", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    for (const col of ["Ação", "Responsável", "Prazo", "Esforço"]) {
      expect(screen.getByRole("columnheader", { name: col })).toBeInTheDocument();
    }
    expect(screen.getByText("Piloto de carteira com não bancarizados")).toBeInTheDocument();
    expect(screen.getByText("Diretoria Financeira")).toBeInTheDocument();
  });

  it("o custo de inação é o único bloco em âmbar: aqui o alerta é o conteúdo", () => {
    render(<CrisisCommitteeReadout data={crisisData} />);
    // O CARD, não o rótulo: asserção por `closest` casava com a cor do próprio
    // texto do rótulo e passava mesmo com a moldura neutra.
    const card = screen.getByText("Custo de inação").closest("div.rounded-lg");
    expect(card?.className).toMatch(/amber/);
    // e o par ao lado NÃO é âmbar — dois alertas lado a lado não alertam
    const confianca = screen.getByText("Confiança da simulação").closest("div.rounded-lg");
    expect(confianca?.className).not.toMatch(/amber/);
  });

  /* O vazamento que motivou o PremissaChip (2026-08-19): esta superfície
     renderizava a síntese CRUA, com "[premissa: …]" e "[fonte: …]" na cara do
     leitor — o comitê higienizava via Prose/TextoComFontes, a simulação não. */
  const comTags: CrisisCommitteeData = {
    ...crisisData,
    recomendacao_estrategica: {
      ...crisisData.recomendacao_estrategica!,
      sintese_executiva:
        "Defender os bolsões de maior valor [fonte: setor-financeiro/estrutura-e-regulacao.md] [premissa: pricing uniforme destrói economics].",
    },
  };

  it("a síntese chega com as tags do motor e a tela higieniza: chip, não colchete", () => {
    render(<CrisisCommitteeReadout data={comTags} />);
    expect(screen.queryByText(/\[fonte:/)).toBeNull();
    expect(screen.queryByText(/\[premissa:/)).toBeNull();
    expect(screen.getByText(/Defender os bolsões de maior valor\./)).toBeInTheDocument();
    // a procedência não sai junto com a tag: um chip para cada natureza
    expect(screen.getByRole("button", { name: /Fonte:/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Premissa deste trecho/ })).toBeInTheDocument();
  });

  it("no papel a premissa volta a ser parêntese: popover não sobrevive à impressão", () => {
    renderAll(comTags);
    expect(
      screen.getByText(/\(premissa: pricing uniforme destrói economics\)/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Premissa deste trecho/ })).toBeNull();
  });

  it("sessão anterior à V1.8 não tem a direção — a aba some inteira, sem placeholder", () => {
    render(<CrisisCommitteeReadout data={sparseData} />);
    expect(screen.queryByRole("tab", { name: "Recomendação" })).toBeNull();
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("Mapa de impactos");
  });
});

/* A grade é o enquadramento que faz a lista de impactos significar alguma
   coisa. A rubrica do motor (readout-crisis.md) cobra que ela "se preencha sem
   sobras" — e o que não classifica NÃO pode sumir por isso. */
describe("CrisisCommitteeReadout — a grade horizonte × severidade", () => {
  it("as colunas são o relógio: o que aperta primeiro à esquerda", () => {
    renderAll();
    const imediato = screen.getByRole("columnheader", { name: "Imediato" });
    const curto = screen.getByRole("columnheader", { name: "Curto prazo" });
    const longo = screen.getByRole("columnheader", { name: "Médio-longo prazo" });
    expect(imediato.compareDocumentPosition(curto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(curto.compareDocumentPosition(longo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("as linhas descem da severidade alta: o que dói mais aparece antes", () => {
    renderAll();
    const alta = screen.getByRole("rowheader", { name: "Alta" });
    const baixa = screen.getByRole("rowheader", { name: "Baixa" });
    expect(alta.compareDocumentPosition(baixa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("cada impacto cai na célula que os enums do motor mandam", () => {
    renderAll();
    // "curto prazo" + "alta" → linha 1 (alta), coluna 2 (curto prazo)
    const celula = screen.getAllByText("Receita de varejo")[0].closest("td");
    const linha = celula?.closest("tr");
    expect(linha?.querySelector("th")?.textContent).toBe("Alta");
    expect(linha ? Array.from(linha.children).indexOf(celula!) : -1).toBe(2);
  });

  /* As grafias abaixo são as que o motor REALMENTE emitiu nas 18 sessões da
     Simulação (levantadas do crew.db), não variações imaginadas. É por isso que
     a coluna casa por prefixo e não por igualdade. */
  it.each([
    ["imediato", 1],
    ["curto prazo", 2],
    ["medio-longo prazo", 3],
    ["médio-longo prazo", 3],
  ])("horizonte %s cai na coluna %i", (horizonte, coluna) => {
    renderAll({
      ...crisisData,
      mapa_impactos: [
        {
          area: "Área sob teste",
          descricao: "d",
          horizonte,
          severidade: "alta",
          probabilidade: "alta",
          acao_dependencia: "a",
        },
      ],
    });
    const celula = screen.getAllByText("Área sob teste")[0].closest("td");
    const linha = celula?.closest("tr");
    expect(linha ? Array.from(linha.children).indexOf(celula!) : -1).toBe(coluna);
  });

  it("impacto sem enum classificável não some: sai rotulado abaixo da grade", () => {
    renderAll({
      ...crisisData,
      mapa_impactos: [
        ...(crisisData.mapa_impactos ?? []),
        {
          area: "Cadeia de terceiro nível",
          descricao: "Fornecedores do fornecedor compartilham o mesmo provedor.",
          horizonte: M,
          severidade: M,
          probabilidade: "baixa",
          acao_dependencia: "Estender o inventário.",
        },
      ],
    });
    expect(screen.getByText("Impactos sem classificação completa")).toBeInTheDocument();
    expect(screen.getAllByText("Cadeia de terceiro nível").length).toBeGreaterThanOrEqual(1);
  });

  it("sem mapa de impactos a grade some — nada de grade vazia com nove buracos", () => {
    renderAll({ ...crisisData, mapa_impactos: [] });
    expect(screen.queryByText("Onde e quando o cenário atinge a organização")).toBeNull();
  });
});

/* A autoria por lente é o que a receita protege: a síntese consolida mas não
   elege vencedor. A reestruturação move a matriz de aba, não a apaga. */
describe("CrisisCommitteeReadout — a deliberação segue com autoria", () => {
  it("um bloco por especialista, com a cadeia impactos → efeitos → recomendações", () => {
    renderAll();
    expect(screen.getAllByText("Especialista de Setor Financeiro").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Pesquisador de Design").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Analista de Mercado").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Rever o modelo de tarifas")).toBeInTheDocument();
  });

  it("o reenquadramento fica no contexto, em destaque — não é accordion", () => {
    renderAll();
    const recorte = screen.getByText("O recorte é a adoção do Drex pelo consumidor não bancarizado.");
    expect(recorte.closest("[aria-expanded]")).toBeNull();
  });

  it("os experts fecham o contexto", () => {
    renderAll();
    expect(screen.getByText("Experts na sessão")).toBeInTheDocument();
  });
});

describe("CrisisCommitteeReadout — ausências", () => {
  it("campos ausentes não quebram nem vazam 'não disponível'", () => {
    const { container } = render(<CrisisCommitteeReadout data={sparseData} />);
    // linha sem conteúdo real é filtrada; a válida permanece
    expect(screen.getAllByText("Gestora de Risco e Compliance").length).toBeGreaterThanOrEqual(1);
    expect(container.textContent).not.toContain(M);
  });

  it("o aviso de painel parcial não entra no documento", () => {
    // degradação é metadado da execução: virou alerta dispensável na tela
    // (SquadSessionCanvas), fora do readout — senão viajava no PDF/markdown
    render(<CrisisCommitteeReadout data={crisisData} />);
    expect(screen.queryByText(/Painel parcial/)).toBeNull();
  });
});

describe("DeliverableReadout — despacho do crisis-committee", () => {
  it("reconhece o data do comitê de crise pela forma", async () => {
    render(<DeliverableReadout data={crisisData} />);
    // findBy: o despachante carrega o readout via React.lazy (timeout folgado
    // para a 1ª carga do chunk no run paralelo completo)
    expect(
      // 15s e não 5s: ver a nota em DeliverableReadout.test.tsx — os 5s eram de
      // máquina quente e reprovavam na primeira execução do dia.
      await screen.findByRole("tab", { name: "Mapa de impactos" }, { timeout: 15000 }),
    ).toBeInTheDocument();
  });
});
