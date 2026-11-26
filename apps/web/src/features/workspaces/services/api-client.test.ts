import { describe, it, expect, vi, beforeEach } from "vitest";
import { apiFetch, apiStream } from "./api-client";

/**
 * ⚠️ `api-client.ts` é CÓDIGO MORTO — a varredura de imports não achou nenhum
 * arquivo, de produção ou de teste, que o importe. O `apiFetch` usado pelos
 * hooks vem de `@/lib/api`, que é outro módulo.
 *
 * Está coberto por decisão explícita do usuário (D2 da spec
 * `sonar-web-cobertura-85`: nada é deletado). A existência deste teste NÃO
 * deve ser lida como evidência de que o módulo está em uso.
 */

let fetchMock: ReturnType<typeof vi.fn>;

const ok = (body: unknown = { ok: true }) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  fetchMock = vi.fn().mockResolvedValue(ok());
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

const chamada = () => fetchMock.mock.calls[0];
const cabecalhos = () => chamada()[1].headers as Record<string, string>;

describe("api-client — endereço do backend", () => {
  it("usa o padrão quando nada está configurado", async () => {
    await apiFetch("/rota");
    expect(chamada()[0]).toBe("http://localhost:5802/api/rota");
  });

  it("respeita o endereço guardado localmente", async () => {
    localStorage.setItem("aira_backend_url", "https://backend.exemplo");

    await apiFetch("/rota");

    expect(chamada()[0]).toBe("https://backend.exemplo/rota");
  });

  it("valor vazio guardado cai no padrão", async () => {
    // `||` (e não `??`) é o que faz string vazia voltar ao default.
    localStorage.setItem("aira_backend_url", "");

    await apiFetch("/rota");

    expect(chamada()[0]).toContain("localhost:5802");
  });

  it("localStorage indisponível cai no padrão em vez de quebrar", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });

    await apiFetch("/rota");

    expect(chamada()[0]).toContain("localhost:5802");
  });
});

describe("api-client — cabeçalhos", () => {
  it("sempre declara JSON", async () => {
    await apiFetch("/rota");
    expect(cabecalhos()["Content-Type"]).toBe("application/json");
  });

  it("inclui o cliente em foco quando há um selecionado", async () => {
    sessionStorage.setItem("currentTenantId", "t-42");
    await apiFetch("/rota");
    expect(cabecalhos()["X-Tenant-Id"]).toBe("t-42");
  });

  it("sem cliente em foco, o cabeçalho não é enviado", async () => {
    await apiFetch("/rota");
    expect(cabecalhos()).not.toHaveProperty("X-Tenant-Id");
  });

  it("cabeçalhos extras do chamador são mesclados", async () => {
    await apiFetch("/rota", { headers: { Authorization: "Bearer x" } });

    expect(cabecalhos()).toMatchObject({
      "Content-Type": "application/json",
      Authorization: "Bearer x",
    });
  });

  it("o chamador pode sobrepor o tipo de conteúdo", async () => {
    await apiFetch("/rota", { headers: { "Content-Type": "text/plain" } });
    expect(cabecalhos()["Content-Type"]).toBe("text/plain");
  });
});

describe("api-client — respostas", () => {
  it("devolve o corpo desserializado", async () => {
    fetchMock.mockResolvedValue(ok({ id: "x" }));
    await expect(apiFetch("/rota")).resolves.toEqual({ id: "x" });
  });

  it("erro traz status e corpo do servidor", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
      text: async () => "espaço inexistente",
    } as unknown as Response);

    await expect(apiFetch("/rota")).rejects.toThrow("Backend 404: espaço inexistente");
  });

  it("corpo vazio cai no texto de status", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Server Error",
      text: async () => "",
    } as unknown as Response);

    await expect(apiFetch("/rota")).rejects.toThrow("Backend 500: Server Error");
  });

  it("corpo ilegível não mascara o status", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      statusText: "Bad Gateway",
      text: async () => {
        throw new Error("stream quebrado");
      },
    } as unknown as Response);

    await expect(apiFetch("/rota")).rejects.toThrow("Backend 502");
  });

  it("repassa método e corpo do chamador", async () => {
    await apiFetch("/rota", { method: "POST", body: JSON.stringify({ a: 1 }) });

    const [, init] = chamada();
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"a":1}');
  });
});

describe("api-client — streaming", () => {
  it("faz POST devolvendo a resposta CRUA, sem desserializar", async () => {
    const resposta = ok();
    fetchMock.mockResolvedValue(resposta);

    // O consumidor precisa do `body` para ler o stream; desserializar aqui
    // consumiria o corpo antes da hora.
    await expect(apiStream("/stream", { pergunta: "x" })).resolves.toBe(resposta);

    const [url, init] = chamada();
    expect(url).toContain("/stream");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ pergunta: "x" });
  });

  it("não trata erro de status — quem consome o stream decide", async () => {
    const resposta = { ok: false, status: 500 } as unknown as Response;
    fetchMock.mockResolvedValue(resposta);

    await expect(apiStream("/stream", {})).resolves.toBe(resposta);
  });

  it("repassa o signal de cancelamento", async () => {
    const controller = new AbortController();
    await apiStream("/stream", {}, controller.signal);
    expect(chamada()[1].signal).toBe(controller.signal);
  });
});
