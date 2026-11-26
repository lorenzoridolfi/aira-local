import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useChatSessions, type ChatSession } from "./use-chat-sessions";

const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch: apiFetchMock }));

const auth = vi.hoisted(() => ({ token: "tok-1" as string | undefined }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: auth.token }),
}));

/**
 * Escopo do cliente selecionado (T4). Mockado no MÓDULO `TenantProvider` — e não
 * via `AuthProvider` — porque o `useTenantScope` real chama `useIsMjvAdmin`, que
 * por sua vez usa o `useAuth` INTERNO do módulo de auth: dublar só o `useAuth`
 * não alcançaria e o hook lançaria por falta de `TenantProvider`.
 * `escopo.atual` é mutável para os testes de TRANSIÇÃO de cliente.
 */
const escopo = vi.hoisted(() => ({
  atual: { deferred: false, customerHeaders: undefined, scopeKey: "" } as {
    deferred: boolean;
    customerHeaders: Record<string, string> | undefined;
    scopeKey: string;
  },
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => escopo.atual,
}));

/** `mjv-admin` sem cliente escolhido: nada a listar, nada a escrever. */
const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: "" };
/** Cliente selecionado: busca liberada e carimbada com o `x-customer-id`. */
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});

const sessao = (over: Partial<ChatSession> = {}): ChatSession => ({
  id: "s-1",
  name: "Sessão 1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

beforeEach(() => {
  auth.token = "tok-1";
  escopo.atual = { deferred: false, customerHeaders: undefined, scopeKey: "" };
  apiFetchMock.mockReset().mockResolvedValue([sessao()]);
});

/**
 * ⚠️ Sem valor default no parâmetro: `montar(undefined)` dispararia o default
 * do JS e o teste rodaria com "w-1", medindo o oposto do que pretende.
 */
const montar = (id?: string) => renderHook(() => useChatSessions(id));
const montarComWorkspace = () => montar("w-1");

/** ⚠️ `Array.prototype.at` é ES2022 e a `lib` do tsconfig é ES2021: passa no
 *  vitest e quebra só no `pnpm typecheck`. Índice explícito. */
function ultima<T>(items: T[]): T {
  return items[items.length - 1];
}

describe("useChatSessions — carga inicial", () => {
  it("busca as sessões do workspace com o token da sessão", async () => {
    const { result } = montarComWorkspace();

    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    expect(apiFetchMock).toHaveBeenCalledWith("/app/workspaces/w-1/chat/sessions", {
      token: "tok-1",
    });
  });

  it("não busca sem workspace", () => {
    montar(undefined);
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it("não busca sem token", () => {
    auth.token = undefined;
    montarComWorkspace();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it("falha na busca esvazia a lista em vez de propagar", async () => {
    apiFetchMock.mockRejectedValue(new Error("500"));
    const { result } = montarComWorkspace();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.sessions).toEqual([]);
  });

  it("desliga o indicador de carga mesmo quando a busca falha", async () => {
    apiFetchMock.mockRejectedValue(new Error("500"));
    const { result } = montarComWorkspace();

    // O `finally` é o que garante isso; sem ele a tela ficaria em carga eterna.
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it("trocar de workspace refaz a busca", async () => {
    const { rerender, result } = renderHook(({ id }) => useChatSessions(id), {
      initialProps: { id: "w-1" },
    });
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));

    rerender({ id: "w-2" });

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith("/app/workspaces/w-2/chat/sessions", {
        token: "tok-1",
      }),
    );
  });
});

describe("useChatSessions — criação", () => {
  it("insere no topo da lista e já seleciona", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    apiFetchMock.mockResolvedValue(sessao({ id: "s-nova", name: "Nova" }));

    await act(async () => {
      await result.current.createSession("Nova");
    });

    expect(result.current.sessions[0].id).toBe("s-nova");
    expect(result.current.selectedSessionId).toBe("s-nova");
  });

  it("sem nome, envia corpo vazio em vez de nome nulo", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    apiFetchMock.mockResolvedValue(sessao({ id: "s-nova" }));

    await act(async () => {
      await result.current.createSession();
    });

    const [, init] = ultima(apiFetchMock.mock.calls);
    expect(JSON.parse(init.body)).toEqual({});
  });

  it("devolve null sem workspace, sem chamar a API", async () => {
    const { result } = montar(undefined);

    let devolvido: unknown;
    await act(async () => {
      devolvido = await result.current.createSession("X");
    });

    expect(devolvido).toBeNull();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});

describe("useChatSessions — renomear", () => {
  it("substitui a sessão pela versão devolvida pelo servidor", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    apiFetchMock.mockResolvedValue(sessao({ id: "s-1", name: "Renomeada" }));

    await act(async () => {
      await result.current.renameSession("s-1", "Renomeada");
    });

    expect(result.current.sessions[0].name).toBe("Renomeada");
    const [url, init] = ultima(apiFetchMock.mock.calls);
    expect(url).toBe("/app/workspaces/w-1/chat/sessions/s-1");
    expect(init.method).toBe("PATCH");
  });

  it("não mexe nas outras sessões", async () => {
    apiFetchMock.mockResolvedValue([sessao({ id: "s-1" }), sessao({ id: "s-2", name: "Outra" })]);
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(2));
    apiFetchMock.mockResolvedValue(sessao({ id: "s-1", name: "Renomeada" }));

    await act(async () => {
      await result.current.renameSession("s-1", "Renomeada");
    });

    expect(result.current.sessions.find((s) => s.id === "s-2")?.name).toBe("Outra");
  });
});

describe("useChatSessions — exclusão", () => {
  it("remove da lista e chama DELETE", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    apiFetchMock.mockResolvedValue(undefined);

    await act(async () => {
      await result.current.deleteSession("s-1");
    });

    expect(result.current.sessions).toHaveLength(0);
    const [, init] = ultima(apiFetchMock.mock.calls);
    expect(init.method).toBe("DELETE");
  });

  it("excluir a sessão SELECIONADA limpa a seleção", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    act(() => result.current.selectSession("s-1"));
    apiFetchMock.mockResolvedValue(undefined);

    await act(async () => {
      await result.current.deleteSession("s-1");
    });

    expect(result.current.selectedSessionId).toBeNull();
  });

  it("excluir OUTRA sessão preserva a seleção", async () => {
    apiFetchMock.mockResolvedValue([sessao({ id: "s-1" }), sessao({ id: "s-2" })]);
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(2));
    act(() => result.current.selectSession("s-1"));
    apiFetchMock.mockResolvedValue(undefined);

    await act(async () => {
      await result.current.deleteSession("s-2");
    });

    expect(result.current.selectedSessionId).toBe("s-1");
  });
});

describe("useChatSessions — seleção e recarga", () => {
  it("seleciona e limpa a seleção", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));

    act(() => result.current.selectSession("s-1"));
    expect(result.current.selectedSessionId).toBe("s-1");

    act(() => result.current.selectSession(null));
    expect(result.current.selectedSessionId).toBeNull();
  });

  it("refetch repete a busca sob demanda", async () => {
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    const antes = apiFetchMock.mock.calls.length;

    await act(async () => {
      await result.current.refetch();
    });

    expect(apiFetchMock.mock.calls.length).toBe(antes + 1);
  });
});

describe("useChatSessions — escopo do cliente (MTFG-01/05/07)", () => {
  it("carimba o cliente selecionado no header da listagem", async () => {
    escopo.atual = comCliente("t-a");
    const { result } = montarComWorkspace();

    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    expect(apiFetchMock).toHaveBeenCalledWith("/app/workspaces/w-1/chat/sessions", {
      token: "tok-1",
      headers: { "x-customer-id": "t-a" },
    });
  });

  it("mjv-admin sem cliente não lista e não fica em carga eterna", async () => {
    escopo.atual = SEM_CLIENTE;
    const { result } = montarComWorkspace();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.sessions).toEqual([]);
  });

  it("trocar o cliente de A para B refaz a listagem no escopo de B", async () => {
    // Montar já com cliente não prova nada: o defeito é o `scopeKey` FORA das
    // deps, que só aparece na TRANSIÇÃO (o token e o workspace não mudam).
    escopo.atual = comCliente("t-a");
    const { rerender, result } = renderHook(() => useChatSessions("w-1"));
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));

    escopo.atual = comCliente("t-b");
    rerender();

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith("/app/workspaces/w-1/chat/sessions", {
        token: "tok-1",
        headers: { "x-customer-id": "t-b" },
      }),
    );
  });

  it("sair do cliente (volta a mjv-admin sem cliente) descarta a lista do cliente anterior", async () => {
    escopo.atual = comCliente("t-a");
    const { rerender, result } = renderHook(() => useChatSessions("w-1"));
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));

    escopo.atual = SEM_CLIENTE;
    rerender();

    await waitFor(() => expect(result.current.sessions).toEqual([]));
    expect(result.current.isLoading).toBe(false);
  });

  it("criar sessão carimba o cliente selecionado", async () => {
    escopo.atual = comCliente("t-a");
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));
    apiFetchMock.mockResolvedValue(sessao({ id: "s-nova" }));

    await act(async () => {
      await result.current.createSession("Nova");
    });

    const [, init] = ultima(apiFetchMock.mock.calls);
    expect(init.headers).toEqual({ "x-customer-id": "t-a" });
  });

  it("renomear e apagar carimbam o cliente selecionado", async () => {
    escopo.atual = comCliente("t-a");
    const { result } = montarComWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(1));

    apiFetchMock.mockResolvedValue(sessao({ id: "s-1", name: "Renomeada" }));
    await act(async () => {
      await result.current.renameSession("s-1", "Renomeada");
    });
    expect(ultima(apiFetchMock.mock.calls)[1].headers).toEqual({ "x-customer-id": "t-a" });

    apiFetchMock.mockResolvedValue(undefined);
    await act(async () => {
      await result.current.deleteSession("s-1");
    });
    expect(ultima(apiFetchMock.mock.calls)[1].headers).toEqual({ "x-customer-id": "t-a" });
  });

  it("mjv-admin sem cliente não cria sessão", async () => {
    escopo.atual = SEM_CLIENTE;
    const { result } = montarComWorkspace();

    let devolvido: unknown;
    await act(async () => {
      devolvido = await result.current.createSession("X");
    });

    expect(devolvido).toBeNull();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});
