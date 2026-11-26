/**
 * Caracterização do ChatView — foco no caminho do streaming.
 *
 * O alvo é o acumulador de chunks: cada chunk recebido do `streamMockText`
 * é concatenado e reescrito na mensagem do assistente (match por id), e ao
 * final do stream a mensagem é trocada pelo texto completo + fontes.
 *
 * `streamMockText` é substituído por uma promise controlada pelo teste para
 * que os chunks cheguem de forma determinística (o real usa timers de ~1,6s).
 * O resto do módulo (HOME_MOCK_CHAT) permanece o original.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";

const streamCtl = vi.hoisted(() => ({
  calls: 0,
  onChunk: null as ((chunk: string) => void) | null,
  finish: null as (() => void) | null,
  signal: null as AbortSignal | undefined | null,
}));

vi.mock("@/features/workspaces/mock-chat-responses", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/features/workspaces/mock-chat-responses")
    >();
  return {
    ...actual,
    streamMockText: (
      text: string,
      onChunk: (chunk: string) => void,
      signal?: AbortSignal
    ) => {
      streamCtl.calls += 1;
      streamCtl.onChunk = onChunk;
      streamCtl.signal = signal;
      return new Promise<string>((resolve) => {
        streamCtl.finish = () => resolve(text);
      });
    },
  };
});

// PromptBar real é pesado (Tiptap/slash); o mock expõe só o submit e o disabled.
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({
    onSubmit,
    disabled,
    placeholder,
  }: {
    onSubmit: (text: string) => void;
    disabled?: boolean;
    placeholder?: string;
  }) => (
    <button
      data-testid="send"
      data-placeholder={placeholder ?? ""}
      disabled={disabled}
      onClick={() => onSubmit("Como reduzir filas no caixa?")}
    >
      enviar
    </button>
  ),
}));

// ChatMessage real renderiza markdown (quebra o texto em vários nós); o mock
// expõe o conteúdo cru para que a acumulação de chunks seja verificável.
vi.mock("@/features/workspaces/components/ChatMessage", () => ({
  ChatMessage: ({
    message,
    isStreaming,
  }: {
    message: {
      id: string;
      role: string;
      content: string;
      sources_used?: unknown[];
      resolved_mode?: string;
    };
    isStreaming?: boolean;
  }) => (
    <div
      data-testid={`msg-${message.role}`}
      data-streaming={String(Boolean(isStreaming))}
      data-sources={String(message.sources_used?.length ?? 0)}
      data-mode={message.resolved_mode ?? ""}
    >
      {message.content}
    </div>
  ),
}));

import { HOME_MOCK_CHAT } from "@/features/workspaces/mock-chat-responses";
import { ChatView } from "./ChatView";

const STORAGE_KEY = "aira_chat_messages";

function renderChat(state?: { initialPrompt?: string }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/chat", state }]}>
      <ChatView />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  streamCtl.calls = 0;
  streamCtl.onChunk = null;
  streamCtl.finish = null;
  streamCtl.signal = null;
});

describe("ChatView", () => {
  it("mostra o estado vazio quando não há histórico", () => {
    renderChat();
    expect(screen.getByText("Olá! Como posso ajudar?")).toBeInTheDocument();
    expect(screen.queryByTestId("msg-user")).not.toBeInTheDocument();
  });

  it("acumula os chunks do stream na mensagem do assistente", () => {
    renderChat();
    fireEvent.click(screen.getByTestId("send"));

    expect(screen.getByTestId("msg-user")).toHaveTextContent(
      "Como reduzir filas no caixa?"
    );
    // Mensagem do assistente nasce vazia e em streaming.
    const assistant = screen.getByTestId("msg-assistant");
    expect(assistant.textContent).toBe("");
    expect(assistant).toHaveAttribute("data-streaming", "true");

    act(() => streamCtl.onChunk?.("Primeiro trecho"));
    expect(screen.getByTestId("msg-assistant").textContent).toBe(
      "Primeiro trecho"
    );

    // Chunk seguinte concatena, não substitui.
    act(() => streamCtl.onChunk?.(" e o segundo."));
    expect(screen.getByTestId("msg-assistant").textContent).toBe(
      "Primeiro trecho e o segundo."
    );
  });

  it("ao fim do stream troca pelo texto completo, anexa as fontes e libera o composer", async () => {
    renderChat();
    fireEvent.click(screen.getByTestId("send"));
    expect(screen.getByTestId("send")).toBeDisabled();

    act(() => streamCtl.onChunk?.("parcial"));
    await act(async () => {
      streamCtl.finish?.();
    });

    const assistant = screen.getByTestId("msg-assistant");
    expect(assistant.textContent).toBe(HOME_MOCK_CHAT.text);
    expect(assistant).toHaveAttribute(
      "data-sources",
      String(HOME_MOCK_CHAT.sources?.length ?? 0)
    );
    expect(assistant).toHaveAttribute("data-mode", "sources");
    expect(assistant).toHaveAttribute("data-streaming", "false");
    expect(screen.getByTestId("send")).toBeEnabled();
  });

  it("persiste a conversa em localStorage a cada mudança", async () => {
    renderChat();
    fireEvent.click(screen.getByTestId("send"));
    act(() => streamCtl.onChunk?.("parcial"));

    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      expect(saved).toHaveLength(2);
      expect(saved[0].content).toBe("Como reduzir filas no caixa?");
      expect(saved[1].content).toBe("parcial");
    });
  });

  it("recarrega o histórico salvo em localStorage na montagem", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: "m1",
          role: "user",
          content: "pergunta antiga",
          sources_used: [],
          created_at: new Date().toISOString(),
        },
      ])
    );
    renderChat();
    expect(screen.getByTestId("msg-user")).toHaveTextContent(
      "pergunta antiga"
    );
  });

  it("envia automaticamente o prompt inicial vindo da Home, uma única vez", () => {
    const { rerender } = renderChat({ initialPrompt: "Prompt da Home" });

    expect(streamCtl.calls).toBe(1);
    expect(screen.getByTestId("msg-user")).toHaveTextContent("Prompt da Home");

    // Re-render não deve disparar um segundo stream.
    rerender(
      <MemoryRouter
        initialEntries={[
          { pathname: "/chat", state: { initialPrompt: "Prompt da Home" } },
        ]}
      >
        <ChatView />
      </MemoryRouter>
    );
    expect(streamCtl.calls).toBe(1);
  });

  it("aborta o stream em voo ao desmontar", () => {
    const { unmount } = renderChat();
    fireEvent.click(screen.getByTestId("send"));
    expect(streamCtl.signal?.aborted).toBe(false);

    unmount();
    expect(streamCtl.signal?.aborted).toBe(true);
  });
});
