/**
 * A `Coluna` lembra a escolha do chevron (20/10): aberta numa aba, a coluna da
 * próxima aba entra aberta. Cada aba monta a sua `Coluna`, e por isso o teste
 * desmonta uma e monta outra, como a troca de aba faz.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Coluna, Moldura } from "./Moldura";

const chevron = () => screen.getByRole("button", { name: /^(Expandir|Recolher)$/ });

describe("Coluna — a escolha do chevron vale para todas as abas", () => {
  it("sem escolha, entra fechada, e aberta com abertaAoEntrar", () => {
    const { unmount } = render(<Coluna label="Squads">itens</Coluna>);
    expect(chevron()).toHaveAttribute("aria-expanded", "false");
    unmount();
    render(<Coluna label="Workflows" abertaAoEntrar>itens</Coluna>);
    expect(chevron()).toHaveAttribute("aria-expanded", "true");
  });

  it("aberta numa aba, a coluna da próxima entra aberta", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Coluna label="Squads">itens</Coluna>);
    await user.click(chevron());
    unmount();
    render(<Coluna label="Dossiês">itens</Coluna>);
    expect(chevron()).toHaveAttribute("aria-expanded", "true");
  });

  it("fechada de novo, entra fechada até onde abriria ao entrar", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Coluna label="Squads">itens</Coluna>);
    await user.click(chevron());
    await user.click(chevron());
    unmount();
    render(<Coluna label="Workflows" abertaAoEntrar>itens</Coluna>);
    expect(chevron()).toHaveAttribute("aria-expanded", "false");
  });

  it("as colunas montadas acompanham a escolha na hora", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Coluna label="Squads">itens</Coluna>
        <Coluna label="Dossiês">itens</Coluna>
      </>,
    );
    const [primeira, segunda] = screen.getAllByRole("button", { name: "Expandir" });
    await user.click(primeira);
    expect(segunda).toHaveAttribute("aria-expanded", "true");
  });

  /* Diretrizes não tem lista (20/10): vindo de uma aba com a coluna aberta, ela
     fica aberta e vazia, com o chevron no mesmo lugar, em vez de cair no rail. */
  it("na aba sem lista, a coluna fica como a pessoa a deixou, com o chevron", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Coluna label="Squads">itens</Coluna>);
    await user.click(chevron());
    unmount();
    render(
      <Moldura header={<div />} arvoreLabel="Diretrizes">
        editor
      </Moldura>,
    );
    expect(chevron()).toHaveAttribute("aria-expanded", "true");
  });

  it("a controlada não grava: quem a controla decide o que lembrar", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <Coluna label="Agentes" recolhida onRecolhidaChange={() => {}}>
        itens
      </Coluna>,
    );
    await user.click(chevron());
    unmount();
    render(<Coluna label="Squads">itens</Coluna>);
    expect(chevron()).toHaveAttribute("aria-expanded", "false");
  });
});
