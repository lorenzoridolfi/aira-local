import { beforeEach, describe, expect, it, vi } from "vitest";
import { chunkFalhou, reiniciarEstadoDoChunk, tratarFalhaDeChunk } from "./chunk-reload";

function memoria(): Pick<Storage, "getItem" | "setItem"> {
  const dados = new Map<string, string>();
  return {
    getItem: (k) => dados.get(k) ?? null,
    setItem: (k, v) => void dados.set(k, v),
  };
}

const evento = () => ({ preventDefault: vi.fn() });

beforeEach(() => reiniciarEstadoDoChunk());

describe("tratarFalhaDeChunk", () => {
  it("na primeira falha recarrega a página e segura o erro", () => {
    const reload = vi.fn();
    const e = evento();

    expect(tratarFalhaDeChunk(e, { agora: 1_000, storage: memoria(), reload })).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(e.preventDefault).toHaveBeenCalledOnce();
  });

  it("falhou de novo logo depois de recarregar: deixa o erro subir, sem laço", () => {
    const storage = memoria();
    tratarFalhaDeChunk(evento(), { agora: 1_000, storage, reload: vi.fn() });
    const reload = vi.fn();
    const e = evento();

    expect(tratarFalhaDeChunk(e, { agora: 5_000, storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("passado o intervalo, um deploy novo na mesma aba recarrega outra vez", () => {
    const storage = memoria();
    tratarFalhaDeChunk(evento(), { agora: 1_000, storage, reload: vi.fn() });
    const reload = vi.fn();

    expect(tratarFalhaDeChunk(evento(), { agora: 60_000, storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("sem sessionStorage acessível, recarrega mesmo assim", () => {
    const quebrado = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
    };
    const reload = vi.fn();

    expect(tratarFalhaDeChunk(evento(), { agora: 1_000, storage: quebrado, reload })).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("marca a página, para o fallback dizer que saiu versão nova", () => {
    expect(chunkFalhou()).toBe(false);
    tratarFalhaDeChunk(evento(), { agora: 1_000, storage: memoria(), reload: vi.fn() });
    expect(chunkFalhou()).toBe(true);
  });
});
