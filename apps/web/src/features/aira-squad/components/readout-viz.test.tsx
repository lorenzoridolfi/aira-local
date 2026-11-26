/**
 * readout-viz — peças de visualização compartilhadas pelos readouts nativos.
 *
 * O `IdeationReadout.test.tsx` já as exercita pelo caminho feliz (é o consumidor
 * principal). Aqui ficam as ARESTAS que aquele caminho não alcança: paleta
 * esgotada, matriz sem número, veredito desconhecido, série curta demais para
 * virar gráfico.
 *
 * ⚠️ `TreemapCell` e `TreemapTooltip` NÃO são testáveis daqui: são renderizadores
 * internos do recharts (`content=`), e sob jsdom o container mede 0×0, então o
 * recharts não chega a chamá-los. Cobri-los exigiria exportá-los — mudança de
 * produção, fora do escopo desta spec.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import {
  catColor,
  CatDot,
  CriteriaChips,
  PriorityMatrix,
  RankingBars,
  scatterPoints,
  TerritoryTreemap,
  VerificationSection,
  verdictBadge,
} from "./readout-viz";
import type { ReadoutVerificacao } from "../lib/squad-engine";
import type { VizRankingItem } from "./readout-viz";

describe("catColor — paleta com 8 slots", () => {
  it("os 8 primeiros usam os tokens categóricos", () => {
    expect(catColor(0)).toBe("var(--cat-1)");
    expect(catColor(7)).toBe("var(--cat-8)");
  });

  it("do 9º em diante degrada para neutro, em vez de repetir cor", () => {
    // Ciclar faria dois itens diferentes compartilharem cor — a identidade
    // visual mentiria. O número do CatDot segue identificando.
    expect(catColor(8)).toBe("var(--muted-foreground)");
    expect(catColor(42)).toBe("var(--muted-foreground)");
  });

  it("o marcador numerado mostra a posição a partir de 1", () => {
    render(<CatDot index={8} ring />);

    expect(screen.getByText("9")).toBeInTheDocument();
  });
});

describe("RankingBars — barras só quando há nota", () => {
  const base = { ideia: "Programa de pontos", vencedora: false };

  it("sem nota, mostra o item sem barra nem eixos", () => {
    render(
      <RankingBars
        ranking={[{ ...base, score: "não disponível" }]}
        title="Ranking"
        winnerLabel="Vencedora"
      />,
    );

    expect(screen.getByText("Programa de pontos")).toBeInTheDocument();
    expect(screen.queryByText(/impacto/)).not.toBeInTheDocument();
  });

  it("com impacto e viabilidade, a linha ganha os dois eixos", () => {
    render(
      <RankingBars
        ranking={[{ ...base, score: 8, impacto: 9, viabilidade: 7 }]}
        title="Ranking"
        winnerLabel="Vencedora"
        showAxes
      />,
    );

    expect(screen.getByText(/impacto 9 · viabilidade 7/)).toBeInTheDocument();
  });

  it("a vencedora ganha o selo", () => {
    render(
      <RankingBars
        ranking={[{ ...base, score: 8, vencedora: true }]}
        title="Ranking"
        winnerLabel="Escolhida"
      />,
    );

    expect(screen.getByText("Escolhida")).toBeInTheDocument();
  });
});

describe("CriteriaChips — peso opcional", () => {
  it("mostra o peso quando é número e omite quando não veio", () => {
    render(
      <CriteriaChips
        title="Critérios"
        criterios={[
          { nome: "Impacto", peso: 3 },
          { nome: "Custo", peso: "não disponível" },
        ]}
      />,
    );

    expect(screen.getByText("peso 3")).toBeInTheDocument();
    expect(screen.getByText("Custo")).toBeInTheDocument();
    expect(screen.getAllByText(/^peso /)).toHaveLength(1);
  });
});

describe("PriorityMatrix — grade de decisão", () => {
  const criterios = [{ nome: "Impacto", peso: 2 }, { nome: "Custo", peso: 1 }];

  it("célula sem número vira ponto, e sem escala não há legenda de heat", () => {
    // Todas as notas iguais ⇒ max <= min ⇒ o heat não tem régua e se desliga.
    render(
      <PriorityMatrix
        title="Matriz"
        rowLabel="Ideia"
        criterios={criterios}
        matriz={[{ ideia: "A", celulas: [3, 3], total: 6, vencedora: false }]}
      />,
    );

    expect(screen.getByText("6")).toBeInTheDocument();
    expect(screen.queryByText("Nota menor")).not.toBeInTheDocument();
  });

  it("com escala real, a legenda do heat aparece", () => {
    render(
      <PriorityMatrix
        title="Matriz"
        rowLabel="Ideia"
        criterios={criterios}
        // O heat exige >= 4 células numéricas e >= 2 valores distintos: com
        // menos, não há régua confiável e a legenda não aparece.
        matriz={[
          { ideia: "A", celulas: [1, 5], total: 7, vencedora: false },
          { ideia: "B", celulas: [4, 2], total: 6, vencedora: false },
          { ideia: "C", celulas: [3, "não disponível"], total: "não disponível", vencedora: false },
        ]}
      />,
    );

    expect(screen.getByText("Nota menor")).toBeInTheDocument();
    // Célula e total sem número viram "·" — a UI não inventa o que o motor não deu.
    expect(screen.getAllByText("·")).toHaveLength(2);
  });

  it("`rankIndex` casa a cor/número da linha com o ranking por nome", () => {
    render(
      <PriorityMatrix
        title="Matriz"
        rowLabel="Ideia"
        criterios={criterios}
        matriz={[{ ideia: "A", celulas: [4, 5], total: 9, vencedora: true }]}
        rankIndex={new Map([["A", 2]])}
      />,
    );

    // Índice 2 no ranking ⇒ marcador "3".
    expect(screen.getByText("3")).toBeInTheDocument();
  });
});

describe("scatterPoints — só o que tem os dois eixos", () => {
  it("descarta itens sem impacto ou sem viabilidade", () => {
    const item = (over: Partial<VizRankingItem>): VizRankingItem => ({
      ideia: "?",
      score: 5,
      vencedora: false,
      ...over,
    });
    const pts = scatterPoints([
      item({ ideia: "A", impacto: 8, viabilidade: 6 }),
      item({ ideia: "B", impacto: 8 }),
      item({ ideia: "C", viabilidade: "não disponível", impacto: 2 }),
    ]);

    expect(pts.map((p) => p.item.ideia)).toEqual(["A"]);
    expect(pts[0]).toMatchObject({ x: 6, y: 8, index: 0 });
  });
});

/** `ReadoutVerificacao` exige todos os campos (o motor sempre os manda); o
    helper preenche o resto para o teste falar só do que está exercitando. */
const verificacao = (over: Partial<ReadoutVerificacao>): ReadoutVerificacao => ({
  veredito: "pass",
  dimensoes: [],
  itens: [],
  ok: true,
  ...over,
});

describe("verdictBadge — veredito conhecido ou nada", () => {
  it("mapeia os vereditos do motor", () => {
    expect(verdictBadge("fail")).toEqual({
      label: "Reprovado na verificação",
      variant: "error",
    });
  });

  it("veredito desconhecido ou ausente não vira badge", () => {
    expect(verdictBadge("xpto")).toBeNull();
    expect(verdictBadge(undefined)).toBeNull();
  });

  it("na seção, veredito fora do catálogo é exibido cru, sem inventar rótulo", () => {
    render(<VerificationSection verificacao={verificacao({ veredito: "em revisão" })} />);

    expect(screen.getByText("em revisão")).toBeInTheDocument();
  });
});

describe("VerificationSection — rubrica e itens a corrigir", () => {
  it("lista dimensões com observação e itens por severidade", () => {
    render(
      <VerificationSection
        verificacao={verificacao({
          dimensoes: [
            { dimensao: "Rastreabilidade", status: "ok", observacao: "fontes citadas" },
            { dimensao: "Consistência", status: "desconhecido", observacao: "" },
            // Sem nome de dimensão: não entra na rubrica.
            { dimensao: "  ", status: "ok", observacao: "" },
          ],
          itens: [
            { item: "Revisar a premissa 2", severidade: "alta" },
            { item: "Citar a fonte do dado", severidade: "inexistente" },
            { item: "   ", severidade: "baixa" },
          ],
        })}
      />,
    );

    expect(screen.getByText("Rastreabilidade")).toBeInTheDocument();
    expect(screen.getByText(": fontes citadas")).toBeInTheDocument();
    expect(screen.getByText("Consistência")).toBeInTheDocument();
    expect(screen.getByText("O que corrigir")).toBeInTheDocument();
    expect(screen.getByText("Alta")).toBeInTheDocument();
    // Severidade fora do catálogo: o item aparece, o badge não.
    expect(screen.getByText("Citar a fonte do dado")).toBeInTheDocument();
    expect(screen.queryByText("Inexistente")).not.toBeInTheDocument();
  });

  it("sem rubrica nem itens, só o parecer", () => {
    render(<VerificationSection verificacao={verificacao({})} />);

    expect(screen.queryByText("O que corrigir")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Conferido por um verificador independente/),
    ).toBeInTheDocument();
  });
});

describe("TerritoryTreemap — série curta não vira gráfico", () => {
  it("com menos de 2 itens contados, não renderiza nada", () => {
    const { container } = render(
      <TerritoryTreemap
        title="Territórios"
        items={[
          { nome: "A", count: 3, index: 0 },
          { nome: "B", count: 0, index: 1 },
        ]}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("com série válida, monta o título e a legenda de leitura", () => {
    render(
      <TerritoryTreemap
        title="Territórios"
        caption="Área proporcional ao nº de ideias"
        items={[
          { nome: "A", count: 3, index: 0 },
          { nome: "B", count: 2, index: 1 },
        ]}
      />,
    );

    expect(screen.getByText("Territórios")).toBeInTheDocument();
    expect(screen.getByText("Área proporcional ao nº de ideias")).toBeInTheDocument();
  });
});
