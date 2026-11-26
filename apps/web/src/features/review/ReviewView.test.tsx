/**
 * ReviewView — adaptador de rota: lê o `location.state` e o repassa como props
 * para o `ReviewAttributesView`. É só isso que ele faz, e é isso que se fixa
 * aqui (o filho é um duplo que devolve as props recebidas).
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";

vi.mock("./ReviewAttributesView", () => ({
  ReviewAttributesView: (props: { descricao: string; objetivos: string; startAt?: string }) => (
    <div
      data-testid="attrs-view"
      data-descricao={props.descricao}
      data-objetivos={props.objetivos}
      data-start={props.startAt ?? ""}
    />
  ),
}));

import { ReviewView } from "./ReviewView";

function renderAt(state: unknown) {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/personas/briefing", state }]}>
      <ReviewView />
    </MemoryRouter>,
  );
  return screen.getByTestId("attrs-view");
}

describe("ReviewView", () => {
  it("repassa o state da rota", () => {
    const view = renderAt({
      descricao: "clientes fiéis",
      objetivos: "entender a evasão",
      startAt: "briefing",
    });

    expect(view.dataset.descricao).toBe("clientes fiéis");
    expect(view.dataset.objetivos).toBe("entender a evasão");
    expect(view.dataset.start).toBe("briefing");
  });

  it("sem state, entra com os campos vazios e sem passo forçado", () => {
    const view = renderAt(null);

    expect(view.dataset.descricao).toBe("");
    expect(view.dataset.objetivos).toBe("");
    expect(view.dataset.start).toBe("");
  });
});
