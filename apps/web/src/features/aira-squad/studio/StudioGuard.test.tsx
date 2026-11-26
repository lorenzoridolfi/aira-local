/**
 * StudioGuard — a matriz de acesso das rotas de EDIÇÃO, na fronteira do hook.
 *
 * O guard delega a decisão inteira a `useCanManageSquad` (que tem teste próprio
 * em app-role.test.ts para a matriz role×concessão); aqui o que se afirma é o
 * COMPORTAMENTO DE ROTA: capability → Outlet renderiza; sem ela → redirect para
 * a prateleira, com `replace` (voltar no histórico não pode reentrar na edição).
 *
 * O destino do redirect é a MESMA prateleira que o autor usa
 * (/canvas/library/squads) — sem a capability ela renderiza o feed do catálogo,
 * sem as ações. É o que torna "acesso negado" desnecessário: não há área
 * proibida, há ações que não aparecem.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const held = vi.hoisted(() => ({ canManage: false, canEditClientContext: false }));

vi.mock("@/providers/app-role", () => ({
  useCanManageSquad: () => held.canManage,
  useCanEditClientContext: () => held.canEditClientContext,
}));

import { StudioGuard } from "./StudioGuard";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<StudioGuard />}>
          <Route
            path="canvas/library/squads/:slug/edit"
            element={<div data-testid="compose" />}
          />
        </Route>
        <Route path="canvas/library/squads" element={<div data-testid="prateleira" />} />
        <Route element={<StudioGuard />}>
          <Route path="canvas/studio/:tab" element={<div data-testid="estudio" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("StudioGuard", () => {
  beforeEach(() => {
    held.canManage = false;
    held.canEditClientContext = false;
  });

  /* O mjv-member edita o contexto do cliente (spec 2026-10-19 §5.7): entra no
     estúdio pela capability dele, sem a autoria. */
  it("quem edita o contexto do cliente entra no estúdio sem a autoria", () => {
    held.canEditClientContext = true;
    renderAt("/canvas/studio/client");
    expect(screen.getByTestId("estudio")).toBeInTheDocument();
  });

  it("com a capability, a rota de edição renderiza", () => {
    held.canManage = true;
    renderAt("/canvas/library/squads/comite/edit");
    expect(screen.getByTestId("compose")).toBeInTheDocument();
  });

  it("sem a capability, redireciona para a prateleira", () => {
    renderAt("/canvas/library/squads/comite/edit");
    expect(screen.queryByTestId("compose")).not.toBeInTheDocument();
    expect(screen.getByTestId("prateleira")).toBeInTheDocument();
  });
});
