import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { KnowledgeDocPanel } from "./KnowledgeDocPanel";
import type { KnowledgeDoc, KnowledgeDocType } from "./knowledge-nav";

/* Conteúdo por tipo: são 4 ramos mutuamente exclusivos e a ORDEM importa —
   texto vence tipo, e dentro de pdf o arquivo vence o aviso de indisponível.
   Um doc md com `content` definido nunca pode cair no ramo de "sem preview",
   nem um pdf com url no aviso de mock. */

function makeDoc(patch: Partial<KnowledgeDoc> & { type: KnowledgeDocType }): KnowledgeDoc {
  return {
    id: "doc-1",
    name: "Documento de teste",
    category: "regulation",
    description: "",
    tags: [],
    size: 1024,
    updatedAt: "2026-07-01",
    ...patch,
  };
}

function renderPanel(doc: KnowledgeDoc) {
  return render(
    <KnowledgeDocPanel doc={doc} onSave={vi.fn()} onClose={vi.fn()} />,
  );
}

describe("KnowledgeDocPanel — conteúdo por tipo", () => {
  it("doc com conteúdo em texto abre a área editável (e não o aviso de formato)", () => {
    renderPanel(makeDoc({ type: "md", content: "# Olá" }));

    expect(screen.getByLabelText("Modo de visualização")).toBeInTheDocument();
    expect(screen.queryByText(/Sem preview pra este formato/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview indisponível no mock/)).not.toBeInTheDocument();
  });

  it("conteúdo em texto vence o tipo — pdf com `content` cai no editor, não no iframe", () => {
    const { container } = renderPanel(
      makeDoc({ type: "pdf", content: "texto", url: "blob:x" }),
    );

    expect(screen.getByLabelText("Modo de visualização")).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("pdf com arquivo renderiza o iframe do preview", () => {
    const { container } = renderPanel(
      makeDoc({ type: "pdf", name: "Contrato.pdf", url: "blob:contrato" }),
    );

    const iframe = container.querySelector("iframe");
    expect(iframe).toHaveAttribute("src", "blob:contrato");
    expect(iframe).toHaveAttribute("title", "Contrato.pdf");
    expect(screen.queryByText(/Preview indisponível no mock/)).not.toBeInTheDocument();
  });

  it("pdf sem arquivo avisa que o preview não existe no mock", () => {
    const { container } = renderPanel(makeDoc({ type: "pdf" }));

    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText(/Preview indisponível no mock/)).toBeInTheDocument();
    expect(screen.queryByText(/Sem preview pra este formato/)).not.toBeInTheDocument();
  });

  it("formato sem preview (docx) cai no aviso genérico", () => {
    renderPanel(makeDoc({ type: "docx" }));

    expect(screen.getByText(/Sem preview pra este formato/)).toBeInTheDocument();
    expect(screen.queryByText(/Preview indisponível no mock/)).not.toBeInTheDocument();
  });
});
