import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReadoutData } from "../lib/squad-engine";
import { IdeationReadout } from "./IdeationReadout";

const MISSING = "não disponível";

/** Base com tudo vazio menos a decisão — assim a aba Priorização é a 1ª
    disponível e seu conteúdo renderiza sem precisar trocar de aba. */
function baseData(ranking: ReadoutData["decisao"]["ranking"]): ReadoutData {
  return {
    meta: {
      squad: "Inovação",
      question: "Como podemos X?",
      orchestrator: "Orquestrador",
      date: "24 de junho de 2026",
      members: [],
    },
    titulo: "Tema da sessão",
    problem_statement_hmw: "Como podemos X?",
    sintese: {
      concordancias: MISSING,
      divergencias: MISSING,
      pontos_cegos: MISSING,
      nome_da_recomendacao: MISSING,
      descricao_recomendacao: MISSING,
      racional: MISSING,
      criterios_sucesso: MISSING,
      primeira_acao: MISSING,
    },
    decisao: { criterios: [], ranking, matriz: []},
    bastidores: {
      resumo_problem_definition: MISSING,
      ideias_por_participante: [],
      critica_resumida: MISSING,
      resumo_decisao: MISSING,
    },
    plano: {
      hipotese_central: MISSING,
      formato_teste: MISSING,
      com_quem: MISSING,
      o_que_medir: MISSING,
      responsaveis: [],
      recursos: [],
      riscos_adocao: [],
    },
  };
}

describe("IdeationReadout — Priorização (scatter data-driven)", () => {
  it("plota o scatter quando há impacto e viabilidade", () => {
    render(
      <IdeationReadout
        data={baseData([
          { ideia: "Ideia A", score: 42, vencedora: true, impacto: 80, viabilidade: 65 },
          { ideia: "Ideia B", score: 30, vencedora: false, impacto: 40, viabilidade: 55 },
        ])}
      />,
    );
    expect(screen.getByText("Matriz de impacto e viabilidade")).toBeInTheDocument();
    expect(screen.getByText("Ranking das ideias")).toBeInTheDocument();
  });

  it("não plota o scatter sem coordenadas (cai só no ranking)", () => {
    render(
      <IdeationReadout
        data={baseData([{ ideia: "Ideia A", score: 42, vencedora: true }])}
      />,
    );
    expect(screen.queryByText("Matriz de impacto e viabilidade")).not.toBeInTheDocument();
    expect(screen.getByText("Ranking das ideias")).toBeInTheDocument();
  });
});

describe("IdeationReadout — matriz numérica vs critérios (gating)", () => {
  function withDecision(
    criterios: ReadoutData["decisao"]["criterios"],
    matriz: ReadoutData["decisao"]["matriz"],
  ): ReadoutData {
    const data = baseData([{ ideia: "Ideia A", score: 23, vencedora: true }]);
    data.decisao.criterios = criterios;
    data.decisao.matriz = matriz;
    return data;
  }

  it("mostra a grade quando ≥2 ideias têm células reais", () => {
    render(
      <IdeationReadout
        data={withDecision(
          [
            { nome: "Impacto", peso: 3 },
            { nome: "Custo", peso: 2 },
          ],
          [
            { ideia: "Ideia A", vencedora: true, celulas: [5, 4], total: 23 },
            { ideia: "Ideia B", vencedora: false, celulas: [3, 5], total: 19 },
          ],
        )}
      />,
    );
    expect(screen.getByText("Matriz de decisão")).toBeInTheDocument();
    expect(screen.queryByText("Critérios de avaliação")).not.toBeInTheDocument();
  });

  it("usa código C1…Cn no cabeçalho e o nome completo do critério na legenda", () => {
    render(
      <IdeationReadout
        data={withDecision(
          [
            { nome: "Impacto operacional em 6 meses", peso: 3 },
            { nome: "Custo", peso: 2 },
          ],
          [
            { ideia: "Ideia A", vencedora: true, celulas: [5, 4], total: 23 },
            { ideia: "Ideia B", vencedora: false, celulas: [3, 5], total: 19 },
          ],
        )}
      />,
    );
    // Nome longo vive na legenda (chips); a coluna usa só o código compacto —
    // cabeçalho com nome inteiro espremia a grade no A4.
    expect(screen.getByText("Impacto operacional em 6 meses")).toBeInTheDocument();
    const c1 = screen.getAllByText("C1");
    expect(c1.length).toBeGreaterThanOrEqual(2); // chip da legenda + cabeçalho da coluna
    expect(screen.getByTitle("Impacto operacional em 6 meses")).toBeInTheDocument();
  });

  it("cai pra lista de critérios quando só a vencedora tem células (matriz esparsa)", () => {
    render(
      <IdeationReadout
        data={withDecision(
          [
            { nome: "Impacto", peso: 3 },
            { nome: "Custo", peso: 2 },
          ],
          [
            { ideia: "Ideia A", vencedora: true, celulas: [5, 4], total: 23 },
            { ideia: "Ideia B", vencedora: false, celulas: [MISSING, MISSING], total: MISSING },
          ],
        )}
      />,
    );
    expect(screen.queryByText("Matriz de decisão")).not.toBeInTheDocument();
    expect(screen.getByText("Critérios de avaliação")).toBeInTheDocument();
    expect(screen.getByText("Impacto")).toBeInTheDocument();
  });
});

describe("IdeationReadout — verificação independente (quality-gate)", () => {
  it("mostra o veredito e as dimensões quando a verificação rodou", () => {
    const data = baseData([]); // sem decisão → Bastidores vira a 1ª aba disponível
    data.verificacao = {
      veredito: "pass-com-ressalvas",
      ok: true,
      dimensoes: [
        { dimensao: "Acionabilidade", status: "ressalva", observacao: "plano sem prazo definido" },
      ],
      itens: [{ severidade: "media", item: "definir o prazo do piloto" }],
    };
    render(<IdeationReadout data={data} />);
    expect(screen.getByText("Verificação independente")).toBeInTheDocument();
    // rótulo unificado com o selo do comitê (bloco compartilhado readout-viz)
    expect(screen.getByText("Verificado com ressalvas")).toBeInTheDocument();
    expect(screen.getByText("Acionabilidade")).toBeInTheDocument();
    expect(screen.getByText(/plano sem prazo/)).toBeInTheDocument();
    expect(screen.getByText(/definir o prazo do piloto/)).toBeInTheDocument();
  });

  it("não mostra a seção quando a verificação falhou (ok=false)", () => {
    const data = baseData([]);
    data.verificacao = { veredito: "não disponível", ok: false, dimensoes: [], itens: [] };
    render(<IdeationReadout data={data} />);
    expect(screen.queryByText("Verificação independente")).not.toBeInTheDocument();
  });
});

describe("IdeationReadout — crítica atribuível por lente", () => {
  it("mostra a crítica de cada lente quando os registros a atribuem", () => {
    const data = baseData([]); // sem decisão → Bastidores vira a 1ª aba disponível
    data.bastidores.critica_por_participante = [
      { nome: "Avaliador Crítico", critica: "A adoção depende de um incentivo que ninguém garantiu." },
    ];
    render(<IdeationReadout data={data} />);
    expect(screen.getByText("A crítica de cada lente")).toBeInTheDocument();
    expect(screen.getByText(/incentivo que ninguém garantiu/)).toBeInTheDocument();
  });
});

describe("IdeationReadout — Ideias (cards expansíveis)", () => {
  it("numera as ideias e mostra a badge de contagem quando há +1", () => {
    const data = baseData([]); // sem decisão → Ideias vira a 1ª aba disponível
    data.bastidores.ideias_por_participante = [
      { nome: "Pesquisador de Design", ideias: ["Primeira ideia", "Segunda ideia"] },
    ];
    render(<IdeationReadout data={data} />);
    expect(screen.getByText("Pesquisador de Design")).toBeInTheDocument();
    expect(screen.getByText("1.")).toBeInTheDocument();
    expect(screen.getByText("2.")).toBeInTheDocument();
    expect(screen.getByText("Primeira ideia")).toBeInTheDocument();
    // badge com o nº de ideias do card
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("não numera quando há uma única ideia", () => {
    const data = baseData([]);
    data.bastidores.ideias_por_participante = [
      { nome: "Lente Solo", ideias: ["Única ideia"] },
    ];
    render(<IdeationReadout data={data} />);
    expect(screen.getByText("Única ideia")).toBeInTheDocument();
    expect(screen.queryByText("1.")).not.toBeInTheDocument();
  });
});
