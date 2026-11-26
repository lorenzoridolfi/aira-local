import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SelectCustomerState } from "./SelectCustomerState";

describe("SelectCustomerState", () => {
  it("usa o nome da área recebido no título", () => {
    render(<SelectCustomerState areaName="espaços" />);

    expect(
      screen.getByText("Escolha um cliente para ver espaços"),
    ).toBeInTheDocument();
  });

  it("reflete outro nome de área na mesma posição do texto", () => {
    render(<SelectCustomerState areaName="grupos de personas" />);

    expect(
      screen.getByText("Escolha um cliente para ver grupos de personas"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/espaços/)).not.toBeInTheDocument();
  });

  it("renderiza a orientação apontando para a lista de clientes no menu lateral", () => {
    render(<SelectCustomerState areaName="pesquisas" />);

    expect(
      screen.getByText("A lista de clientes fica no menu lateral, à esquerda."),
    ).toBeInTheDocument();
  });

  it("não renderiza botão nem spinner — o vazio é de ação pendente, não de carregamento", () => {
    const { container } = render(<SelectCustomerState areaName="sessões" />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.querySelector(".animate-spin")).toBeNull();
  });
});
