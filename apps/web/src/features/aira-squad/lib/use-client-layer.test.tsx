/**
 * A camada do cliente no front (spec 2026-10-19 §4): a via do agente, o resumo e o
 * preview. Monta com `render()` + sonda, como `use-library-agents.test.tsx`: sob
 * `<StrictMode>` os efeitos rodam 2x, e `renderHook` esconderia requisição dobrada.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";

import { apiFetch } from "@/lib/api";

import {
  useClientLayer,
  useClientLayerAcervo,
  useClientLayerPreview,
  useClientLayerResumo,
  useDocumentoDoAcervo,
  type ClientLayer,
  type ClientLayerPreview,
  type ClientLayerResumo,
  type DetalheDoAcervo,
  type DocumentoDoAcervo,
} from "./use-client-layer";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const apiFetchMock = vi.mocked(apiFetch);

const RESUMO: ClientLayerResumo = {
  diretrizes: true,
  documentos: 2,
  squads: [{ slug: "s1", nome: "Squad 1", diretrizes: false, documentos: 0 }],
  agentes: [{ slug: "cfo", nome: "CFO", papel: "Retorno", squads: ["s1"], diretrizes: true }],
};

const PREVIEW: ClientLayerPreview = {
  system: "Diretrizes do cliente desta sessão (...)\n\nDo cliente, só para você:\nROI",
  catalogo: [{ ref: "cliente/guia.md", purpose: "marca" }],
};

const ACERVO: DocumentoDoAcervo[] = [
  {
    ref: "setor-financeiro/x.md",
    dossie: "setor-financeiro",
    arquivo: "x.md",
    purpose: "Conversão",
    leitores: [{ slug: "cfo", nome: "CFO" }],
    complemento: true,
  },
];

const DETALHE: DetalheDoAcervo = {
  ref: "setor-financeiro/x.md",
  dossie: "setor-financeiro",
  arquivo: "x.md",
  markdown: "# x",
  complemento: null,
  blocoDoAgente: "",
};

function urlsChamadas(): string[] {
  return apiFetchMock.mock.calls.map((c) => String(c[0]));
}

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async (path: string) => {
    if (path.includes("/layer/resumo")) return RESUMO;
    if (path.includes("/layer/preview")) return PREVIEW;
    if (path.includes("/layer/acervo/")) return DETALHE;
    if (path.endsWith("/layer/acervo")) return { documentos: ACERVO };
    return { diretrizes: null, documentos: [] };
  });
});

describe("useClientLayerAcervo", () => {
  it("busca o acervo do cliente uma vez e devolve os documentos", async () => {
    let latest: ReturnType<typeof useClientLayerAcervo> | null = null;
    function Probe() {
      latest = useClientLayerAcervo("t-itau");
      return null;
    }
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    await waitFor(() => expect(latest?.data).not.toBeNull());
    expect(latest!.data).toEqual(ACERVO);
    expect(urlsChamadas()).toEqual(["/squad/clients/t-itau/layer/acervo"]);
  });
});

describe("useDocumentoDoAcervo", () => {
  let latest: ReturnType<typeof useDocumentoDoAcervo>;
  const gravou = vi.fn();
  function Probe({ ref_ }: { ref_: string | null }) {
    latest = useDocumentoDoAcervo("t-itau", ref_, gravou);
    return null;
  }

  it("lê o documento e grava e apaga o complemento no endereço dele", async () => {
    render(<Probe ref_="setor-financeiro/x.md" />);
    await waitFor(() => expect(latest.data).toEqual(DETALHE));
    const base = "/squad/clients/t-itau/layer/acervo/setor-financeiro/x.md";
    expect(urlsChamadas()).toEqual([base]);

    await act(async () => {
      expect(await latest.salvarComplemento("Na Itaú, 2%.")).toBe(true);
    });
    const put = apiFetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === "PUT")!;
    expect(String(put[0])).toBe(`${base}/complemento`);
    expect(JSON.parse(String((put[1] as RequestInit).body))).toEqual({ corpoMd: "Na Itaú, 2%." });
    expect(gravou).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(urlsChamadas().filter((u) => u === base)).toHaveLength(2));

    await act(async () => {
      expect(await latest.apagarComplemento()).toBe(true);
    });
    const del = apiFetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === "DELETE")!;
    expect(String(del[0])).toBe(`${base}/complemento`);
  });

  it("sem documento escolhido não busca nada", () => {
    render(<Probe ref_={null} />);
    expect(latest.data).toBeNull();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});

describe("useClientLayer com a via do agente", () => {
  let latest: ClientLayer;
  function Probe({ agentSlug }: { agentSlug?: string }) {
    latest = useClientLayer("t-itau", { agentSlug });
    return null;
  }

  it("lê e grava com `?agent=`, e a camada do agente não cria documento", async () => {
    render(
      <StrictMode>
        <Probe agentSlug="cfo" />
      </StrictMode>,
    );
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(urlsChamadas()).toEqual(["/squad/clients/t-itau/layer?agent=cfo"]);
    expect(latest.agentOnly).toBe(true);

    await act(async () => {
      await latest.salvarDiretrizes("Fale em ROI.");
    });
    const put = apiFetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === "PUT")!;
    expect(String(put[0])).toBe("/squad/clients/t-itau/layer/diretrizes?agent=cfo");
  });

  it("sem agente, a URL é a de sempre", async () => {
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(urlsChamadas()).toEqual(["/squad/clients/t-itau/layer"]);
    expect(latest.agentOnly).toBe(false);
  });
});

describe("useClientLayerResumo", () => {
  let latest: ReturnType<typeof useClientLayerResumo>;
  function Probe() {
    latest = useClientLayerResumo("t-itau");
    return null;
  }

  it("busca o resumo uma vez e devolve squads e agentes", async () => {
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    await waitFor(() => expect(latest.data).not.toBeNull());
    expect(latest.data).toEqual(RESUMO);
    expect(urlsChamadas()).toEqual(["/squad/clients/t-itau/layer/resumo"]);
  });

  it("sem cliente não busca nada", () => {
    function Sem() {
      latest = useClientLayerResumo(null);
      return null;
    }
    render(<Sem />);
    expect(latest.data).toBeNull();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});

describe("useClientLayerPreview", () => {
  it("pede o preview de quem lê, e muda com o nonce", async () => {
    let latest: ClientLayerPreview | null = null;
    function Probe({ nonce }: { nonce: number }) {
      latest = useClientLayerPreview("t-itau", { agentSlug: "cfo" }, nonce).data;
      return null;
    }
    const { rerender } = render(<Probe nonce={0} />);
    await waitFor(() => expect(latest).not.toBeNull());
    expect(latest).toEqual(PREVIEW);
    expect(urlsChamadas()).toEqual(["/squad/clients/t-itau/layer/preview?agent=cfo"]);
    rerender(<Probe nonce={1} />);
    await waitFor(() => expect(urlsChamadas().length).toBe(2));
  });
});

/* Os dossiês do cliente (spec 2026-10-20 §10.1): a pasta que agrupa os documentos dele,
   criada, renomeada e excluída na aba do cliente, e o documento novo nasce dentro de uma. */
describe("useClientLayer, os dossiês do cliente", () => {
  let latest: ClientLayer;
  function Probe() {
    latest = useClientLayer("t-itau");
    return null;
  }
  const chamada = (metodo: string) =>
    apiFetchMock.mock.calls.find((c) => (c[1] as RequestInit)?.method === metodo)!;

  it("sem `dossies` na resposta, a lista vem vazia", async () => {
    render(<Probe />);
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(latest.data.dossies).toEqual([]);
  });

  it("cria, renomeia e exclui dossiê no endereço dele", async () => {
    render(<Probe />);
    await waitFor(() => expect(latest.loading).toBe(false));
    apiFetchMock.mockResolvedValueOnce({ id: "ds1", nome: "Operação", atualizadoEm: "" });
    let criado: unknown;
    await act(async () => {
      criado = await latest.criarDossie("Operação");
    });
    expect(criado).toEqual({ id: "ds1", nome: "Operação", atualizadoEm: "" });
    expect(String(chamada("POST")[0])).toBe("/squad/clients/t-itau/layer/dossies");
    expect(JSON.parse(String((chamada("POST")[1] as RequestInit).body))).toEqual({ nome: "Operação" });

    await act(async () => {
      await latest.renomearDossie("ds1", "Emissão");
    });
    expect(String(chamada("PUT")[0])).toBe("/squad/clients/t-itau/layer/dossies/ds1");
    expect(JSON.parse(String((chamada("PUT")[1] as RequestInit).body))).toEqual({ nome: "Emissão" });

    await act(async () => {
      await latest.apagarDossie("ds1");
    });
    expect(String(chamada("DELETE")[0])).toBe("/squad/clients/t-itau/layer/dossies/ds1");
  });

  it("o documento e o link novos levam o dossiê", async () => {
    render(<Probe />);
    await waitFor(() => expect(latest.loading).toBe(false));
    await act(async () => {
      await latest.criarDocumento({ nome: "Ata", corpoMd: "", origem: "texto", dossie: "ds1" });
      await latest.capturarLink("https://x.com", "ds1");
    });
    const posts = apiFetchMock.mock.calls.filter((c) => (c[1] as RequestInit)?.method === "POST");
    expect(JSON.parse(String((posts[0][1] as RequestInit).body))).toMatchObject({ dossie: "ds1" });
    expect(String(posts[1][0])).toBe("/squad/clients/t-itau/layer/docs/link");
    expect(JSON.parse(String((posts[1][1] as RequestInit).body))).toEqual({ url: "https://x.com", dossie: "ds1" });
  });
});
