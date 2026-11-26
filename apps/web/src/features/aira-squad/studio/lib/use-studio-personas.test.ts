import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/lib/api";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";

import { GRUPOS_PATH, useStudioPersonas } from "./use-studio-personas";

// Mocka o transporte: o que importa aqui é QUAIS URLs o hook escolhe, com quais
// headers, e quantas vezes.
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));

// Escopo do cliente selecionado. Mockado no MÓDULO `TenantProvider` — e não via
// `AuthProvider` — porque `useTenantScope` chama `useIsMjvAdmin`, que por sua vez
// usa o `useAuth` INTERNO do módulo de auth: sobrescrever só `useAuth` não
// alcançaria. `escopo` é mutável para os testes de transição.
let escopo: { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string };

vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => escopo,
}));

/** `mjv-admin` sem cliente escolhido: nada de personas é buscado. */
const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: "" };
/** Cliente selecionado: busca liberada e carimbada com o `x-customer-id`. */
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});

const apiFetchMock = vi.mocked(apiFetch);

const grupo = (id: string): PersonaGroup =>
  ({ id, label: `Grupo ${id}`, description: "" }) as PersonaGroup;

const persona = (id: string): PersonaProfile => ({ id, nome: id }) as PersonaProfile;

/** Rota das pessoas de um grupo — a mesma que o `usePersonas` monta. */
const pessoasDe = (grupoId: string) => `${GRUPOS_PATH}/${grupoId}/personas`;

/** Só as URLs chamadas, na ordem — o que a maioria das asserções olha. */
const urlsChamadas = () => apiFetchMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async (path: string) => {
    if (String(path) === GRUPOS_PATH) return [grupo("g1"), grupo("g2")];
    return [persona(`${String(path)}-p1`)];
  });
  escopo = comCliente("cli-a");
});

describe("useStudioPersonas — grupos", () => {
  it("busca os grupos em GET /personas/grupos com o x-customer-id", async () => {
    const { result } = renderHook(() => useStudioPersonas());

    await waitFor(() => expect(result.current.grupos).toHaveLength(2));
    expect(urlsChamadas()).toEqual([GRUPOS_PATH]);
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ "x-customer-id": "cli-a" });
  });

  it("sem grupo ativo, NÃO busca a lista completa de personas", async () => {
    // Regressão do gate: `usePersonas()` sem grupo cai em `GET /personas`, que é a
    // lista inteira do cliente — o oposto do carregamento sob demanda (TD-4).
    const { result } = renderHook(() => useStudioPersonas());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(urlsChamadas()).toEqual([GRUPOS_PATH]);
    expect(result.current.personasDoGrupo("g1")).toBeUndefined();
  });

  it("expõe o erro do carregamento dos grupos", async () => {
    apiFetchMock.mockRejectedValueOnce(new Error("502 Bad Gateway"));
    const { result } = renderHook(() => useStudioPersonas());

    await waitFor(() => expect(result.current.error).toBe("502 Bad Gateway"));
    expect(result.current.grupos).toEqual([]);
  });
});

describe("useStudioPersonas — pessoas por grupo, sob demanda", () => {
  it("busca as pessoas do grupo ativo e as devolve por `personasDoGrupo`", async () => {
    const { result } = renderHook(() => useStudioPersonas("g1"));

    await waitFor(() => expect(result.current.personasDoGrupo("g1")).toHaveLength(1));
    expect(urlsChamadas()).toContain(pessoasDe("g1"));
    expect(result.current.personasDoGrupo("g1")?.[0].id).toBe(`${pessoasDe("g1")}-p1`);
    // Grupo nunca aberto continua sem resposta — `undefined` é "não chegou", não "vazio".
    expect(result.current.personasDoGrupo("g2")).toBeUndefined();
  });

  it("carimba as pessoas com o x-customer-id", async () => {
    const { result } = renderHook(() => useStudioPersonas("g1"));

    await waitFor(() => expect(result.current.personasDoGrupo("g1")).toBeDefined());
    const chamada = apiFetchMock.mock.calls.find((c) => String(c[0]) === pessoasDe("g1"));
    expect(chamada?.[1]?.headers).toEqual({ "x-customer-id": "cli-a" });
  });

  it("guarda por grupo.id: voltar a um grupo já visto não gasta chamada (TD-4)", async () => {
    let grupoAtivo = "g1";
    const { result, rerender } = renderHook(() => useStudioPersonas(grupoAtivo));

    await waitFor(() => expect(result.current.personasDoGrupo("g1")).toBeDefined());

    grupoAtivo = "g2";
    rerender();
    await waitFor(() => expect(result.current.personasDoGrupo("g2")).toBeDefined());

    grupoAtivo = "g1";
    rerender();
    // O cache responde na hora, e nenhuma quarta requisição sai.
    expect(result.current.personasDoGrupo("g1")).toBeDefined();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(urlsChamadas()).toEqual([GRUPOS_PATH, pessoasDe("g1"), pessoasDe("g2")]);
  });
});

describe("useStudioPersonas — cliente não escolhido (deferred)", () => {
  it("mjv-admin sem cliente: nenhuma requisição, e a sub-aba sabe por quê", async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => useStudioPersonas("g1"));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.deferred).toBe(true);
    expect(result.current.grupos).toEqual([]);
    expect(result.current.personasDoGrupo("g1")).toBeUndefined();
  });
});

describe("useStudioPersonas — troca de cliente", () => {
  it("sem cliente → A → B refaz os grupos com o header novo", async () => {
    // Montar já com o cliente definido não provaria o requisito (ASM-18).
    escopo = SEM_CLIENTE;
    const { rerender } = renderHook(() => useStudioPersonas());
    await waitFor(() => expect(apiFetchMock).not.toHaveBeenCalled());

    escopo = comCliente("cli-a");
    rerender();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ "x-customer-id": "cli-a" });

    escopo = comCliente("cli-b");
    rerender();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(urlsChamadas()).toEqual([GRUPOS_PATH, GRUPOS_PATH]);
    expect(apiFetchMock.mock.calls[1][1]?.headers).toEqual({ "x-customer-id": "cli-b" });
  });

  it("trocar de cliente invalida o cache: as pessoas do grupo são buscadas de novo", async () => {
    const { result, rerender } = renderHook(() => useStudioPersonas("g1"));
    await waitFor(() => expect(result.current.personasDoGrupo("g1")).toBeDefined());
    expect(urlsChamadas()).toEqual([GRUPOS_PATH, pessoasDe("g1")]);

    escopo = comCliente("cli-b");
    rerender();

    // Sem ordem fixa entre a rebusca dos grupos e a das pessoas: a dos grupos sai da
    // troca de headers, a das pessoas só depois de o cache do cliente anterior cair.
    await waitFor(() => expect(urlsChamadas()).toHaveLength(4));
    expect(urlsChamadas().slice(2).sort()).toEqual([GRUPOS_PATH, pessoasDe("g1")].sort());
    for (const chamada of apiFetchMock.mock.calls.slice(2)) {
      expect(chamada[1]?.headers).toEqual({ "x-customer-id": "cli-b" });
    }
  });
});
