/**
 * `extrairTexto` (item 7.5, 31/10): o PDF ou Office vai cru para a extração no servidor,
 * e a tela recebe o texto ou a frase do porquê não deu.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { xhrUpload } from "@/lib/xhr-upload";
import { requestSingleFlightRefresh } from "@/lib/auth-session";
import { EXTRAIR_TEXTO, extrairTexto } from "./dossiers-api";

vi.mock("@/lib/xhr-upload", () => ({ xhrUpload: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ requestSingleFlightRefresh: vi.fn() }));

const pdf = new File([new Uint8Array([37, 80, 68, 70])], "Relatório Anual.pdf");

describe("extrairTexto", () => {
  beforeEach(() => {
    vi.mocked(xhrUpload).mockReset();
    vi.mocked(requestSingleFlightRefresh).mockReset();
  });

  it("manda os bytes crus com o nome e devolve o texto", async () => {
    vi.mocked(xhrUpload).mockResolvedValue({ status: 200, json: { text: "# Relatório" } } as never);

    await expect(extrairTexto(pdf, "tok")).resolves.toBe("# Relatório");

    const [url, corpo, opcoes] = vi.mocked(xhrUpload).mock.calls[0]!;
    expect(url).toContain(`${EXTRAIR_TEXTO}?filename=Relat%C3%B3rio%20Anual.pdf`);
    expect(corpo).toBe(pdf);
    expect(opcoes?.headers).toMatchObject({
      "Content-Type": "application/octet-stream",
      Authorization: "Bearer tok",
    });
  });

  it("o 401 renova o token uma vez e reenvia", async () => {
    vi.mocked(xhrUpload)
      .mockResolvedValueOnce({ status: 401, json: null } as never)
      .mockResolvedValueOnce({ status: 200, json: { text: "ok" } } as never);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValue("novo");

    await expect(extrairTexto(pdf, "velho")).resolves.toBe("ok");
    expect(vi.mocked(xhrUpload).mock.calls[1]![2]?.headers).toMatchObject({
      Authorization: "Bearer novo",
    });
  });

  it.each([
    [415, "Formato não aceito"],
    [413, "grande demais"],
    [422, "Não encontramos texto legível"],
    [500, "Tente de novo"],
  ])("o %s vira a frase da tela", async (status, frase) => {
    vi.mocked(xhrUpload).mockResolvedValue({ status, json: null } as never);

    await expect(extrairTexto(pdf, "tok")).rejects.toThrow(frase);
  });
});
