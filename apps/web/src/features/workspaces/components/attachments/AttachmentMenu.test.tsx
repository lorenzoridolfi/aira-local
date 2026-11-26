import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AttachmentMenu } from "./AttachmentMenu";

describe("AttachmentMenu", () => {
  it("emite ref de arquivo ao selecionar no input", () => {
    const onAdd = vi.fn();
    const { container } = render(<AttachmentMenu onAdd={onAdd} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "brief.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onAdd).toHaveBeenCalledWith([
      expect.objectContaining({ kind: "file", name: "brief.pdf", size: file.size }),
    ]);
  });

  it("'Da biblioteca' abre o picker e emite refs kind knowledge", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<AttachmentMenu onAdd={onAdd} />);
    await user.click(screen.getByRole("button", { name: "Adicionar anexo" }));
    await user.click(await screen.findByRole("menuitem", { name: /Da biblioteca/ }));
    await user.click(await screen.findByRole("checkbox", { name: /Guia interno Drex/ }));
    await user.click(screen.getByRole("button", { name: "Anexar" }));
    expect(onAdd).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: "knowledge",
        id: "k-guia-drex",
        name: "Guia interno Drex.md",
      }),
    ]);
  });
});
