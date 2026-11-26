/**
 * Encerrar e sair da fila moram no menu ⋯ da sessão, como o Excluir, e pedem confirmação
 * num diálogo. Rodando, o card não oferece encerrar: a ação sem volta só existe depois de
 * pausar. Cobre: o item aparece na pausada, no gate e na fila, o diálogo confirma e chama o
 * motor, e o desfecho só é anunciado quando a releitura da lista vê a sessão fora de curso —
 * o POST apenas MARCA. A faixa no topo resume a fila do cliente.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { SquadSessionSummary } from "../lib/squad-engine";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok" }), useIsMjvAdmin: () => false }));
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

const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

const cancelSquadSession = vi.fn(
  (_sessionId: string, _token?: unknown, _customerId?: unknown) => Promise.resolve(),
);
const held = vi.hoisted(() => ({ sessions: [] as unknown[] }));

vi.mock("../lib/squad-engine", () => ({
  listSquadSessions: () => Promise.resolve(held.sessions),
  createSquadSession: vi.fn(),
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
  cancelSquadSession: (sessionId: string, token: unknown, customerId: unknown) =>
    cancelSquadSession(sessionId, token, customerId),
}));

import { SquadSessionsActivity } from "./SquadSessionsActivity";
import { renameSquadSession } from "../lib/squad-engine";

const PAUSED: SquadSessionSummary = {
  id: "sess-run",
  squad: "comite-de-crise-risco",
  recipe: "crisis-committee",
  challenge: "Como responder a um incidente de fraude?",
  status: "paused",
  created: "2026-06-25T12:00:00Z",
};

const DONE: SquadSessionSummary = {
  ...PAUSED,
  id: "sess-done",
  status: "done",
};

function renderActivity() {
  return render(
    <MemoryRouter>
      <SquadSessionsActivity />
    </MemoryRouter>,
  );
}

type Usuario = ReturnType<typeof userEvent.setup>;

/** Abre o ⋯ do card (um card por teste). */
async function abrirMenu(user: Usuario) {
  await user.click(screen.getByRole("button", { name: /mais ações/i }));
}

/** ⋯ → o item → o diálogo aberto. */
async function abrirDialogo(user: Usuario, item: RegExp = /encerrar sessão/i) {
  await abrirMenu(user);
  await user.click(await screen.findByRole("menuitem", { name: item }));
  return screen.findByRole("alertdialog");
}

/** ⋯ → o item → confirma no diálogo. */
async function encerrar(user: Usuario, item: RegExp = /encerrar sessão/i) {
  const dialogo = await abrirDialogo(user, item);
  await user.click(within(dialogo).getByRole("button", { name: item }));
}

/* A tela relê a lista a cada 2s (`CANCEL_POLL_MS`). A espera precisa caber MAIS DE UM
   tique, ou o teste falha por chegar antes do primeiro — e falharia de forma
   intermitente, que é o pior modo de falhar. */
const CANCEL_ESPERA_MS = 5_000;

/* O menu do Radix fecha ao escolher o item e o diálogo abre em seguida: no intervalo o
   `body` fica com `pointer-events: none`, que o userEvent recusaria. A checagem é do
   navegador simulado, não do que se prova aqui. */
const usuario = () => userEvent.setup({ pointerEventsCheck: 0 });

beforeEach(() => {
  vi.clearAllMocks();
  held.sessions = [PAUSED];
});

describe("SquadSessionsActivity — encerrar a sessão parada, pelo menu ⋯ (M1 a M8)", () => {
  it("M1: sessão pausada tem o ⋯ com Editar nome e Encerrar sessão, e não um botão solto no card", async () => {
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    expect(screen.queryByRole("button", { name: /encerrar sessão/i })).not.toBeInTheDocument();
    await abrirMenu(user);

    expect(await screen.findByRole("menuitem", { name: "Encerrar sessão" })).toBeInTheDocument();
    // Um menu de um item só seria um clique a mais sem escolha: o Editar nome vem em cima.
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual(["Editar nome", "Encerrar sessão"]);
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /excluir/i })).not.toBeInTheDocument();
  });

  it("M1: renomear a sessão pausada pelo ⋯ chama o motor e não encerra nada", async () => {
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await abrirMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Editar nome" }));
    const campo = await screen.findByDisplayValue(PAUSED.challenge);
    await user.clear(campo);
    await user.type(campo, "Nome novo{Enter}");

    await waitFor(() =>
      expect(renameSquadSession).toHaveBeenCalledWith("sess-run", "Nome novo", "tok", "tenant-de-teste"),
    );
    expect(await screen.findByText("Nome novo")).toBeInTheDocument();
    expect(cancelSquadSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("M2: sessão na fila tem Editar nome e Sair da fila no ⋯", async () => {
    const user = usuario();
    held.sessions = [{ ...PAUSED, status: "queued" }];
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await abrirMenu(user);

    await screen.findByRole("menuitem", { name: "Sair da fila" });
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual(["Editar nome", "Sair da fila"]);
  });

  it("M1: sessão no gate também tem Encerrar sessão no ⋯", async () => {
    const user = usuario();
    held.sessions = [{ ...PAUSED, status: "awaiting" }];
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await abrirMenu(user);

    expect(await screen.findByRole("menuitem", { name: "Encerrar sessão" })).toBeInTheDocument();
  });

  it("M3: sessão rodando não oferece encerrar: só depois de pausar, na sala", async () => {
    held.sessions = [{ ...PAUSED, status: "running" }];
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    expect(screen.queryByRole("button", { name: /mais ações/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /encerrar sessão/i })).not.toBeInTheDocument();
  });

  it("M2 e M6: sessão na fila oferece Sair da fila, com o diálogo próprio", async () => {
    const user = usuario();
    held.sessions = [{ ...PAUSED, status: "queued" }];
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    const dialogo = await abrirDialogo(user, /sair da fila/i);

    expect(within(dialogo).getByText("Sair da fila?")).toBeInTheDocument();
    expect(
      within(dialogo).getByText(
        "A sessão ainda não começou e não volta para a fila depois. Para rodar o desafio, comece uma sessão nova.",
      ),
    ).toBeInTheDocument();
    await user.click(within(dialogo).getByRole("button", { name: "Sair da fila" }));
    await waitFor(() =>
      expect(cancelSquadSession).toHaveBeenCalledWith("sess-run", "tok", "tenant-de-teste"),
    );
    expect(await screen.findByText("Saindo da fila…")).toBeInTheDocument();
  });

  it("sessão cancelada é final: o menu não oferece Rodar novamente (CAN-03)", async () => {
    const user = usuario();
    held.sessions = [{ ...PAUSED, status: "interrupted" }];
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await abrirMenu(user);

    expect(screen.queryByText("Rodar novamente")).not.toBeInTheDocument();
  });

  it("M4: sessão concluída tem o menu de sempre, com Excluir sessão e sem encerrar", async () => {
    const user = usuario();
    held.sessions = [DONE];
    renderActivity();
    await screen.findByText(DONE.challenge);

    await abrirMenu(user);

    expect(await screen.findByRole("menuitem", { name: "Excluir sessão" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /encerrar sessão/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /sair da fila/i })).not.toBeInTheDocument();
  });

  /* ⚠ A ação e o desfecho são verificados em MOMENTOS distintos, e é isso que dá valor
     ao teste. O POST só MARCA: volta 200 com a sessão ainda `running`, e quem grava
     `interrupted` é o worker, no próximo ponto de parada do runner. Afirmar a chamada e
     o toast no mesmo instante passaria verde também na versão que anunciava a parada no
     retorno do POST — ou seja, não distinguiria o certo do errado. */
  it("M5: o diálogo confirma e chama o motor, mas ainda NÃO anuncia a parada", async () => {
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    const dialogo = await abrirDialogo(user);
    expect(within(dialogo).getByText("Encerrar esta sessão?")).toBeInTheDocument();
    expect(
      within(dialogo).getByText(
        "O que o squad já produziu fica salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada.",
      ),
    ).toBeInTheDocument();
    // Abrir o diálogo ainda não pede nada ao motor.
    expect(cancelSquadSession).not.toHaveBeenCalled();

    await user.click(within(dialogo).getByRole("button", { name: "Encerrar sessão" }));

    await waitFor(() =>
      expect(cancelSquadSession).toHaveBeenCalledWith("sess-run", "tok", "tenant-de-teste"),
    );
    // A sessão segue `paused` na lista: nada a anunciar.
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(await screen.findByText("Encerrando…")).toBeInTheDocument();
  });

  it("o desfecho é anunciado quando a releitura vê a sessão fora de curso", async () => {
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await encerrar(user);
    await waitFor(() => expect(cancelSquadSession).toHaveBeenCalled());

    // O motor alcançou o checkpoint: a PRÓXIMA releitura da lista traz o estado final.
    held.sessions = [{ ...PAUSED, status: "interrupted" }];

    await waitFor(() => expect(toastSuccess).toHaveBeenCalled(), { timeout: CANCEL_ESPERA_MS });
    expect(screen.queryByText("Encerrando…")).not.toBeInTheDocument();
    // O teste gasta um tique REAL de 2s; o teto padrão de 5s do vitest não o comporta.
  }, 15_000);

  it("Cancelar no diálogo fecha sem chamar o motor", async () => {
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    const dialogo = await abrirDialogo(user);
    await user.click(within(dialogo).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(cancelSquadSession).not.toHaveBeenCalled();
  });

  it("M7: falha do motor ao encerrar avisa por toast e não derruba o card", async () => {
    cancelSquadSession.mockRejectedValueOnce(new Error("offline"));
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await encerrar(user);

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Não foi possível encerrar a sessão. Tente novamente."),
    );
    expect(screen.getByText(PAUSED.challenge)).toBeInTheDocument();
  });

  it("M8: falha do motor ao sair da fila diz que foi a fila", async () => {
    cancelSquadSession.mockRejectedValueOnce(new Error("offline"));
    held.sessions = [{ ...PAUSED, status: "queued" }];
    const user = usuario();
    renderActivity();
    await screen.findByText(PAUSED.challenge);

    await encerrar(user, /sair da fila/i);

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Não foi possível sair da fila. Tente novamente."),
    );
  });
});

describe("SquadSessionsActivity — a fila do cliente na faixa e nos selos (B1 a B16)", () => {
  const sessao = (over: Partial<SquadSessionSummary>): SquadSessionSummary => ({ ...PAUSED, ...over });
  const faixa = () => screen.getAllByRole("status").find((el) => el.textContent?.startsWith("Agora:"));

  it("B5: sem nada em andamento nem na fila, não há faixa", async () => {
    held.sessions = [DONE];
    renderActivity();
    await screen.findByText(DONE.challenge);

    expect(screen.queryByText(/^Agora:/)).not.toBeInTheDocument();
  });

  it("B1: SEM o nome de quem criou, a faixa conta em andamento e na fila, e o selo diz o motivo", async () => {
    held.sessions = [
      sessao({ id: "r", status: "running", challenge: "Rodando" }),
      sessao({ id: "q1", status: "queued", queue_position: 1, challenge: "Primeira da fila" }),
      sessao({ id: "q2", status: "queued", queue_position: 2, challenge: "Segunda da fila" }),
    ];
    renderActivity();
    await screen.findByText("Rodando");

    expect(faixa()).toHaveTextContent("Agora: 1 em andamento · 2 na fila");
    expect(screen.getByText("Na fila · espera a sessão em andamento")).toBeInTheDocument();
    expect(screen.getByText("Na fila · 2 à frente")).toBeInTheDocument();
  });

  it("B2: COM o nome de quem criou, a faixa e o selo dizem de quem é a sessão", async () => {
    held.sessions = [
      sessao({ id: "r", status: "running", challenge: "Rodando", created_by_name: "Ana Souza" }),
      sessao({ id: "q1", status: "queued", queue_position: 1, challenge: "Primeira da fila" }),
      sessao({ id: "q2", status: "queued", queue_position: 2, challenge: "Segunda da fila" }),
    ];
    renderActivity();
    await screen.findByText("Rodando");

    expect(faixa()).toHaveTextContent("Agora: sessão de Ana em andamento · 2 na fila");
    expect(screen.getByText("Na fila · atrás da sessão de Ana")).toBeInTheDocument();
  });

  it("B3: só uma em andamento", async () => {
    held.sessions = [sessao({ id: "r", status: "awaiting" }), DONE];
    renderActivity();
    await screen.findAllByText(PAUSED.challenge);

    expect(faixa()).toHaveTextContent("Agora: 1 em andamento");
    expect(faixa()).not.toHaveTextContent("na fila");
  });

  it("B4: pausada guardando a vez, com fila", async () => {
    held.sessions = [
      sessao({ id: "p", status: "paused", holds_slot: true, challenge: "Pausada" }),
      sessao({ id: "q1", status: "queued", queue_position: 1, challenge: "Na espera" }),
    ];
    renderActivity();
    await screen.findByText("Na espera");

    expect(faixa()).toHaveTextContent("Agora: 1 pausada · 1 na fila");
    expect(screen.getByText("Na fila · espera uma sessão pausada")).toBeInTheDocument();
  });

  it("B10: a pausada que perdeu a vez não conta como em andamento e o selo avisa", async () => {
    held.sessions = [
      sessao({ id: "p", status: "paused", challenge: "Ficou para trás" }),
      sessao({ id: "r", status: "running", challenge: "Rodando" }),
    ];
    renderActivity();
    await screen.findByText("Rodando");

    expect(faixa()).toHaveTextContent("Agora: 1 em andamento");
    expect(faixa()).not.toHaveTextContent("pausada");
    expect(screen.getByText("Pausada · volta pela fila")).toBeInTheDocument();
  });
});
