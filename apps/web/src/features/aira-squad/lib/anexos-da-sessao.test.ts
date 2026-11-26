import { describe, expect, it } from "vitest";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import {
  anexoDaRef,
  anexosDoServidor,
  eRefDeAnexo,
  estadoDoAnexo,
  lidoPelosAgentes,
  refsDosAnexos,
} from "./anexos-da-sessao";

/* Spec 2026-10-20-anexos §5.1: o motor lê texto, e sem extrator só .md e .txt chegam aos
   agentes. O anexo sem `File` é o que veio listado pelo servidor. */
const arquivo = (name: string, texto?: string): AttachmentRef => ({
  kind: "file",
  id: `id-${name}`,
  name,
  size: texto?.length ?? 0,
  file: texto === undefined ? undefined : new File([texto], name, { type: "text/plain" }),
});

describe("anexos da sessão", () => {
  it("os agentes leem .md e .txt, sem diferenciar caixa", () => {
    expect(lidoPelosAgentes(arquivo("briefing.md", "x"))).toBe(true);
    expect(lidoPelosAgentes(arquivo("NOTAS.TXT", "x"))).toBe(true);
    expect(lidoPelosAgentes(arquivo("deck.pdf", "x"))).toBe(false);
    expect(lidoPelosAgentes({ kind: "quali", id: "q1", title: "Pesquisa com corretores" })).toBe(false);
  });

  it("sem a lista do servidor, o estado sai do formato e da recusa", () => {
    const semRecusa = { recusados: false, doMotor: null };
    expect(estadoDoAnexo(arquivo("briefing.md", "x"), semRecusa)).toBe("chega");
    expect(estadoDoAnexo(arquivo("deck.PDF", "x"), semRecusa)).toBe("fora");
    expect(estadoDoAnexo({ kind: "space", id: "s1", name: "Espaço da PoC" }, semRecusa)).toBe("fora");
    const comRecusa = { recusados: true, doMotor: null };
    expect(estadoDoAnexo(arquivo("notas.txt", "x"), comRecusa)).toBe("recusado");
    expect(estadoDoAnexo(arquivo("deck.pdf", "x"), comRecusa)).toBe("fora");
  });

  it("com a lista do servidor, chega o que ela lista", () => {
    const doMotor = [{ ref: "anexos/briefing.md", nome: "briefing.md" }];
    expect(estadoDoAnexo(arquivo("briefing.md"), { recusados: false, doMotor })).toBe("chega");
    expect(estadoDoAnexo(arquivo("outro.md", "x"), { recusados: false, doMotor })).toBe("recusado");
    expect(estadoDoAnexo(arquivo("deck.pdf", "x"), { recusados: false, doMotor })).toBe("fora");
  });

  /* ANX-06: o anexo da home já subiu ao RAG; com o `documentId`, ele chega aos agentes
     em qualquer formato, e nem a recusa antiga nem a lista do servidor o tiram de lá. */
  it("anexo com documentId chega, em qualquer formato", () => {
    const pdf: AttachmentRef = { kind: "file", id: "a1", name: "deck.pdf", size: 4, documentId: "doc-1" };
    expect(estadoDoAnexo(pdf, { recusados: false, doMotor: null })).toBe("chega");
    expect(estadoDoAnexo(pdf, { recusados: true, doMotor: null })).toBe("chega");
    expect(estadoDoAnexo(pdf, { recusados: false, doMotor: [] })).toBe("chega");
  });

  it("o anexo listado pelo servidor vira linha da lista, sem corpo", () => {
    expect(anexosDoServidor([{ ref: "anexos/briefing.md", nome: "briefing.md" }])).toEqual([
      { kind: "file", id: "anexos/briefing.md", name: "briefing.md", size: 0 },
    ]);
  });
});

/* O anexo citado no entregável (`[fonte: anexos/<arquivo>.md]`): o chip o acha pela lista
   do servidor ou pela mesma regra de nome que o motor usa (`v2/engine/anexos.py`). */
describe("o anexo citado no entregável", () => {
  it("dá aos nomes os mesmos arquivos que o motor, com -2 na colisão", () => {
    /* A fixture de `tests/v2/test_anexos_da_sessao.py`: pesquisa, pesquisa-2, notas-da-reuniao. */
    expect(refsDosAnexos(["pesquisa.md", "Pesquisa.txt", "Notas da reunião"])).toEqual([
      "anexos/pesquisa.md",
      "anexos/pesquisa-2.md",
      "anexos/notas-da-reuniao.md",
    ]);
    expect(refsDosAnexos(["---.md"])).toEqual(["anexos/anexo.md"]);
  });

  it("só a pasta dos anexos é anexo", () => {
    expect(eRefDeAnexo("anexos/pesquisa.md")).toBe(true);
    expect(eRefDeAnexo("cliente/anexos/x.md")).toBe(false);
    expect(eRefDeAnexo("setor-financeiro/pme.md")).toBe(false);
  });

  it("pela lista do servidor acha o nome, e o texto vem do arquivo que ainda está aqui", async () => {
    const anexos = [arquivo("Pesquisa de campo.md", "# Campo\n\nAbandono de 31%.")];
    const achado = anexoDaRef("anexos/pesquisa-de-campo.md", anexos, [
      { ref: "anexos/pesquisa-de-campo.md", nome: "Pesquisa de campo.md" },
    ]);
    expect(achado?.nome).toBe("Pesquisa de campo.md");
    expect(await achado?.texto()).toBe("# Campo\n\nAbandono de 31%.");
  });

  it("sem a lista do servidor, acha pela regra de nome, contando só os que vão ao motor", () => {
    const anexos = [arquivo("deck.pdf", "x"), arquivo("notas.md", "a"), arquivo("Notas.txt", "b")];
    expect(anexoDaRef("anexos/notas-2.md", anexos, null)?.nome).toBe("Notas.txt");
    expect(anexoDaRef("anexos/deck.md", anexos, null)).toBeNull();
  });

  it("a sessão do histórico tem o nome e não o texto", async () => {
    const anexos = anexosDoServidor([{ ref: "anexos/briefing.md", nome: "briefing.md" }]);
    const achado = anexoDaRef("anexos/briefing.md", anexos, null);
    expect(achado?.nome).toBe("briefing.md");
    expect(await achado?.texto()).toBeNull();
  });

  it("ref que não é de anexo, ou anexo que não é desta sessão, não acha nada", () => {
    expect(anexoDaRef("cliente/briefing.md", [arquivo("briefing.md", "x")], null)).toBeNull();
    expect(anexoDaRef("anexos/outro.md", [arquivo("briefing.md", "x")], null)).toBeNull();
  });
});
