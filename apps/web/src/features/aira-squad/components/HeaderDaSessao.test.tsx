/**
 * HeaderDaSessao — as partes do header da sessão que o `CanvasComJanela` hospeda:
 * o nome editável e o histórico de versões. Vieram do `CanvasHeader` (fase 3 da spec
 * `2026-10-23-arquivos`), com os mesmos casos.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HistoricoDeVersoes, NomeDaSessao } from "./HeaderDaSessao";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { info: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("NomeDaSessao", () => {
  it("Enter salva o nome novo", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NomeDaSessao nome="Nova sessão" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Nova sessão" }));
    const input = screen.getByRole("textbox");
    await user.clear(input);
    await user.type(input, "Filas no caixa{Enter}");

    expect(onChange).toHaveBeenCalledWith("Filas no caixa");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("o check também salva", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NomeDaSessao nome="Nova sessão" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Nova sessão" }));
    await user.type(screen.getByRole("textbox"), " v2");
    await user.click(screen.getByRole("button", { name: "Salvar nome" }));

    expect(onChange).toHaveBeenCalledWith("Nova sessão v2");
  });

  it("o X descarta como o Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NomeDaSessao nome="Nova sessão" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Nova sessão" }));
    await user.type(screen.getByRole("textbox"), " v2");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Nova sessão" })).toBeInTheDocument();
  });

  it("Escape descarta a edição", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NomeDaSessao nome="Nova sessão" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Nova sessão" }));
    await user.type(screen.getByRole("textbox"), " editado{Escape}");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Nova sessão" })).toBeInTheDocument();
  });

  it("nome apagado volta ao anterior, sem avisar o pai", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NomeDaSessao nome="Nova sessão" onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: "Nova sessão" }));
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "{Enter}");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Nova sessão" })).toBeInTheDocument();
  });

  it("nome trocado por fora aparece na hora, mas não atropela a edição em curso", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<NomeDaSessao nome="Nova sessão" />);

    rerender(<NomeDaSessao nome="Título curado" />);
    expect(screen.getByRole("button", { name: "Título curado" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Título curado" }));
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "rascunho");
    rerender(<NomeDaSessao nome="Outro nome" />);

    expect(screen.getByRole("textbox")).toHaveValue("rascunho");
  });
});

describe("HistoricoDeVersoes", () => {
  const versoes = [
    { session_id: "s1", versao: 1, status: "done" as const, criada_em: "2026-11-01T12:00:00Z", derivacao: null },
    {
      session_id: "s2",
      versao: 2,
      status: "done" as const,
      criada_em: "2026-11-01T13:00:00Z",
      derivacao: { tipo: "sintese" as const, desde_fase: 5, instrucao: "mais curto" },
    },
  ];

  it("lista as versões da linhagem, marca a atual e abre outra pelo onAbrir (CHT-13)", async () => {
    const user = userEvent.setup();
    const onAbrir = vi.fn();
    render(<HistoricoDeVersoes versoes={versoes} atualId="s2" onAbrir={onAbrir} />);

    await user.click(screen.getByRole("button", { name: "Histórico de versões" }));

    const itens = screen.getAllByRole("menuitem");
    expect(itens.map((i) => i.textContent)).toEqual([
      expect.stringMatching(/^Versão 2só a síntese refeita/),
      expect.stringMatching(/^Versão 1primeira execução/),
    ]);
    await user.click(screen.getByRole("menuitem", { name: /Versão 2/ }));
    expect(onAbrir).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Histórico de versões" }));
    await user.click(screen.getByRole("menuitem", { name: /Versão 1/ }));

    expect(onAbrir).toHaveBeenCalledWith("s1");
  });

  it("sem lista, diz que só há esta versão", async () => {
    const user = userEvent.setup();
    render(<HistoricoDeVersoes versoes={null} />);

    await user.click(screen.getByRole("button", { name: "Histórico de versões" }));

    expect(screen.getByRole("menuitem", { name: /Só esta versão/ })).toHaveAttribute("aria-disabled", "true");
  });
});
