import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { SinteseGeral, EntrevistaPersona } from "@/features/users/types";
import { SinteseGeralCard } from "./SinteseGeralCard";

const personas: EntrevistaPersona[] = [
  {
    persona_id: "p-100",
    nome: "Ana Teste",
    info: { genero: "Feminino", idade: 32, ocupacao: "Designer", cidade: "São Paulo, SP" },
    respostas: [],
  },
];

const baseData: SinteseGeral = {
  resposta_objetivo: "A resposta direta ao objetivo.",
  highlights: [
    { texto: "Achado 1.", bloco_origem: "Bloco A" },
    { texto: "Achado 2.", bloco_origem: "Bloco B" },
  ],
};

describe("SinteseGeralCard", () => {
  it("renderiza a resposta ao objetivo como elemento principal", () => {
    render(<SinteseGeralCard data={baseData} personas={personas} />);
    expect(screen.getByText("A resposta direta ao objetivo.")).toBeInTheDocument();
  });

  it("renderiza todos os highlights + seus blocos de origem", () => {
    render(<SinteseGeralCard data={baseData} personas={personas} />);
    expect(screen.getByText("Achado 1.")).toBeInTheDocument();
    expect(screen.getByText("Achado 2.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bloco A" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bloco B" })).toBeInTheDocument();
  });

  it("dispara onHighlightClick com o titulo do bloco", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <SinteseGeralCard data={baseData} personas={personas} onHighlightClick={onClick} />,
    );
    await user.click(screen.getByRole("button", { name: "Bloco A" }));
    expect(onClick).toHaveBeenCalledWith("Bloco A");
  });

  it("renderiza números quando fornecidos", () => {
    const data = {
      ...baseData,
      numeros: [
        { valor: "3h/dia", rotulo: "tempo de escuta" },
        { valor: "95%", rotulo: "satisfação" },
      ],
    };
    render(<SinteseGeralCard data={data} personas={personas} />);
    expect(screen.getByText("3h/dia")).toBeInTheDocument();
    expect(screen.getByText("tempo de escuta")).toBeInTheDocument();
    expect(screen.getByText("95%")).toBeInTheDocument();
  });

  it("renderiza citação destaque com atribuição quando persona existe", () => {
    const data = {
      ...baseData,
      citacao_destaque: { texto: "Citação emblemática.", persona_id: "p-100" },
    };
    render(<SinteseGeralCard data={data} personas={personas} />);
    expect(screen.getByText(/Citação emblemática/)).toBeInTheDocument();
    expect(screen.getByText(/Ana Teste/)).toBeInTheDocument();
    expect(screen.getByText(/Designer/)).toBeInTheDocument();
  });

  it("renderiza citação sem atribuição quando persona_id não existe", () => {
    const data = {
      ...baseData,
      citacao_destaque: { texto: "Citação órfã.", persona_id: "p-404" },
    };
    // Silencia o console.warn emitido em dev — testamos o comportamento, não o log.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<SinteseGeralCard data={data} personas={personas} />);
    expect(screen.getByText(/Citação órfã/)).toBeInTheDocument();
    expect(screen.queryByText(/Designer/)).not.toBeInTheDocument();
    warnSpy.mockRestore();
  });

  it("renderiza bloco de divergência quando fornecido", () => {
    const data = {
      ...baseData,
      divergencias: ["Perfis A divergem de perfis B neste ponto."],
    };
    render(<SinteseGeralCard data={data} personas={personas} />);
    expect(screen.getByText("Divergência")).toBeInTheDocument();
    expect(
      screen.getByText("Perfis A divergem de perfis B neste ponto."),
    ).toBeInTheDocument();
  });

  it("omite seções opcionais quando ausentes", () => {
    render(<SinteseGeralCard data={baseData} personas={personas} />);
    expect(screen.queryByText("Divergência")).not.toBeInTheDocument();
    // sem citacao_destaque → não há img nem atribuição
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
