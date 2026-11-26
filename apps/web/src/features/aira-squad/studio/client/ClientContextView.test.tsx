/**
 * A seção Diretrizes da aba do cliente (spec 2026-10-20 §5.2): só o editor das
 * diretrizes gerais, sem coluna, com o alcance, a linha que separa diretriz de fato e
 * "Como o agente vê". Os documentos mudaram para a seção Dossiês
 * (`ClientDossiesView.test.tsx`).
 *
 * Os hooks da camada são dublês: o que se mede é a composição da tela.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ClientLayer, ClientLayerCamada, ClientLayerDoc } from "../../lib/use-client-layer";
import { ClientContextView } from "./ClientContextView";

/* A tela inteira, como no motor antigo: estes testes descrevem a versão completa. O que a
   v4 de hoje mostra (recursos desligados) está no bloco "na v4 de hoje". */
const recursos = vi.hoisted(() => ({
  dossiesDoCliente: true,
  personalizarAcervo: true,
  buscaNaWeb: true,
  comportamentos: true,
}));
vi.mock("./recursos-da-camada", () => ({ RECURSOS_DA_CAMADA: recursos }));
const ligarTudo = (ligado: boolean) => {
  recursos.dossiesDoCliente = ligado;
  recursos.personalizarAcervo = ligado;
  recursos.buscaNaWeb = ligado;
  recursos.comportamentos = ligado;
};

const doc = (id: string, nome: string): ClientLayerDoc => ({
  id,
  kind: "documento",
  nome,
  descricao: "",
  corpoMd: `# ${nome}`,
  origem: "texto",
  fonte: null,
  atualizadoEm: "2026-10-19T00:00:00Z",
});

const diretrizes = (corpo: string): ClientLayerDoc => ({
  ...doc("dir", "Diretrizes"),
  kind: "diretrizes",
  corpoMd: corpo,
});

/* Uma camada por chave, como a API: a do cliente com 3 documentos, a do squad s1
   com diretriz própria e 1 documento, a do cfo só com diretriz. */
const CAMADAS: Record<string, ClientLayer["data"]> = {
  "": { diretrizes: diretrizes("Tom geral."), documentos: [doc("d1", "Guia"), doc("d2", "Mercado"), doc("d3", "Personas")], dossies: [] },
  "squad:s1": { diretrizes: diretrizes("Só aqui."), documentos: [doc("d4", "Anexo do squad")], dossies: [] },
  "squad:s2": { diretrizes: null, documentos: [], dossies: [] },
  "agente:cfo": { diretrizes: diretrizes("Fale em ROI."), documentos: [], dossies: [] },
  "agente:design": { diretrizes: null, documentos: [], dossies: [] },
};
const chave = (c: ClientLayerCamada) =>
  c.squadSlug ? `squad:${c.squadSlug}` : c.agentSlug ? `agente:${c.agentSlug}` : "";

const salvarBuscaWeb = vi.fn(async () => true);
const salvarDiretrizes = vi.fn(async () => true);
/* Como a API antes de responder: a camada vazia, como o `VAZIA` do hook. */
let carregando = false;
const camadaFake = (c: ClientLayerCamada): ClientLayer => ({
  data: carregando
    ? { diretrizes: null, documentos: [], dossies: [], buscaWeb: null }
    : {
        buscaWeb: c.squadSlug || c.agentSlug ? null : { web: true, dominios: ["bcb.gov.br"], citarUrl: false },
        ...(CAMADAS[chave(c)] ?? { diretrizes: null, documentos: [], dossies: [] }),
      },
  loading: carregando,
  error: null,
  agentOnly: !!c.agentSlug,
  salvarDiretrizes,
  salvarBuscaWeb,
  criarDocumento: vi.fn(async () => null),
  capturarLink: vi.fn(async () => null),
  editarDocumento: vi.fn(async () => true),
  atualizarLink: vi.fn(async () => true),
  apagarDocumento: vi.fn(async () => true),
  criarDossie: vi.fn(async () => null),
  renomearDossie: vi.fn(async () => true),
  apagarDossie: vi.fn(async () => true),
});

const RESUMO = {
  diretrizes: true,
  documentos: 3,
  squads: [
    { slug: "s1", nome: "Diagnóstico & Ideação", diretrizes: true, documentos: 1 },
    { slug: "s2", nome: "Tendências", diretrizes: false, documentos: 0 },
  ],
  agentes: [
    { slug: "cfo", nome: "Diretor Financeiro (CFO)", papel: "Retorno", squads: ["s1", "s2"], diretrizes: true },
    { slug: "design", nome: "Pesquisador de Design", papel: "Usuário", squads: ["s1"], diretrizes: false },
  ],
};
const PREVIEW = { system: "\n\nDiretrizes do cliente desta sessão (...)\n\nDo cliente:\nTom geral.", catalogo: [{ ref: "cliente/guia.md", purpose: "Material do cliente: Guia" }] };

const recarregar = vi.fn();
vi.mock("../../lib/use-client-layer", () => ({
  useClientLayer: (_t: string, c: ClientLayerCamada = {}) => camadaFake(c),
  useClientLayerResumo: () => ({ data: RESUMO, loading: false, recarregar }),
  useClientLayerPreview: () => ({ data: PREVIEW, loading: false, error: false }),
}));
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({ tenants: [{ id: "t-auto", name: "Autocompara" }] }),
}));

const trilha = () => screen.getByRole("navigation", { name: "breadcrumb" }).textContent;
/* O `CodeBlock` recolhível: o título é texto, o botão é o chevron do cabeçalho. */
const comoOAgenteVe = () => within(screen.getByText("Como o agente vê").closest("header")!);

beforeEach(() => {
  carregando = false;
  recarregar.mockClear();
  salvarBuscaWeb.mockClear();
  salvarDiretrizes.mockClear();
});

describe("ClientContextView", () => {
  it("é só o editor das diretrizes gerais, com o alcance e a linha que separa diretriz de fato", () => {
    render(<ClientContextView tenantId="t-auto" />);
    expect(trilha()).toBe("Autocompara/Diretrizes");
    /* O alcance e a régua ficam no ⓘ do título (desde 21/10), não em linha. */
    expect(
      screen.getByRole("button", {
        name: /^Valem para todos os squads de Autocompara\. Diretriz diz como agir, em todo squad e em toda fase\. Fatos vão em Dossiês; o que muda só numa fase vai no comportamento do agente/,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Valem para todos os squads de Autocompara.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Tom e regras")).toHaveValue("Tom geral.");
    expect(screen.getByText("Como o agente vê")).toBeInTheDocument();
    /* Os documentos moram em Dossiês: aqui não há lista nem segundo nível. */
    expect(screen.queryByRole("button", { name: /Documentos/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Documentos de Autocompara" })).not.toBeInTheDocument();
  });

  it("Como o agente vê mostra o bloco do motor salvo, e pede para salvar quando há rascunho", async () => {
    const user = userEvent.setup();
    render(<ClientContextView tenantId="t-auto" />);
    await user.click(comoOAgenteVe().getByRole("button", { name: "Expandir" }));
    expect(screen.getByText(/Do cliente:/)).toBeInTheDocument();
    expect(screen.getByText("cliente/guia.md")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Tom e regras"), " Mais.");
    expect(screen.getByText("Salve para ver como fica.")).toBeInTheDocument();
  });

  /* Os sites de pesquisa do cliente (spec 2026-10-19 §10.4.4): uma lista, um site por
     linha, na coluna da direita do cartão Diretrizes, com o Salvar de lá (um só para
     tudo) e a explicação no ⓘ. Sem interruptor nem citação (desde 21/10). */
  it("tem os Sites de pesquisa na coluna da direita, e o único Salvar grava o que mudou", async () => {
    const user = userEvent.setup();
    render(<ClientContextView tenantId="t-auto" />);
    expect(screen.getByRole("heading", { name: "Sites de pesquisa" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Sites que costumam servir às pesquisas de Autocompara\./ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Citar a URL/ })).not.toBeInTheDocument();
    expect(screen.getByText("bcb.gov.br")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Salvar" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();

    await user.type(screen.getByRole("textbox", { name: "Novo site de pesquisa" }), "https://www.ANBIMA.com.br/x{Enter}");
    expect(salvarBuscaWeb).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    // `web` e `citarUrl` gravados passam intactos: nenhuma tela os escreve mais.
    expect(salvarBuscaWeb).toHaveBeenCalledWith({
      web: true,
      dominios: ["bcb.gov.br", "www.anbima.com.br"],
      citarUrl: false,
    });
    // Só os sites mudaram: as diretrizes não são regravadas.
    expect(salvarDiretrizes).not.toHaveBeenCalled();
  });

  /* A seção monta antes de a camada chegar: o rascunho nascia vazio, o salvo chegava
     depois, e trocar de seção perguntava por texto que ninguém escreveu. */
  it("a camada que chega depois de montar aparece no campo e não conta como rascunho", () => {
    carregando = true;
    const { rerender } = render(<ClientContextView tenantId="t-auto" />);
    carregando = false;
    rerender(<ClientContextView tenantId="t-auto" />);
    expect(screen.getByLabelText("Tom e regras")).toHaveValue("Tom geral.");
    expect(screen.getByText("bcb.gov.br")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reverter" })).toBeDisabled();
  });

  it("o Reverter devolve os dois rascunhos ao salvo", async () => {
    const user = userEvent.setup();
    render(<ClientContextView tenantId="t-auto" />);
    await user.type(screen.getByLabelText("Tom e regras"), " Mais.");
    await user.click(screen.getByRole("button", { name: "Remover bcb.gov.br" }));
    expect(screen.queryByText("bcb.gov.br")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reverter" }));
    expect(screen.getByLabelText("Tom e regras")).toHaveValue("Tom geral.");
    expect(screen.getByText("bcb.gov.br")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });
});

/* A v4 de 01/11 não guarda a política de busca na web do cliente (`recursos-da-camada.ts`). */
describe("ClientContextView na v4 de hoje", () => {
  beforeEach(() => ligarTudo(false));
  afterEach(() => ligarTudo(true));

  it("sem Sites de pesquisa: o Salvar grava só as diretrizes", async () => {
    const user = userEvent.setup();
    render(<ClientContextView tenantId="t-auto" />);
    expect(screen.queryByRole("heading", { name: "Sites de pesquisa" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Tom e regras"), " Mais uma regra.");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(salvarDiretrizes).toHaveBeenCalled();
    expect(salvarBuscaWeb).not.toHaveBeenCalled();
  });
});
