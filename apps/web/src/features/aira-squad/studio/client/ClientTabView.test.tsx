import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";

import type { ClientLayer, ClientLayerCamada } from "../../lib/use-client-layer";
import { ClientTabView } from "./ClientTabView";

/* A aba do cliente em quatro seções (spec 2026-10-20 §5.1, e 23/10): Squads, aberta por
   padrão; Diretrizes, só o editor; Agentes, os dos squads dele; e Dossiês, os documentos do
   cliente e, abaixo, os dossiês do acervo que os squads dele leem. Squads e Agentes são
   dublês aqui: têm o próprio teste. A visão do cliente sobre a loja também, porque nada
   aqui lê agente. */

vi.mock("./ClientAgentsView", () => ({
  ClientAgentsView: ({ header }: { header: ReactNode }) => (
    <div>
      {header}
      <div data-testid="secao-agentes" />
    </div>
  ),
}));
vi.mock("../lib/studio-store", () => ({
  StudioVistaProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./ClientSquadsView", () => ({
  ClientSquadsView: ({ squadSlug, header }: { squadSlug: string | null; header: ReactNode }) => (
    <div>
      {header}
      <div data-testid="secao-squads" data-squad={squadSlug ?? ""} />
    </div>
  ),
}));
vi.mock("@/hooks/use-confirm", () => ({ useConfirm: () => async () => true }));
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({ tenants: [{ id: "t-auto", name: "Autocompara" }] }),
}));
vi.mock("../../lib/use-client-layer", () => ({
  useClientLayer: (_t: string, _c: ClientLayerCamada = {}): ClientLayer => ({
    agentOnly: false,
    data: { diretrizes: null, documentos: [], dossies: [] },
    loading: false,
    error: null,
    salvarDiretrizes: vi.fn(async () => true),
    criarDocumento: vi.fn(async () => null),
    capturarLink: vi.fn(async () => null),
    editarDocumento: vi.fn(async () => true),
    atualizarLink: vi.fn(async () => true),
    apagarDocumento: vi.fn(async () => true),
    criarDossie: vi.fn(async () => null),
    renomearDossie: vi.fn(async () => true),
    apagarDossie: vi.fn(async () => true),
  }),
  useClientLayerResumo: () => ({
    data: { diretrizes: false, documentos: 0, squads: [{ slug: "s1", nome: "Diagnóstico & Ideação", diretrizes: false, documentos: 0 }], agentes: [] },
    loading: false,
    recarregar: vi.fn(),
  }),
  useClientLayerPreview: () => ({ system: "", catalogo: [] }),
  useClientLayerAcervo: () => ({
    data: [
      {
        ref: "bonus-e-vigencia-auto/central-de-bonus-e-ci.md",
        dossie: "bonus-e-vigencia-auto",
        arquivo: "central-de-bonus-e-ci.md",
        purpose: "",
        leitores: [],
        complemento: true,
      },
    ],
    loading: false,
    recarregar: vi.fn(),
  }),
  useDocumentoDoAcervo: () => ({
    data: null,
    loading: true,
    salvarComplemento: vi.fn(async () => true),
    apagarComplemento: vi.fn(async () => true),
  }),
}));

describe("ClientTabView", () => {
  it("abre em Squads, com o squad da URL, e tem Diretrizes, Agentes e Dossiês ao lado", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/canvas/studio/client"]}>
        <ClientTabView tenantId="t-auto" squadSlug="s1" />
      </MemoryRouter>,
    );
    const abas = screen.getByRole("tablist", { name: "Seção de Autocompara" });
    expect(screen.getByRole("tab", { name: "Squads" })).toHaveAttribute("aria-selected", "true");
    expect(abas).toHaveTextContent("Diretrizes");
    /* Quatro seções; Anexos saiu em 22/10, e o contexto do cliente mora em Diretrizes. Os
       dossiês do cliente e os do acervo voltaram a uma seção em 23/10, quando entrou Agentes. */
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Squads",
      "Diretrizes",
      "Agentes",
      "Dossiês",
    ]);
    expect(abas).toBeInTheDocument();
    expect(abas).not.toHaveTextContent("Diretrizes gerais");
    expect(screen.getByTestId("secao-squads")).toHaveAttribute("data-squad", "s1");

    /* Diretrizes é só o editor: os documentos mudaram para Dossiês. */
    await user.click(screen.getByRole("tab", { name: "Diretrizes" }));
    expect(screen.queryByTestId("secao-squads")).not.toBeInTheDocument();
    /* O alcance e a régua ficam no ⓘ do título desde 21/10 (um botão com o texto
       como nome), não em linha. */
    expect(
      screen.getByRole("button", {
        name: /^Valem para todos os squads de Autocompara\. Diretriz diz como agir, em todo squad e em toda fase\./,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Documentos/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    expect(screen.getByTestId("secao-agentes")).toBeInTheDocument();

    /* Dossiês é uma seção só: os do cliente, onde se cria, e abaixo os do acervo. */
    await user.click(screen.getByRole("tab", { name: "Dossiês" }));
    const coluna = screen.getByRole("complementary", { name: "Dossiês de Autocompara" });
    // Sem pastas do cliente na v4 (`recursos-da-camada.ts`): os documentos dele num card só.
    expect(coluna).toHaveTextContent("Documentos de Autocompara");
    expect(coluna).toHaveTextContent("bonus-e-vigencia-auto");
  });
});

/* A URL fala inglês (21/10): `?section=`, e o link antigo em português cai na mesma seção e
   se reescreve. */
describe("ClientTabView, a seção na URL", () => {
  function Busca() {
    return <output data-testid="busca">{useLocation().search}</output>;
  }
  const abrir = (url: string) =>
    render(
      <MemoryRouter initialEntries={[url]}>
        <ClientTabView tenantId="t-auto" squadSlug={null} />
        <Busca />
      </MemoryRouter>,
    );

  it("troca de seção escreve ?section= em inglês", async () => {
    const user = userEvent.setup();
    abrir("/canvas/studio/client");
    await user.click(screen.getByRole("tab", { name: "Diretrizes" }));
    expect(screen.getByTestId("busca")).toHaveTextContent("?section=guidelines");
    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    expect(screen.getByTestId("busca")).toHaveTextContent("?section=agents");
    await user.click(screen.getByRole("tab", { name: "Dossiês" }));
    expect(screen.getByTestId("busca")).toHaveTextContent("?section=dossiers");
    await user.click(screen.getByRole("tab", { name: "Squads" }));
    expect(screen.getByTestId("busca")).toBeEmptyDOMElement();
  });

  it("o link antigo ?secao=dossies abre Dossiês e vira ?section=dossiers", () => {
    abrir("/canvas/studio/client?secao=dossies");
    expect(screen.getByRole("tab", { name: "Dossiês" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("busca")).toHaveTextContent("?section=dossiers");
  });

  it("o link da antiga seção do acervo, ?section=library, abre Dossiês", () => {
    abrir("/canvas/studio/client?section=library");
    expect(screen.getByRole("tab", { name: "Dossiês" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("ClientTabView, a seção Anexos saiu", () => {
  it("o link antigo ?section=attachments cai em Squads", () => {
    render(
      <MemoryRouter initialEntries={["/canvas/studio/client?section=attachments"]}>
        <ClientTabView tenantId="t-auto" squadSlug={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("tab", { name: "Squads" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Anexos" })).not.toBeInTheDocument();
  });
});
