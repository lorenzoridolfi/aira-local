import { describe, it, expect, beforeEach } from "vitest";
import { getKnownTags, addKnownTag } from "./tags-store";

/** Stub mínimo de localStorage caso o jsdom não implemente. */
function installLocalStorageStub() {
  const store = new Map<string, string>();
  const mock: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k) => (store.has(k) ? store.get(k) ?? null : null),
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (k) => {
      store.delete(k);
    },
    setItem: (k, v) => {
      store.set(k, String(v));
    },
  };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: mock,
  });
}

describe("tags-store", () => {
  beforeEach(() => {
    installLocalStorageStub();
  });

  it("retorna lista vazia quando nada foi adicionado", () => {
    expect(getKnownTags()).toEqual([]);
  });

  it("adiciona tag nova e lê de volta", () => {
    addKnownTag("B2B");
    expect(getKnownTags()).toContain("B2B");
  });

  it("ignora espaços em volta e dedupa case-insensitive", () => {
    addKnownTag("B2B");
    addKnownTag("  b2b  ");
    addKnownTag("B2B");
    expect(getKnownTags()).toHaveLength(1);
    expect(getKnownTags()).toContain("B2B");
  });

  it("ignora string vazia ou só whitespace", () => {
    expect(addKnownTag("")).toBeNull();
    expect(addKnownTag("   ")).toBeNull();
    expect(getKnownTags()).toEqual([]);
  });

  it("ordena alfabeticamente (pt-BR)", () => {
    addKnownTag("Varejo");
    addKnownTag("Agro");
    addKnownTag("Educação");
    expect(getKnownTags()).toEqual(["Agro", "Educação", "Varejo"]);
  });

  it("persiste entre leituras (simula reload)", () => {
    addKnownTag("Saúde");
    expect(getKnownTags()).toContain("Saúde");
  });
});
