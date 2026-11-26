/**
 * Abrir uma sessão da biblioteca navega para a URL DELA (`/canvas/<id>/<aba>`).
 *
 * Antes ia para `/canvas` com o id no router state — a URL não era compartilhável
 * e um F5 dependia do `sessionStorage`. A aba inicial sai do status: esta lista é
 * quem tem o status na mão, e dentro do canvas a URL é a fonte de verdade
 * (`initialSessionTab`). Ver CSU-16 da spec canvas-sessao-na-url.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { SquadSessionSummary } from "../lib/squad-engine";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok" }), useIsMjvAdmin: () => false }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const held = vi.hoisted(() => ({ sessions: [] as unknown[] }));

vi.mock("../lib/squad-engine", () => ({
  listSquadSessions: () => Promise.resolve(held.sessions),
  createSquadSession: vi.fn(),
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
}));

import { SquadSessionsActivity } from "./SquadSessionsActivity";

const DONE: SquadSessionSummary = {
  id: "sess-done",
  squad: "innovation-crew-v3",
  recipe: "innovation-crew-v3",
  challenge: "Reduzir filas no caixa",
  status: "done",
  created: "2026-06-25T12:00:00Z",
};

function CanvasProbe() {
  return <div data-testid="canvas">{useLocation().pathname}</div>;
}

function renderActivity() {
  return render(
    <MemoryRouter initialEntries={["/canvas/library/sessions"]}>
      <Routes>
        <Route path="/canvas/library/sessions" element={<SquadSessionsActivity />} />
        <Route path="/canvas/:sessionId?/:tab?" element={<CanvasProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** Clica no card da sessão (o card inteiro é o "abrir"). */
async function abrir(user: ReturnType<typeof userEvent.setup>, challenge: string) {
  await user.click(await screen.findByText(challenge));
}

beforeEach(() => {
  vi.clearAllMocks();
  held.sessions = [DONE];
});

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  // SPEC_DEVIATION: arquivo fora do "Where" da T13.
  // Reason: o componente passou a chamar `useTenantScope`, que por dentro usa o
  // `useTenant` REAL (não o dublê desta linha) e lança sem provider. Sem o dublê do
  // escopo, os testes já existentes deste arquivo ficariam vermelhos (MTFG-09).
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: "tenant-de-teste" }),
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { "x-customer-id": "tenant-de-teste" },
      scopeKey: "tenant-de-teste",
    }),
  };
});

describe("SquadSessionsActivity — abrir sessão pela URL", () => {
  it("sessão concluída abre em /canvas/<id>/entregavel", async () => {
    const user = userEvent.setup();
    renderActivity();
    await abrir(user, DONE.challenge);

    expect(await screen.findByTestId("canvas")).toHaveTextContent("/canvas/sess-done/entregavel");
  });

  it("sessão em andamento abre em /canvas/<id>/arquivos (é onde as fases aparecem)", async () => {
    held.sessions = [{ ...DONE, id: "sess-run", status: "running" }];
    const user = userEvent.setup();
    renderActivity();
    await abrir(user, DONE.challenge);

    expect(await screen.findByTestId("canvas")).toHaveTextContent("/canvas/sess-run/arquivos");
  });

  it("sessão pausada num gate (awaiting) também abre em /arquivos", async () => {
    held.sessions = [{ ...DONE, id: "sess-gate", status: "awaiting" }];
    const user = userEvent.setup();
    renderActivity();
    await abrir(user, DONE.challenge);

    expect(await screen.findByTestId("canvas")).toHaveTextContent("/canvas/sess-gate/arquivos");
  });
});
