/** "Montar do zero" NÃO vai ao backend (07/10): cria na loja e abre o Workflows. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { StudioProvider } from "../lib/studio-store";
import { CreateSquadDialog } from "./CreateSquadDialog";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch,
}));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

function Compor() {
  const { slug } = useParams();
  return <p>compor {slug}</p>;
}

function montar() {
  return render(
    <StudioProvider>
      <MemoryRouter initialEntries={["/canvas/studio/squads"]}>
        <Routes>
          <Route
            path="/canvas/studio/squads"
            element={<CreateSquadDialog aberto onClose={() => {}} />}
          />
          <Route path="/canvas/studio/squads/:slug/workflow" element={<Compor />} />
        </Routes>
      </MemoryRouter>
    </StudioProvider>,
  );
}

function responderDecisao() {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Abrir loja em Recife?" } });
}

beforeEach(() => {
  apiFetch.mockReset();
});

describe("CreateSquadDialog — Montar do zero", () => {
  it("não requisita o backend: cria na loja e abre a próxima etapa (07/10)", async () => {
    montar();
    responderDecisao();

    fireEvent.click(screen.getByRole("button", { name: "Montar do zero" }));

    expect(await screen.findByText("compor squad-novo")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("sem a decisão, as duas saídas ficam desabilitadas", () => {
    montar();
    expect(screen.getByRole("button", { name: "Montar do zero" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copiar e adaptar squads" })).toBeDisabled();
  });
});
