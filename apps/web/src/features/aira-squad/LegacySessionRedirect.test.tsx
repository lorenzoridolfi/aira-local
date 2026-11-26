/**
 * CSU-6 — o formato antigo da URL da sessão redireciona para o novo.
 *
 * Monta as rotas antigas e a nova lado a lado (como no App.tsx) e afirma o
 * pathname final. A aba é preservada quando o slug é válido.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { LegacySessionRedirect } from "./LegacySessionRedirect";

function Probe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/canvas/:sessionId?/:tab?" element={<Probe />} />
        <Route path="/canvas/library/sessions" element={<Probe />} />
        <Route path="/canvas/library/sessions/:sessionId" element={<LegacySessionRedirect />} />
        <Route
          path="/canvas/library/sessions/:sessionId/:tab"
          element={<LegacySessionRedirect />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

const at = () => screen.getByTestId("location").textContent;

describe("LegacySessionRedirect — formato antigo → novo (CSU-6)", () => {
  it("preserva a aba arquivos", () => {
    renderAt("/canvas/library/sessions/abc-123/arquivos");
    expect(at()).toBe("/canvas/abc-123/arquivos");
  });

  it("preserva a aba entregavel", () => {
    renderAt("/canvas/library/sessions/abc-123/entregavel");
    expect(at()).toBe("/canvas/abc-123/entregavel");
  });

  it("sem aba cai em entregavel", () => {
    renderAt("/canvas/library/sessions/abc-123");
    expect(at()).toBe("/canvas/abc-123/entregavel");
  });

  it("slug de aba inválido cai em entregavel", () => {
    renderAt("/canvas/library/sessions/abc-123/xpto");
    expect(at()).toBe("/canvas/abc-123/entregavel");
  });
});
