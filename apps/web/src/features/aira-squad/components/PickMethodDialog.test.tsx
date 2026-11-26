/**
 * `PickMethodDialog` — a frase da lista vazia.
 *
 * O que se afirma aqui: erro e carregamento não se passam por "todos já estão no
 * repertório" (era o que a ficha dizia quando o catálogo não chegava), e catálogo vazio
 * não se confunde com repertório completo.
 */

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { PickMethodDialog, type AgentMethodOption } from "./PickMethodDialog";

const SWOT: AgentMethodOption = { slug: "swot", name: "SWOT", description: "Forças" };

function abre(props: Partial<Parameters<typeof PickMethodDialog>[0]> = {}) {
  render(
    <PickMethodDialog aberto disponiveis={[]} onPick={vi.fn()} onClose={vi.fn()} {...props} />,
  );
}

describe("PickMethodDialog — lista vazia", () => {
  it("erro do catálogo aparece como erro, não como repertório completo", () => {
    abre({ erro: "HTTP 500", catalogoVazio: true });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível carregar os métodos. HTTP 500",
    );
    expect(screen.queryByText(/já estão no repertório/)).toBeNull();
  });

  it("carregando diz que está carregando", () => {
    abre({ carregando: true, catalogoVazio: true });
    expect(screen.getByText("Carregando métodos…")).toBeInTheDocument();
  });

  it("catálogo vazio manda cadastrar na aba Métodos", () => {
    abre({ catalogoVazio: true });
    expect(
      screen.getByText("Nenhum método cadastrado. Cadastre-o na aba Métodos."),
    ).toBeInTheDocument();
  });

  it("catálogo cheio e tudo no repertório mantém a frase de repertório completo", () => {
    abre();
    expect(
      screen.getByText("Todos os métodos da biblioteca já estão no repertório."),
    ).toBeInTheDocument();
  });

  it("com métodos disponíveis, lista — mesmo com o catálogo recarregando", () => {
    abre({ disponiveis: [SWOT], carregando: true });
    expect(screen.getByRole("button", { name: /SWOT/ })).toBeInTheDocument();
  });
});
