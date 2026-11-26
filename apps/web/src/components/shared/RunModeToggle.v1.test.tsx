/**
 * A V1 (16/10) com o `@/lib/env` REAL: `RUN_MODE_TOGGLE_ENABLED` desligada. O
 * seletor Manual/Auto não rende nada, e o provider ignora a semente `initialAuto`,
 * para a sessão nascer em Manual. O seletor com a chave ligada (V2) está em
 * `RunModeToggle.test.tsx`; a mecânica do modo com ela ligada, em
 * `CanvasView.test.tsx` e `TriageView.test.tsx`.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RUN_MODE_TOGGLE_ENABLED } from "@/lib/env";
import { RunModeProvider, useRunMode } from "@/providers/RunModeProvider";
import { RunModeToggle } from "./RunModeToggle";

function Sonda() {
  const { auto } = useRunMode();
  return <span data-testid="auto">{String(auto)}</span>;
}

describe("RunModeToggle (V1, chave desligada)", () => {
  it("a chave real está desligada", () => {
    expect(RUN_MODE_TOGGLE_ENABLED).toBe(false);
  });

  it("não rende o seletor, e a sessão nasce em Manual mesmo com initialAuto", () => {
    render(
      <RunModeProvider initialAuto>
        <div data-testid="barra">
          <RunModeToggle />
        </div>
        <Sonda />
      </RunModeProvider>,
    );
    expect(screen.getByTestId("barra")).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: /Modo de execução/ })).toBeNull();
    expect(screen.getByTestId("auto")).toHaveTextContent("false");
  });
});
