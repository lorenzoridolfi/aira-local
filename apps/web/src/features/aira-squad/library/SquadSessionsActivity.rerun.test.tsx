/**
 * "Rodar novamente" RETOMA a sessão parada — não recria.
 *
 * O entregável nasce em cima da mesma sessão, no mesmo id: o motor recebe as fases já
 * concluídas e roda só a cauda que falta. Antes daqui saía um `createSquadSession`, que
 * refazia tudo do zero e abria um segundo card para o mesmo desafio — jogando fora
 * exatamente o trabalho que a interrupção se deu ao trabalho de preservar.
 *
 * ⚠ HISTÓRIA DESTE ARQUIVO, que explica o formato das asserções. Na versão anterior o
 * botão mandava o TIME junto, e mandava o campo errado: `squad` (nome de exibição,
 * "Comitê de Oportunidades") em vez de `squad_slug` (`opportunity-committee`), o que dava
 * `404 time '<nome>' não encontrado`. O teste não pegava porque a fixture punha um slug no
 * campo do nome — modelando uma resposta que o motor nunca devolveu. Hoje o time nem sai
 * daqui (o motor o resolve da própria sessão), e o par nome/slug segue na fixture com
 * valores DISTINGUÍVEIS: é o que permite afirmar que nenhum dos dois é enviado.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { SquadSessionSummary } from "../lib/squad-engine";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok" }), useIsMjvAdmin: () => false }));

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: { error: toastError, success: vi.fn(), info: vi.fn() },
}));

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigate };
});

const createSquadSession = vi.fn(() => Promise.resolve("sid-nova"));
const rerunSquadSession = vi.fn(() =>
  Promise.resolve({ session_id: "sess-1", status: "running", resumed_from_phases: 3 }),
);
const held = vi.hoisted(() => ({ sessions: [] as unknown[] }));

vi.mock("../lib/squad-engine", () => ({
  listSquadSessions: () => Promise.resolve(held.sessions),
  createSquadSession: (...a: unknown[]) => createSquadSession(...(a as [])),
  rerunSquadSession: (...a: unknown[]) => rerunSquadSession(...(a as [])),
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
  cancelSquadSession: vi.fn(),
}));

import { SquadSessionsActivity } from "./SquadSessionsActivity";

const SESSION: SquadSessionSummary = {
  id: "sess-1",
  // Nome de exibição e slug DIFERENTES, como o motor de fato devolve.
  squad: "Comitê de Crise e Risco",
  squad_slug: "comite-de-crise-risco",
  recipe: "crisis-committee",
  challenge: "Como responder a um incidente de fraude?",
  // "error" habilita o "Rodar novamente".
  status: "error",
  created: "2026-06-25T12:00:00Z",
};

function renderActivity() {
  return render(
    <MemoryRouter>
      <SquadSessionsActivity />
    </MemoryRouter>,
  );
}

/** Abre o menu (⋮) do card e aciona "Rodar novamente". */
async function rodarDeNovo(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText(SESSION.challenge);
  await user.click(screen.getByRole("button", { name: /mais ações/i }));
  await user.click(await screen.findByText("Rodar novamente"));
}

beforeEach(() => {
  vi.clearAllMocks();
  held.sessions = [SESSION];
});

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

describe("SquadSessionsActivity — rodar novamente", () => {
  it("retoma a sessão existente, com token e tenant", async () => {
    const user = userEvent.setup();
    renderActivity();
    await rodarDeNovo(user);

    await waitFor(() =>
      expect(rerunSquadSession).toHaveBeenCalledWith("sess-1", "tok", "tenant-de-teste"),
    );
  });

  /* O coração da mudança: retomar é o OPOSTO de recriar. Sem esta asserção negativa, um
     código que chamasse as duas coisas passaria — e o usuário veria dois cards. */
  it("NÃO cria sessão nova", async () => {
    const user = userEvent.setup();
    renderActivity();
    await rodarDeNovo(user);

    await waitFor(() => expect(rerunSquadSession).toHaveBeenCalled());
    expect(createSquadSession).not.toHaveBeenCalled();
  });

  /* O time não sai daqui: quem o resolve é o motor, da própria sessão. Mandar de novo o
     dado que o servidor já tem foi a origem do 404 de 18/08. */
  it("não manda o time — nem o slug, nem o nome de exibição", async () => {
    const user = userEvent.setup();
    renderActivity();
    await rodarDeNovo(user);

    await waitFor(() => expect(rerunSquadSession).toHaveBeenCalled());
    const argumentos = rerunSquadSession.mock.calls[0] as unknown[];
    expect(argumentos).not.toContain("comite-de-crise-risco");
    expect(argumentos).not.toContain("Comitê de Crise e Risco");
  });

  it("abre a sessão RETOMADA, não uma nova", async () => {
    const user = userEvent.setup();
    renderActivity();
    await rodarDeNovo(user);

    // `sess-1` é o id da própria sessão; `sid-nova` seria o de uma criação.
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const destino = String(navigate.mock.calls[0][0]);
    expect(destino).toContain("sess-1");
    expect(destino).not.toContain("sid-nova");
  });

  it("recusa do motor (409 de sessão já concluída) vira toast de erro", async () => {
    rerunSquadSession.mockRejectedValueOnce(new Error("409"));
    const user = userEvent.setup();
    renderActivity();
    await rodarDeNovo(user);

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalled();
  });
});
