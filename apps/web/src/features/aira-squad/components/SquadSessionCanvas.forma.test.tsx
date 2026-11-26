import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DeliverableData, SquadDeliverable } from "../lib/squad-engine";
import { SquadSessionCanvas } from "./SquadSessionCanvas";

/* Qual caminho a sala escolhe, e não o desenho de cada módulo: o documento real some com
   o que não tem dado, e uma aba vazia some junto, então o rótulo da aba não prova nada. */
vi.mock("./DeliverableReadout", () => ({
  DeliverableReadout: () => <div>pela forma da sessão</div>,
}));
vi.mock("../readout-modules/ReadoutComposto", () => ({
  ReadoutComposto: () => <div>pelas abas atuais do squad</div>,
}));
vi.mock("@aira/ui/components/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));

const ABAS_DO_SQUAD = {
  cabecalho: "cabecalho-da-ideacao",
  abas: [{ value: "hoje", label: "Hoje", modulos: ["recomendacao-da-ideacao"] }],
};

function entregavel(meta: Record<string, unknown>): SquadDeliverable {
  return {
    html: "",
    degraded: false,
    panel_ok: 0,
    panel_total: 0,
    data: { meta, titulo: "T" } as unknown as DeliverableData,
  };
}

describe("SquadSessionCanvas: a forma da sessão e as abas do squad (v4_0017)", () => {
  /* O motor copia a forma na sessão: é a forma com que o dado foi montado, e vence as
     abas que o squad tem hoje, que podem ter mudado depois. */
  it("com meta.forma, desenha pela forma da sessão, mesmo sem HTML", () => {
    render(
      <SquadSessionCanvas
        phases={[]}
        deliverable={entregavel({
          forma: {
            template: null,
            cabecalho: "cabecalho-da-ideacao",
            abas: [{ valor: "sessao", rotulo: "Sessão", modulos: ["recomendacao-da-ideacao"] }],
            origem: "squad",
          },
        })}
        deliverableLayout={ABAS_DO_SQUAD}
        running={false}
        tab="deliverable"
        error={null}
      />,
    );

    expect(screen.getAllByText("pela forma da sessão").length).toBeGreaterThan(0);
    expect(screen.queryByText("pelas abas atuais do squad")).not.toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("sem meta.forma (sessão antiga), segue as abas do squad", () => {
    render(
      <SquadSessionCanvas
        phases={[]}
        deliverable={entregavel({})}
        deliverableLayout={ABAS_DO_SQUAD}
        running={false}
        tab="deliverable"
        error={null}
      />,
    );

    expect(screen.getAllByText("pelas abas atuais do squad").length).toBeGreaterThan(0);
  });
});
