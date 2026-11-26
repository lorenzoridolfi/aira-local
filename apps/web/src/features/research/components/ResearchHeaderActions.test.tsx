import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ResearchDownloadDropdown, ResearchHeaderActions } from "./ResearchHeaderActions";
import type { EntrevistaResultado } from "@/features/users/types";

/**
 * Na tela de resultado da pesquisa, a ação do header é só "Baixar": um Button
 * ghost sm com o ícone Download + o texto, que abre o menu de PDFs. O "Enviar
 * por email" saiu da tela.
 */

vi.mock("@/lib/export-research-pdf", () => ({
  exportResearchFullPDF: vi.fn(),
  exportResearchSintesePDF: vi.fn(),
  exportResearchDashboardPDF: vi.fn(),
  exportResearchResponsesPDF: vi.fn(),
}));

const data = {
  nome: "Pesquisa 1",
  personas: [],
  stats: { personas: 0, respostas: 0 },
} as unknown as EntrevistaResultado;

describe("ResearchDownloadDropdown", () => {
  it('no header é um botão com o ícone de download e o texto "Baixar"', () => {
    render(<ResearchDownloadDropdown data={data} users={[]} />);
    const botao = screen.getByRole("button", { name: "Baixar" });
    expect(botao).toHaveTextContent("Baixar");
    expect(botao.querySelector("svg")).not.toBeNull();
  });

  it("abre o menu com as opções de download", async () => {
    const user = userEvent.setup();
    render(<ResearchDownloadDropdown data={data} users={[]} />);
    await user.click(screen.getByRole("button", { name: "Baixar" }));
    expect(await screen.findByText("Baixar tudo")).toBeInTheDocument();
    expect(screen.getByText("Síntese")).toBeInTheDocument();
  });

  it("no topbar mobile segue como botão de ícone rotulado", () => {
    render(<ResearchDownloadDropdown variant="topbar" data={data} users={[]} />);
    const botao = screen.getByRole("button", { name: "Baixar" });
    expect(botao.querySelector("svg")).not.toBeNull();
  });

  it('não existe mais "Enviar por email"', () => {
    render(<ResearchDownloadDropdown data={data} users={[]} />);
    expect(screen.queryByText(/Enviar por email/)).not.toBeInTheDocument();
  });
});

describe("ResearchHeaderActions (composto)", () => {
  it('traz só o "Baixar", sem "Enviar por email"', () => {
    render(<ResearchHeaderActions data={data} users={[]} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Baixar" })).toBeInTheDocument();
    expect(screen.queryByText(/Enviar por email/)).not.toBeInTheDocument();
  });
});
