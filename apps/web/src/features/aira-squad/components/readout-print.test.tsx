import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { conceptFixture, ideationFixture } from "@/features/dev/readout-fixtures";
import { PrintableDeliverable, printDeliverable } from "./readout-print";

describe("PrintableDeliverable — modo de impressão (PDF A4)", () => {
  it("troca as abas por capítulos em sequência, com todo o conteúdo junto", async () => {
    render(<PrintableDeliverable data={conceptFixture} />);
    // findBy: o despachante carrega o readout via React.lazy. Teto de 15s e não
    // 5s — ver a nota em DeliverableReadout.test.tsx: os 5s eram de máquina
    // quente e reprovavam na primeira execução do dia, que é o cenário da feira.
    // Cada aba virou um título de capítulo.
    expect(await screen.findByText("Recomendação", {}, { timeout: 15000 })).toBeInTheDocument();
    // papel não tem abas: nenhum tablist/tab interativo
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByText("Conceitos priorizados")).toBeInTheDocument();
    expect(screen.getByText("Territórios")).toBeInTheDocument();
    expect(screen.getByText("Bastidores")).toBeInTheDocument();
    // conteúdo de capítulos DIFERENTES visível simultaneamente (na tela, um por aba)
    expect(
      screen.getByText("Avançar com Rede como sensor urbano, condicionado ao parecer de privacidade."),
    ).toBeInTheDocument();
    expect(screen.getByText("Matriz de priorização 360º")).toBeInTheDocument();
    expect(screen.getByText("Mapa de territórios")).toBeInTheDocument();
    expect(screen.getByText("Do desafio bruto à pergunta de abertura")).toBeInTheDocument();
  });

  it("cards expansíveis imprimem abertos (sem interação no papel)", async () => {
    render(<PrintableDeliverable data={conceptFixture} />);
    await screen.findByText("Recomendação");
    // todo ExpandableCard (concept cards, territórios) reporta aberto
    const expandables = screen
      .getAllByRole("button")
      .filter((el) => el.hasAttribute("aria-expanded"));
    expect(expandables.length).toBeGreaterThan(0);
    for (const el of expandables) {
      expect(el).toHaveAttribute("aria-expanded", "true");
    }
  });
});

describe("printDeliverable — fluxo imperativo (host + window.print + limpeza)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("monta o host off-screen, imprime após o layout estabilizar e limpa no afterprint", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      // navegador real: afterprint dispara quando o diálogo fecha (inclusive
      // no cancelar) — simulamos o fechamento imediato
      window.dispatchEvent(new Event("afterprint"));
    });

    const done = printDeliverable(ideationFixture);

    // host criado e app marcado como "imprimindo"
    await waitFor(() => {
      expect(document.body.classList.contains("readout-printing")).toBe(true);
    });
    expect(document.querySelector(".readout-print-host")).not.toBeNull();

    await done;
    expect(print).toHaveBeenCalledOnce();
    // limpeza: classe removida e host desmontado/removido do DOM
    expect(document.body.classList.contains("readout-printing")).toBe(false);
    await waitFor(() => {
      expect(document.querySelector(".readout-print-host")).toBeNull();
    });
  });

  it("não imprime antes do conteúdo montar no host", async () => {
    let hostHadContent = false;
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      hostHadContent = !!document.querySelector(".readout-print-host .deliverable-readout");
      window.dispatchEvent(new Event("afterprint"));
    });

    await printDeliverable(ideationFixture);
    expect(print).toHaveBeenCalledOnce();
    // a espera de layout garante que o readout (inclusive o chunk lazy) já
    // estava no host quando o diálogo abriu
    expect(hostHadContent).toBe(true);
  });
});
