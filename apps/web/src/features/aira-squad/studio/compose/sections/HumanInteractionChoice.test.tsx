/**
 * O cartão HITL da fase com a chave LIGADA (`RUN_MODE_TOGGLE_ENABLED`): o
 * interruptor e, ligado, o checkbox da obrigatória com o ⓘ. É a V2. Na V1 o
 * checkbox fica fora, e isso está provado em `PlanContent.test.tsx`, que lê o
 * `env` real.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@aira/ui/components/tooltip";
import { HumanInteractionChoice, OBRIGATORIA_HINT } from "./HumanInteractionChoice";
import type { PausaDaFase } from "../phase-run-mode";

vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  RUN_MODE_TOGGLE_ENABLED: true,
}));

function montar(value: PausaDaFase) {
  const onChange = vi.fn();
  render(
    <TooltipProvider>
      <HumanInteractionChoice value={value} label="HITL da fase 2 · Pesquisa" onChange={onChange} />
    </TooltipProvider>,
  );
  return onChange;
}

describe("HumanInteractionChoice (chave ligada)", () => {
  it("desligado: só o interruptor, e ligar grava manual", async () => {
    const user = userEvent.setup();
    const onChange = montar("nunca");
    const interruptor = screen.getByRole("switch", { name: "A fase tem validação humana (HITL)?" });
    expect(interruptor).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/Auto|Manual/)).toBeNull();

    await user.click(interruptor);
    expect(onChange).toHaveBeenCalledWith("manual");
  });

  it("ligado: o checkbox da obrigatória aparece, com a única explicação no ⓘ", async () => {
    const user = userEvent.setup();
    const onChange = montar("manual");
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    const caixa = screen.getByRole("checkbox", { name: "A validação é obrigatória para o usuário" });
    expect(caixa).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: OBRIGATORIA_HINT })).toBeInTheDocument();
    // Nada no cartão fala em Auto nem em Manual (quem opera não sabe o que é o modo).
    expect(screen.queryByText(/\bAuto\b|\bManual\b/)).toBeNull();

    await user.click(caixa);
    expect(onChange).toHaveBeenCalledWith("sempre");
  });

  it("obrigatória: desmarcar volta a manual, e desligar o interruptor grava nunca", async () => {
    const user = userEvent.setup();
    const onChange = montar("sempre");
    const caixa = screen.getByRole("checkbox", { name: "A validação é obrigatória para o usuário" });
    expect(caixa).toHaveAttribute("aria-checked", "true");

    await user.click(caixa);
    expect(onChange).toHaveBeenLastCalledWith("manual");

    await user.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenLastCalledWith("nunca");
  });
});
