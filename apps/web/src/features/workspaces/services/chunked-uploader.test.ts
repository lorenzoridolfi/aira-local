import { describe, it, expect, vi, beforeEach } from "vitest";
import { startChunkedUpload } from "./chunked-uploader";
import type { ChunkedUploaderOptions } from "./chunked-uploader";
import * as uploadService from "./upload.service";

vi.mock("./upload.service");

const mockedService = vi.mocked(uploadService);

function createFile(sizeMB: number): File {
  const bytes = sizeMB * 1024 * 1024;
  const buffer = new ArrayBuffer(bytes);
  return new File([buffer], "test-doc.pdf", { type: "application/pdf" });
}

function waitForCallback(fn: ReturnType<typeof vi.fn>): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (fn.mock.calls.length > 0) return resolve();
      setTimeout(check, 10);
    };
    check();
  });
}

// Cliente selecionado pelo mjv-admin: tem de chegar a TODAS as chamadas, senão o
// backend grava o upload no tenant do token e o documento some do espaço.
const CLIENTE = { "x-customer-id": "cust-1" };

function defaultOptions(overrides?: Partial<ChunkedUploaderOptions>): ChunkedUploaderOptions {
  return {
    file: createFile(12),
    workspaceId: "ws-123",
    token: "fake-jwt-token",
    customerHeaders: CLIENTE,
    onProgress: vi.fn(),
    onComplete: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("startChunkedUpload", () => {
  it("deve iniciar upload, enviar todas as partes e completar", async () => {
    mockedService.initiateUpload.mockResolvedValue({
      uploadId: "upload-1",
      s3Key: "key",
      chunkSize: 5 * 1024 * 1024,
      totalParts: 3,
    });
    mockedService.uploadPart.mockImplementation(async (_token, _id, partNumber) => ({
      partNumber,
      etag: `etag-${partNumber}`,
    }));
    mockedService.completeUpload.mockResolvedValue({
      uploadId: "upload-1",
      documentId: "doc-1",
      key: "key",
      bucket: "bucket",
      etag: "final-etag",
      size: 12 * 1024 * 1024,
    });

    const opts = defaultOptions();
    startChunkedUpload(opts);

    await waitForCallback(opts.onComplete as ReturnType<typeof vi.fn>);

    expect(mockedService.initiateUpload).toHaveBeenCalledWith(
      "fake-jwt-token",
      {
        workspaceId: "ws-123",
        fileName: "test-doc.pdf",
        mimeType: "application/pdf",
        fileSize: 12 * 1024 * 1024,
      },
      expect.anything(),
      CLIENTE,
    );
    expect(mockedService.uploadPart).toHaveBeenCalledTimes(3);
    for (const call of mockedService.uploadPart.mock.calls) {
      expect(call[5]).toEqual(CLIENTE);
    }
    expect(mockedService.completeUpload).toHaveBeenCalledWith(
      "fake-jwt-token",
      "upload-1",
      {
        parts: [
          { partNumber: 1, etag: "etag-1" },
          { partNumber: 2, etag: "etag-2" },
          { partNumber: 3, etag: "etag-3" },
        ],
      },
      expect.anything(),
      CLIENTE,
    );
    expect(opts.onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ uploadId: "upload-1", documentId: "doc-1" }),
    );
    expect(opts.onProgress).toHaveBeenCalledWith(33);
    expect(opts.onProgress).toHaveBeenCalledWith(67);
    expect(opts.onProgress).toHaveBeenCalledWith(100);
  });

  it("deve fazer retry com backoff ao falhar um chunk", async () => {
    mockedService.initiateUpload.mockResolvedValue({
      uploadId: "upload-2",
      s3Key: "key",
      chunkSize: 12 * 1024 * 1024,
      totalParts: 1,
    });
    mockedService.uploadPart
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({ partNumber: 1, etag: "etag-1" });
    mockedService.completeUpload.mockResolvedValue({
      uploadId: "upload-2",
      documentId: "doc-2",
      key: "key",
      bucket: "bucket",
      etag: "etag",
      size: 12 * 1024 * 1024,
    });

    const opts = defaultOptions();
    startChunkedUpload(opts);

    await waitForCallback(opts.onComplete as ReturnType<typeof vi.fn>);

    expect(mockedService.uploadPart).toHaveBeenCalledTimes(2);
    expect(opts.onComplete).toHaveBeenCalled();
    expect(opts.onError).not.toHaveBeenCalled();
  }, 10_000);

  it("deve chamar onError e abort após esgotar retries", async () => {
    mockedService.initiateUpload.mockResolvedValue({
      uploadId: "upload-3",
      s3Key: "key",
      chunkSize: 12 * 1024 * 1024,
      totalParts: 1,
    });
    mockedService.uploadPart.mockRejectedValue(new Error("Persistent error"));
    mockedService.abortUpload.mockResolvedValue(undefined);

    const opts = defaultOptions();
    startChunkedUpload(opts);

    await waitForCallback(opts.onError as ReturnType<typeof vi.fn>);

    expect(mockedService.uploadPart).toHaveBeenCalledTimes(3);
    expect(opts.onError).toHaveBeenCalledWith(expect.any(Error));
    expect(mockedService.abortUpload).toHaveBeenCalledWith("fake-jwt-token", "upload-3", CLIENTE);
  }, 15_000);

  it("deve abortar upload quando abort() é chamado", async () => {
    let resolveInitiate: (v: uploadService.InitiateUploadResponse) => void;
    mockedService.initiateUpload.mockImplementation(
      () => new Promise((resolve) => { resolveInitiate = resolve; }),
    );
    mockedService.abortUpload.mockResolvedValue(undefined);

    const opts = defaultOptions();
    const controller = startChunkedUpload(opts);

    resolveInitiate!({
      uploadId: "upload-4",
      s3Key: "key",
      chunkSize: 5 * 1024 * 1024,
      totalParts: 10,
    });
    await new Promise((r) => setTimeout(r, 50));

    controller.abort();
    await new Promise((r) => setTimeout(r, 50));

    expect(mockedService.abortUpload).toHaveBeenCalledWith("fake-jwt-token", "upload-4", CLIENTE);
    expect(opts.onComplete).not.toHaveBeenCalled();
  });

  it("deve chamar onError quando initiate falha", async () => {
    mockedService.initiateUpload.mockRejectedValue(new Error("403 Forbidden"));
    mockedService.abortUpload.mockResolvedValue(undefined);

    const opts = defaultOptions();
    startChunkedUpload(opts);

    await waitForCallback(opts.onError as ReturnType<typeof vi.fn>);

    expect(opts.onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "403 Forbidden" }),
    );
    expect(opts.onComplete).not.toHaveBeenCalled();
  });
});
