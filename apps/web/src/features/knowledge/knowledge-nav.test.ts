import { describe, it, expect } from "vitest";
import {
  KNOWLEDGE_CATEGORIES,
  KNOWLEDGE_CATEGORY_FILTERS,
  folderPath,
  matchesKnowledgeSearch,
  type KnowledgeDoc,
  type KnowledgeFolder,
} from "./knowledge-nav";

const doc: KnowledgeDoc = {
  id: "k-1",
  name: "Resolução conjunta open finance",
  type: "pdf",
  category: "regulation",
  description: "Norma do BCB sobre compartilhamento",
  tags: ["bcb", "open finance"],
  size: 240_000,
  updatedAt: "2026-07-01",
};

describe("knowledge-nav", () => {
  it("cinco temas + filtro Todas na frente", () => {
    expect(KNOWLEDGE_CATEGORIES).toHaveLength(5);
    expect(KNOWLEDGE_CATEGORY_FILTERS[0]).toEqual({ id: "all", label: "Todas" });
    expect(KNOWLEDGE_CATEGORY_FILTERS).toHaveLength(6);
  });

  it("busca bate em nome, descrição e tags, sem case", () => {
    expect(matchesKnowledgeSearch(doc, "OPEN FINANCE")).toBe(true);
    expect(matchesKnowledgeSearch(doc, "bcb")).toBe(true);
    expect(matchesKnowledgeSearch(doc, "compartilhamento")).toBe(true);
    expect(matchesKnowledgeSearch(doc, "pix")).toBe(false);
    expect(matchesKnowledgeSearch(doc, "")).toBe(true);
  });

  it("o caminho de uma pasta vai do dossiê até ela, e o de pasta que não existe é vazio", () => {
    const pastas: KnowledgeFolder[] = [
      { id: "processes", label: "Processos", parentId: null },
      { id: "rotinas", label: "Rotinas", parentId: "processes" },
      { id: "diarias", label: "Diárias", parentId: "rotinas" },
    ];
    expect(folderPath(pastas, "diarias").map((f) => f.id)).toEqual(["processes", "rotinas", "diarias"]);
    expect(folderPath(pastas, "processes").map((f) => f.id)).toEqual(["processes"]);
    expect(folderPath(pastas, "sumiu")).toEqual([]);
    expect(folderPath(pastas, null)).toEqual([]);
  });
});
