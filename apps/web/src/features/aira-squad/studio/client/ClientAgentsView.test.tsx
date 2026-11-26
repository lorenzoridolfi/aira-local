import { useRef, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { lembrarColuna } from "../../components/Moldura";
import { slugDaCopiaDoAgente } from "../lib/copia-do-cliente";
import { StudioProvider, useStudioStore } from "../lib/studio-store";
import { loadStudioCorpus } from "../lib/studio-fixture";
import { ClientAgentsView } from "./ClientAgentsView";
import { VisaoDoCliente } from "./ClientTabView";

/* A seção Agentes da aba do cliente (23/10): os agentes dos squads associados a ele, na
   ficha do Squad Studio, e o Salvar grava sempre na cópia do cliente. A loja é a real (a
   fixture); a audiência é dublê, e o Comitê de Oportunidades é o squad do cliente. */

const AUTO = "t-auto";
vi.mock("../../lib/use-squad-audience", () => {
  const audienceOf = (slug: string) =>
    slug === "opportunity-committee"
      ? { tenantIds: [AUTO], allClients: false }
      : { tenantIds: ["t-outro"], allClients: false };
  return {
    useSquadAudienceContext: () => ({ isMjv: true, currentTenantId: AUTO, audienceOf }),
    useSquadAudience: () => ({ audienceOf, setAudience: vi.fn(async () => true), loading: false }),
  };
});
vi.mock("../../lib/corpus-agents", () => ({
  useCorpusAgents: () => ({ agents: [], loading: false, error: null }),
}));
vi.mock("@/hooks/use-confirm", () => ({ useConfirm: () => async () => true }));

const corpus = loadStudioCorpus();

/* A loja daqui nasce sem agentes nem métodos (a v4 os traz por `agents/loaded` e
   `methods/loaded`): sem rede no teste, a fixture entra pelas mesmas ações. */
function Semeado({ children }: { children: ReactNode }) {
  const { state, dispatch } = useStudioStore();
  const semeado = useRef(false);
  if (!semeado.current) {
    semeado.current = true;
    if (state.agents.length === 0) dispatch({ type: "agents/loaded", agents: corpus.agents });
    if (state.methods.length === 0) dispatch({ type: "methods/loaded", methods: corpus.methods });
  }
  return state.agents.length === 0 ? null : <>{children}</>;
}

/* O que a loja guarda de verdade, fora da visão do cliente. */
function Loja() {
  const { state } = useStudioStore();
  const analista = state.agents.find((a) => a.slug === "analista-de-mercado");
  const copia = state.agents.find((a) => a.slug === slugDaCopiaDoAgente("analista-de-mercado", AUTO));
  return (
    <output data-testid="loja">
      {`${analista?.name}|${copia ? `${copia.name}|${copia.doCliente}|${copia.originSlug}` : "sem cópia"}`}
    </output>
  );
}

const montar = (busca = "") => {
  lembrarColuna(true);
  return render(
    <MemoryRouter>
      <StudioProvider>
        <Semeado>
          <VisaoDoCliente tenantId={AUTO}>
            <ClientAgentsView tenantId={AUTO} nomeDoCliente="Autocompara" header={<div />} busca={busca} />
          </VisaoDoCliente>
          <Loja />
        </Semeado>
      </StudioProvider>
    </MemoryRouter>,
  );
};

const lista = () => within(screen.getByRole("complementary", { name: /agentes/i }));

describe("ClientAgentsView", () => {
  it("lista só os agentes dos squads do cliente", () => {
    montar();
    expect(lista().getByRole("button", { name: /Analista de Mercado/ })).toBeInTheDocument();
    expect(lista().getByRole("button", { name: /Avaliador Crítico/ })).toBeInTheDocument();
    /* O agente de um squad de outro cliente não entra. */
    expect(lista().getAllByRole("button", { name: /^(?!Recolher|Expandir)/ }).length).toBe(6);
    /* Sem agente aberto, a grade de cards de todos eles, editados ou não, e nenhuma frase
       de vazio. */
    expect(screen.queryByText(/ainda não têm agentes/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Analista de Mercado").length).toBeGreaterThan(1);
  });

  it("a lupa recorta a lista", () => {
    montar("analista");
    expect(lista().getByRole("button", { name: /Analista de Mercado/ })).toBeInTheDocument();
    expect(lista().queryByRole("button", { name: /Avaliador Crítico/ })).not.toBeInTheDocument();
  });

  it("o Salvar cria a cópia do cliente, o acervo fica como está, e Voltar ao original a desfaz", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(lista().getByRole("button", { name: /Analista de Mercado/ }));
    expect(screen.queryByText("Personalizado para Autocompara")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    const nome = screen.getByRole("textbox", { name: "Nome do agente" });
    await user.clear(nome);
    await user.type(nome, "Analista do Autocompara");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByTestId("loja")).toHaveTextContent(
      "Analista de Mercado|Analista do Autocompara|t-auto|analista-de-mercado",
    );
    /* A ficha segue aberta, agora na cópia, com o selo e a volta. */
    expect(screen.getByText("Personalizado para Autocompara")).toBeInTheDocument();
    expect(lista().getByRole("button", { name: /Analista do Autocompara/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Voltar ao original" }));
    expect(screen.getByTestId("loja")).toHaveTextContent("Analista de Mercado|sem cópia");
    expect(lista().getByRole("button", { name: /Analista de Mercado/ })).toBeInTheDocument();
  });
});
