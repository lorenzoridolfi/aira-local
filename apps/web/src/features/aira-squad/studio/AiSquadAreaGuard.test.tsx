/**
 * AiSquadAreaGuard — o Squad Studio abre para o mjv-admin mesmo com um cliente sem a tool
 * `ai_squad`; o resto da área AI Squads segue fechado pela tool do tenant.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const held = vi.hoisted(() => ({ canManage: false, tenantTool: false }));

vi.mock("@/providers/app-role", () => ({
  useCanManageSquad: () => held.canManage,
}));

/* O guard da tool do tenant, reduzido ao que importa aqui: abre com a tool, senão
   devolve à home. O comportamento real tem teste próprio em FeatureGuard.test.tsx. */
vi.mock("@/providers/FeatureGuard", async () => {
  const { Navigate, Outlet } = await import("react-router");
  return {
    RequireTenantTool: () => (held.tenantTool ? <Outlet /> : <Navigate to="/" replace />),
  };
});

import { AiSquadAreaGuard } from "./AiSquadAreaGuard";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AiSquadAreaGuard />}>
          <Route path="canvas/studio/squads" element={<div data-testid="studio" />} />
          <Route path="canvas/library/agents/:slug/edit" element={<div data-testid="editor" />} />
          <Route path="canvas/library/squads" element={<div data-testid="prateleira" />} />
        </Route>
        <Route index element={<div data-testid="home" />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AiSquadAreaGuard", () => {
  beforeEach(() => {
    held.canManage = false;
    held.tenantTool = false;
  });

  it("mjv-admin abre o Squad Studio com um cliente sem a tool ai_squad", () => {
    held.canManage = true;
    renderAt("/canvas/studio/squads");
    expect(screen.getByTestId("studio")).toBeInTheDocument();
  });

  it("mjv-admin abre o editor de agente com um cliente sem a tool ai_squad", () => {
    held.canManage = true;
    renderAt("/canvas/library/agents/analista/edit");
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("fora do Studio, a tool do tenant segue valendo até para o mjv-admin", () => {
    held.canManage = true;
    renderAt("/canvas/library/squads");
    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it("quem não autora segue pela tool do tenant também no Studio", () => {
    renderAt("/canvas/studio/squads");
    expect(screen.getByTestId("home")).toBeInTheDocument();
  });

  it("com a tool no tenant, a área abre normalmente", () => {
    held.tenantTool = true;
    renderAt("/canvas/library/squads");
    expect(screen.getByTestId("prateleira")).toBeInTheDocument();
  });
});
