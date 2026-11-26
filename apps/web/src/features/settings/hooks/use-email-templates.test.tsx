import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useEmailTemplates } from "./use-email-templates";
import { getDefaultMessage } from "../lib/email-template-defaults";

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "token-123" }),
}));

const CENARIO = "auth.password.reset";

/** Resposta da API no formato camelCase que o backend devolve. */
function respostaApi(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      scenarioId: CENARIO,
      locale: "pt-BR",
      subject: "Assunto da API",
      bodyHtml: "<p>Corpo da API</p>",
      ctaLabel: "Clique",
      isDefault: false,
      ...over,
    }),
  } as unknown as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(respostaApi());
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe("useEmailTemplates — leitura otimista", () => {
  it("devolve o default de imediato e busca em segundo plano", async () => {
    const { result } = renderHook(() => useEmailTemplates());

    // Primeira leitura é síncrona: não espera a rede.
    const primeira = result.current.getMessage(CENARIO, "pt-BR");
    expect(primeira).toEqual(getDefaultMessage(CENARIO, "pt-BR"));
    expect(fetchMock).toHaveBeenCalledOnce();

    // Depois que o fetch resolve, a leitura passa a devolver o override.
    await waitFor(() =>
      expect(result.current.getMessage(CENARIO, "pt-BR").subject).toBe("Assunto da API"),
    );
  });

  it("mapeia camelCase da API para snake_case do front", async () => {
    const { result } = renderHook(() => useEmailTemplates());
    result.current.getMessage(CENARIO, "pt-BR");

    await waitFor(() =>
      expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual({
        subject: "Assunto da API",
        body_html: "<p>Corpo da API</p>",
        cta_label: "Clique",
      }),
    );
  });

  it("não repete o fetch para a mesma chave enquanto o primeiro está em voo", () => {
    const { result } = renderHook(() => useEmailTemplates());

    result.current.getMessage(CENARIO, "pt-BR");
    result.current.getMessage(CENARIO, "pt-BR");
    result.current.getMessage(CENARIO, "pt-BR");

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("cenário e locale formam chaves distintas", () => {
    const { result } = renderHook(() => useEmailTemplates());

    result.current.getMessage(CENARIO, "pt-BR");
    result.current.getMessage(CENARIO, "en");
    result.current.getMessage("outro.cenario", "pt-BR");

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("envia o token de acesso no cabeçalho", () => {
    const { result } = renderHook(() => useEmailTemplates());
    result.current.getMessage(CENARIO, "pt-BR");

    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: "Bearer token-123" },
    });
  });

  it("escapa cenário e locale na query", () => {
    const { result } = renderHook(() => useEmailTemplates());
    result.current.getMessage("a b/c", "pt-BR");

    expect(fetchMock.mock.calls[0][0]).toContain("scenario=a%20b%2Fc");
  });
});

describe("useEmailTemplates — respostas que significam 'sem override'", () => {
  it("404 marca a chave como sem override e para de buscar", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 } as Response);
    const { result } = renderHook(() => useEmailTemplates());

    // ⚠️ `hasOverride` é false ANTES e DEPOIS do 404 — esperar por ele não
    // espera nada. O sinal que muda é a identidade de `getMessage`, que é um
    // `useCallback` com o cache na lista de dependências.
    const antes = result.current.getMessage;
    result.current.getMessage(CENARIO, "pt-BR");
    await waitFor(() => expect(result.current.getMessage).not.toBe(antes));

    // Chave já resolvida como "sem override": nova leitura não busca de novo.
    result.current.getMessage(CENARIO, "pt-BR");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(false);
  });

  it("isDefault=true é tratado como ausência de override", async () => {
    fetchMock.mockResolvedValue(respostaApi({ isDefault: true, subject: "Ignorado" }));
    const { result } = renderHook(() => useEmailTemplates());

    result.current.getMessage(CENARIO, "pt-BR");

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual(
        getDefaultMessage(CENARIO, "pt-BR"),
      ),
    );
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(false);
  });

  it("falha de rede cai no default em vez de propagar o erro", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useEmailTemplates());

    result.current.getMessage(CENARIO, "pt-BR");

    await waitFor(() => expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(false));
    expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual(
      getDefaultMessage(CENARIO, "pt-BR"),
    );
  });

  it("resposta não-ok que não é 404 deixa a chave sem resolução", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 } as Response);
    const { result } = renderHook(() => useEmailTemplates());

    result.current.getMessage(CENARIO, "pt-BR");
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    // Sem entrada no cache, o default segue valendo.
    expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual(
      getDefaultMessage(CENARIO, "pt-BR"),
    );
  });
});

describe("useEmailTemplates — escrita", () => {
  const mensagem = {
    subject: "Novo assunto",
    body_html: "<p>Novo corpo</p>",
    cta_label: "Ir",
  };

  it("PUT converte snake_case para camelCase no corpo", async () => {
    const { result } = renderHook(() => useEmailTemplates());

    await act(async () => {
      await result.current.setMessage(CENARIO, "pt-BR", mensagem);
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({
      subject: "Novo assunto",
      bodyHtml: "<p>Novo corpo</p>",
      ctaLabel: "Ir",
    });
  });

  it("salvar já reflete na leitura seguinte, sem novo fetch", async () => {
    const { result } = renderHook(() => useEmailTemplates());

    await act(async () => {
      await result.current.setMessage(CENARIO, "pt-BR", mensagem);
    });

    expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual(mensagem);
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(true);
    // Só a chamada do PUT — a leitura veio do cache.
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("resetar faz DELETE e volta ao default", async () => {
    const { result } = renderHook(() => useEmailTemplates());

    await act(async () => {
      await result.current.setMessage(CENARIO, "pt-BR", mensagem);
    });
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(true);

    await act(async () => {
      await result.current.resetMessage(CENARIO, "pt-BR");
    });

    const [url, init] = fetchMock.mock.calls[1];
    expect(init.method).toBe("DELETE");
    expect(url).toContain(`${encodeURIComponent(CENARIO)}/pt-BR`);
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(false);
    expect(result.current.getMessage(CENARIO, "pt-BR")).toEqual(
      getDefaultMessage(CENARIO, "pt-BR"),
    );
  });
});

describe("useEmailTemplates — hasOverride", () => {
  it("é falso enquanto a chave não foi carregada", () => {
    const { result } = renderHook(() => useEmailTemplates());
    // Sem leitura prévia: nada no cache.
    expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(false);
  });

  it("é verdadeiro só quando existe override confirmado", async () => {
    const { result } = renderHook(() => useEmailTemplates());
    result.current.getMessage(CENARIO, "pt-BR");

    await waitFor(() => expect(result.current.hasOverride(CENARIO, "pt-BR")).toBe(true));
  });
});
