import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { StudioProvider, useStudioStore } from "../lib/studio-store";
import { NewSquadRoute } from "./NewSquadRoute";

/* Criar squad é só do mjv-admin (`canCreateSquad`), e o hook real lê o
   AuthProvider. Liberado por padrão; o último caso desliga. */
const papel = vi.hoisted(() => ({ podeCriar: true }));
vi.mock("@/providers/app-role", () => ({
  useCanCreateSquad: () => papel.podeCriar,
}));
/* O squad novo nasce do cliente escolhido (23/09): o seletor entra por aqui. */
const cliente = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: cliente.id }),
}));

/* Criar NÃO vai ao backend (07/10): o dublê existe para provar que ninguém o chama. */
const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiFetch,
}));

/** O compor de mentira: diz onde se chegou e quais squads em branco a loja tem. */
function Compor() {
  const { slug } = useParams();
  const { search } = useLocation();
  const { state } = useStudioStore();
  const navigate = useNavigate();
  const novos = state.squads.filter((s) => s.slug.startsWith("squad-novo")).map((s) => s.slug);
  const aberto = state.squads.find((s) => s.slug === slug);
  return (
    <div>
      <p>compor {slug}{search}</p>
      <p>novos: {novos.join(",")}</p>
      <p>clientes: {aberto?.audience?.tenantIds.join(",") ?? "interno"}</p>
      <button onClick={() => navigate(-1)}>voltar</button>
    </div>
  );
}

/* StrictMode de propósito: é como o app roda (main.tsx), e em dev ele executa
   o efeito duas vezes. Sem a guarda, um clique criaria squad-novo E squad-novo-2.
   A prateleira fica ANTES de /new no histórico, como quando se chega pela sidebar. */
function montar() {
  return render(
    <StrictMode>
      <StudioProvider>
        <MemoryRouter
          initialEntries={["/canvas/studio/squads", "/canvas/studio/squads/new"]}
          initialIndex={1}
        >
          <Routes>
            <Route path="/canvas/studio/squads" element={<p>prateleira</p>} />
            <Route path="/canvas/studio/squads/new" element={<NewSquadRoute />} />
            <Route path="/canvas/studio/squads/:slug/workflow" element={<Compor />} />
          </Routes>
        </MemoryRouter>
      </StudioProvider>
    </StrictMode>,
  );
}

describe("NewSquadRoute", () => {
  beforeEach(() => {
    papel.podeCriar = true;
    cliente.id = null;
    apiFetch.mockReset();
  });

  /* O StudioGuard deixa entrar o mjv-member com concessão, que edita mas não
     cria (16/09). A URL não pode ser a porta dos fundos. */
  it("quem não cria squad volta à lista, e a loja não ganha squad em branco", async () => {
    papel.podeCriar = false;
    montar();
    expect(await screen.findByText("prateleira")).toBeInTheDocument();
    expect(screen.queryByText(/compor squad-novo/)).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  /* Com um cliente escolhido o Studio recorta por ele (23/09): o squad novo nasce
     desse cliente, senão sumiria da lista no instante em que foi criado. */
  it("com um cliente escolhido, o squad novo nasce dele; em Visão geral, Interno", async () => {
    cliente.id = "tenant-itau";
    const { unmount } = montar();
    expect(await screen.findByText("clientes: tenant-itau")).toBeInTheDocument();
    unmount();

    cliente.id = null;
    montar();
    expect(await screen.findByText("clientes: interno")).toBeInTheDocument();
  });

  it("cria UM squad em branco e abre o Workflows dele, mesmo sob StrictMode", async () => {
    montar();
    expect(await screen.findByText("compor squad-novo")).toBeInTheDocument();
    expect(screen.getByText("novos: squad-novo")).toBeInTheDocument();
    // E nenhuma requisição: o squad vai ao banco no `Sugerir squad`.
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("troca a URL em vez de empilhar: o Voltar vai à prateleira sem criar outro", async () => {
    montar();
    fireEvent.click(await screen.findByText("voltar"));
    expect(await screen.findByText("prateleira")).toBeInTheDocument();
  });

  it("sem decisão, o toast não promete a decisão escrita", async () => {
    // O espião nasce dentro do teste: o src/test/setup.ts restaura os mocks
    // depois de cada teste, e um spyOn no topo do arquivo só valeria no primeiro.
    const toastSuccess = vi.spyOn(toast, "success");
    montar();
    await screen.findByText("compor squad-novo");
    expect(toastSuccess).toHaveBeenCalledTimes(1);
    const [titulo, opcoes] = toastSuccess.mock.calls[0];
    expect(titulo).toBe("Squad em branco criado");
    expect((opcoes as { description?: string } | undefined)?.description).toBeUndefined();
  });
});
