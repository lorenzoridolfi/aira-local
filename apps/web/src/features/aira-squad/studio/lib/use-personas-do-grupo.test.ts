import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/lib/api";
import type { PersonaProfile } from "@/features/users/types";

import { usePersonasDoGrupo } from "./use-personas-do-grupo";

// Mocka o transporte: o que importa é QUAIS grupos são buscados, com quais headers, e quantas
// vezes. Molde: `use-studio-personas.test.ts`.
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));

let escopo: { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string };

vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => escopo,
}));

const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: "" };
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});

const apiFetchMock = vi.mocked(apiFetch);

const pessoasDe = (grupoId: string) => `/personas/grupos/${grupoId}/personas`;
const urlsChamadas = () => apiFetchMock.mock.calls.map((c) => String(c[0]));

/** Cada grupo responde com uma pessoa `<grupo>-p1`, com o `grupo` legado no lugar do
    `clusterId`, como a rota do personas ainda faz. */
beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async (path: string) => {
    const grupo = String(path).split("/")[3];
    return [{ id: `${grupo}-p1`, nome: `Pessoa de ${grupo}`, grupo }] as unknown as PersonaProfile[];
  });
  escopo = comCliente("cli-a");
});

describe("usePersonasDoGrupo — quando busca", () => {
  it("sem grupo, não busca nada", async () => {
    const { result } = renderHook(() => usePersonasDoGrupo(null));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.perfil("g1-p1")).toBeUndefined();
  });

  it("com grupo, busca as pessoas dele com o x-customer-id", async () => {
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());
    expect(urlsChamadas()).toEqual([pessoasDe("g1")]);
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ "x-customer-id": "cli-a" });
  });

  it("busca MESMO com `deferred` (mjv-admin sem cliente, o escopo 'tudo'), sem header", async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());
    expect(urlsChamadas()).toEqual([pessoasDe("g1")]);
    expect(apiFetchMock.mock.calls[0][1]?.headers).toBeUndefined();
  });
});

describe("usePersonasDoGrupo — perfil", () => {
  it("é `undefined` enquanto carrega, e o perfil completo depois", async () => {
    let responde: (v: unknown) => void = () => {};
    apiFetchMock.mockImplementationOnce(() => new Promise((r) => (responde = r)));
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    expect(result.current.perfil("g1-p1")).toBeUndefined();
    await waitFor(() => expect(result.current.loading).toBe(true));

    responde([{ id: "g1-p1", nome: "Ana", grupo: "g1" }]);
    await waitFor(() => expect(result.current.perfil("g1-p1")?.nome).toBe("Ana"));
    expect(result.current.loading).toBe(false);
  });

  it("preenche o clusterId a partir do `grupo` legado", async () => {
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());
    expect(result.current.perfil("g1-p1")?.clusterId).toBe("g1");
  });

  it("persona que não está no grupo é `undefined`", async () => {
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.perfil("outra")).toBeUndefined();
  });

  it("expõe o erro da busca", async () => {
    apiFetchMock.mockRejectedValueOnce(new Error("502 Bad Gateway"));
    const { result } = renderHook(() => usePersonasDoGrupo("g1"));

    await waitFor(() => expect(result.current.error).toBe("502 Bad Gateway"));
    expect(result.current.perfil("g1-p1")).toBeUndefined();
  });
});

describe("usePersonasDoGrupo — cache", () => {
  it("uma chamada por grupo: voltar a um grupo já visto não busca de novo", async () => {
    let grupo = "g1";
    const { result, rerender } = renderHook(() => usePersonasDoGrupo(grupo));
    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());

    grupo = "g2";
    rerender();
    await waitFor(() => expect(result.current.perfil("g2-p1")).toBeDefined());

    grupo = "g1";
    rerender();
    expect(result.current.perfil("g1-p1")).toBeDefined();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(urlsChamadas()).toEqual([pessoasDe("g1"), pessoasDe("g2")]);
  });

  it("não guarda a resposta de um grupo sob outro", async () => {
    let grupo = "g1";
    const { result, rerender } = renderHook(() => usePersonasDoGrupo(grupo));
    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());

    grupo = "g2";
    rerender();
    // Na mesma renderização da troca, o dado do g1 ainda está no fetch: não pode virar do g2.
    expect(result.current.perfil("g1-p1")).toBeUndefined();
    await waitFor(() => expect(result.current.perfil("g2-p1")).toBeDefined());
    expect(result.current.perfil("g1-p1")).toBeUndefined();
  });

  it("trocar de cliente zera o cache: o grupo é buscado de novo, com o header novo", async () => {
    const { result, rerender } = renderHook(() => usePersonasDoGrupo("g1"));
    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());

    escopo = comCliente("cli-b");
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(urlsChamadas()).toEqual([pessoasDe("g1"), pessoasDe("g1")]);
    expect(apiFetchMock.mock.calls[1][1]?.headers).toEqual({ "x-customer-id": "cli-b" });
    await waitFor(() => expect(result.current.perfil("g1-p1")).toBeDefined());
  });
});
