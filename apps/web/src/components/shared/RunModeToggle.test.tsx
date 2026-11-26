/**
 * O seletor Manual/Auto com a chave LIGADA (`RUN_MODE_TOGGLE_ENABLED`): é o
 * que volta na V2. A ausência com a chave desligada, que é a V1 e o `env`
 * real, está provada em `RunModeToggle.v1.test.tsx` e `HomeView.test.tsx`.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunModeProvider, useRunMode } from "@/providers/RunModeProvider";
import { RunModeToggle } from "./RunModeToggle";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  RUN_MODE_TOGGLE_ENABLED: true,
}));

function Sonda() {
  const { auto } = useRunMode();
  return <span data-testid="auto">{String(auto)}</span>;
}

describe("RunModeToggle (chave ligada)", () => {
  it("mostra o modo atual e troca pelo menu, com as frases de 23/09", async () => {
    const user = userEvent.setup();
    render(
      <RunModeProvider initialAuto>
        <RunModeToggle />
        <Sonda />
      </RunModeProvider>,
    );
    const gatilho = screen.getByRole("button", { name: "Modo de execução: Auto" });
    expect(screen.getByTestId("auto")).toHaveTextContent("true");

    await user.click(gatilho);
    expect(
      screen.getByText("A Flint para e pergunta a você em cada fase que pede a sua decisão."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("A Flint roda direto até o entregável. Só para onde a fase exige você."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: /Manual/ }));
    expect(screen.getByRole("button", { name: "Modo de execução: Manual" })).toBeInTheDocument();
    expect(screen.getByTestId("auto")).toHaveTextContent("false");
  });
});
