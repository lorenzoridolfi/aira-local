import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DeliverableData, SquadPhase } from "../lib/squad-engine";
import { SquadSessionCanvas } from "./SquadSessionCanvas";

// A aba Arquivos monta a coluna e o arquivo em painéis arrastáveis; sem layout no jsdom
// o `react-resizable-panels` lança nos ouvintes de ponteiro.
vi.mock("@aira/ui/components/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));

function phase(id: string, name: string): SquadPhase {
  // Texto sem heading markdown: o cabeçalho do painel já renderiza o nome como
  // heading e o corpo duplicaria o match do getByRole.
  return { phase_id: id, name, primitive: "divergence", text: `Conteúdo de ${name}.`, contributors: [] };
}

describe("SquadSessionCanvas — aba Entregável durante o processamento", () => {
  it("mostra o spinner de Processando… enquanto roda sem readout", () => {
    render(
      <SquadSessionCanvas phases={[]} deliverable={null} running tab="deliverable" error={null} />,
    );
    expect(screen.getByText("Processando…")).toBeInTheDocument();
  });

  it("sem estar rodando, mantém o estado de entregável indisponível", () => {
    render(
      <SquadSessionCanvas
        phases={[]}
        deliverable={null}
        running={false}
        tab="deliverable"
        error={null}
      />,
    );
    expect(screen.getByText("O entregável ainda não está pronto.")).toBeInTheDocument();
  });

  /* Squad sem template e sem fase de síntese (22/10): o motor manda o readout em
     markdown, e a aba deixa de esperar para sempre. */
  it("sem fase de síntese, mostra o readout em markdown que o motor mandou", () => {
    render(
      <SquadSessionCanvas
        phases={[phase("p1", "Análise")]}
        deliverable={null}
        readoutMarkdown="Resumo final da sessão."
        running={false}
        tab="deliverable"
        error={null}
        title="Lançar o produto"
      />,
    );
    expect(screen.getByText("Resumo final da sessão.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Lançar o produto" })).toBeInTheDocument();
    expect(screen.queryByText("O entregável ainda não está pronto.")).not.toBeInTheDocument();
  });

  it("enquanto roda, o readout do motor ainda não substitui o Processando…", () => {
    render(
      <SquadSessionCanvas
        phases={[]}
        deliverable={null}
        readoutMarkdown="Parcial."
        running
        tab="deliverable"
        error={null}
      />,
    );
    expect(screen.getByText("Processando…")).toBeInTheDocument();
  });
});

describe("SquadSessionCanvas — foco de fase (gate)", () => {
  it("focusPhaseId abre o doc da fase no painel de leitura, mesmo não sendo a mais recente", () => {
    render(
      <SquadSessionCanvas
        phases={[phase("p1", "Explorar o Desafio"), phase("p2", "Enquadrar o Problema")]}
        deliverable={null}
        running
        tab="files"
        error={null}
        focusPhaseId="p1"
      />,
    );
    // Sem o foco, a auto-seleção (running) cairia na última fase (p2).
    // O nome do arquivo aberto é o título da barra do arquivo.
    expect(screen.getByRole("heading", { name: "01 · Explorar o Desafio.md" })).toBeInTheDocument();
  });
});


describe("SquadSessionCanvas — a forma que veio na sessão (26/10)", () => {
  /* Com `meta.forma` o entregável abre em TELA mesmo quando a chave do JSON não casa com
     forma nenhuma: é o caso de um squad cujas abas são dele, ou de um template novo que
     o front ainda não tem em `LAYOUTS`. Antes, cairia no iframe do HTML. */
  it("com meta.forma o entregável abre em tela, não no iframe", async () => {
    render(
      <SquadSessionCanvas
        phases={[]}
        deliverable={{
          html: "<p>entregavel</p>",
          degraded: false,
          panel_ok: 3,
          panel_total: 3,
          data: {
            meta: {
              squad: "Time",
              question: "Pergunta",
              orchestrator: "Orquestrador",
              date: "26 de outubro de 2026",
              members: [],
              forma: {
                cabecalho: "cabecalho-da-ideacao",
                abas: [{ valor: "leitura", rotulo: "Leitura própria", modulos: ["recomendacao-da-ideacao"] }],
              },
            },
            titulo: "Entregavel pela forma",
          } as unknown as DeliverableData,
        }}
        running={false}
        tab="deliverable"
        error={null}
      />,
    );

    // O título aparece no cabeçalho do documento e no nome do arquivo da aba Arquivos
    // (montada e escondida): por isso `findAll`, e não `findBy`.
    expect((await screen.findAllByText("Entregavel pela forma", {}, { timeout: 15000 })).length).toBeGreaterThan(0);
    expect(document.querySelector("iframe")).toBeNull();
  });
});
