// Rede de caracterização do CreateNewCard.
//
// O card tem dois estados e o desabilitado é o delicado: ele existe pra
// explicar POR QUE a ferramenta está fora do ar (featureFlag do tenant), e
// essa explicação vive num tooltip. Tooltip só aparece no hover OU no foco —
// então "o card desabilitado continua alcançável pelo teclado" é requisito de
// acessibilidade, não detalhe de implementação. Os testes abaixo fixam isso.
//
// A rede subiu junto com o componente para `components/shared` quando as duas
// cópias (personas e espaços) viraram uma só sobre a variant `dashed` do DS.

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CreateNewCard } from "./CreateNewCard";

describe("CreateNewCard — habilitado", () => {
  it("é um botão acessível que dispara onOpen no clique", async () => {
    const onOpen = vi.fn();
    render(<CreateNewCard onOpen={onOpen} />);

    await userEvent.click(screen.getByRole("button", { name: /Criar novo/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("dispara onOpen pelo Enter (acesso por teclado)", async () => {
    const onOpen = vi.fn();
    render(<CreateNewCard onOpen={onOpen} />);

    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("CreateNewCard — desabilitado", () => {
  it("não dispara onOpen no clique", async () => {
    const onOpen = vi.fn();
    render(<CreateNewCard onOpen={onOpen} disabled disabledReason="Fora do ar" />);

    await userEvent.click(screen.getByText("Criar novo"));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("continua alcançável pelo teclado — é o que revela o motivo no tooltip", async () => {
    render(<CreateNewCard onOpen={vi.fn()} disabled disabledReason="Fora do ar" />);

    await userEvent.tab();
    expect(document.activeElement).not.toBe(document.body);
  });
});
