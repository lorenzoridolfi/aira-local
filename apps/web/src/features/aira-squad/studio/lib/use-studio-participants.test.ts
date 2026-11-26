import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/lib/api";

import type { AgentsTab } from "../../types";
import {
  PARTICIPANTES,
  type ParticipanteV3,
  type RespostaDosParticipantesV3,
} from "./participants-api";
import {
  consultaDaAba,
  useStudioParticipants,
  type FiltroDosParticipantes,
} from "./use-studio-participants";

// Mocka o transporte: o que importa aqui é com qual URL e headers o hook chama, e quantas vezes.
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));

// Mockado no MÓDULO `TenantProvider`, como em `use-studio-personas.test.ts`: `escopo` é
// mutável para os testes de troca de cliente.
let escopo: { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string };

vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => escopo,
}));

/** mjv-admin sem cliente: `deferred`, e mesmo assim a lista tem de vir (o caso "tudo"). */
const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: "" };
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});

const apiFetchMock = vi.mocked(apiFetch);

const agente = (slug: string): ParticipanteV3 => ({
  kind: "agent",
  ref: `agent:${slug}`,
  slug,
  name: slug,
  description: null,
  avatar_url: null,
  group: null,
  tags: [],
  archetype: "expert",
  tenant_id: null,
});

const persona = (id: string): ParticipanteV3 => ({
  kind: "persona",
  ref: `persona:${id}`,
  id,
  name: id,
  description: null,
  avatar_url: null,
  group: { id: "g1", label: "G1", description: null },
  tags: [],
  tenant_id: "cli-a",
  demographics: { idade: null, genero: null, profissao: null, cidade: null },
});

const pagina = (
  items: ParticipanteV3[],
  next_cursor: string | null = null,
): RespostaDosParticipantesV3 => ({ items, next_cursor });

/** Uma promessa que o teste resolve quando quiser: é como se prova a ordem das respostas. */
function adiada<T>() {
  let resolver!: (v: T) => void;
  const promessa = new Promise<T>((r) => {
    resolver = r;
  });
  return { promessa, resolver };
}

const urlDa = (i: number) => new URL(String(apiFetchMock.mock.calls[i][0]), "http://x");
const queryDa = (i: number) => Object.fromEntries(urlDa(i).searchParams);
const headersDa = (i: number) => apiFetchMock.mock.calls[i][1]?.headers;

const FILTRO: FiltroDosParticipantes = { tab: "agent-all", q: "", groupId: null, revisao: 0 };

function montar(inicial: Partial<FiltroDosParticipantes> = {}) {
  return renderHook((f: FiltroDosParticipantes) => useStudioParticipants(f), {
    initialProps: { ...FILTRO, ...inicial },
  });
}

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue(pagina([agente("a1"), persona("p1"), agente("a2")]));
  escopo = comCliente("cli-a");
});

describe("consultaDaAba — sub-aba → query", () => {
  const casos: [AgentsTab, string, string | null, object][] = [
    ["agent-all", "", null, {}],
    ["agent-all", "  ana ", "g1", { q: "ana" }],
    ["agent-expert", "", "g1", { agent_class: "expert" }],
    ["agent-stakeholder", "cfo", null, { agent_class: "stakeholder", q: "cfo" }],
    ["agent-persona", "", null, { kind: "persona" }],
    ["agent-persona", "ana", "g1", { kind: "persona", group_id: "g1", q: "ana" }],
  ];
  it.each(casos)("%s, q=%j, grupo=%j", (tab, q, grupo, esperado) => {
    expect(consultaDaAba(tab, q, grupo)).toEqual(esperado);
  });
});

describe("useStudioParticipants — escopo", () => {
  it("sem cliente, busca SEM x-customer-id, e não pula a chamada (o caso 'tudo')", async () => {
    escopo = SEM_CLIENTE;
    const { result } = montar();

    await waitFor(() => expect(result.current.agentes).toHaveLength(2));
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(urlDa(0).pathname).toBe(PARTICIPANTES);
    expect(queryDa(0)).toEqual({ limit: "30" });
    expect(headersDa(0)).toBeUndefined();
  });

  it("com cliente, carimba o x-customer-id", async () => {
    const { result } = montar();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(headersDa(0)).toEqual({ "x-customer-id": "cli-a" });
  });

  /* O cliente do seletor do Studio (15/10) vence o da plataforma, nos dois sentidos. */
  it("com o cliente do Studio, carimba o dele e não o da plataforma", async () => {
    const { result } = montar({ cliente: "cli-b" });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(headersDa(0)).toEqual({ "x-customer-id": "cli-b" });
  });

  it("com o Studio em Visão geral, busca sem x-customer-id mesmo com cliente na plataforma", async () => {
    const { result } = montar({ cliente: null });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(headersDa(0)).toBeUndefined();
  });
});

describe("useStudioParticipants — query", () => {
  it("a sub-aba e o grupo vão na query da 1ª página", async () => {
    const { rerender } = montar({ tab: "agent-persona", groupId: "g1" });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(queryDa(0)).toEqual({ kind: "persona", group_id: "g1", limit: "30" });

    rerender({ ...FILTRO, tab: "agent-stakeholder", groupId: "g1" });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(queryDa(1)).toEqual({ agent_class: "stakeholder", limit: "30" });
  });

  it("a busca espera o debounce e só pede o texto final", async () => {
    const { rerender } = montar();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));

    rerender({ ...FILTRO, q: "an" });
    rerender({ ...FILTRO, q: "ana " });
    // Antes do debounce, nada sai.
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(queryDa(1)).toEqual({ q: "ana", limit: "30" });
    await new Promise((r) => setTimeout(r, 350));
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("useStudioParticipants — resposta", () => {
  it("separa agentes e personas, na ordem do servidor", async () => {
    const { result } = montar();

    await waitFor(() => expect(result.current.personas).toHaveLength(1));
    expect(result.current.agentes.map((a) => a.slug)).toEqual(["a1", "a2"]);
    expect(result.current.personas.map((p) => p.id)).toEqual(["p1"]);
  });

  it("expõe o erro do carregamento, com as listas vazias", async () => {
    apiFetchMock.mockRejectedValueOnce(new Error("503 Service Unavailable"));
    const { result } = montar();

    await waitFor(() => expect(result.current.error).toBe("503 Service Unavailable"));
    expect(result.current.agentes).toEqual([]);
    expect(result.current.personas).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it("os vazios têm identidade estável entre renders", async () => {
    apiFetchMock.mockReturnValue(new Promise(() => {})); // nunca responde
    const { result, rerender } = montar();
    const { agentes, personas } = result.current;

    rerender({ ...FILTRO });
    expect(result.current.agentes).toBe(agentes);
    expect(result.current.personas).toBe(personas);
  });
});

describe("useStudioParticipants — páginas", () => {
  it("loadMore pede o next_cursor e ACUMULA, até o fim", async () => {
    apiFetchMock
      .mockResolvedValueOnce(pagina([agente("a1"), agente("a2")], "c1"))
      .mockResolvedValueOnce(pagina([agente("a3"), persona("p1")], "c2"))
      .mockResolvedValueOnce(pagina([persona("p2")], null));
    const { result } = montar();
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());
    expect(result.current.loadingMore).toBe(true);
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.agentes).toHaveLength(3));
    expect(queryDa(1)).toEqual({ limit: "30", cursor: "c1" });
    expect(headersDa(1)).toEqual({ "x-customer-id": "cli-a" });
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.personas).toHaveLength(2));
    expect(queryDa(2)).toEqual({ limit: "30", cursor: "c2" });
    expect(result.current.agentes.map((a) => a.slug)).toEqual(["a1", "a2", "a3"]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);

    // Acabou: loadMore não pede mais nada.
    act(() => result.current.loadMore());
    expect(apiFetchMock).toHaveBeenCalledTimes(3);
  });

  it("a página seguinte leva o mesmo recorte da primeira", async () => {
    apiFetchMock.mockResolvedValueOnce(pagina([persona("p1")], "c1"));
    const { result } = montar({ tab: "agent-persona", groupId: "g1" });
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(queryDa(1)).toEqual({ kind: "persona", group_id: "g1", limit: "30", cursor: "c1" });
  });

  it("dois loadMore seguidos fazem um pedido só", async () => {
    apiFetchMock
      .mockResolvedValueOnce(pagina([agente("a1")], "c1"))
      .mockReturnValueOnce(new Promise(() => {}));
    const { result } = montar();
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => {
      result.current.loadMore();
      result.current.loadMore();
    });
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });

  it("a falha de uma página seguinte guarda o que já veio e fica em loadMoreError", async () => {
    apiFetchMock
      .mockResolvedValueOnce(pagina([agente("a1")], "c1"))
      .mockRejectedValueOnce(new Error("502"));
    const { result } = montar();
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loadMoreError).toBe("502"));
    expect(result.current.error).toBeNull();
    expect(result.current.agentes.map((a) => a.slug)).toEqual(["a1"]);
    expect(result.current.hasMore).toBe(true);
  });
});

describe("useStudioParticipants — respostas velhas", () => {
  it("trocar de aba no meio do pedido descarta a resposta da aba anterior", async () => {
    const velha = adiada<RespostaDosParticipantesV3>();
    apiFetchMock
      .mockReturnValueOnce(velha.promessa)
      .mockResolvedValueOnce(pagina([persona("p9")]));
    const { result, rerender } = montar();

    rerender({ ...FILTRO, tab: "agent-persona" });
    await waitFor(() => expect(result.current.personas.map((p) => p.id)).toEqual(["p9"]));

    await act(async () => velha.resolver(pagina([agente("velho")], "cv")));
    expect(result.current.agentes).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it("uma página seguinte que chega depois da troca de filtro não se soma à lista nova", async () => {
    const seguinte = adiada<RespostaDosParticipantesV3>();
    apiFetchMock
      .mockResolvedValueOnce(pagina([agente("a1")], "c1"))
      .mockReturnValueOnce(seguinte.promessa)
      .mockResolvedValueOnce(pagina([agente("s1")]));
    const { result, rerender } = montar();
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());
    rerender({ ...FILTRO, tab: "agent-stakeholder" });
    await waitFor(() => expect(result.current.agentes.map((a) => a.slug)).toEqual(["s1"]));

    await act(async () => seguinte.resolver(pagina([agente("a2")], "c2")));
    expect(result.current.agentes.map((a) => a.slug)).toEqual(["s1"]);
    expect(result.current.loadingMore).toBe(false);
  });
});

describe("useStudioParticipants — recarga", () => {
  it("sem cliente → A → B refaz a 1ª página com o header novo, e esvazia na troca", async () => {
    escopo = SEM_CLIENTE;
    apiFetchMock.mockResolvedValueOnce(pagina([agente("a1")], "c1"));
    const { result, rerender } = montar();
    await waitFor(() => expect(result.current.agentes).toHaveLength(1));

    apiFetchMock.mockReturnValueOnce(new Promise(() => {}));
    escopo = comCliente("cli-a");
    rerender({ ...FILTRO });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(headersDa(1)).toEqual({ "x-customer-id": "cli-a" });
    expect(queryDa(1)).toEqual({ limit: "30" });
    // O dado do escopo anterior não fica na tela enquanto o novo chega.
    expect(result.current.agentes).toEqual([]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loading).toBe(true);

    escopo = comCliente("cli-b");
    rerender({ ...FILTRO });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(3));
    expect(headersDa(2)).toEqual({ "x-customer-id": "cli-b" });
  });

  it("mudar `revisao` refaz a chamada; o mesmo valor não", async () => {
    const { result, rerender } = montar();
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ ...FILTRO });
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    rerender({ ...FILTRO, revisao: 1 });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(headersDa(1)).toEqual({ "x-customer-id": "cli-a" });
  });

  it("a recarga por `revisao` volta ao início sem esvaziar, e relê quantos já tinha", async () => {
    const muitos = (prefixo: string, n: number) =>
      Array.from({ length: n }, (_, i) => agente(`${prefixo}${i}`));
    apiFetchMock
      .mockResolvedValueOnce(pagina(muitos("a", 30), "c1"))
      .mockResolvedValueOnce(pagina(muitos("b", 12), null));
    const { result, rerender } = montar();
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.agentes).toHaveLength(42));

    const recarga = adiada<RespostaDosParticipantesV3>();
    apiFetchMock.mockReturnValueOnce(recarga.promessa);
    rerender({ ...FILTRO, revisao: 1 });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(3));
    expect(queryDa(2)).toEqual({ limit: "42" });
    // A lista fica enquanto a recarga não chega: a ficha aberta é procurada nela.
    expect(result.current.agentes).toHaveLength(42);

    await act(async () => recarga.resolver(pagina(muitos("n", 42), null)));
    expect(result.current.agentes[0].slug).toBe("n0");
    expect(result.current.agentes).toHaveLength(42);
  });
});

describe("useStudioParticipants — ativo", () => {
  it("desligado não lê; ligado depois, lê a 1ª página uma vez", async () => {
    const { result, rerender } = montar({ ativo: false });
    await act(async () => {});
    expect(apiFetchMock).not.toHaveBeenCalled();

    rerender({ ...FILTRO, ativo: true });
    await waitFor(() => expect(result.current.agentes).toHaveLength(2));
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });
});
