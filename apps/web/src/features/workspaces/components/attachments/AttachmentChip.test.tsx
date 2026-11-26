import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AttachmentChip } from "./AttachmentChip";
import type { AttachmentRef, ChipStatus } from "./types";

describe("AttachmentChip", () => {
  it("mostra o nome do arquivo e remove", () => {
    const ref: AttachmentRef = { kind: "file", id: "f1", name: "brief.pdf", size: 10 };
    const onRemove = vi.fn();
    render(<AttachmentChip attachment={ref} onRemove={onRemove} />);
    expect(screen.getByText("brief.pdf")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Remover brief.pdf"));
    expect(onRemove).toHaveBeenCalledWith("f1");
  });

  it("mostra o título da pesquisa quali", () => {
    const ref: AttachmentRef = { kind: "quali", id: "r1", title: "Hábitos Gen Z" };
    render(<AttachmentChip attachment={ref} />);
    expect(screen.getByText("Hábitos Gen Z")).toBeInTheDocument();
  });

  it("mostra o label do artefato de entregável", () => {
    const ref: AttachmentRef = {
      kind: "deliverable-artifact",
      id: "a1",
      deliveryId: "d01",
      deliveryName: "Ideário",
      folder: "Ativos",
      file: "sintese.md",
      label: "Síntese",
    };
    render(<AttachmentChip attachment={ref} />);
    expect(screen.getByText("Síntese")).toBeInTheDocument();
  });

  describe("com status", () => {
    const ref: AttachmentRef = { kind: "file", id: "f1", name: "brief.pdf", size: 10 };
    const renderWith = (status: ChipStatus) =>
      render(<AttachmentChip attachment={ref} status={status} onRemove={() => {}} />);

    it("sem status não mostra etapa nem barra", () => {
      render(<AttachmentChip attachment={ref} />);
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("no envio mostra a barra e a porcentagem", () => {
      renderWith({ kind: "uploading", pct: 42 });
      expect(screen.getByRole("status")).toHaveTextContent("enviando 42%");
      const bar = screen.getByRole("progressbar", { name: "Enviando brief.pdf" });
      expect(bar).toHaveAttribute("aria-valuenow", "42");
      expect(screen.getByTestId("attachment-chip")).toHaveAttribute("aria-busy", "true");
    });

    it("arredonda e limita a porcentagem a 0–100", () => {
      renderWith({ kind: "uploading", pct: 133.7 });
      expect(screen.getByRole("status")).toHaveTextContent("enviando 100%");
    });

    it.each([
      ["stored", "lendo"],
      ["extracting", "lendo"],
      ["indexing", "indexando"],
      ["summarizing", "resumindo"],
    ] as const)("na etapa %s mostra \"%s\"", (stage, text) => {
      renderWith({ kind: "processing", stage });
      expect(screen.getByRole("status")).toHaveTextContent(text);
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(screen.getByTestId("attachment-chip")).toHaveAttribute("aria-busy", "true");
    });

    it("mostra \"pronto\"", () => {
      renderWith({ kind: "ready" });
      expect(screen.getByRole("status")).toHaveTextContent("pronto");
      expect(screen.getByTestId("attachment-chip")).toHaveAttribute("aria-busy", "false");
    });

    it("mostra \"pronto, sem resumo\"", () => {
      renderWith({ kind: "ready_without_summary" });
      expect(screen.getByRole("status")).toHaveTextContent("pronto, sem resumo");
    });

    it("no erro mostra o motivo como alerta", () => {
      renderWith({ kind: "failed", message: "arquivo grande demais" });
      expect(screen.getByRole("alert")).toHaveTextContent("arquivo grande demais");
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("indisponível mostra o motivo como alerta", () => {
      renderWith({ kind: "unavailable", message: "anexos indisponíveis no momento" });
      expect(screen.getByRole("alert")).toHaveTextContent("anexos indisponíveis no momento");
    });

    it("continua removível com status", () => {
      const onRemove = vi.fn();
      render(
        <AttachmentChip attachment={ref} status={{ kind: "uploading", pct: 5 }} onRemove={onRemove} />,
      );
      fireEvent.click(screen.getByLabelText("Remover brief.pdf"));
      expect(onRemove).toHaveBeenCalledWith("f1");
    });
  });
});
