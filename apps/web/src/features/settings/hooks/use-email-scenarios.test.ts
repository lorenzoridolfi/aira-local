import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

import { useEmailScenarios } from "./use-email-scenarios";
import { EMAIL_SCENARIOS_BY_SECTION } from "../lib/email-scenarios";

// O token é lido do AuthProvider; o objeto hoisted permite trocá-lo por teste
// (o caminho "sem token" é o único em que `load` retorna cedo e `loading`
// nunca volta para false).
const authState = vi.hoisted(() => ({ accessToken: null as string | null }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: authState.accessToken }),
}));

interface ApiScenarioFixture {
  id: string;
  label: string;
  section: string;
  applicableProfiles: string[];
  paused: boolean;
  isCustom: boolean;
  hasOverride: boolean;
}

function scenario(overrides: Partial<ApiScenarioFixture> = {}): ApiScenarioFixture {
  return {
    id: "auth.password.reset",
    label: "Esqueci minha senha",
    section: "security",
    applicableProfiles: ["customer-admin"],
    paused: false,
    isCustom: false,
    hasOverride: false,
    ...overrides,
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  authState.accessToken = "test-token";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useEmailScenarios", () => {
  it("carrega o catálogo do backend na montagem", async () => {
    const fetchMock = stubFetch(async () =>
      jsonResponse([
        scenario(),
        scenario({ id: "billing.trial.d-1", label: "Trial — D-1", section: "billing" }),
      ]),
    );

    const { result } = renderHook(() => useEmailScenarios());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/admin/email-scenarios");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer test-token" });

    expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual([
      "auth.password.reset",
    ]);
    expect(result.current.scenariosBySection.billing.map((s) => s.id)).toEqual([
      "billing.trial.d-1",
    ]);
    expect(result.current.scenariosBySection.template).toEqual([]);
  });

  it("descarta cenário cuja seção não existe no catálogo", async () => {
    stubFetch(async () => jsonResponse([scenario({ section: "inexistente" })]));

    const { result } = renderHook(() => useEmailScenarios());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(
      Object.values(result.current.scenariosBySection).every((list) => list.length === 0),
    ).toBe(true);
  });

  it("sem accessToken não busca nada e mantém o fallback estático", async () => {
    authState.accessToken = null;
    const fetchMock = stubFetch(async () => jsonResponse([]));

    const { result } = renderHook(() => useEmailScenarios());

    expect(fetchMock).not.toHaveBeenCalled();
    // `load` retorna antes do `setLoading(false)`, então o hook fica em loading
    // e o catálogo estático segue sendo exibido.
    expect(result.current.loading).toBe(true);
    expect(result.current.scenariosBySection.template.map((s) => s.id)).toEqual(
      EMAIL_SCENARIOS_BY_SECTION.template.map((s) => s.id),
    );
    expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual(
      EMAIL_SCENARIOS_BY_SECTION.security.map((s) => s.id),
    );
  });

  it("refaz o fetch quando o accessToken aparece", async () => {
    authState.accessToken = null;
    const fetchMock = stubFetch(async () => jsonResponse([scenario()]));

    const { result, rerender } = renderHook(() => useEmailScenarios());

    expect(fetchMock).not.toHaveBeenCalled();

    authState.accessToken = "token-novo";
    await act(async () => {
      rerender();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.scenariosBySection.security).toHaveLength(1);
  });

  // Caminho de FALHA da promessa disparada no efeito de montagem: a rejeição do
  // fetch é tratada DENTRO de `load` (try/catch), então a promessa devolvida por
  // `load()` resolve normalmente — nunca rejeita. O teste fixa isso: nenhuma
  // unhandled rejection, estado anterior preservado e `loading` liberado.
  it("falha de rede na carga inicial não derruba o hook", async () => {
    const fetchMock = stubFetch(async () => {
      throw new Error("network down");
    });

    const { result } = renderHook(() => useEmailScenarios());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    // sem dados do backend e fora do loading, o fallback estático some.
    expect(result.current.scenariosBySection.security).toEqual([]);

    // Uma rejeição escapando daqui apareceria como "Unhandled Rejection" e
    // reprovaria o arquivo de teste inteiro no vitest.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it("resposta não-ok mantém o catálogo vazio sem quebrar", async () => {
    stubFetch(async () => new Response(null, { status: 500 }));

    const { result } = renderHook(() => useEmailScenarios());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.scenariosBySection.security).toEqual([]);
  });

  it("isPaused e isCustom refletem o payload do backend", async () => {
    stubFetch(async () =>
      jsonResponse([
        scenario({ id: "a", paused: true, isCustom: true }),
        scenario({ id: "b", paused: false, isCustom: false }),
      ]),
    );

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.isPaused("a")).toBe(true);
    expect(result.current.isCustom("a")).toBe(true);
    expect(result.current.isPaused("b")).toBe(false);
    expect(result.current.isCustom("b")).toBe(false);
    // id desconhecido cai no default
    expect(result.current.isPaused("nao-existe")).toBe(false);
    expect(result.current.isCustom("nao-existe")).toBe(false);
  });

  it("togglePause faz PATCH e inverte o estado local", async () => {
    const fetchMock = stubFetch(async (_url, init) => {
      if (init?.method === "PATCH") return new Response(null, { status: 204 });
      return jsonResponse([scenario({ id: "auth.2fa.enabled", paused: false })]);
    });

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let next: boolean | undefined;
    await act(async () => {
      next = await result.current.togglePause("auth.2fa.enabled");
    });

    expect(next).toBe(true);
    expect(result.current.isPaused("auth.2fa.enabled")).toBe(true);

    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(patchCall?.[0]).toContain("/admin/email-scenarios/auth.2fa.enabled");
    expect(patchCall?.[1]?.body).toBe(JSON.stringify({ paused: true }));
    expect(patchCall?.[1]?.headers).toMatchObject({
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    });

    await act(async () => {
      next = await result.current.togglePause("auth.2fa.enabled");
    });

    expect(next).toBe(false);
    expect(result.current.isPaused("auth.2fa.enabled")).toBe(false);
  });

  it("remove faz DELETE e tira o cenário da lista", async () => {
    const fetchMock = stubFetch(async (_url, init) => {
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse([scenario({ id: "a" }), scenario({ id: "b" })]);
    });

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.remove("a");
    });

    const deleteCall = fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE");
    expect(deleteCall?.[0]).toContain("/admin/email-scenarios/a");
    expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual(["b"]);
  });

  it("create faz POST e acrescenta o cenário devolvido pelo backend", async () => {
    const fetchMock = stubFetch(async (_url, init) => {
      if (init?.method === "POST") {
        return jsonResponse(
          scenario({ id: "custom.novo", label: "Novo", section: "notifications", isCustom: true }),
          201,
        );
      }
      return jsonResponse([]);
    });

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.create("notifications", {
        id: "custom.novo",
        label: "Novo",
        trigger: "manual",
        applicableProfiles: ["customer-admin"],
      });
    });

    const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(postCall?.[1]?.body).toBe(
      JSON.stringify({
        id: "custom.novo",
        label: "Novo",
        section: "notifications",
        applicableProfiles: ["customer-admin"],
      }),
    );
    expect(result.current.scenariosBySection.notifications.map((s) => s.id)).toEqual([
      "custom.novo",
    ]);
    expect(result.current.isCustom("custom.novo")).toBe(true);
  });

  it("create com resposta não-ok não altera o catálogo", async () => {
    stubFetch(async (_url, init) => {
      if (init?.method === "POST") return new Response(null, { status: 409 });
      return jsonResponse([]);
    });

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.create("notifications", {
        id: "custom.novo",
        label: "Novo",
        trigger: "manual",
        applicableProfiles: ["customer-admin"],
      });
    });

    expect(result.current.scenariosBySection.notifications).toEqual([]);
  });

  it("reset recarrega o catálogo do backend", async () => {
    let payload: ApiScenarioFixture[] = [scenario({ id: "a" })];
    const fetchMock = stubFetch(async () => jsonResponse(payload));

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual(["a"]);

    payload = [scenario({ id: "a" }), scenario({ id: "b" })];
    await act(async () => {
      result.current.reset();
    });

    await waitFor(() =>
      expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual(["a", "b"]),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
  });

  // Caminho de FALHA da promessa disparada por `reset` (a segunda chamada a
  // `load` sem await): também não pode virar unhandled rejection.
  it("reset com falha de rede preserva o catálogo já carregado", async () => {
    let shouldFail = false;
    stubFetch(async () => {
      if (shouldFail) throw new Error("network down");
      return jsonResponse([scenario({ id: "a" })]);
    });

    const { result } = renderHook(() => useEmailScenarios());
    await waitFor(() => expect(result.current.loading).toBe(false));

    shouldFail = true;
    await act(async () => {
      result.current.reset();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.scenariosBySection.security.map((s) => s.id)).toEqual(["a"]);

    // Idem: unhandled rejection aqui reprovaria o arquivo no vitest.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
