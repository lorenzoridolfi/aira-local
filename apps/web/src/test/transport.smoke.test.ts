/**
 * Smoke test dos duplos de transporte. Vive em `src/test/`, fora do denominador.
 *
 * ESCOPO DO QUE ISTO PROVA: o contrato dos duplos — handlers disparam, o
 * encerramento é registrado, o signal reflete o abort. NÃO prova que os duplos
 * satisfazem os hooks reais; essa validação é T2.2/T2.4, contra
 * `use-workspace-websocket`, `use-chat-websocket` e `use-document-sse`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { FakeWebSocket, installFakeWebSocket, fakeSocketIo, sseDouble } from "./transport";

describe("FakeWebSocket", () => {
  let ws: ReturnType<typeof installFakeWebSocket>;

  beforeEach(() => {
    ws = installFakeWebSocket();
  });

  it("é instalado como globalThis.WebSocket e registra a instância", () => {
    const created = new WebSocket("wss://exemplo/ws?token=abc");
    expect(created).toBeInstanceOf(FakeWebSocket);
    expect(ws.current.url).toBe("wss://exemplo/ws?token=abc");
  });

  it("dispara os quatro handlers que o hook atribui por propriedade", () => {
    new WebSocket("wss://exemplo");
    const onopen = vi.fn();
    const onmessage = vi.fn();
    const onerror = vi.fn();
    const onclose = vi.fn();
    Object.assign(ws.current, { onopen, onmessage, onerror, onclose });

    ws.current.emitOpen();
    ws.current.emitMessage({ tipo: "ping" });
    ws.current.emitError();
    ws.current.emitClose();

    expect(onopen).toHaveBeenCalledOnce();
    expect(onmessage).toHaveBeenCalledWith({ data: '{"tipo":"ping"}' });
    expect(onerror).toHaveBeenCalledOnce();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it("close() registra sem disparar onclose", () => {
    new WebSocket("wss://exemplo");
    const onclose = vi.fn();
    ws.current.onclose = onclose;

    ws.current.close();

    expect(ws.current.closed).toBe(true);
    // O ponto do duplo: fechar não pode agendar reconexão sozinho.
    expect(onclose).not.toHaveBeenCalled();
  });

  it("zera o registro de instâncias a cada instalação", () => {
    new WebSocket("wss://a");
    expect(ws.all).toHaveLength(1);
    const reinstalado = installFakeWebSocket();
    expect(reinstalado.all).toHaveLength(0);
  });

  it("acessar current sem conexão falha explicitamente", () => {
    expect(() => ws.current).toThrow(/nenhum WebSocket foi criado/);
  });
});

describe("fakeSocketIo", () => {
  it("entrega eventos do servidor aos listeners registrados por on()", () => {
    const socket = fakeSocketIo();
    const onChunk = vi.fn();
    socket.on("chat:chunk", onChunk);
    socket.on("chat:done", vi.fn());

    socket.emitServer("chat:chunk", { sessionId: "s1", delta: "olá" });

    expect(onChunk).toHaveBeenCalledWith({ sessionId: "s1", delta: "olá" });
  });

  it("ignora evento sem listener em vez de lançar", () => {
    const socket = fakeSocketIo();
    expect(() => socket.emitServer("chat:error", {})).not.toThrow();
  });

  it("registra disconnect()", () => {
    const socket = fakeSocketIo();
    expect(socket.disconnected).toBe(false);
    socket.disconnect();
    expect(socket.disconnected).toBe(true);
  });
});

describe("sseDouble", () => {
  it("dirige onEvent e onError da conexão corrente", () => {
    const sse = sseDouble();
    const onEvent = vi.fn();
    const onError = vi.fn();
    sse.connect({ onEvent, onError });

    sse.emitEvent({ documentId: "d1", status: "indexed" });
    sse.emitError();

    expect(onEvent).toHaveBeenCalledWith({ documentId: "d1", status: "indexed" });
    expect(onError).toHaveBeenCalledOnce();
  });

  it("expõe o abort do signal — é o que prova o cleanup do hook", () => {
    const sse = sseDouble();
    const controller = new AbortController();
    sse.connect({ onEvent: vi.fn(), signal: controller.signal });

    expect(sse.aborted).toBe(false);
    controller.abort();
    expect(sse.aborted).toBe(true);
  });

  it("falha explicitamente se nada conectou ainda", () => {
    const sse = sseDouble();
    expect(() => sse.emitEvent({})).toThrow(/ainda não foi chamado/);
  });
});
