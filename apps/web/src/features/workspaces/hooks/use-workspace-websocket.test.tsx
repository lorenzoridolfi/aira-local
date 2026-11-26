import { StrictMode } from "react";
import { renderHook, render, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { useWorkspaceWebSocket, type WsEvent } from "./use-workspace-websocket";
import { installFakeWebSocket } from "@/test/transport";

vi.mock("@/lib/env", () => ({ WEBSOCKET_URL: "wss://exemplo/ws" }));

let ws: ReturnType<typeof installFakeWebSocket>;
// ⚠️ Tipos explícitos: `ReturnType<typeof vi.fn>` resolve para
// `Mock<Procedure | Constructable>`, que o TS considera NÃO chamável (TS2348).
let onMessage: Mock<(e: WsEvent) => void>;
let onReconnect: Mock<() => void>;

beforeEach(() => {
  vi.useFakeTimers();
  ws = installFakeWebSocket();
  onMessage = vi.fn();
  onReconnect = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function montar(over: Partial<Parameters<typeof useWorkspaceWebSocket>[0]> = {}) {
  return renderHook(() =>
    useWorkspaceWebSocket({
      workspaceId: "w-1",
      accessToken: "tok en/123",
      onMessage,
      onReconnect,
      ...over,
    }),
  );
}

describe("useWorkspaceWebSocket — abertura", () => {
  it("monta a URL com token e workspace escapados", () => {
    montar();
    expect(ws.current.url).toBe(
      "wss://exemplo/ws?token=tok%20en%2F123&workspace=w-1",
    );
  });

  it("não conecta sem workspace", () => {
    montar({ workspaceId: undefined });
    expect(ws.all).toHaveLength(0);
  });

  it("não conecta sem token", () => {
    montar({ accessToken: "" });
    expect(ws.all).toHaveLength(0);
  });

  it("só reporta conectado depois do evento de abertura", () => {
    const { result } = montar();
    expect(result.current.connected).toBe(false);

    act(() => ws.current.emitOpen());

    expect(result.current.connected).toBe(true);
  });

  it("a primeira abertura NÃO é reconexão", () => {
    montar();
    act(() => ws.current.emitOpen());
    expect(onReconnect).not.toHaveBeenCalled();
  });
});

describe("useWorkspaceWebSocket — mensagens", () => {
  it("entrega o evento já desserializado", () => {
    montar();
    const evento: WsEvent = { channel: "docs", event: "indexed", data: { id: "d1" } };

    act(() => ws.current.emitMessage(evento));

    expect(onMessage).toHaveBeenCalledWith(evento);
  });

  it("mensagem malformada é ignorada em silêncio", () => {
    montar();

    act(() => ws.current.emitMessage("{ isto não é json"));

    expect(onMessage).not.toHaveBeenCalled();
  });

  it("usa sempre o callback mais recente, sem reconectar", () => {
    const primeiro = vi.fn();
    const segundo = vi.fn();
    const { rerender } = renderHook(
      ({ cb }) =>
        useWorkspaceWebSocket({ workspaceId: "w-1", accessToken: "t", onMessage: cb }),
      { initialProps: { cb: primeiro } },
    );

    rerender({ cb: segundo });
    act(() => ws.current.emitMessage({ channel: "c", event: "e", data: {} }));

    // O callback vive num ref: trocar de handler não derruba a conexão.
    expect(ws.all).toHaveLength(1);
    expect(primeiro).not.toHaveBeenCalled();
    expect(segundo).toHaveBeenCalledOnce();
  });
});

describe("useWorkspaceWebSocket — erro e reconexão", () => {
  it("erro fecha o socket, deixando o onclose conduzir a reconexão", () => {
    montar();
    act(() => ws.current.emitError());
    expect(ws.current.closed).toBe(true);
  });

  it("fechamento marca desconectado e reconecta após o primeiro atraso", () => {
    const { result } = montar();
    act(() => ws.current.emitOpen());

    act(() => ws.current.emitClose());
    expect(result.current.connected).toBe(false);
    expect(ws.all).toHaveLength(1);

    act(() => void vi.advanceTimersByTime(1000));
    expect(ws.all).toHaveLength(2);
  });

  it("o atraso dobra a cada tentativa sem sucesso", () => {
    montar();

    act(() => ws.current.emitClose());
    act(() => void vi.advanceTimersByTime(1000));
    expect(ws.all).toHaveLength(2);

    // Segunda tentativa: 2s. Aos 1.999ms ainda não tentou.
    act(() => ws.current.emitClose());
    act(() => void vi.advanceTimersByTime(1999));
    expect(ws.all).toHaveLength(2);
    act(() => void vi.advanceTimersByTime(1));
    expect(ws.all).toHaveLength(3);
  });

  it("o atraso satura no teto configurado", () => {
    montar();

    // 2^5 = 32s já passa dos 30s de teto.
    for (let i = 0; i < 6; i++) {
      act(() => ws.current.emitClose());
      act(() => void vi.advanceTimersByTime(30_000));
    }
    const tentativasAntes = ws.all.length;

    act(() => ws.current.emitClose());
    act(() => void vi.advanceTimersByTime(30_000));

    expect(ws.all.length).toBe(tentativasAntes + 1);
  });

  it("a reabertura APÓS uma queda avisa o consumidor", () => {
    montar();
    act(() => ws.current.emitOpen());
    expect(onReconnect).not.toHaveBeenCalled();

    act(() => ws.current.emitClose());
    act(() => void vi.advanceTimersByTime(1000));
    act(() => ws.current.emitOpen());

    // É aqui que o consumidor sabe que precisa re-sincronizar o estado.
    expect(onReconnect).toHaveBeenCalledOnce();
  });

  it("uma reconexão bem-sucedida zera o contador do atraso", () => {
    montar();

    act(() => ws.current.emitClose());
    act(() => void vi.advanceTimersByTime(1000));
    act(() => ws.current.emitOpen());

    // Contador zerado: a próxima queda volta a esperar 1s, não 2s.
    act(() => ws.current.emitClose());
    const antes = ws.all.length;
    act(() => void vi.advanceTimersByTime(1000));
    expect(ws.all.length).toBe(antes + 1);
  });
});

describe("useWorkspaceWebSocket — encerramento", () => {
  it("desmontar fecha o socket", () => {
    const { unmount } = montar();
    const socket = ws.current;

    unmount();

    expect(socket.closed).toBe(true);
  });

  it("desmontar cancela a reconexão pendente", () => {
    const { unmount } = montar();
    act(() => ws.current.emitClose());

    unmount();
    act(() => void vi.advanceTimersByTime(60_000));

    // Sem o clearTimeout do cleanup, o timer agendado abriria um socket órfão.
    expect(ws.all).toHaveLength(1);
  });

  it("desmontar anula os handlers antes de fechar", () => {
    const { unmount } = montar();
    const socket = ws.current;

    unmount();
    socket.emitClose();
    act(() => void vi.advanceTimersByTime(60_000));

    // Anular os handlers é o que impede o onclose de agendar reconexão ao sair.
    expect(ws.all).toHaveLength(1);
  });

  it("trocar de workspace fecha a conexão antiga e abre uma nova", () => {
    const { rerender } = renderHook(
      ({ id }) => useWorkspaceWebSocket({ workspaceId: id, accessToken: "t", onMessage }),
      { initialProps: { id: "w-1" } },
    );
    const primeiro = ws.current;

    rerender({ id: "w-2" });

    expect(primeiro.closed).toBe(true);
    expect(ws.current.url).toContain("workspace=w-2");
  });
});

describe("useWorkspaceWebSocket — montagem dupla do StrictMode", () => {
  it("não deixa socket órfão quando o React monta duas vezes", () => {
    // ⚠️ `renderHook` invoca o efeito UMA vez; só `render` sob `<StrictMode>`
    // reproduz o monta-desmonta-remonta do desenvolvimento. Um teste de
    // conexão duplicada escrito com `renderHook` passa contra código bugado.
    function Sonda() {
      useWorkspaceWebSocket({ workspaceId: "w-1", accessToken: "t", onMessage });
      return null;
    }
    render(
      <StrictMode>
        <Sonda />
      </StrictMode>,
    );

    const abertos = ws.all.filter((s) => !s.closed);
    expect(abertos).toHaveLength(1);
  });
});
