import { describe, it, expect } from "vitest";
import { buildZip } from "./zip";

describe("buildZip", () => {
  it("gera um .zip STORE válido com os arquivos (assinaturas + nomes + conteúdo)", async () => {
    const blob = buildZip([
      { name: "entregavel.md", content: "alpha" },
      { name: "Fases do processo/01-fase.md", content: "beta" },
    ]);
    expect(blob.type).toBe("application/zip");

    const bytes = new Uint8Array(await blob.arrayBuffer());

    // Local file header: PK\x03\x04
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // End of central directory: PK\x05\x06 em algum lugar perto do fim
    let hasEocd = false;
    for (let i = bytes.length - 22; i >= 0; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        hasEocd = true;
        break;
      }
    }
    expect(hasEocd).toBe(true);

    // STORE = nomes e conteúdo aparecem crus nos bytes.
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("entregavel.md");
    expect(text).toContain("alpha");
    expect(text).toContain("Fases do processo/01-fase.md");
    expect(text).toContain("beta");
  });
});
