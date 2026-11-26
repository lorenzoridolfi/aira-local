/**
 * Cliente dos anexos da home (W2): envio em stream, acompanhamento por SSE com
 * reconexão e o texto de cada falha. O `xhrUpload` é trocado por um dublê; o
 * `EventSource` e o `fetch` (ticket e GET do documento) também.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const xhrUpload = vi.fn();
vi.mock("@/lib/xhr-upload", () => ({ xhrUpload: (...args: unknown[]) => xhrUpload(...args) }));
const refresh = vi.fn();
vi.mock("@/lib/auth-session", () => ({ requestSingleFlightRefresh: () => refresh() }));

import {
  FAILURE_CODES,
  failureMessage,
  followAttachment,
  uploadAttachment,
} from "./rag-attachments";

/** EventSource de mentira: guarda os listeners e deixa o teste disparar eventos. */
class FakeEventSource {
  static todas: FakeEventSource[] = [];
  url: string;
  onerror: (() => void) | null = null;
  fechado = false;
  private listeners = new Map<string, ((ev: MessageEvent) => void)[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.todas.push(this);
  }

  addEventListener(nome: string, fn: (ev: MessageEvent) => void) {
    this.listeners.set(nome, [...(this.listeners.get(nome) ?? []), fn]);
  }

  close() {
    this.fechado = true;
  }

  emitir(nome: string, dados?: unknown) {
    for (const fn of this.listeners.get(nome) ?? []) {
      fn({ data: dados === undefined ? "" : JSON.stringify(dados) } as MessageEvent);
    }
  }

  cair() {
    this.onerror?.();
  }
}

const ultima = () => FakeEventSource.todas[FakeEventSource.todas.length - 1];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let documento: Record<string, unknown>;
let fetchMock: ReturnType<typeof vi.fn>;
let tickets = 0;

beforeEach(() => {
  FakeEventSource.todas = [];
  tickets = 0;
  documento = { id: "d1", status: "READY", stage: null, summary_status: "READY", failure_code: null };
  vi.stubGlobal("EventSource", FakeEventSource);
  fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/events/ticket")) {
      tickets += 1;
      return json({ ticket: `tk-${tickets}`, expires_in: 30 });
    }
    if (url.includes("/squad/v1/rag/documents/d1")) return json(documento);
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  xhrUpload.mockReset();
  refresh.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Abre o acompanhamento e espera o 1º EventSource nascer (o ticket é uma promise). */
async function seguir(handlers: Parameters<typeof followAttachment>[1] = {}) {
  const handle = followAttachment("d1", handlers, { token: "jwt", customerId: "c1" });
  await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(1));
  return handle;
}

describe("uploadAttachment", () => {
  const arquivo = new File(["%PDF-1.7"], "relatório final.pdf", { type: "application/pdf" });

  it("manda os bytes crus com filename, octet-stream, Bearer e o cliente", async () => {
    xhrUpload.mockResolvedValue({ status: 202, json: { id: "d1", stage: "stored", status: "PENDING" } });
    const onProgress = vi.fn();

    const out = await uploadAttachment(arquivo, { token: "jwt", customerId: "c1", onProgress });

    expect(out).toEqual({ ok: true, id: "d1" });
    const [url, body, opts] = xhrUpload.mock.calls[0];
    expect(url).toMatch(/\/squad\/v1\/rag\/attachments\?filename=relat%C3%B3rio%20final\.pdf$/);
    expect(body).toBe(arquivo);
    expect(opts.headers).toEqual({
      "Content-Type": "application/octet-stream",
      Authorization: "Bearer jwt",
      "x-customer-id": "c1",
    });
    expect(opts.onProgress).toBe(onProgress);
  });

  it("sem token e sem cliente não manda Authorization nem x-customer-id", async () => {
    xhrUpload.mockResolvedValue({ status: 202, json: { id: "d1" } });
    await uploadAttachment(arquivo, { token: null });
    expect(xhrUpload.mock.calls[0][2].headers).toEqual({ "Content-Type": "application/octet-stream" });
  });

  it.each([
    [415, "unsupported", "formato não aceito (use PDF, DOCX, MD ou TXT)"],
    [413, "too_large", "arquivo grande demais"],
    [503, "unavailable", "anexos indisponíveis no momento"],
    [400, "needs_customer", "escolha um cliente antes de anexar"],
    [502, "error", "não foi possível processar agora"],
    [0, "error", "não foi possível processar agora"],
  ])("status %i vira a falha %s", async (status, reason, message) => {
    xhrUpload.mockResolvedValue({ status, json: null });
    expect(await uploadAttachment(arquivo, { token: "jwt" })).toEqual({ ok: false, reason, message });
  });

  it("401 com token renova a sessão uma vez e reenvia com o token novo", async () => {
    xhrUpload.mockResolvedValueOnce({ status: 401, json: null });
    xhrUpload.mockResolvedValueOnce({ status: 202, json: { id: "d1" } });
    refresh.mockResolvedValueOnce("jwt-novo");

    const out = await uploadAttachment(arquivo, { token: "jwt-velho", customerId: "c1" });

    expect(out).toEqual({ ok: true, id: "d1" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(xhrUpload).toHaveBeenCalledTimes(2);
    expect(xhrUpload.mock.calls[1][2].headers.Authorization).toBe("Bearer jwt-novo");
  });

  it("401 sem sessão renovável vira falha, sem segundo envio", async () => {
    xhrUpload.mockResolvedValue({ status: 401, json: null });
    refresh.mockResolvedValueOnce(null);

    const out = await uploadAttachment(arquivo, { token: "jwt" });

    expect(out).toEqual({ ok: false, reason: "error", message: "não foi possível processar agora" });
    expect(xhrUpload).toHaveBeenCalledTimes(1);
  });

  it("um segundo 401 depois do refresh não renova de novo", async () => {
    xhrUpload.mockResolvedValue({ status: 401, json: null });
    refresh.mockResolvedValueOnce("jwt-novo");

    await uploadAttachment(arquivo, { token: "jwt" });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(xhrUpload).toHaveBeenCalledTimes(2);
  });

  it("o cancelamento rejeita com AbortError, como o fetch", async () => {
    xhrUpload.mockRejectedValue(new DOMException("x", "AbortError"));
    await expect(uploadAttachment(arquivo, { token: "jwt" })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("followAttachment", () => {
  it("abre o SSE com o ticket do anexo, no tenant do cliente", async () => {
    await seguir();
    expect(ultima().url).toMatch(/\/squad\/v1\/rag\/attachments\/d1\/events\?ticket=tk-1$/);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/squad\/v1\/rag\/attachments\/d1\/events\/ticket$/);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer jwt", "x-customer-id": "c1" });
  });

  it("a sequência de eventos chega aos handlers e o terminal fecha o stream", async () => {
    const onStage = vi.fn();
    const onTerminal = vi.fn();
    await seguir({ onStage, onTerminal });
    const es = ultima();

    es.emitir("stage", { stage: "extracting" });
    es.emitir("stage", { stage: "indexing" });
    es.emitir("stage", { stage: "summarizing" });
    es.emitir("ready");

    expect(onStage.mock.calls.map((c) => c[0])).toEqual(["extracting", "indexing", "summarizing"]);
    expect(onTerminal).toHaveBeenCalledWith({ kind: "ready" });
    expect(es.fechado).toBe(true);
  });

  it.each([
    ["ready_without_summary", undefined, { kind: "ready_without_summary" }],
    ["failed", { code: "no_text" }, { kind: "failed", code: "no_text" }],
  ])("o evento %s vira terminal", async (evento, dados, terminal) => {
    const onTerminal = vi.fn();
    await seguir({ onTerminal });
    ultima().emitir(evento, dados);
    expect(onTerminal).toHaveBeenCalledWith(terminal);
    expect(ultima().fechado).toBe(true);
  });

  it("reconecta com 1 s, 2 s e 4 s, cada vez com ticket novo", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await seguir();

    for (const [i, espera] of [1000, 2000, 4000].entries()) {
      ultima().cair();
      expect(ultima().fechado).toBe(true);
      await vi.advanceTimersByTimeAsync(espera - 1);
      expect(FakeEventSource.todas).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(i + 2));
      expect(ultima().url).toMatch(new RegExp(`ticket=tk-${i + 2}$`));
    }
  });

  it("esgotadas as 3 reconexões, o GET do documento define o estado final", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    documento = { id: "d1", status: "READY", stage: null, summary_status: "FAILED", failure_code: null };
    const onTerminal = vi.fn();
    await seguir({ onTerminal });

    for (const espera of [1000, 2000, 4000]) {
      const antes = FakeEventSource.todas.length;
      ultima().cair();
      await vi.advanceTimersByTimeAsync(espera);
      await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(antes + 1));
    }
    ultima().cair();

    await vi.waitFor(() => expect(onTerminal).toHaveBeenCalledWith({ kind: "ready_without_summary" }));
    expect(FakeEventSource.todas).toHaveLength(4);
    const get = fetchMock.mock.calls.find(([url]) => String(url).includes("/rag/documents/d1"));
    expect(get?.[1].headers).toMatchObject({ "x-customer-id": "c1" });
  });

  it("um evento recebido zera a contagem de quedas", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await seguir();
    ultima().cair();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(2));
    ultima().emitir("stage", { stage: "indexing" });
    ultima().cair();
    // Recomeça do 1 s, não do 2 s.
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(3));
  });

  async function esgotar(onTerminal = vi.fn(), onStage = vi.fn(), onLost = vi.fn()) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await seguir({ onTerminal, onStage, onLost });
    for (const espera of [1000, 2000, 4000]) {
      const antes = FakeEventSource.todas.length;
      ultima().cair();
      await vi.advanceTimersByTimeAsync(espera);
      await vi.waitFor(() => expect(FakeEventSource.todas).toHaveLength(antes + 1));
    }
    ultima().cair();
    return { onTerminal, onStage, onLost };
  }

  it("documento FAILED no GET vira failed com o código gravado", async () => {
    documento = { id: "d1", status: "FAILED", stage: null, summary_status: null, failure_code: "too_large" };
    const { onTerminal } = await esgotar();
    await vi.waitFor(() => expect(onTerminal).toHaveBeenCalledWith({ kind: "failed", code: "too_large" }));
  });

  it("documento ainda PENDING no GET: avisa a etapa e chama onLost", async () => {
    documento = { id: "d1", status: "PENDING", stage: "indexing", summary_status: null, failure_code: null };
    const { onTerminal, onStage, onLost } = await esgotar();
    await vi.waitFor(() => expect(onLost).toHaveBeenCalledTimes(1));
    expect(onStage).toHaveBeenLastCalledWith("indexing");
    expect(onTerminal).not.toHaveBeenCalled();
  });

  it("close encerra o stream e cancela a reconexão agendada", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onTerminal = vi.fn();
    const handle = await seguir({ onTerminal });
    ultima().cair();
    handle.close();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeEventSource.todas).toHaveLength(1);
    expect(onTerminal).not.toHaveBeenCalled();
  });

  it("close durante o mint do ticket não abre o stream", async () => {
    const handle = followAttachment("d1", {}, { token: "jwt" });
    handle.close();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeEventSource.todas).toHaveLength(0);
  });
});

describe("failureMessage", () => {
  it("todo failure_code tem texto, e nenhum cita modelo ou provedor", () => {
    for (const code of FAILURE_CODES) {
      const texto = failureMessage(code);
      expect(texto, code).toBeTruthy();
      expect(texto).not.toMatch(/LLM|GPT|Azure|modelo/i);
    }
  });

  it.each([
    ["no_text", "não encontramos texto legível (PDF escaneado?)"],
    ["too_large", "arquivo grande demais"],
    ["unsupported", "formato não aceito (use PDF, DOCX, MD ou TXT)"],
    ["storage", "não foi possível processar agora"],
    ["internal", "não foi possível processar agora"],
    ["no_disk", "não foi possível processar agora"],
    ["timeout", "o processamento demorou demais"],
  ])("%s → %s", (code, texto) => {
    expect(failureMessage(code)).toBe(texto);
  });

  it("código desconhecido cai no texto genérico", () => {
    expect(failureMessage("xyz")).toBe("não foi possível processar agora");
    expect(failureMessage(null)).toBe("não foi possível processar agora");
  });
});
