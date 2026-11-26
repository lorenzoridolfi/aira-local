import { render, renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
  PersonaGruposProvider,
  usePersonaGruposContext,
} from "./PersonaGruposProvider";

// Ticket service mockado — controlamos ticket/expires_in e falhas por teste.
const fetchGrupoStreamTicketMock = vi.fn();
vi.mock("@/features/synthetic-users/services/persona-grupos-ticket", () => ({
  fetchGrupoStreamTicket: (...args: unknown[]) => fetchGrupoStreamTicketMock(...args),
}));

// useAuth mockado — accessToken fixo, suficiente para exercitar o Provider.
vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return { ...actual, useAuth: () => ({ accessToken: "fake-token" }) };
});

// Escopo de cliente controlado por teste. O objeto é recriado só quando o
// cliente muda (identidade estável entre renders, como o `useMemo` do
// TenantProvider real) — um objeto novo por render faria o efeito do Provider
// religar em loop.
let mockScope: {
  deferred: boolean;
  customerHeaders: Record<string, string> | undefined;
  scopeKey: string;
};

function setScope(tenantId: string | null, deferred = false) {
  mockScope = {
    deferred,
    customerHeaders: tenantId ? { "x-customer-id": tenantId } : undefined,
    scopeKey: tenantId ?? "",
  };
}

vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return { ...actual, useTenantScope: () => mockScope };
});

// Mock global de EventSource — captura a URL do construtor e expõe
// onmessage/onerror para os testes dispararem manualmente, com close() espiável.
class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }
}

function currentEventSource(): MockEventSource {
  const instance = MockEventSource.instances[MockEventSource.instances.length - 1];
  if (!instance) throw new Error("No EventSource instance created yet");
  return instance;
}

beforeEach(() => {
  MockEventSource.instances = [];
  setScope(null);
  fetchGrupoStreamTicketMock.mockReset();
  fetchGrupoStreamTicketMock.mockResolvedValue({ ticket: "ticket-123", expires_in: 60 });
  vi.stubGlobal("EventSource", MockEventSource as unknown as typeof EventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("usePersonaGruposContext", () => {
  it("throws when used outside PersonaGruposProvider", () => {
    const { result } = renderHook(() => {
      try {
        return usePersonaGruposContext();
      } catch (e) {
        return e;
      }
    });
    expect(result.current).toBeInstanceOf(Error);
    expect((result.current as Error).message).toMatch(
      /usePersonaGruposContext must be used within PersonaGruposProvider/,
    );
  });
});

describe("PersonaGruposProvider", () => {
  it("fetches a ticket and opens an EventSource with the expected URL on mount", async () => {
    const { result } = renderHook(() => usePersonaGruposContext(), {
      wrapper: ({ children }) => <PersonaGruposProvider>{children}</PersonaGruposProvider>,
    });

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(MockEventSource.instances.length).toBe(1));

    expect(currentEventSource().url).toContain("/personas/grupos/stream?ticket=ticket-123");
  });

  it("updates grupos and loading on message", async () => {
    const { result } = renderHook(() => usePersonaGruposContext(), {
      wrapper: ({ children }) => <PersonaGruposProvider>{children}</PersonaGruposProvider>,
    });

    await waitFor(() => expect(MockEventSource.instances.length).toBe(1));

    const grupos = [{ id: "g1", label: "Grupo 1", description: "desc" }];
    act(() => {
      currentEventSource().onmessage?.({ data: JSON.stringify(grupos) });
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.grupos).toEqual(grupos);
    expect(result.current.error).toBeNull();
  });

  it("reconnects with backoff after onerror, fetching a new ticket and opening a new EventSource", async () => {
    vi.useFakeTimers();

    const { result } = renderHook(() => usePersonaGruposContext(), {
      wrapper: ({ children }) => <PersonaGruposProvider>{children}</PersonaGruposProvider>,
    });

    await vi.waitFor(() => expect(MockEventSource.instances.length).toBe(1));
    expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(1);

    const firstInstance = currentEventSource();

    await act(async () => {
      firstInstance.onerror?.();
    });

    expect(firstInstance.close).toHaveBeenCalledTimes(1);

    // Backoff da primeira tentativa: 1s + jitter (até 500ms). Avança o
    // suficiente para cobrir o pior caso.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    await vi.waitFor(() => expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(MockEventSource.instances.length).toBe(2));

    expect(result.current.loading).toBe(true);
  });

  it("closes the active EventSource when the Provider unmounts", async () => {
    function Consumer() {
      usePersonaGruposContext();
      return null;
    }

    const { unmount } = render(
      <PersonaGruposProvider>
        <Consumer />
      </PersonaGruposProvider>,
    );

    await waitFor(() => expect(MockEventSource.instances.length).toBe(1));
    const instance = currentEventSource();

    unmount();

    expect(instance.close).toHaveBeenCalledTimes(1);
  });
});

// MTFG-02/06/07 — gate por cliente, header do cliente e reabertura na troca.
describe("PersonaGruposProvider — escopo de cliente", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PersonaGruposProvider>{children}</PersonaGruposProvider>
  );

  it("não pede ticket nem abre EventSource enquanto o cliente não foi escolhido", async () => {
    setScope(null, true);

    const { result } = renderHook(() => usePersonaGruposContext(), { wrapper });

    // Uma volta de microtask: se o efeito tivesse disparado, o ticket já teria
    // sido pedido.
    await act(async () => {});

    expect(fetchGrupoStreamTicketMock).not.toHaveBeenCalled();
    expect(MockEventSource.instances).toHaveLength(0);
    expect(result.current).toEqual({ grupos: [], loading: false, error: null });
  });

  it("envia o x-customer-id do cliente selecionado na emissão do ticket", async () => {
    setScope("cliente-a");

    renderHook(() => usePersonaGruposContext(), { wrapper });

    await waitFor(() => expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(1));
    expect(fetchGrupoStreamTicketMock.mock.calls[0][2]).toEqual({
      "x-customer-id": "cliente-a",
    });
  });

  it("sai do estado adiado e abre o stream quando um cliente é escolhido (null → A)", async () => {
    setScope(null, true);

    const { rerender } = renderHook(() => usePersonaGruposContext(), { wrapper });
    await act(async () => {});
    expect(fetchGrupoStreamTicketMock).not.toHaveBeenCalled();

    setScope("cliente-a");
    rerender();

    await waitFor(() => expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    expect(fetchGrupoStreamTicketMock.mock.calls[0][2]).toEqual({
      "x-customer-id": "cliente-a",
    });
  });

  // O guard antigo era `startedForRef.current === accessToken`: como o token não
  // muda ao trocar de cliente, A → B NÃO reabria o stream.
  it("reabre o stream no cliente novo quando o cliente muda (A → B)", async () => {
    setScope("cliente-a");

    const { rerender } = renderHook(() => usePersonaGruposContext(), { wrapper });

    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const primeiro = currentEventSource();

    setScope("cliente-b");
    rerender();

    await waitFor(() => expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(2));

    expect(primeiro.close).toHaveBeenCalled();
    expect(fetchGrupoStreamTicketMock.mock.calls[1][2]).toEqual({
      "x-customer-id": "cliente-b",
    });
  });

  it("limpa o estado ao voltar para o adiado (A → sem cliente)", async () => {
    setScope("cliente-a");

    const { result, rerender } = renderHook(() => usePersonaGruposContext(), { wrapper });
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));

    const grupos = [{ id: "g1", label: "Grupo 1", description: "desc" }];
    act(() => {
      currentEventSource().onmessage?.({ data: JSON.stringify(grupos) });
    });
    await waitFor(() => expect(result.current.grupos).toEqual(grupos));

    setScope(null, true);
    rerender();

    await waitFor(() =>
      expect(result.current).toEqual({ grupos: [], loading: false, error: null }),
    );
    expect(fetchGrupoStreamTicketMock).toHaveBeenCalledTimes(1);
  });
});
