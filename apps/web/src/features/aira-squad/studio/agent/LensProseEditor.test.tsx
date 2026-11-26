/**
 * LensProseEditor (smoke) — mesmo regime do SlashEditor de workspaces: o
 * Tiptap precisa montar sem lançar e expor o contenteditable com a prosa
 * inicial; a interação do "/" + token é validada no app rodando (jsdom não
 * dirige bem o ProseMirror/suggestion).
 */

import { describe, it, expect, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { LensProseEditor, type LensReferenceOption } from "./LensProseEditor";

const OPTIONS: LensReferenceOption[] = [
  { id: "method:market-sizing", kind: "method", slug: "market-sizing", label: "Market sizing" },
  { id: "dossier:setor-financeiro", kind: "dossier", slug: "setor-financeiro", label: "Setor financeiro" },
];

describe("LensProseEditor (smoke)", () => {
  it("monta com a prosa inicial em parágrafos", async () => {
    const { container } = render(
      <LensProseEditor
        initialText={"Você é o Analista.\nPrioriza mercado."}
        options={OPTIONS}
        onChange={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector('[contenteditable="true"]')).not.toBeNull(),
    );
    expect(container.textContent).toContain("Você é o Analista.");
    expect(container.textContent).toContain("Prioriza mercado.");
  });

  it("respeita disabled", async () => {
    const { container } = render(
      <LensProseEditor initialText="x" options={OPTIONS} onChange={vi.fn()} disabled />,
    );
    await waitFor(() => expect(container.querySelector("[contenteditable]")).not.toBeNull());
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });

  it("prosa com < não injeta HTML (escape do conteúdo inicial)", async () => {
    const { container } = render(
      <LensProseEditor initialText="a < b" options={OPTIONS} onChange={vi.fn()} />,
    );
    await waitFor(() =>
      expect(container.querySelector('[contenteditable="true"]')).not.toBeNull(),
    );
    expect(container.textContent).toContain("a < b");
  });
});
