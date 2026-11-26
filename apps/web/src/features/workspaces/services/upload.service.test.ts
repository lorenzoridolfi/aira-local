import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  initiateUpload,
  uploadPart,
  completeUpload,
  abortUpload,
  getUploadStatus,
} from "./upload.service";

let fetchMock: ReturnType<typeof vi.fn>;

const ok = (body: unknown = {}) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

const erro = (status: number, texto = "") =>
  ({
    ok: false,
    status,
    statusText: "Erro",
    text: async () => texto,
    json: async () => ({}),
  }) as unknown as Response;

beforeEach(() => {
  sessionStorage.clear();
  fetchMock = vi.fn().mockResolvedValue(ok());
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

const chamada = () => fetchMock.mock.calls[0];
const cabecalhos = () => chamada()[1].headers as Record<string, string>;

describe("upload.service — cabeçalhos", () => {
  it("inclui o token quando há sessão", async () => {
    await initiateUpload("tok-1", { workspaceId: "w", fileName: "a.pdf", mimeType: "application/pdf", fileSize: 1 });
    expect(cabecalhos().Authorization).toBe("Bearer tok-1");
  });

  it("sem token, não manda cabeçalho de autorização vazio", async () => {
    await initiateUpload(null, { workspaceId: "w", fileName: "a.pdf", mimeType: "application/pdf", fileSize: 1 });
    expect(cabecalhos()).not.toHaveProperty("Authorization");
  });

  it("inclui o cliente em foco quando há um selecionado", async () => {
    sessionStorage.setItem("currentTenantId", "t-42");
    await abortUpload("tok-1", "up-1");
    expect(cabecalhos()["X-Tenant-Id"]).toBe("t-42");
  });

  it("repassa o x-customer-id do cliente selecionado em todas as rotas", async () => {
    // O gateway apaga o X-Tenant-Id; é o x-customer-id que leva o cliente do
    // mjv-admin ao backend.
    const cliente = { "x-customer-id": "cust-1" };
    const dados = { workspaceId: "w", fileName: "a.pdf", mimeType: "application/pdf", fileSize: 1 };
    await initiateUpload("tok-1", dados, undefined, cliente);
    await uploadPart("tok-1", "up-1", 1, new Blob(["x"]), undefined, cliente);
    await completeUpload("tok-1", "up-1", { parts: [] }, undefined, cliente);
    await abortUpload("tok-1", "up-1", cliente);
    await getUploadStatus("tok-1", "up-1", undefined, cliente);

    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init.headers as Record<string, string>)["x-customer-id"]).toBe("cust-1");
    }
  });

  it("sem cliente selecionado, não envia x-customer-id", async () => {
    await abortUpload("tok-1", "up-1");
    expect(cabecalhos()).not.toHaveProperty("x-customer-id");
  });

  it("sem cliente em foco, o cabeçalho não é enviado", async () => {
    await abortUpload("tok-1", "up-1");
    expect(cabecalhos()).not.toHaveProperty("X-Tenant-Id");
  });

  it("sessionStorage indisponível não derruba a chamada", async () => {
    // Navegador em modo restrito pode lançar ao acessar sessionStorage.
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });

    await expect(abortUpload("tok-1", "up-1")).resolves.toBeUndefined();
    expect(cabecalhos()).not.toHaveProperty("X-Tenant-Id");
  });
});

describe("upload.service — iniciar", () => {
  const dados = {
    workspaceId: "w-1",
    fileName: "relatorio.pdf",
    mimeType: "application/pdf",
    fileSize: 2048,
  };

  it("faz POST na rota de uploads com o corpo em JSON", async () => {
    await initiateUpload("tok-1", dados);

    const [url, init] = chamada();
    expect(url).toContain("/app/uploads");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(dados);
    expect(cabecalhos()["Content-Type"]).toBe("application/json");
  });

  it("devolve a resposta desserializada", async () => {
    fetchMock.mockResolvedValue(ok({ uploadId: "up-1", s3Key: "k", chunkSize: 5, totalParts: 3 }));

    const res = await initiateUpload("tok-1", dados);

    expect(res).toEqual({ uploadId: "up-1", s3Key: "k", chunkSize: 5, totalParts: 3 });
  });

  it("repassa o signal de cancelamento", async () => {
    const controller = new AbortController();
    await initiateUpload("tok-1", dados, controller.signal);
    expect(chamada()[1].signal).toBe(controller.signal);
  });
});

describe("upload.service — partes", () => {
  it("faz PUT no caminho da parte, com corpo binário", async () => {
    const parte = new Blob(["conteudo"]);

    await uploadPart("tok-1", "up-1", 3, parte);

    const [url, init] = chamada();
    expect(url).toContain("/app/uploads/up-1/parts/3");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(parte);
    expect(cabecalhos()["Content-Type"]).toBe("application/octet-stream");
  });
});

describe("upload.service — concluir", () => {
  it("envia as partes na conclusão", async () => {
    const parts = [{ partNumber: 1, etag: "e1" }];

    await completeUpload("tok-1", "up-1", { parts });

    const [url, init] = chamada();
    expect(url).toContain("/app/uploads/up-1/complete");
    expect(JSON.parse(init.body)).toEqual({ parts });
  });
});

describe("upload.service — abortar", () => {
  it("faz DELETE do upload", async () => {
    await abortUpload("tok-1", "up-1");

    const [url, init] = chamada();
    expect(url).toContain("/app/uploads/up-1");
    expect(init.method).toBe("DELETE");
  });

  it("404 é tolerado — o upload já não existe, que é o objetivo", async () => {
    fetchMock.mockResolvedValue(erro(404));
    await expect(abortUpload("tok-1", "up-1")).resolves.toBeUndefined();
  });

  it("outros erros são reportados", async () => {
    fetchMock.mockResolvedValue(erro(500));
    await expect(abortUpload("tok-1", "up-1")).rejects.toThrow("Abort failed: 500");
  });
});

describe("upload.service — situação do upload", () => {
  it("faz GET e devolve o estado", async () => {
    fetchMock.mockResolvedValue(ok({ uploadId: "up-1", status: "IN_PROGRESS", uploadedParts: [1] }));

    const res = await getUploadStatus("tok-1", "up-1");

    expect(chamada()[1].method).toBe("GET");
    expect(res).toMatchObject({ status: "IN_PROGRESS" });
  });
});

describe("upload.service — erros da API", () => {
  it("mensagem de erro traz status e corpo do servidor", async () => {
    fetchMock.mockResolvedValue(erro(422, "arquivo grande demais"));

    await expect(getUploadStatus("tok-1", "up-1")).rejects.toThrow(
      "Upload API 422: arquivo grande demais",
    );
  });

  it("corpo vazio cai no texto de status", async () => {
    fetchMock.mockResolvedValue(erro(503, ""));

    await expect(getUploadStatus("tok-1", "up-1")).rejects.toThrow("Upload API 503: Erro");
  });

  it("corpo ilegível não mascara o erro original", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Erro",
      text: async () => {
        throw new Error("stream quebrado");
      },
    } as unknown as Response);

    // O `.catch(() => "")` no `text()` existe para o erro de status prevalecer
    // sobre a falha de leitura do corpo.
    await expect(getUploadStatus("tok-1", "up-1")).rejects.toThrow("Upload API 500");
  });
});
