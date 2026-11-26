import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KnowledgePickerDialog } from "./KnowledgePickerDialog";

describe("KnowledgePickerDialog", () => {
  it("busca, seleciona e confirma docs da biblioteca", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<KnowledgePickerDialog open onOpenChange={() => {}} onConfirm={onConfirm} />);
    await user.type(screen.getByRole("searchbox", { name: /Buscar/ }), "drex");
    await user.click(screen.getByRole("checkbox", { name: /Guia interno Drex/ }));
    await user.click(screen.getByRole("button", { name: "Anexar" }));
    expect(onConfirm).toHaveBeenCalledWith([
      expect.objectContaining({ id: "k-guia-drex" }),
    ]);
  });

  it("sem seleção o Anexar fica desabilitado", () => {
    render(<KnowledgePickerDialog open onOpenChange={() => {}} onConfirm={() => {}} />);
    expect(screen.getByRole("button", { name: "Anexar" })).toBeDisabled();
  });
});
