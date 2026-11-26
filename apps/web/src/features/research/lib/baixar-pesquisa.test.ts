import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchEntrevista = vi.fn();
const fetchResultados = vi.fn();
const mapResultados = vi.fn();
vi.mock("../services/entrevistas-api", () => ({
  fetchEntrevista: (...a: unknown[]) => fetchEntrevista(...a),
  fetchResultados: (...a: unknown[]) => fetchResultados(...a),
  mapResultados: (...a: unknown[]) => mapResultados(...a),
}));

const exportResearchDashboardPDF = vi.fn();
const exportResearchFullPDF = vi.fn();
vi.mock("@/lib/export-research-pdf", () => ({
  exportResearchFullPDF: (...a: unknown[]) => exportResearchFullPDF(...a),
  exportResearchSintesePDF: vi.fn(),
  exportResearchDashboardPDF: (...a: unknown[]) => exportResearchDashboardPDF(...a),
  exportResearchResponsesPDF: vi.fn(),
}));

vi.mock("./entrevista-persona", () => ({
  entrevistaPersonaToProfile: (p: { id: string }) => ({ id: p.id }),
}));

import { baixarPesquisa, PesquisaSemResultado } from "./baixar-pesquisa";

const DETALHE = { nome: "Pesquisa A", objetivo: "Entender o ouvinte", grupo: null };

beforeEach(() => {
  vi.clearAllMocks();
  fetchEntrevista.mockResolvedValue(DETALHE);
  fetchResultados.mockResolvedValue({});
});

describe("baixarPesquisa", () => {
  it("monta o contexto da página do resultado e chama o exportador do tipo", async () => {
    mapResultados.mockReturnValue({ stats: { respostas: 4 }, personas: [{ id: "p1" }] });

    await baixarPesquisa("e1", "amostra", "tkn", "cli");

    expect(fetchEntrevista).toHaveBeenCalledWith("e1", "tkn", "cli");
    expect(fetchResultados).toHaveBeenCalledWith("e1", "tkn", "cli");
    expect(exportResearchFullPDF).not.toHaveBeenCalled();
    expect(exportResearchDashboardPDF).toHaveBeenCalledWith(
      expect.objectContaining({
        users: [{ id: "p1" }],
        reviewName: "Pesquisa A",
        objetivo: "Entender o ouvinte",
        groups: [{ id: "entrevista", label: "Pesquisa A" }],
      }),
    );
  });

  it("sem respostas avisa por erro próprio e não imprime", async () => {
    mapResultados.mockReturnValue({ stats: { respostas: 0 }, personas: [] });

    await expect(baixarPesquisa("e1", "tudo", "tkn")).rejects.toBeInstanceOf(PesquisaSemResultado);
    expect(exportResearchFullPDF).not.toHaveBeenCalled();
  });
});
