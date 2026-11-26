import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useWorkspaces } from "./use-workspaces";

const filteredFetch = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-filtered-fetch", () => ({ default: filteredFetch }));

const api = vi.hoisted(() => ({
  createWorkspace: vi.fn(),
  updateWorkspace: vi.fn(),
  updateAudience: vi.fn(),
  deleteWorkspace: vi.fn(),
}));
vi.mock("../services/workspace-api-service", () => ({ workspaceApiService: api }));

const local = vi.hoisted(() => ({ createWorkspace: vi.fn() }));
vi.mock("../services/workspace-service", () => ({ workspaceService: local }));

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

// Escopo do cliente selecionado. Mockado no MÓDULO `TenantProvider` — e não via
// `AuthProvider` — porque o `useTenantScope` real chama o `useTenant` INTERNO do
// módulo: substituir só `useAuth` não alcançaria e o hook lançaria "must be used
// within a TenantProvider". `escopo` é mutável para os testes de transição.
type Escopo = { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string };
/** Papel sem exigência de cliente (customer-*, mjv-member): a busca é livre. */
const SEM_ESCOPO: Escopo = { deferred: false, customerHeaders: undefined, scopeKey: "" };
/** `mjv-admin` ainda sem cliente escolhido: a busca fica adiada. */
const SEM_CLIENTE: Escopo = { deferred: true, customerHeaders: undefined, scopeKey: "" };
/** Cliente selecionado: busca liberada e carimbada com o `x-customer-id`. */
const comCliente = (id: string): Escopo => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});
let escopo: Escopo = SEM_ESCOPO;
vi.mock("@/providers/TenantProvider", () => ({ useTenantScope: () => escopo }));

// Só o teste de transição usa o `useFilteredFetch` REAL (para contar requisições
// de verdade); os demais ficam com o dublê.
const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch: apiFetchMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

/** Item cru da API, no formato que `mapApiItem` recebe. */
const itemApi = (over: Record<string, unknown> = {}) => ({
  id: "w-1",
  name: "Espaço",
  icon: null,
  color: null,
  context: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  ...over,
});

/** Último `url` e `options` com que `useFilteredFetch` foi chamado. */
const ultimaChamada = () => ultima(filteredFetch.mock.calls);

beforeEach(() => {
  filteredFetch.mockReset().mockReturnValue({ data: [], loading: false, error: null });
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ id: "w-novo" });
  local.createWorkspace.mockReset().mockResolvedValue({ id: "w-offline" });
  apiFetchMock.mockReset().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 });
  escopo = SEM_ESCOPO;
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

/** ⚠️ `Array.prototype.at` é ES2022 e a `lib` do tsconfig é ES2021: passa no
 *  vitest e quebra só no `pnpm typecheck`. Índice explícito. */
function ultima<T>(items: T[]): T {
  return items[items.length - 1];
}

describe("useWorkspaces — busca", () => {
  it("pede a primeira página com o limite fixo", () => {
    renderHook(() => useWorkspaces());
    expect(ultimaChamada()[0]).toContain("/app/workspaces?page=1&limit=20");
  });

  it("repassa o enabled para não buscar quando a tela não precisa", () => {
    renderHook(() => useWorkspaces({ enabled: false }));
    expect(ultimaChamada()[2]).toMatchObject({ enabled: false });
  });

  it("busca por padrão quando nada é informado", () => {
    renderHook(() => useWorkspaces());
    expect(ultimaChamada()[2]).toMatchObject({ enabled: true });
  });

  it("mapeia o item da API para o formato da tela", () => {
    renderHook(() => useWorkspaces());
    const mapear = ultimaChamada()[1] as (i: ReturnType<typeof itemApi>) => Record<string, unknown>;

    expect(mapear(itemApi({ name: "Pesquisa", context: "Instruções" }))).toMatchObject({
      id: "w-1",
      name: "Pesquisa",
      // `challenge` espelha o nome: a API ainda não tem campo próprio.
      challenge: "Pesquisa",
      custom_instructions: "Instruções",
      rag_status: "empty",
      artifact_ids: [],
    });
  });

  it("ícone e cor ausentes recebem valores de reserva", () => {
    renderHook(() => useWorkspaces());
    const mapear = ultimaChamada()[1] as (i: ReturnType<typeof itemApi>) => Record<string, unknown>;

    expect(mapear(itemApi())).toMatchObject({ icon: "Box", color: "#6366f1" });
  });

  it("contexto nulo vira indefinido, não a string 'null'", () => {
    renderHook(() => useWorkspaces());
    const mapear = ultimaChamada()[1] as (i: ReturnType<typeof itemApi>) => Record<string, unknown>;

    expect(mapear(itemApi({ context: null })).custom_instructions).toBeUndefined();
  });

  it("falha na busca avisa o usuário", () => {
    renderHook(() => useWorkspaces());
    const onError = (ultimaChamada()[2] as { onError: () => void }).onError;

    onError();

    expect(toastMock.error).toHaveBeenCalledWith(
      "Não foi possível carregar os espaços",
      expect.objectContaining({ description: expect.stringContaining("conexão") }),
    );
  });

  it("refresh muda a chave da busca, forçando nova ida ao servidor", () => {
    const { result } = renderHook(() => useWorkspaces());
    const antes = ultimaChamada()[0];

    act(() => result.current.refresh());

    // O `_v` incrementado é o que invalida o cache do fetch.
    expect(ultimaChamada()[0]).not.toBe(antes);
  });
});

describe("useWorkspaces — criação", () => {
  const entrada = { name: "Novo", icon: "Box", color: "#fff" } as never;

  it("cria pelo servidor e recarrega a lista", async () => {
    const { result } = renderHook(() => useWorkspaces());
    const antes = ultimaChamada()[0];

    await act(async () => {
      await result.current.create(entrada);
    });

    // 3º argumento `undefined`: sem cliente escolhido o header é AUSENTE, nunca
    // um `x-customer-id` vazio (que faria o serviço resolver o customer default).
    expect(api.createWorkspace).toHaveBeenCalledWith("tok-1", entrada, undefined);
    expect(ultimaChamada()[0]).not.toBe(antes);
  });

  it("servidor fora do ar cai no modo local, avisando que falta sincronizar", async () => {
    api.createWorkspace.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useWorkspaces());

    let criado: unknown;
    await act(async () => {
      criado = await result.current.create(entrada);
    });

    // O espaço existe localmente — a promessa NÃO rejeita — mas o usuário é
    // avisado de que ele ainda não está no servidor.
    expect(criado).toEqual({ id: "w-offline" });
    expect(local.createWorkspace).toHaveBeenCalledWith(entrada);
    expect(toastMock.error).toHaveBeenCalledWith(
      "Criado offline — sincronização pendente",
      expect.anything(),
    );
  });
});

describe("useWorkspaces — atualização", () => {
  const patch = { name: "X", icon: "Box", color: "#fff", context: null };

  it("atualiza e recarrega", async () => {
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.update("w-1", patch);
    });

    expect(api.updateWorkspace).toHaveBeenCalledWith("tok-1", "w-1", patch, undefined);
  });

  it("falha ao atualizar avisa E propaga, para o formulário não fechar", async () => {
    api.updateWorkspace.mockRejectedValue(new Error("400 inválido"));
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await expect(result.current.update("w-1", patch)).rejects.toThrow("400 inválido");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Não foi possível atualizar o espaço",
      expect.objectContaining({ description: "400 inválido" }),
    );
  });

  it("associação de clientes é atualizada e recarregada", async () => {
    const { result } = renderHook(() => useWorkspaces());
    const audiencia = { tenantIds: ["t-1"], allClients: false };

    await act(async () => {
      await result.current.updateAudience("w-1", audiencia);
    });

    expect(api.updateAudience).toHaveBeenCalledWith("tok-1", "w-1", audiencia, undefined);
  });

  it("falha na associação avisa mas NÃO propaga", async () => {
    api.updateAudience.mockRejectedValue(new Error("403"));
    const { result } = renderHook(() => useWorkspaces());

    // Diferente do `update`: aqui a promessa resolve, então a tela segue.
    await act(async () => {
      await expect(
        result.current.updateAudience("w-1", { tenantIds: [], allClients: true }),
      ).resolves.toBeUndefined();
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Não foi possível atualizar a associação",
      expect.objectContaining({ description: "403" }),
    );
  });
});

describe("useWorkspaces — exclusão", () => {
  it("exclui, recarrega e confirma", async () => {
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.remove("w-1");
    });

    expect(api.deleteWorkspace).toHaveBeenCalledWith("tok-1", "w-1", undefined);
    expect(toastMock.success).toHaveBeenCalledWith("Espaço excluído com sucesso");
  });

  it("falha ao excluir avisa E propaga", async () => {
    api.deleteWorkspace.mockRejectedValue(new Error("409 em uso"));
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await expect(result.current.remove("w-1")).rejects.toThrow("409 em uso");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Não foi possível excluir o espaço",
      expect.objectContaining({ description: "409 em uso" }),
    );
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("erro sem mensagem não inventa descrição", async () => {
    api.deleteWorkspace.mockRejectedValue("falha crua");
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await expect(result.current.remove("w-1")).rejects.toBe("falha crua");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Não foi possível excluir o espaço",
      expect.objectContaining({ description: undefined }),
    );
  });
});

describe("useWorkspaces — gate e contexto do cliente selecionado", () => {
  it("mjv-admin SEM cliente não busca: a lista de todos os clientes vazaria", () => {
    escopo = SEM_CLIENTE;
    renderHook(() => useWorkspaces());

    expect(ultimaChamada()[2]).toMatchObject({ enabled: false });
  });

  it("com cliente, o x-customer-id vai junto na busca", () => {
    escopo = comCliente("cli-a");
    renderHook(() => useWorkspaces());

    expect(ultimaChamada()[2]).toMatchObject({
      enabled: true,
      headers: { "x-customer-id": "cli-a" },
    });
  });

  it("o gate SOMA ao `enabled` do chamador: com cliente mas `enabled: false`, segue desligado", () => {
    escopo = comCliente("cli-a");
    renderHook(() => useWorkspaces({ enabled: false }));

    expect(ultimaChamada()[2]).toMatchObject({ enabled: false });
  });

  it("papel não-MJV segue exatamente como hoje: busca, e sem header de cliente", () => {
    escopo = SEM_ESCOPO;
    renderHook(() => useWorkspaces());

    const opcoes = ultimaChamada()[2] as { enabled: boolean; headers?: Record<string, string> };
    expect(opcoes.enabled).toBe(true);
    expect(opcoes.headers).toBeUndefined();
  });

  // MTFG-05: leitura errada mostra o espaço do cliente errado; ESCRITA errada
  // grava nele. Com o cliente A escolhido, as quatro mutações têm de sair
  // carimbadas — senão o espaço nasce/morre no tenant de ORIGEM do token.
  it("criar com cliente escolhido carimba o x-customer-id", async () => {
    escopo = comCliente("cli-a");
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.create({ name: "Novo", icon: "Box", color: "#fff" } as never);
    });

    expect(ultima(api.createWorkspace.mock.calls)[2]).toEqual({ "x-customer-id": "cli-a" });
  });

  it("atualizar com cliente escolhido carimba o x-customer-id", async () => {
    escopo = comCliente("cli-a");
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.update("w-1", { name: "X", icon: "Box", color: "#fff", context: null });
    });

    expect(ultima(api.updateWorkspace.mock.calls)[3]).toEqual({ "x-customer-id": "cli-a" });
  });

  it("atualizar a associação com cliente escolhido carimba o x-customer-id", async () => {
    escopo = comCliente("cli-a");
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.updateAudience("w-1", { tenantIds: ["t-1"], allClients: false });
    });

    expect(ultima(api.updateAudience.mock.calls)[3]).toEqual({ "x-customer-id": "cli-a" });
  });

  it("excluir com cliente escolhido carimba o x-customer-id", async () => {
    escopo = comCliente("cli-a");
    const { result } = renderHook(() => useWorkspaces());

    await act(async () => {
      await result.current.remove("w-1");
    });

    expect(ultima(api.deleteWorkspace.mock.calls)[2]).toEqual({ "x-customer-id": "cli-a" });
  });

  it("transição sem cliente → A → B dispara uma busca NOVA a cada troca", async () => {
    // MTFG-07: montar já com o cliente definido não provaria nada — o que se
    // exige é que a troca em tempo de execução refaça a carga. Aqui o dublê do
    // `useFilteredFetch` sai de cena e o hook real roda, para contar requisições
    // de verdade em vez de só inspecionar as opções recebidas.
    const { default: filteredFetchReal } = await vi.importActual<
      typeof import("@/hooks/use-filtered-fetch")
    >("@/hooks/use-filtered-fetch");
    filteredFetch.mockImplementation(filteredFetchReal);

    escopo = SEM_CLIENTE;
    const { rerender } = renderHook(() => useWorkspaces());
    await waitFor(() => expect(apiFetchMock).not.toHaveBeenCalled());

    escopo = comCliente("cli-a");
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(apiFetchMock.mock.calls[0][1]).toMatchObject({
      headers: { "x-customer-id": "cli-a" },
    });

    escopo = comCliente("cli-b");
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(apiFetchMock.mock.calls[1][1]).toMatchObject({
      headers: { "x-customer-id": "cli-b" },
    });
  });
});

describe("useWorkspaces — repasse do estado da busca", () => {
  it("devolve dados, carga e erro como vieram", async () => {
    filteredFetch.mockReturnValue({
      data: [{ id: "w-1" }],
      loading: true,
      error: "boom",
    });
    const { result } = renderHook(() => useWorkspaces());

    await waitFor(() => expect(result.current.workspaces).toEqual([{ id: "w-1" }]));
    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBe("boom");
  });
});
