/**
 * Smoke test do próprio harness. Não cobre código de produção — vive em
 * `src/test/`, fora do denominador — mas impede que `renderWithProviders` entre
 * na base sem nunca ter sido exercitado.
 *
 * As sondas leem os contextos de verdade: se um provider não for montado, o
 * hook correspondente lança, e é isso que distingue "montou" de "compilou".
 */
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";

// O smoke prova que o wrapper repassa `initialAuto`; com o seletor de modo fora da
// tela (V1, 16/10) o provider ignora a semente, então a chave vai ligada aqui.
vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  RUN_MODE_TOGGLE_ENABLED: true,
}));
import { useLocation } from "react-router";
import { renderWithProviders } from "./providers";
import { useReview } from "@/providers/ReviewContext";
import { useRunMode } from "@/providers/RunModeProvider";

function LocationProbe() {
  const { pathname, state } = useLocation();
  return (
    <div>
      <span data-testid="pathname">{pathname}</span>
      <span data-testid="state">{JSON.stringify(state)}</span>
    </div>
  );
}

function ReviewProbe() {
  const { review } = useReview();
  return <span data-testid="review">{review ? "com-review" : "vazio"}</span>;
}

function RunModeProbe() {
  const { auto } = useRunMode();
  return <span data-testid="auto">{String(auto)}</span>;
}

describe("renderWithProviders", () => {
  it("monta o MemoryRouter na rota default", () => {
    renderWithProviders(<LocationProbe />);
    expect(screen.getByTestId("pathname")).toHaveTextContent("/");
  });

  it("propaga initialEntries com state de navegação", () => {
    renderWithProviders(<LocationProbe />, {
      initialEntries: [{ pathname: "/canvas", state: { prompt: "Reduzir filas" } }],
    });
    expect(screen.getByTestId("pathname")).toHaveTextContent("/canvas");
    expect(screen.getByTestId("state")).toHaveTextContent("Reduzir filas");
  });

  it("NÃO monta o ReviewProvider quando a opção é omitida", () => {
    // `useReview` lança fora do provider — é o que prova que o wrapper é opt-in
    // de verdade, e não montado sempre.
    expect(() => renderWithProviders(<ReviewProbe />)).toThrow();
  });

  it("monta o ReviewProvider com estado nulo quando review: null", () => {
    renderWithProviders(<ReviewProbe />, { review: null });
    expect(screen.getByTestId("review")).toHaveTextContent("vazio");
  });

  it("monta o RunModeProvider com initialAuto quando runMode: true", () => {
    renderWithProviders(<RunModeProbe />, { runMode: true });
    expect(screen.getByTestId("auto")).toHaveTextContent("true");
  });

  it("aceita runMode em forma de objeto", () => {
    renderWithProviders(<RunModeProbe />, { runMode: { initialAuto: false } });
    expect(screen.getByTestId("auto")).toHaveTextContent("false");
  });
});
