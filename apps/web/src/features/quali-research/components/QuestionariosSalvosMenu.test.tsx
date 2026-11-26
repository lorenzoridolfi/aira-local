import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tkn" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: "cli" }) }));

const fetchQuestionariosDePesquisas = vi.fn();
vi.mock("@/features/research/services/questionarios-api", () => ({
  fetchQuestionariosDePesquisas: (...a: unknown[]) => fetchQuestionariosDePesquisas(...a),
}));

import { QuestionariosSalvosMenu } from "./QuestionariosSalvosMenu";

const DE_PESQUISA = {
  id: "p1",
  nome: "Pesquisa de hábitos",
  criado_em: "2026-10-07T10:00:00",
  grupo: { id: "g1", label: "Rádio", tipo: "B2C" },
  blocos: [
    { titulo_bloco: "Empatização", perguntas: ["Um?", "Dois?"] },
    { titulo_bloco: "Hábitos", perguntas: ["Três?"] },
  ],
};

beforeEach(() => fetchQuestionariosDePesquisas.mockReset());

describe("QuestionariosSalvosMenu", () => {
  it("busca ao abrir, mostra grupo, data e contagem, e usa o escolhido", async () => {
    const user = userEvent.setup();
    const onUsar = vi.fn();
    fetchQuestionariosDePesquisas.mockResolvedValue([DE_PESQUISA]);
    render(<QuestionariosSalvosMenu onUsar={onUsar} />);

    expect(fetchQuestionariosDePesquisas).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Usar questionário salvo/ }));

    expect(fetchQuestionariosDePesquisas).toHaveBeenCalledWith("tkn", "cli");
    expect(await screen.findByText("Rádio · 07/10/2026 · 2 blocos · 3 perguntas")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Pesquisa de hábitos/ }));

    expect(onUsar).toHaveBeenCalledWith(DE_PESQUISA);
  });

  it("pesquisa sem nome e sem grupo ainda aparece", async () => {
    const user = userEvent.setup();
    fetchQuestionariosDePesquisas.mockResolvedValue([
      { ...DE_PESQUISA, nome: null, grupo: null, criado_em: null },
    ]);
    render(<QuestionariosSalvosMenu onUsar={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Usar questionário salvo/ }));

    expect(await screen.findByText("Pesquisa sem nome")).toBeInTheDocument();
    expect(screen.getByText("2 blocos · 3 perguntas")).toBeInTheDocument();
  });

  it("sem pesquisa com questionário avisa", async () => {
    const user = userEvent.setup();
    fetchQuestionariosDePesquisas.mockResolvedValue([]);
    render(<QuestionariosSalvosMenu onUsar={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Usar questionário salvo/ }));

    expect(await screen.findByText("Nenhuma pesquisa com questionário ainda.")).toBeInTheDocument();
  });

  it("em erro oferece tentar de novo sem fechar o menu", async () => {
    const user = userEvent.setup();
    fetchQuestionariosDePesquisas
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValueOnce([DE_PESQUISA]);
    render(<QuestionariosSalvosMenu onUsar={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Usar questionário salvo/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Tentar novamente/ }));

    expect(await screen.findByText("Pesquisa de hábitos")).toBeInTheDocument();
  });
});
