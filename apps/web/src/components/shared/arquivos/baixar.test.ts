import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baixarDocumento, baixarPelaUrl, baixarTexto } from "./baixar";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

beforeEach(() => {
  vi.clearAllMocks();
  // O jsdom não tem `createObjectURL`; o que importa é a URL ir para a âncora e ser solta.
  URL.createObjectURL = vi.fn(() => "blob:arquivo");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("baixar", () => {
  it("baixarTexto salva o texto com o nome dado e solta a URL temporária", () => {
    const clique = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("notas.md");
      expect(this.href).toBe("blob:arquivo");
    });

    baixarTexto("notas.md", "# Notas", "text/markdown");

    expect(clique).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:arquivo");
    expect(document.querySelector("a")).toBeNull();
  });

  it("baixarPelaUrl com resposta não-ok devolve false e não deixa âncora no DOM", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));

    await expect(baixarPelaUrl("a.pdf", "https://s3/vencida")).resolves.toBe(false);
    expect(document.querySelector("a")).toBeNull();
  });

  it("baixarDocumento sem URL assinada avisa uma vez e devolve false", async () => {
    await expect(baixarDocumento({ title: "a.pdf" })).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("baixarDocumento em lote não avisa", async () => {
    await baixarDocumento({ title: "a.pdf" }, { avisar: false });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
